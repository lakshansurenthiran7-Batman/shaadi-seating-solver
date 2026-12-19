// Live AWS demo: calls the Amplify (AppSync) API, which starts the Step Functions re-seat workflow.
const $l = s => document.querySelector(s);
const setT = (s, v) => { const e = $l(s); if (e) e.textContent = v; };
const outputs = await fetch('./amplify_outputs.json').then(r => r.ok ? r.json() : null).catch(() => null);
const API = outputs?.data?.url, KEY = outputs?.data?.api_key;
const M = window.SSM;
const toGroup = g => ({ id: g.id, name: g.name, size: g.size, elder: !!g.elder, wheel: g.wheel | 0, uncle: g.uncle || '', late: !!g.late, guests: g.guests.map(u => ({ id: u.id, wheel: !!u.wheel, elder: !!u.elder })) });
const base = () => ({ groups: M.BASEG.map(toGroup), plan: JSON.parse(JSON.stringify(M.BASE)) });
let state = base(), busy = false;
const names = ['Bhatia family', 'Rangarajan family', 'Chopra family', 'Lobo family', 'Parekh family', 'Easwaran family'];
let ni = 0;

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

if (!API || !KEY) {
  setT('#lvMsg', 'The live AWS demo switches on once this site is deployed on AWS Amplify.');
  $l('#lvGo').disabled = true;
} else {
  setT('#lvMsg', 'Connected to AWS.');
}

$l('#lvReset').addEventListener('click', () => { state = base(); lightSteps([], ''); ['#oTable', '#oMoved', '#oTime'].forEach(s => setT(s, '–')); setT('#oSeated', '400'); $l('#lvRules').innerHTML = ''; setT('#lvMsg', 'Back to the 400-guest plan.'); });

$l('#lvForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (busy || !API) return;
  busy = true; $l('#lvGo').disabled = true; lightSteps([], '');
  const size = +$l('#lvSize').value, elder = $l('#lvElder').checked, wheel = $l('#lvWheel').checked;
  const id = Math.max(...state.groups.map(g => g.id)) + 1, pid = Math.max(...state.groups.flatMap(g => g.guests.map(u => u.id))) + 1;
  const change = { id, name: ($l('#lvName').value.trim() || 'Late family').slice(0, 40), size, elder, wheel: wheel ? 1 : 0, uncle: '', late: true,
    guests: Array.from({ length: size }, (_, k) => ({ id: pid + k, elder: elder && k === 0, wheel: wheel && k === (size > 1 ? 1 : 0) })) };
  setT('#lvMsg', 'Starting the workflow on AWS…');
  const t0 = performance.now();
  try {
    const d = await gql('mutation R($p: AWSJSON!){ reseat(payload: $p) }', { p: JSON.stringify({ groups: state.groups, plan: state.plan, change }) });
    const run = parse(d.reseat);
    const arn = run.executionArn;
    $l('#lvLog').innerHTML = '';
    const p = document.createElement('p'); p.textContent = 'Step Functions run: '; const c = document.createElement('code'); c.textContent = arn.split(':').pop(); p.append(c); $l('#lvLog').append(p);
    let st;
    for (let i = 0; i < 120; i++) {
      await new Promise(r => setTimeout(r, 700));
      st = parse((await gql('query S($a: String!){ reseatStatus(executionArn: $a) }', { a: arn })).reseatStatus);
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
