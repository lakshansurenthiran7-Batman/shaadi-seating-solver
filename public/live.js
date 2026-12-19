// Live AWS demo: calls the Amplify (AppSync) API, which starts the Step Functions re-seat workflow.
const $l = s => document.querySelector(s);
const setT = (s, v) => { const e = $l(s); if (e) e.textContent = v; };
const outputs = await fetch('./amplify_outputs.json').then(r => r.ok ? r.json() : null).catch(() => null);
const API = outputs?.data?.url, KEY = outputs?.data?.api_key;
// Without an AWS account the same Lambda functions and Step Functions workflow run on this computer (npm run local).
const LOCAL = !API ? await fetch('./local/health', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null) : null;
const ON = !!(API && KEY) || !!LOCAL?.ok;
const M = window.SSM;
const toGroup = g => ({ id: g.id, name: g.name, size: g.size, elder: !!g.elder, wheel: g.wheel | 0, uncle: g.uncle || '', late: !!g.late, guests: g.guests.map(u => ({ id: u.id, wheel: !!u.wheel, elder: !!u.elder })) });
const base = () => ({ groups: M.BASEG.map(toGroup), plan: JSON.parse(JSON.stringify(M.BASE)) });
let state = base(), busy = false;
const names = ['Bhatia family', 'Rangarajan family', 'Chopra family', 'Lobo family', 'Parekh family', 'Easwaran family'];
let ni = 0;

const call = {
  async reseat(payload) {
    if (LOCAL) { const r = await fetch('./local/reseat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; }
    return parse((await gql('mutation R($p: AWSJSON!){ reseat(payload: $p) }', { p: JSON.stringify(payload) })).reseat);
  },
  async status(arn) {
    if (LOCAL) { const r = await fetch('./local/status?arn=' + encodeURIComponent(arn), { cache: 'no-store' }); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; }
    return parse((await gql('query S($a: String!){ reseatStatus(executionArn: $a) }', { a: arn })).reseatStatus);
  },
};
async function gql(query, variables) {
  const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': KEY }, body: JSON.stringify({ query, variables }) });
  const j = await r.json();
  if (j.errors?.length) throw new Error(j.errors[0].message);
  return j.data;
}
const parse = v => typeof v === 'string' ? JSON.parse(v) : v;
function lightSteps(steps, status) {
  document.querySelectorAll('#lvFlow span').forEach(s => {
    const on = steps.includes(s.dataset.s);
    s.classList.toggle('on', on);
    s.classList.toggle('sf', on && s.dataset.s === 'RepairOrSolve');
    s.classList.toggle('bad', on && s.dataset.s === 'RulesBroken');
  });
}
const LABEL = { familiesTogether: 'Families sit together', tablesWithinCapacity: 'No table over 10 seats', grandparentsWarm: 'Grandparents warm, out of the draught', wheelchairsOnAisle: 'Wheelchairs on the aisle, with space', unclesApart: 'The uncles at least 3 tables apart', everyoneSeated: 'Everyone seated' };

if (!ON) {
  setT('#lvMsg', 'The live AWS demo switches on once this site is deployed on AWS Amplify, or run on your computer with npm run local.');
  $l('#lvGo').disabled = true;
} else {
  setT('#lvMsg', LOCAL ? `Connected to ${LOCAL.engine} on this computer.` : 'Connected to AWS.');
}

$l('#lvReset').addEventListener('click', () => { state = base(); lightSteps([], ''); ['#oTable', '#oMoved', '#oTime'].forEach(s => setT(s, '–')); setT('#oSeated', '400'); $l('#lvRules').innerHTML = ''; setT('#lvMsg', 'Back to the 400-guest plan.'); });

$l('#lvForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (busy || !ON) return;
  busy = true; $l('#lvGo').disabled = true; lightSteps([], '');
  const size = +$l('#lvSize').value, elder = $l('#lvElder').checked, wheel = $l('#lvWheel').checked;
  const id = Math.max(...state.groups.map(g => g.id)) + 1, pid = Math.max(...state.groups.flatMap(g => g.guests.map(u => u.id))) + 1;
  const change = { id, name: ($l('#lvName').value.trim() || 'Late family').slice(0, 40), size, elder, wheel: wheel ? 1 : 0, uncle: '', late: true,
    guests: Array.from({ length: size }, (_, k) => ({ id: pid + k, elder: elder && k === 0, wheel: wheel && k === (size > 1 ? 1 : 0) })) };
  setT('#lvMsg', LOCAL ? 'Starting the workflow on Step Functions Local…' : 'Starting the workflow on AWS…');
  const t0 = performance.now();
  try {
    const run = await call.reseat({ groups: state.groups, plan: state.plan, change });
    const arn = run.executionArn;
    $l('#lvLog').innerHTML = '';
    const p = document.createElement('p'); p.textContent = 'Step Functions run: '; const c = document.createElement('code'); c.textContent = arn.split(':').pop(); p.append(c); $l('#lvLog').append(p);
    let st;
    for (let i = 0; i < 120; i++) {
      await new Promise(r => setTimeout(r, 700));
      st = await call.status(arn);
      lightSteps(st.steps || [], st.status);
      setT('#lvMsg', `Running: ${(st.steps || []).slice(-1)[0] || 'starting'}…`);
      if (st.status !== 'RUNNING') break;
    }
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    setT('#oTime', secs + ' s');
    const o = st?.output;
    if (st?.status === 'SUCCEEDED' && o) {
      if (o.valid) {
        state = { groups: [...state.groups, toGroup(change)], plan: o.plan };
        setT('#oTable', o.result?.table ?? '–'); setT('#oMoved', o.result?.movedGuests ?? 0); setT('#oSeated', o.stats?.guests ?? '–');
        const how = o.result?.mode === 'fit' ? 'There was room, so nobody moved.' : o.result?.mode === 'repair' ? `Moved ${(o.result.movedNames || []).join(' and ')} to free up space.` : `No quick fix, so the whole hall was re-solved.`;
        setT('#lvMsg', `${change.name} seated at table ${o.result?.table}. ${how}`);
        names[ni % names.length] && ($l('#lvName').value = names[ni++ % names.length]);
      }
      $l('#lvRules').innerHTML = Object.entries(o.checks || {}).map(([k, v]) => `<li class="${v ? '' : 'x'}">${LABEL[k] || k}</li>`).join('');
    } else if (st?.status === 'FAILED') {
      setT('#lvMsg', `The workflow stopped at "Rules broken": no seat for ${change.name} keeps every rule, so the plan was not changed. The planner would add a table.`);
      $l('#lvRules').innerHTML = '<li class="x">Not every hard rule could be met, so nothing changed</li>';
    } else setT('#lvMsg', 'The run is taking longer than expected. Check the Step Functions console.');
  } catch (err) {
    setT('#lvMsg', 'Could not reach AWS: ' + (err?.message || err));
  } finally { busy = false; $l('#lvGo').disabled = false; }
});
