import { Solver, type Group, type Plan, type Table } from '../shared/solver';

/** Full solve: seat every guest from scratch with the hard rules first, then the warmest seats left. */
export const handler = async (state: { groups: Group[]; plan: Plan | null; change: Group | null; tables: Table[]; repairError?: unknown }) => {
  const s = new Solver(state.tables, state.groups);
  let r;
  try { r = s.fullSolve(state.plan, state.change); }
  catch (e: any) {
    // No seating keeps every rule: keep the old plan and let CheckRules stop the run at RulesBroken.
    return { ...state, result: { mode: 'resolve', failed: true, reason: String(e?.message ?? e), moved: [], movedGuests: 0 }, forceInvalid: true };
  }
  const movedGuests = r.moved.reduce((n, id) => n + (s.byId.get(id)?.size ?? 0), 0);
  const groups = state.change && !state.groups.some(g => g.id === state.change!.id) ? [...state.groups, state.change] : state.groups;
  return { ...state, groups, plan: r.plan, result: { mode: r.mode, table: r.table, moved: r.moved, movedNames: r.moved.map(id => s.byId.get(id)?.name), dest: [], movedGuests, fellBackFromRepair: !!state.repairError } };
};
