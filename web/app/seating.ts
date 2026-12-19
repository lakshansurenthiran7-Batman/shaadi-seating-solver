// Seating plan: seats the real guest list with the SHAADI solver (on AWS Step Functions, or in the browser),
// fits late RSVPs in with as few moves as possible, and lets the couple move families by hand.
import { Solver, scoreHall, readGroups, CAPACITY, units, type Group, type Plan, type Table } from '../../amplify/functions/shared/solver';
import { store, type Booking, type Guest } from './store';
import { h, busy, empty, fmtTime, modal, toast } from './ui';
import { head, render } from './main';

type State = { groups: Group[]; plan: Plan | null; guestNum: Record<string, number>; groupKey: Record<string, number>; nextGuest: number; nextGroup: number; tableCount: number };
const FLOW = ['ScoreHall', 'RepairOrSolve', 'RepairPlan', 'FullSolve', 'CheckRules', 'PublishPlan', 'RulesBroken'];

/** Families become seating groups of at most 10 places (a wheelchair takes two). */
export function buildGroups(guests: Guest[], st: State, late: boolean): Group[] {
  const fam = new Map<string, Guest[]>();
  for (const g of guests) { const k = (g.family?.trim().toLowerCase() || `solo:${g.id}`) + '|' + (g.side ?? ''); (fam.get(k) ?? fam.set(k, []).get(k)!).push(g); }
  const out: Group[] = [];
  for (const [k, list] of fam) {
    list.sort((a, b) => Number(!!b.wheelchair) - Number(!!a.wheelchair) || Number(!!b.elderly) - Number(!!a.elderly));
    let chunk: Guest[] = [], n = 0, part = 0;
    const flush = () => {
      if (!chunk.length) return;
      const key = `${k}#${part++}`;
      const id = st.groupKey[key] ?? (st.groupKey[key] = st.nextGroup++);
      const apart = chunk.find((g) => g.keepApart === 'A' || g.keepApart === 'B')?.keepApart as 'A' | 'B' | undefined;
      const label = chunk[0].family?.trim() || chunk[0].name;
      out.push({ id, name: label + (part > 1 || list.length > chunk.length ? ` (${part})` : ''), size: chunk.length, elder: chunk.some((g) => g.elderly), wheel: chunk.filter((g) => g.wheelchair).length, uncle: apart ?? '', late,
        guests: chunk.map((g) => ({ id: st.guestNum[g.id] ?? (st.guestNum[g.id] = st.nextGuest++), wheel: !!g.wheelchair, elder: !!g.elderly })) });
      chunk = []; n = 0;
    };
    for (const g of list) { const u = g.wheelchair ? 2 : 1; if (n + u > CAPACITY) flush(); chunk.push(g); n += u; }
    flush();
  }
  return out;
}

export async function seatingPage(bookingId: string) {
  const got = await store.getBooking(bookingId);
  if (!got) return render(empty('Booking not found'));
  const b: Booking = got.booking;
  const hall = await store.getHall(b.hallId);
  const saved = await store.getSeating(b);
  let guests = (await store.guests(b)).filter((g) => g.rsvp !== 'DECLINED');
  const tableCount = Math.min(50, Math.max(1, hall?.tableCount ?? 50));
  let st: State = saved?.state ?? { groups: [], plan: null, guestNum: {}, groupKey: {}, nextGuest: 1, nextGroup: 1, tableCount };
  st.tableCount = st.tableCount || tableCount;
  let T: Table[] = scoreHall(st.tableCount);
  let lastRun: any = saved?.result ?? null;
  let dirty = false;
  const byGuestNum = () => { const m = new Map<number, Guest>(); for (const g of guests) { const n = st.guestNum[g.id]; if (n != null) m.set(n, g); } return m; };
  const seatedIds = () => new Set(st.plan ? st.groups.filter((g) => st.plan!.at[g.id] != null).flatMap((g) => g.guests.map((u) => u.id)) : []);

  const flow = h('div', { class: 'flow', 'aria-live': 'polite' });
  const drawFlow = (steps: string[], done = false) => flow.replaceChildren(...FLOW.filter((s) => steps.includes(s) || ['ScoreHall', 'RepairOrSolve', 'CheckRules', 'PublishPlan'].includes(s)).map((s) =>
    h('span', { class: steps.includes(s) ? (s === 'RulesBroken' ? 'bad' : done || s !== steps[steps.length - 1] ? 'ok' : 'on') : '' }, s.replace(/([a-z])([A-Z])/g, '$1 $2'))));
  const map = h('div');
  const checks = h('div');
  const pending = h('div');
  const saveBtn: HTMLButtonElement = h('button', { class: 'btn', disabled: true, onclick: () => busy(saveBtn, save, 'Seating plan saved.') }, 'Save plan');

  async function save() {
    const run = lastRun ? { ...lastRun, output: lastRun.output ? { result: lastRun.output.result, valid: lastRun.output.valid, checks: lastRun.output.checks, stats: lastRun.output.stats } : null } : null;
    await store.saveSeating(b, { bookingId: b.id, tableCount: st.tableCount, state: st, result: run });
    // Write each guest's table number (only those that changed) so the guest list and admins can see it.
    const gm = byGuestNum(), seat = new Map<string, number | null>();
    for (const g of st.groups) { const t = st.plan?.at[g.id]; for (const u of g.guests) { const guest = gm.get(u.id); if (guest) seat.set(guest.id, t != null ? T[t].id : null); } }
    for (const g of guests) { const want = seat.get(g.id) ?? null; if ((g.tableNo ?? null) !== want || g.lateRsvp) { await store.updateGuest(b, g.id, { tableNo: want, lateRsvp: false }); g.tableNo = want; g.lateRsvp = false; } }
    dirty = false; draw();
  }

  async function runSolve(payload: any) {
    drawFlow([]);
    const r = await store.solve(payload, (steps) => drawFlow(steps));
    drawFlow(r.steps, true);
    lastRun = { engine: r.engine, steps: r.steps, status: r.status, output: r.output, at: new Date().toISOString() };
    if (r.status !== 'SUCCEEDED' || !r.output?.plan) throw new Error(r.error ? `No plan keeps every rule: ${r.error}` : 'No seating keeps every rule. Add tables or relax a need, then try again.');
    return r.output;
  }

  async function autoSeat() {
    const fresh: State = { groups: [], plan: null, guestNum: {}, groupKey: {}, nextGuest: 1, nextGroup: 1, tableCount: st.tableCount };
    const groups = buildGroups(guests, fresh, false);
    const need = groups.reduce((s, g) => s + units(g), 0);
    if (!groups.length) throw new Error('Add guests first.');
    if (need > st.tableCount * CAPACITY) throw new Error(`These guests need ${need} places, but ${st.tableCount} tables seat ${st.tableCount * CAPACITY}.`);
    const out = await runSolve({ groups, tableCount: st.tableCount });
    fresh.groups = groups; fresh.plan = out.plan;
    st = fresh; dirty = true; draw();
  }

  async function update() {
    if (!st.plan) return autoSeat();
    const seated = seatedIds();
    const gm = byGuestNum();
    // Guests who declined or were deleted leave their seats.
    const keep = new Set(guests.map((g) => st.guestNum[g.id]).filter((n) => n != null));
    const solver = new Solver(T, st.groups);
    let removed = 0;
    for (const g of [...st.groups]) {
      const gone = g.guests.filter((u) => !keep.has(u.id));
      if (!gone.length) continue;
      if (st.plan.at[g.id] != null) solver.rem(st.plan, g);
      g.guests = g.guests.filter((u) => keep.has(u.id)); g.size = g.guests.length; g.wheel = g.guests.filter((u) => u.wheel).length; g.elder = g.guests.some((u) => u.elder);
      removed += gone.length;
      if (g.size && st.plan.at[g.id] == null) { const t = solver.best(st.plan, g); if (t) solver.put(st.plan, t, g); }
    }
    st.groups = st.groups.filter((g) => g.size > 0);
    // New guests (late RSVPs) are fitted in one family at a time, moving as few seated guests as possible.
    const newcomers = guests.filter((g) => !seated.has(st.guestNum[g.id] ?? -1) || st.guestNum[g.id] == null).filter((g) => !st.groups.some((x) => x.guests.some((u) => u.id === st.guestNum[g.id])));
    const late = buildGroups(newcomers, st, true);
    let moved = 0;
    for (const g of late) {
      const out = await runSolve({ groups: st.groups, plan: st.plan, change: g, tableCount: st.tableCount });
      st.plan = out.plan;
      st.groups = readGroups(out.groups ?? [...st.groups, g]).map((x) => ({ ...x, late: x.late || x.id === g.id }));
      if (!st.groups.some((x) => x.id === g.id)) st.groups.push(g);
      moved += out.result?.movedGuests ?? (out.result?.moved ?? []).reduce((n: number, id: number) => n + (st.groups.find((x) => x.id === id)?.size ?? 0), 0);
      toast(`${g.name}: ${out.result?.mode === 'fit' ? `seated at table ${out.result.table}` : out.result?.mode === 'repair' ? `seated at table ${out.result.table}, moving ${(out.result.movedNames ?? []).join(', ')}` : 'seated after re-planning the hall'}.`);
    }
    if (!late.length && !removed) toast('Everyone on the list already has a seat.');
    else toast(`${late.reduce((n, g) => n + g.size, 0)} new guests seated, ${removed} removed, ${moved} moved.`);
    dirty = true; void gm; draw();
  }

  function moveDialog(t: Table) {
    if (!st.plan) return;
    const solver = new Solver(T, st.groups);
    const here = st.plan.groups[t.i].map((id) => st.groups.find((g) => g.id === id)!).filter(Boolean);
    const gm = byGuestNum();
    const body = h('div', null,
      h('p', { class: 'small mute' }, `${st.plan.used[t.i]} of ${CAPACITY} places used. ${t.warm ? 'Warm table, away from the draught.' : 'Cooler table.'} ${t.acc ? 'On the step-free aisle.' : ''}`),
      here.length ? here.map((g) => {
        const sel = h('select', { 'aria-label': `Move ${g.name} to`, style: { maxWidth: '220px' } }, h('option', { value: '' }, 'Move to table…'),
          T.filter((x) => x.i !== t.i).map((x) => {
            const fits = st.plan!.used[x.i] + units(g) <= CAPACITY, rules = solver.ok(st.plan!, x, g, false, -1);
            return h('option', { value: String(x.i), disabled: !fits }, `Table ${x.id} (${CAPACITY - st.plan!.used[x.i]} free)${!fits ? ' – full' : !rules ? ' – breaks a rule' : ''}`);
          }));
        sel.addEventListener('change', () => {
          const to = T[Number((sel as HTMLSelectElement).value)];
          if (!to) return;
          if (st.plan!.used[to.i] + units(g) > CAPACITY) return toast('That table is full.', 'err');
          const okRules = solver.ok(st.plan!, to, g, true, -1);
          const doMove = () => { solver.rem(st.plan!, g); solver.put(st.plan!, to, g); dirty = true; close(); draw(); toast(`${g.name} moved to table ${to.id}.`); };
          if (okRules) doMove();
          else { const c2 = modal('This move breaks a seating rule', h('p', null, `${g.elder ? 'An elderly guest would leave the warm tables. ' : ''}${g.wheel ? 'A wheelchair user would leave the step-free aisle. ' : ''}${g.uncle ? 'The keep-apart families would sit too close. ' : ''}Move anyway?`), [h('button', { class: 'btn red', onclick: () => { c2(); doMove(); } }, 'Move anyway')]); }
        });
        return h('div', { style: { padding: '10px 0', borderTop: '1px solid var(--line)' } },
          h('div', { class: 'row between' }, h('b', null, g.name), sel),
          h('p', { class: 'small', style: { margin: '4px 0 0' } }, g.guests.map((u) => (gm.get(u.id)?.name ?? 'Guest') + (u.wheel ? ' (wheelchair)' : u.elder ? ' (elderly)' : '')).join(', ')),
          [g.elder && 'needs warm', g.wheel && 'needs aisle', g.uncle && `keep apart ${g.uncle}`, g.late && 'late RSVP'].filter(Boolean).length ? h('p', { class: 'small mute', style: { margin: 0 } }, [g.elder && 'needs a warm seat', g.wheel && 'needs the aisle', g.uncle && `keep-apart group ${g.uncle}`, g.late && 'late RSVP'].filter(Boolean).join(' · ')) : null);
      }) : h('p', { class: 'mute' }, 'Nobody is seated here.'));
    const close = modal(`Table ${t.id}`, body, []);
  }

  function drawMap() {
    const W = 1000, H = 660;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'hallmap'); svg.setAttribute('role', 'group'); svg.setAttribute('aria-label', 'Seating plan of the hall. Choose a table to see who sits there.');
    const S = (tag: string, a: Record<string, any>, text?: string) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); if (text != null) e.textContent = text; return e; };
    svg.append(S('rect', { x: 290, y: 18, width: 420, height: 52, rx: 10, fill: '#5a2a1c' }), S('text', { x: 500, y: 50, 'text-anchor': 'middle', fill: '#f3d9a4', 'font-size': 18, 'font-family': 'Manrope,sans-serif', 'font-weight': 700 }, 'Stage · heaters'),
      S('rect', { x: 430, y: 612, width: 140, height: 40, rx: 8, fill: '#21384d' }), S('text', { x: 500, y: 637, 'text-anchor': 'middle', fill: '#bfe0ff', 'font-size': 14, 'font-family': 'Manrope,sans-serif', 'font-weight': 700 }, 'Main doors · draught'),
      S('rect', { x: 452, y: 90, width: 96, height: 510, fill: 'rgba(92,200,255,.10)' }), S('text', { x: 500, y: 600, 'text-anchor': 'middle', fill: '#7fcaff', 'font-size': 12, 'font-family': 'Manrope,sans-serif' }, 'step-free aisle'));
    for (const t of T) {
      const used = st.plan?.used[t.i] ?? 0;
      const g = S('g', { class: 't', tabindex: 0, role: 'button', 'aria-label': `Table ${t.id}: ${used} of ${CAPACITY} places${t.warm ? ', warm' : ''}${t.acc ? ', aisle' : ''}` });
      const fill = t.warm ? '#7a3b16' : '#26303d';
      g.append(S('circle', { class: 'b', cx: t.x, cy: t.y + 20, r: 34, fill, stroke: t.acc ? '#5cc8ff' : t.warm ? '#ffb15c' : '#6c7c90', 'stroke-width': t.acc ? 3 : 1.5 }));
      if (used) g.append(S('circle', { cx: t.x, cy: t.y + 20, r: 34, fill: 'none', stroke: '#e7c57f', 'stroke-width': 5, 'stroke-dasharray': `${(used / CAPACITY) * 213.6} 999`, transform: `rotate(-90 ${t.x} ${t.y + 20})` }));
      g.append(S('text', { x: t.x, y: t.y + 17, 'text-anchor': 'middle', fill: '#fff', 'font-size': 16, 'font-weight': 700, 'font-family': 'Manrope,sans-serif' }, String(t.id)),
        S('text', { x: t.x, y: t.y + 35, 'text-anchor': 'middle', fill: '#e9dccb', 'font-size': 12, 'font-family': 'Manrope,sans-serif' }, `${used}/${CAPACITY}`));
      g.addEventListener('click', () => moveDialog(t));
      g.addEventListener('keydown', (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); moveDialog(t); } });
      svg.append(g);
    }
    map.replaceChildren(svg, h('p', { class: 'small', style: { marginTop: '10px' } },
      h('span', { class: 'key' }, h('i', { style: { background: '#7a3b16' } }), 'Warm table'), h('span', { class: 'key' }, h('i', { style: { background: '#26303d' } }), 'Cooler table'),
      h('span', { class: 'key' }, h('i', { style: { background: '#26303d', boxShadow: 'inset 0 0 0 2px #5cc8ff' } }), 'Aisle table'), h('span', { class: 'key' }, h('i', { style: { background: '#e7c57f' } }), 'Places taken'),
      ' Choose a table to see who sits there or to move a family.'));
  }

  function draw() {
    const solver = new Solver(T, st.groups);
    const seated = seatedIds();
    const waiting = guests.filter((g) => st.guestNum[g.id] == null || !seated.has(st.guestNum[g.id]));
    pending.replaceChildren(...(st.plan && waiting.length ? [h('p', { class: 'notice' }, `${waiting.length} guest${waiting.length > 1 ? 's are' : ' is'} not seated yet (late RSVPs or new names): ${waiting.slice(0, 6).map((g) => g.name).join(', ')}${waiting.length > 6 ? '…' : ''}. Choose “Fit in changes”.`)] : []));
    if (!st.plan) { map.replaceChildren(empty('No seating plan yet', guests.length ? `Seat ${guests.length} guests across ${st.tableCount} tables.` : 'Add guests first, then come back.')); checks.replaceChildren(); }
    else {
      drawMap();
      const c = solver.check(st.plan);
      const L: Record<string, string> = { familiesTogether: 'Families sit together', tablesWithinCapacity: `No table over ${CAPACITY} places`, grandparentsWarm: 'Elderly guests at warm tables', wheelchairsOnAisle: 'Wheelchairs on the step-free aisle', unclesApart: 'Keep-apart groups 3+ tables apart' };
      checks.replaceChildren(...([h('h3', null, 'Rules') as Node, ...Object.entries(c.checks).map(([k, ok]) => h('p', { style: { margin: '4px 0' } }, ok ? '✓ ' : '✗ ', L[k] ?? k)),
        h('p', { class: 'small mute', style: { marginTop: '10px' } }, `${c.stats.guests} guests seated · ${c.stats.eldersWarm}/${c.stats.elders} elderly warm · ${c.stats.wheelsAisle}/${c.stats.wheelchairs} wheelchairs on the aisle${c.stats.unclesApart != null ? ` · keep-apart groups ${c.stats.unclesApart} tables apart` : ''}`),
        lastRun ? h('p', { class: 'small mute' }, `Last run: ${lastRun.engine}${lastRun.at ? ', ' + fmtTime(lastRun.at) : ''}`) : null,
        saved?.savedAt && !dirty ? h('p', { class: 'small mute' }, `Saved ${fmtTime(saved.savedAt)}`) : null] as (Node | null)[]).filter((x): x is Node => !!x));
    }
    saveBtn.disabled = !dirty || !st.plan;
    saveBtn.textContent = dirty ? 'Save plan' : 'Saved';
  }

  const autoBtn: HTMLButtonElement = h('button', { class: 'btn dark', onclick: () => {
    if (st.plan) { const c = modal('Seat everyone again from scratch?', h('p', null, 'This can move every family. To seat only new or changed guests, use “Fit in changes”.'), [h('button', { class: 'btn', onclick: () => { c(); busy(autoBtn, autoSeat, 'Everyone is seated. Save the plan to keep it.'); } }, 'Seat everyone')]); }
    else busy(autoBtn, autoSeat, 'Everyone is seated. Save the plan to keep it.');
  } }, 'Seat everyone');
  const updBtn: HTMLButtonElement = h('button', { class: 'btn ghost', onclick: () => busy(updBtn, update) }, 'Fit in changes');
  const reloadBtn: HTMLButtonElement = h('button', { class: 'btn ghost sm', onclick: () => busy(reloadBtn, async () => { guests = (await store.guests(b)).filter((g) => g.rsvp !== 'DECLINED'); draw(); }, 'Guest list reloaded.') }, 'Reload guest list');

  render(head(`${b.hallName} · ${new Date(b.date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · ${st.tableCount} tables`, `Seating for ${b.brideName} & ${b.groomName}`,
      'Families sit together, elderly guests get the warm tables away from the doors, wheelchair users sit on the step-free aisle, and keep-apart groups stay 3+ tables apart.',
      h('a', { class: 'btn ghost', href: '#guests-' + b.id }, 'Guest list'), h('a', { class: 'btn ghost', href: '#booking-' + b.id }, 'Booking')),
    h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('div', { class: 'row' }, autoBtn, updBtn, saveBtn), reloadBtn),
      h('p', { class: 'small mute', style: { margin: '10px 0 6px' } }, store.kind === 'aws' ? 'Runs on AWS Step Functions: score the hall, repair or re-solve, check every rule, publish.' : 'Runs the same steps as the AWS workflow: score the hall, repair or re-solve, check every rule, publish.'),
      flow, h('div', { style: { marginTop: '10px' } }, pending)),
    h('div', { class: 'card', style: { marginTop: '18px' } }, map), h('div', { class: 'card', style: { marginTop: '18px' } }, checks));
  drawFlow(lastRun?.steps ?? [], true);
  draw();
}
