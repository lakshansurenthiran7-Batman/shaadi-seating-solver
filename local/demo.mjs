// npm run local:demo  (while npm run local is running)
// Seats the 400-guest sample wedding, then fits a late RSVP in, through the local Step Functions workflow.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { sampleGroups } = require('./build/solver/index.js');
const BASE = `http://localhost:${process.env.PORT || 4000}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (p, body) => { const r = await fetch(BASE + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const get = async (p) => { const r = await fetch(BASE + p); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };

async function runWorkflow(title, payload) {
  console.log(`\n\x1b[1m${title}\x1b[0m`);
  const t0 = Date.now();
  const { executionArn } = await post('/local/reseat', payload);
  console.log('  Step Functions execution:', executionArn.split(':').pop());
  let shown = 0, st;
  for (let i = 0; i < 300; i++) {
    st = await get('/local/status?arn=' + encodeURIComponent(executionArn));
    for (; shown < st.steps.length; shown++) console.log(`  → ${st.steps[shown]}`);
    if (st.status !== 'RUNNING') break;
    await sleep(400);
  }
  console.log(`  ${st.status === 'SUCCEEDED' ? '\x1b[32m✔' : '\x1b[31m✖'} ${st.status}\x1b[0m in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (st.output?.checks) for (const [k, v] of Object.entries(st.output.checks)) console.log(`    ${v ? '✓' : '✗'} ${k}`);
  return st;
}

const groups = sampleGroups();
const first = await runWorkflow(`1. Seat the sample wedding: ${groups.reduce((n, g) => n + g.size, 0)} guests in ${groups.length} families`, { groups });
if (first.status !== 'SUCCEEDED') process.exit(1);
const s = first.output.stats;
console.log(`    ${s.guests} seated · ${s.eldersWarm}/${s.elders} grandparents warm · ${s.wheelsAisle}/${s.wheelchairs} wheelchairs on the aisle`);

const id = Math.max(...groups.map((g) => g.id)) + 1, pid = Math.max(...groups.flatMap((g) => g.guests.map((u) => u.id))) + 1;
const change = { id, name: 'Mehta family (late RSVP)', size: 6, elder: true, wheel: 0, uncle: '', late: true,
  guests: Array.from({ length: 6 }, (_, k) => ({ id: pid + k, elder: k === 0, wheel: false })) };
const second = await runWorkflow('2. A family RSVPs at the last minute: 6 guests with a grandmother who needs a warm table', { groups, plan: first.output.plan, change });
const r = second.output?.result;
if (r) console.log(`    Seated at table ${r.table}. ${r.mode === 'fit' ? 'There was room, nobody moved.' : r.mode === 'repair' ? `Moved ${(r.movedNames || []).join(' and ')} (${r.movedGuests} guests).` : 'The whole hall was re-solved.'}`);
