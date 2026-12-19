// The same seating steps as the AWS Step Functions workflow (score → repair or solve → check), run in the browser.
import { Solver, readGroups, scoreHall } from '../../amplify/functions/shared/solver';
import type { SolveRun } from './store';

export async function localSolve(payload: any, onStep: (s: string[]) => void): Promise<SolveRun> {
  const steps: string[] = [];
  const step = async (n: string) => { steps.push(n); onStep([...steps]); await new Promise((r) => setTimeout(r, 120)); };
  await step('ScoreHall');
  const groups = readGroups(payload.groups);
  const change = payload.change ? { ...readGroups([payload.change])[0], late: true } : null;
  const tables = scoreHall(Number(payload.tableCount) || 50);
  const s = new Solver(tables, groups);
  await step('RepairOrSolve');
  let plan = payload.plan, result: any;
  const small = change && plan?.at && change.size <= 10;
  try {
    if (small) {
      await step('RepairPlan');
      const r = s.repair(plan, change!);
      plan = r.plan; result = { mode: r.mode, table: r.table, moved: r.moved, movedNames: r.moved.map((id: number) => s.byId.get(id)?.name), dest: r.dest };
    } else throw Object.assign(new Error('full'), { name: 'Full' });
  } catch (e: any) {
    await step('FullSolve');
    try {
      const r = s.fullSolve(small ? plan : null, change);
      plan = r.plan; result = { mode: r.mode, table: r.table, moved: r.moved, movedNames: r.moved.map((id: number) => s.byId.get(id)?.name), fellBackFromRepair: !!small };
    } catch (e2: any) {
      await step('CheckRules'); await step('RulesBroken');
      return { engine: 'browser', steps, status: 'FAILED', output: null, error: String(e2?.message ?? e2) };
    }
  }
  await step('CheckRules');
  const all = change && !groups.some((g) => g.id === change.id) ? [...groups, change] : groups;
  const c = new Solver(tables, all).check(plan);
  await step(c.valid ? 'PublishPlan' : 'RulesBroken');
  return { engine: 'browser', steps, status: c.valid ? 'SUCCEEDED' : 'FAILED', output: { plan, result, valid: c.valid, checks: c.checks, stats: c.stats, tables, groups: all } };
}
