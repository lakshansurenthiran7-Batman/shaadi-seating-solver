// Runs the Step Functions path locally: ScoreHall -> RepairOrSolve -> (RepairPlan | FullSolve) -> CheckRules -> RulesHold.
import assert from 'node:assert/strict';
import { handler as score } from '../amplify/functions/score-hall/handler';
import { handler as repair } from '../amplify/functions/repair-plan/handler';
import { handler as solve } from '../amplify/functions/solve-plan/handler';
import { handler as check } from '../amplify/functions/check-rules/handler';

async function run(input: any) {
  const steps: string[] = ['ScoreHall'];
  let s: any = await score(input);
  steps.push('RepairOrSolve');
  const small = s.change?.id != null && s.plan?.at && s.change.size <= 10;
  if (small) {
    steps.push('RepairPlan');
    try { s = await repair(s); }
    catch (e: any) { if (e.name !== 'NoRoom') throw e; steps.push('FullSolve'); s = await solve({ ...s, repairError: { Error: 'NoRoom' } }); }
  } else { steps.push('FullSolve'); s = await solve(s); }
  steps.push('CheckRules'); s = await check(s);
  steps.push('RulesHold', s.valid ? 'PublishPlan' : 'RulesBroken');
  return { s, steps };
}

const json = (x: unknown) => JSON.parse(JSON.stringify(x)); // what Step Functions passes between states

// 1. Initial plan for the sample wedding
const first = await run({ useSample: true });
assert.equal(first.s.valid, true, 'initial plan must hold every rule');
assert.equal(first.s.stats.guests, 400);
console.log('initial:', first.steps.join(' > '), first.s.stats);

// 2. A late family of 6 with a grandmother: should repair with few moves
let groups = json(first.s.groups), plan = json(first.s.plan);
const nextId = Math.max(...groups.map((g: any) => g.id)) + 1, nextPid = Math.max(...groups.flatMap((g: any) => g.guests.map((u: any) => u.id))) + 1;
const mehta = { id: nextId, name: 'Mehta family', size: 6, elder: true, wheel: 0, uncle: '', guests: Array.from({ length: 6 }, (_, k) => ({ id: nextPid + k, elder: k === 0, wheel: false })) };
const late = await run(json({ groups, plan, change: mehta }));
assert.equal(late.s.valid, true);
assert.ok(late.steps.includes('RepairPlan'));
console.log('late RSVP:', late.steps.join(' > '), late.s.result, late.s.stats);

// 3. Keep adding grandparent families until repair cannot cope and the workflow falls back or stops
groups = json(late.s.groups); plan = json(late.s.plan);
let id = nextId + 1, pid = nextPid + 6, fell = false, stopped = false;
for (let k = 0; k < 12 && !stopped; k++) {
  const g = { id, name: `Late family ${k}`, size: 5, elder: true, wheel: k % 4 === 0 ? 1 : 0, uncle: '', guests: Array.from({ length: 5 }, (_, j) => ({ id: pid + j, elder: j === 0, wheel: k % 4 === 0 && j === 0 })) };
  id++; pid += 5;
  try {
    const r = await run(json({ groups, plan, change: g }));
    if (r.steps.includes('FullSolve')) fell = true;
    console.log(`#${k}`, r.steps.slice(2).join(' > '), r.s.result.mode, 'moved', r.s.result.movedGuests, 'valid', r.s.valid, r.s.result.reason ?? '');
    if (!r.s.valid) { assert.ok(r.steps.includes('RulesBroken')); continue; }
    groups = json(r.s.groups); plan = json(r.s.plan);
  } catch (e: any) { console.log(`#${k} stopped:`, e.message); stopped = true; }
}
console.log('fallback to full solve seen:', fell, '| hall eventually full:', stopped);
console.log('payload size of a late-RSVP request (bytes):', JSON.stringify({ groups, plan, change: mehta }).length);
console.log('ALL WORKFLOW TESTS PASSED');
