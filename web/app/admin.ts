// Admin panel: dashboard, booking requests, halls, payments, users and the audit log.
import Chart from 'chart.js/auto';
import { store, type Booking, type Hall } from './store';
import { h, $, busy, chip, empty, errText, field, fmtDate, fmtTime, formData, inr, loading, modal, slotName, toast, todayIST, STATUS_LABEL } from './ui';
import { head, render, onLeave, hallPhoto } from './main';

const GOLD = '#c99a45', NIGHT = '#241b14';
const STATUS_COLOR: Record<string, string> = { PENDING: '#e0b33a', APPROVED: '#4a86d8', CONFIRMED: '#3f9a5b', REJECTED: '#c0583f', CANCELLED: '#9a7a70', COMPLETED: '#7d6bc4' };
const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
async function copyCsv(name: string, rows: (string | number)[][]) {
  const text = rows.map((r) => r.map(csvCell).join(',')).join('\n');
  try {
    const dl = await (window as any).claude?.use?.('downloads');
    if (dl?.save) { await dl.save({ filename: name, data: new Blob([text], { type: 'text/csv' }) }); return toast('CSV saved.'); }
  } catch { /* fall back below */ }
  try { await navigator.clipboard.writeText(text); toast('CSV copied. Paste it into Excel or Google Sheets.'); }
  catch { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: name }); document.body.append(a); a.click(); a.remove(); }
}

// ---------- Dashboard ----------

// Two starter halls, so a fresh install is never empty. They are added once, the first time the
// super admin opens the admin site with no halls at all; prices are samples the owner can change.
const STARTER_HALLS: Partial<Hall>[] = [
  { name: 'SHAADI Grand Hall', capacity: 500, tableCount: 50, seatsPerTable: 10, priceFullDay: 250000, priceHalfDay: 150000, advancePercent: 20,
    description: 'The palace-style winter banquet hall from the 3D tour: 50 round tables of 10, warm tables by the brass heaters for grandparents, and a glowing step-free aisle for wheelchairs. Sample prices: the owner can change them.',
    facilities: ['Step-free wheelchair aisle', 'Warm tables by heaters', '50 round tables', 'Winter-ready'] },
  { name: 'SHAADI Garden Pavilion', capacity: 200, tableCount: 20, seatsPerTable: 10, priceFullDay: 120000, priceHalfDay: 70000, advancePercent: 20,
    description: 'A smaller garden pavilion for intimate weddings and receptions, with a heated tent for winter evenings. Sample prices: the owner can change them.',
    facilities: ['Step-free entry', 'Garden lawn', 'Heated tent', 'Parking'] },
];
let starterTried = false;
async function ensureStarterHalls() {
  const me = store.me;
  if (!me?.isSuper || starterTried) return;
  starterTried = true;
  try {
    if ((await store.listHalls()).length) return;
    for (const x of STARTER_HALLS) await store.saveHall({ ...x, enabled: true, photos: [], blockedDates: [] });
    toast('Added 2 starter halls. Change their prices and photos under Halls.');
  } catch (e: any) { toast('Could not add the starter halls: ' + (e?.message ?? e), 'err'); }
}
let openNewHall = false;
export const addNewHall = () => { openNewHall = true; if (location.hash === '#admin-halls') adminHalls(); else location.hash = 'admin-halls'; };

export async function adminDashboard() {
  await ensureStarterHalls();
  const s = await store.stats();
  const t = s.totals;
  const charts: Chart[] = [];
  const box = () => h('div', { class: 'chartbox' }, h('canvas'));
  const cMonthly = box(), cRevenue = box(), cStatus = box();
  const occ = h('div', { class: 'bars' }, s.occupancy.length ? s.occupancy.map((o: any) => h('div', { class: 'r' }, h('span', null, o.name), h('div', null, h('i', { style: { width: Math.max(2, Math.min(100, o.percent)) + '%' } })), h('em', null, o.percent + '%'))) : h('p', { class: 'mute' }, 'No halls yet.'));
  const stat = (n: string | number, label: string, href?: string) => h(href ? 'a' : 'div', { class: 'card stat', ...(href ? { href } : {}) }, h('b', null, n), h('span', null, label));
  render(head(s.scope === 'ALL' ? 'All halls' : 'Your halls', 'Dashboard', `Live figures from ${store.kind === 'aws' ? 'DynamoDB' : 'the SHAADI database'}. Updated ${fmtTime(new Date().toISOString())}.`,
      h('div', { class: 'row' }, store.me?.isSuper ? h('button', { class: 'btn', onclick: addNewHall }, 'Add a new hall') : h('span'), h('button', { class: 'btn ghost', onclick: () => adminDashboard() }, 'Refresh'))),
    h('div', { class: 'grid g4' },
      stat(t.halls, 'marriage halls', '#admin-halls'), stat(t.bookings, 'bookings in total', '#admin-bookings'),
      stat(t.pending, 'requests waiting', '#admin-bookings'), stat(t.confirmed, 'confirmed bookings', '#admin-bookings'),
      stat(t.upcoming, 'upcoming weddings'), stat(t.customers, 'registered customers'),
      stat(inr(t.revenue), 'revenue received', '#admin-payments'), stat(inr(t.pendingPayments), 'still to be paid', '#admin-payments')),
    h('div', { class: 'grid g2', style: { marginTop: '18px' } },
      h('div', { class: 'card' }, h('h3', null, 'Weddings by month'), h('p', { class: 'small mute' }, 'Bookings by wedding date, not counting rejected or cancelled ones.'), cMonthly),
      h('div', { class: 'card' }, h('h3', null, 'Money received by month'), h('p', { class: 'small mute' }, 'Payments recorded, less refunds.'), cRevenue),
      h('div', { class: 'card' }, h('h3', null, 'Bookings by status'), cStatus),
      h('div', { class: 'card' }, h('h3', null, 'Hall occupancy'), h('p', { class: 'small mute' }, 'Share of the next 90 days already approved or confirmed (a morning or evening is half a day).'), occ)),
    h('div', { class: 'card', style: { marginTop: '18px' } }, h('h3', null, 'Upcoming weddings'),
      s.upcoming.length ? h('div', { class: 'scroll' }, h('table', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'Couple'), h('th', null, 'Hall'), h('th', null, 'Slot'), h('th', null, 'Status')),
        s.upcoming.map((u: any) => h('tr', { class: 'click', onclick: () => location.hash = 'booking-' + u.id }, h('td', null, fmtDate(u.date)), h('td', null, u.couple), h('td', null, u.hallName), h('td', null, slotName(u.slot)), h('td', null, chip(u.status)))))) : h('p', { class: 'mute' }, 'No approved weddings coming up yet.')));
  const labels = s.monthly.map((m: any) => new Date(m.month + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }));
  const base = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 } } } } as any;
  charts.push(new Chart(cMonthly.querySelector('canvas')!, { type: 'bar', data: { labels, datasets: [{ data: s.monthly.map((m: any) => m.bookings), backgroundColor: GOLD, borderRadius: 6 }] }, options: base }));
  charts.push(new Chart(cRevenue.querySelector('canvas')!, { type: 'line', data: { labels, datasets: [{ data: s.monthly.map((m: any) => m.revenue), borderColor: NIGHT, backgroundColor: 'rgba(201,154,69,.2)', fill: true, tension: .3, pointRadius: 3 }] }, options: { ...base, scales: { ...base.scales, y: { beginAtZero: true, ticks: { callback: (v: any) => '₹' + Number(v).toLocaleString('en-IN') } } } } }));
  const st = Object.entries(s.statusCounts as Record<string, number>);
  if (st.length) charts.push(new Chart(cStatus.querySelector('canvas')!, { type: 'doughnut', data: { labels: st.map(([k]) => STATUS_LABEL[k] ?? k), datasets: [{ data: st.map(([, v]) => v), backgroundColor: st.map(([k]) => STATUS_COLOR[k] ?? '#999'), borderWidth: 0 }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right' } } } }));
  else cStatus.replaceChildren(h('p', { class: 'mute' }, 'No bookings yet.'));
  onLeave(() => charts.forEach((c) => c.destroy()));
}

// ---------- Booking actions (shown on a booking's page to its admins) ----------

export function adminActions(b: Booking, redraw: () => Promise<void> | void) {
  const box = h('div', { style: { marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--line)' } }, h('h3', null, 'Admin'));
  const act = (status: string, label: string, cls = 'btn', ask?: string) => h('button', { class: cls + ' sm', onclick: (e: Event) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const note = h('textarea', { id: 'adm-note', placeholder: 'Note for the customer (optional)' });
    const close = modal(`${label}?`, h('div', null, ask ? h('p', null, ask) : null, note),
      [h('button', { class: cls, onclick: (ev: Event) => busy(ev.currentTarget as HTMLButtonElement, async () => { await store.setStatus(b.id, status, (note as HTMLTextAreaElement).value || undefined); close(); await redraw(); }, `Booking ${STATUS_LABEL[status]?.toLowerCase() ?? status}.`) }, label)]);
    void btn;
  } }, label);
  const st = (b as any).ledgerStatus ?? b.status;
  const btns: Node[] = [];
  if (st === 'PENDING') btns.push(act('APPROVED', 'Approve', 'btn', `This takes ${b.hallName} on ${fmtDate(b.date)} (${slotName(b.slot).toLowerCase()}) for this wedding. Other requests for the same slot can no longer be approved.`), act('REJECTED', 'Reject', 'btn red'));
  if (st === 'APPROVED') btns.push(act('CONFIRMED', 'Mark confirmed', 'btn dark', 'Usually this happens by itself when the advance is recorded.'));
  if (st === 'CONFIRMED' && b.date <= todayIST()) btns.push(act('COMPLETED', 'Mark completed', 'btn dark'));
  if (['PENDING', 'APPROVED', 'CONFIRMED'].includes(st)) btns.push(act('CANCELLED', (b as any).cancelPending ? 'Confirm cancellation' : 'Cancel booking', 'btn red', 'This frees the date for other weddings.'));
  box.append(h('div', { class: 'row' }, btns.length ? btns : h('p', { class: 'mute small' }, 'No status changes are possible now.')));

  if (['APPROVED', 'CONFIRMED', 'COMPLETED', 'CANCELLED'].includes(st)) {
    const due = Math.max(0, b.total - b.paid);
    const f = h('form', { style: { marginTop: '14px' } }, h('p', { class: 'small', style: { fontWeight: 700 } }, 'Record a payment'),
      h('div', { class: 'grid g2' },
        field('Type', h('select', { id: 'pay-kind', name: 'kind' }, h('option', { value: b.paid < b.advanceDue ? 'ADVANCE' : 'BALANCE' }, b.paid < b.advanceDue ? 'Advance' : 'Balance'), h('option', { value: b.paid < b.advanceDue ? 'BALANCE' : 'ADVANCE' }, b.paid < b.advanceDue ? 'Balance' : 'Advance'), h('option', { value: 'REFUND' }, 'Refund'))),
        field('Amount (₹)', h('input', { id: 'pay-amt', name: 'amount', type: 'number', min: 1, step: 1, value: st === 'CANCELLED' ? '' : String(Math.round(b.paid < b.advanceDue ? b.advanceDue - b.paid : due) || '') })),
        field('Method', h('select', { id: 'pay-method', name: 'method' }, ['UPI', 'Bank transfer', 'Cash', 'Cheque', 'Card at the hall'].map((m) => h('option', null, m)))),
        field('Reference', h('input', { id: 'pay-ref', name: 'reference', placeholder: 'UPI ref / cheque no.' }))),
      h('button', { class: 'btn dark sm', type: 'submit' }, 'Record payment'));
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = formData(f);
      busy(f.querySelector('button'), async () => {
        if (!v.amount || v.amount <= 0) throw new Error('Enter the amount received.');
        await store.recordPayment({ bookingId: b.id, kind: v.kind, amount: Number(v.amount), method: v.method, reference: v.reference });
        await redraw();
      }, v.kind === 'REFUND' ? 'Refund recorded.' : 'Payment recorded and receipt issued.');
    });
    box.append(f);
  }
  return box;
}

// ---------- Booking requests ----------

export async function adminBookings() {
  const halls = await store.listHalls();
  let all = await store.adminBookings();
  let status = 'PENDING', hallId = '', q = '';
  const body = h('div');
  const counts = () => Object.fromEntries(['PENDING', 'APPROVED', 'CONFIRMED', 'COMPLETED', 'REJECTED', 'CANCELLED'].map((s) => [s, all.filter((b) => b.status === s).length]));
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const drawTabs = () => {
    const c = counts();
    tabs.replaceChildren(...[['PENDING', 'Waiting'], ['APPROVED', 'Approved'], ['CONFIRMED', 'Confirmed'], ['COMPLETED', 'Completed'], ['REJECTED', 'Rejected'], ['CANCELLED', 'Cancelled'], ['', 'All']].map(([k, l]) =>
      h('button', { class: status === k ? 'on' : '', role: 'tab', 'aria-selected': String(status === k), onclick: () => { status = k; drawTabs(); draw(); } }, `${l} ${k ? `(${c[k] ?? 0})` : `(${all.length})`}`)));
  };
  const draw = () => {
    const list = all.filter((b) => (!status || b.status === status) && (!hallId || b.hallId === hallId) &&
      (!q || [b.brideName, b.groomName, b.customerName, b.customerEmail, b.phone].join(' ').toLowerCase().includes(q))).sort((a, b) => a.date.localeCompare(b.date));
    body.replaceChildren(list.length ? h('div', { class: 'scroll' }, h('table', null,
      h('tr', null, h('th', null, 'Wedding date'), h('th', null, 'Couple'), h('th', null, 'Hall · slot'), h('th', null, 'Guests'), h('th', null, 'Customer'), h('th', null, 'Paid'), h('th', null, 'Status'), h('th', null, '')),
      list.map((b) => {
        const clash = b.status === 'PENDING' && all.some((o) => o.id !== b.id && o.hallId === b.hallId && o.date === b.date && ['APPROVED', 'CONFIRMED'].includes(o.status) && (o.slot === 'FULL_DAY' || b.slot === 'FULL_DAY' || o.slot === b.slot));
        const quick: Node[] = [];
        if (b.status === 'PENDING' && !clash) quick.push(h('button', { class: 'btn sm', onclick: (e: Event) => { e.stopPropagation(); busy(e.currentTarget as HTMLButtonElement, async () => { await store.setStatus(b.id, 'APPROVED'); all = await store.adminBookings(); drawTabs(); draw(); }, 'Approved. The customer has been told.'); } }, 'Approve'));
        return h('tr', { class: 'click', onclick: () => location.hash = 'booking-' + b.id },
          h('td', null, fmtDate(b.date)), h('td', null, h('b', null, `${b.brideName} & ${b.groomName}`), h('br'), h('span', { class: 'small mute' }, b.eventType ?? '')),
          h('td', null, b.hallName, h('br'), h('span', { class: 'small mute' }, slotName(b.slot))), h('td', null, b.guestCount),
          h('td', { class: 'small' }, b.customerName, h('br'), b.phone), h('td', { class: 'small' }, `${inr(b.paid)} / ${inr(b.total)}`),
          h('td', null, chip(b.status), clash ? h('div', { class: 'small', style: { color: 'var(--red)', fontWeight: 700 } }, 'Slot already taken') : null), h('td', null, quick));
      }))) : h('div', { class: 'empty' }, h('p', null, status === 'PENDING' ? 'No requests are waiting. New booking requests appear here.' : 'Nothing here.')));
  };
  const hallSel = h('select', { id: 'ab-hall', 'aria-label': 'Hall', onchange: (e: Event) => { hallId = (e.target as HTMLSelectElement).value; draw(); } }, h('option', { value: '' }, 'All halls'), halls.map((x) => h('option', { value: x.id }, x.name)));
  const search = h('input', { id: 'ab-q', type: 'search', placeholder: 'Search couple, customer or phone', 'aria-label': 'Search bookings', oninput: (e: Event) => { q = (e.target as HTMLInputElement).value.trim().toLowerCase(); draw(); } });
  const exportBtn = h('button', { class: 'btn ghost', onclick: () => copyCsv('shaadi-bookings.csv', [['Wedding date', 'Slot', 'Hall', 'Bride', 'Groom', 'Event', 'Guests', 'Customer', 'Email', 'Phone', 'Status', 'Total', 'Paid', 'Requested'],
    ...all.map((b) => [b.date, slotName(b.slot), b.hallName, b.brideName, b.groomName, b.eventType ?? '', b.guestCount, b.customerName, b.customerEmail, b.phone, b.status, b.total, b.paid, b.createdAt ?? ''])]) }, 'Export CSV');
  render(head('Bookings', 'Booking requests', 'Approve or reject requests. Approving takes the slot, so overlapping requests for the same hall and time cannot both be approved.', exportBtn),
    h('div', { class: 'card' }, h('div', { class: 'row', style: { marginBottom: '12px' } }, h('div', { style: { flex: '1 1 220px' } }, search), h('div', { style: { flex: '0 1 220px' } }, hallSel)), tabs, body));
  drawTabs(); draw();
}

// ---------- Halls ----------

function hallForm(x: Partial<Hall> | null, onSaved: (hall: Hall) => void) {
  const me = store.me!;
  const photos = [...(x?.photos ?? [])];
  const blocked = new Set(x?.blockedDates ?? []);
  const gallery = h('div', { class: 'photos' });
  const drawPhotos = () => {
    gallery.replaceChildren(...photos.map((p, i) => {
      const fig = h('figure', null, h('button', { type: 'button', 'aria-label': 'Remove photo', onclick: () => { photos.splice(i, 1); drawPhotos(); } }, '×'));
      store.photoUrl(p).then((u) => fig.prepend(h('img', { src: u, alt: 'Hall photo' }))).catch(() => {});
      return fig;
    }));
  };
  drawPhotos();
  const upload = h('input', { id: 'hf-photo', type: 'file', accept: 'image/jpeg,image/png,image/webp', multiple: true });
  upload.addEventListener('change', async () => {
    const files = [...(upload.files ?? [])];
    for (const f of files) {
      if (f.size > 8 * 1024 * 1024) { toast(`${f.name} is over 8 MB.`, 'err'); continue; }
      try { photos.push(await store.uploadPhoto(x?.id ?? 'new', f)); drawPhotos(); }
      catch (e) { toast('Upload failed: ' + errText(e), 'err'); }
    }
    upload.value = '';
  });
  const bl = h('div', { class: 'tags' });
  const drawBlocked = () => bl.replaceChildren(...[...blocked].sort().map((d) => h('span', null, fmtDate(d), ' ', h('button', { type: 'button', class: 'btn ghost sm', style: { minHeight: '24px', padding: '0 8px' }, 'aria-label': `Open ${d} again`, onclick: () => { blocked.delete(d); drawBlocked(); } }, '×'))));
  drawBlocked();
  const bd = h('input', { id: 'hf-block', type: 'date', min: todayIST() });
  const f = h('form', null,
    h('div', { class: 'grid g2' },
      field('Hall name', h('input', { id: 'hf-name', name: 'name', required: true, value: x?.name ?? '' })),
      field('City', h('input', { id: 'hf-city', name: 'city', value: x?.city ?? '' })),
      field('Address', h('input', { id: 'hf-addr', name: 'address', value: x?.address ?? '' })),
      field('Guest capacity', h('input', { id: 'hf-cap', name: 'capacity', type: 'number', min: 1, required: true, value: x?.capacity ?? '' })),
      field('Number of tables', h('input', { id: 'hf-tables', name: 'tableCount', type: 'number', min: 1, max: 50, value: x?.tableCount ?? 50 }), 'The seating planner uses up to 50 round tables.'),
      field('Seats per table', h('input', { id: 'hf-seats', name: 'seatsPerTable', type: 'number', min: 10, max: 10, value: 10, readOnly: true }), 'The seating planner seats 10 per table; a wheelchair takes two places.'),
      field('Full-day price (₹)', h('input', { id: 'hf-full', name: 'priceFullDay', type: 'number', min: 0, required: true, value: x?.priceFullDay ?? '' })),
      field('Morning or evening price (₹)', h('input', { id: 'hf-half', name: 'priceHalfDay', type: 'number', min: 0, value: x?.priceHalfDay ?? '' })),
      field('Advance to confirm (%)', h('input', { id: 'hf-adv', name: 'advancePercent', type: 'number', min: 0, max: 100, value: x?.advancePercent ?? 25 })),
      field('Facilities', h('input', { id: 'hf-fac', name: 'facilities', value: (x?.facilities ?? []).join(', '), placeholder: 'AC, Parking for 150 cars, Dining hall, Bridal room, Ramp' }), 'Separate with commas.')),
    field('Description', h('textarea', { id: 'hf-desc', name: 'description', value: x?.description ?? '' })),
    h('div', { style: { margin: '14px 0' } }, h('label', { class: 'check' }, h('input', { id: 'hf-on', name: 'enabled', type: 'checkbox', checked: x?.enabled !== false }), 'Taking bookings (shown to customers)')),
    h('div', { class: 'field', style: { margin: '14px 0' } }, h('span', null, 'Photos'), gallery, upload),
    h('div', { class: 'field', style: { margin: '14px 0' } }, h('span', null, 'Closed dates'), h('div', { class: 'row' }, h('div', { style: { flex: '0 1 220px' } }, bd), h('button', { type: 'button', class: 'btn ghost sm', onclick: () => { const v = (bd as HTMLInputElement).value; if (v) { blocked.add(v); (bd as HTMLInputElement).value = ''; drawBlocked(); } } }, 'Close this date')), bl),
    h('p', { class: 'err', role: 'alert' }),
    h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit' }, x?.id ? 'Save hall' : 'Add hall')));
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = formData(f);
    const err = f.querySelector('.err')!;
    err.textContent = '';
    if (!v.name || !v.capacity || v.priceFullDay === null) { err.textContent = 'Name, capacity and full-day price are needed.'; return; }
    busy(f.querySelector('button[type=submit]'), async () => {
      const hall = await store.saveHall({ ...(x?.id ? { id: x.id } : {}), ...v, tableCount: Math.min(50, Number(v.tableCount) || 50), seatsPerTable: 10, facilities: String(v.facilities ?? '').split(',').map((s: string) => s.trim()).filter(Boolean), photos, blockedDates: [...blocked] });
      onSaved(hall);
    }, 'Hall saved.');
  });
  if (!me.isSuper && !x?.id) return h('p', null, 'Only the super admin can add halls.');
  return f;
}

async function adminsBox(x: Hall, redraw: () => void) {
  const box = h('div', { class: 'card', style: { marginTop: '18px' } }, h('h3', null, 'Hall admins'));
  const names = store.peopleNames ? await store.peopleNames(x.adminIds ?? []) : {};
  const list = store.kind === 'aws' ? (x.adminEmails ?? []).map((e) => ({ key: e, label: e })) : (x.adminIds ?? []).map((id) => ({ key: id, label: names[id] ?? 'Someone' }));
  box.append(list.length ? h('div', { class: 'tags', style: { marginBottom: '12px' } }, list.map((a) => h('span', null, a.label, ' ', h('button', { class: 'btn ghost sm', style: { minHeight: '24px', padding: '0 8px' }, 'aria-label': `Remove ${a.label}`, onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { await store.assignHallAdmin(x.id, a.key, true); redraw(); }, 'Admin removed.') }, '×')))) : h('p', { class: 'mute' }, 'No hall admins yet. You manage this hall yourself.'));
  if (store.kind === 'aws') {
    const inp = h('input', { id: 'ha-email', type: 'email', placeholder: 'Their SHAADI account email' });
    box.append(h('div', { class: 'row' }, h('div', { style: { flex: '1 1 240px' } }, inp), h('button', { class: 'btn dark', onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { const v = (inp as HTMLInputElement).value.trim(); if (!v) throw new Error('Enter an email.'); await store.assignHallAdmin(x.id, v, false); redraw(); }, 'Hall admin added. They get access after signing in again.') }, 'Add admin')),
      h('p', { class: 'small mute', style: { marginTop: '8px' } }, 'They need a SHAADI account first. Hall admins see and manage only this hall’s bookings, guests and payments.'));
  } else {
    const inp = h('input', { id: 'ha-search', type: 'search', placeholder: 'Search people who can open this page' });
    const res = h('div', { class: 'tags', style: { marginTop: '8px' } });
    const search = async () => { const r = await store.peopleSearch!((inp as HTMLInputElement).value); res.replaceChildren(...r.slice(0, 8).map((p) => h('button', { class: 'btn ghost sm', onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { await store.assignHallAdmin(x.id, p.id, false); redraw(); }, 'Hall admin added.') }, '+ ', p.label))); };
    inp.addEventListener('focus', search); inp.addEventListener('input', search);
    box.append(inp, res, h('p', { class: 'small mute', style: { marginTop: '8px' } }, 'Give them Editor access to this page in Share, then add them here. Their admin panel shows only this hall’s bookings.'));
  }
  return box;
}

export async function adminHalls() {
  const me = store.me!;
  await ensureStarterHalls();
  const all = (await store.listHalls()).filter((x) => me.isSuper || (x.adminIds ?? []).includes(me.id)).sort((a, b) => a.name.localeCompare(b.name));
  const holder = h('div');
  const open = async (x: Hall | null) => {
    holder.replaceChildren(loading());
    const fresh = x ? await store.getHall(x.id) : null;
    const parts: Node[] = [h('div', { class: 'card' }, h('div', { class: 'row between' }, h('h2', null, fresh ? fresh.name : 'New hall'), h('button', { class: 'btn ghost sm', onclick: () => holder.replaceChildren() }, 'Close')),
      hallForm(fresh, (hall) => { adminHalls().then(() => { const again = $('#hall-open-' + hall.id) as HTMLButtonElement | null; again?.click(); }); }))];
    if (fresh && me.isSuper) parts.push(await adminsBox(fresh, () => open(fresh)));
    if (fresh) {
      const hist = (await store.adminBookings()).filter((b) => b.hallId === fresh.id).sort((a, b) => b.date.localeCompare(a.date));
      parts.push(h('div', { class: 'card', style: { marginTop: '18px' } }, h('h3', null, 'Booking history'),
        hist.length ? h('div', { class: 'scroll' }, h('table', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'Couple'), h('th', null, 'Slot'), h('th', null, 'Status'), h('th', null, 'Paid')),
          hist.map((b) => h('tr', { class: 'click', onclick: () => location.hash = 'booking-' + b.id }, h('td', null, fmtDate(b.date)), h('td', null, `${b.brideName} & ${b.groomName}`), h('td', null, slotName(b.slot)), h('td', null, chip(b.status)), h('td', null, `${inr(b.paid)} / ${inr(b.total)}`))))) : h('p', { class: 'mute' }, 'No bookings yet.')));
    }
    holder.replaceChildren(...parts);
    holder.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  render(head(me.isSuper ? 'All halls' : 'Your halls', 'Marriage halls', 'Edit details, prices, photos, closed dates and who manages each hall.', me.isSuper ? h('button', { class: 'btn', onclick: () => open(null) }, 'Add a new hall') : h('span')),
    all.length ? h('div', { class: 'grid g3' }, all.map((x) => h('div', { class: 'card hallcard' }, hallPhoto(x), h('div', { class: 'in' },
      h('div', { class: 'row between' }, h('h3', null, x.name), x.enabled === false ? h('span', { class: 'chip s-cancelled' }, 'Hidden') : h('span', { class: 'chip s-confirmed' }, 'Open')),
      h('p', { class: 'small mute' }, `${x.city ?? ''} · ${x.capacity} guests · ${inr(x.priceFullDay)} a day`),
      h('div', { class: 'row' }, h('button', { id: 'hall-open-' + x.id, class: 'btn dark sm', onclick: () => open(x) }, 'Manage'), h('a', { class: 'btn ghost sm', href: '#hall-' + x.id }, 'View page')))))) :
      h('div', { class: 'card' }, empty('No halls yet', me.isSuper ? 'Add your first marriage hall.' : 'The super admin has not given you a hall yet.')),
    h('div', { style: { marginTop: '18px' } }, holder));
  if (openNewHall && me.isSuper) { openNewHall = false; open(null); }
}

// ---------- Payments ----------

export async function adminPayments() {
  const ps = (await store.payments()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const bs = await store.adminBookings();
  const outstanding = bs.filter((b) => ['APPROVED', 'CONFIRMED'].includes(b.status) && b.total - b.paid > 0).sort((a, b) => a.date.localeCompare(b.date));
  const received = ps.filter((p) => p.status === 'CAPTURED').reduce((s, p) => s + p.amount, 0), refunded = ps.filter((p) => p.status === 'REFUNDED').reduce((s, p) => s + p.amount, 0);
  render(head('Payments', 'Payments and balances', 'Every payment and refund recorded, and what is still to be paid.',
      h('button', { class: 'btn ghost', onclick: () => copyCsv('shaadi-payments.csv', [['Date', 'Couple', 'Hall', 'Wedding date', 'Type', 'Amount', 'Status', 'Method', 'Reference', 'Recorded by'], ...ps.map((p) => [p.createdAt.slice(0, 10), p.booking ? `${p.booking.brideName} & ${p.booking.groomName}` : '', p.booking?.hallName ?? '', p.booking?.date ?? '', p.kind, p.amount, p.status, p.method ?? '', p.reference ?? '', p.recordedBy ?? ''])]) }, 'Export CSV')),
    h('div', { class: 'grid g3' }, h('div', { class: 'card stat' }, h('b', null, inr(received)), h('span', null, 'received')), h('div', { class: 'card stat' }, h('b', null, inr(refunded)), h('span', null, 'refunded')), h('div', { class: 'card stat' }, h('b', null, inr(outstanding.reduce((s, b) => s + b.total - b.paid, 0))), h('span', null, 'still to be paid'))),
    h('div', { class: 'card', style: { marginTop: '18px' } }, h('h3', null, 'Balances due'),
      outstanding.length ? h('div', { class: 'scroll' }, h('table', null, h('tr', null, h('th', null, 'Wedding'), h('th', null, 'Couple'), h('th', null, 'Hall'), h('th', null, 'Advance'), h('th', null, 'Paid'), h('th', null, 'Balance')),
        outstanding.map((b) => h('tr', { class: 'click', onclick: () => location.hash = 'booking-' + b.id }, h('td', null, fmtDate(b.date)), h('td', null, `${b.brideName} & ${b.groomName}`), h('td', null, b.hallName), h('td', null, b.paid >= b.advanceDue ? 'Paid' : inr(b.advanceDue - b.paid) + ' due'), h('td', null, inr(b.paid)), h('td', null, h('b', null, inr(b.total - b.paid))))))) : h('p', { class: 'mute' }, 'Nothing outstanding.')),
    h('div', { class: 'card', style: { marginTop: '18px' } }, h('h3', null, 'Payment history'),
      ps.length ? h('div', { class: 'scroll' }, h('table', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'Couple'), h('th', null, 'Type'), h('th', null, 'Amount'), h('th', null, 'Status'), h('th', null, 'Method · reference')),
        ps.map((p) => h('tr', { class: 'click', onclick: () => location.hash = 'booking-' + p.bookingId }, h('td', null, fmtDate(p.createdAt)), h('td', null, p.booking ? `${p.booking.brideName} & ${p.booking.groomName}` : '–'), h('td', null, p.kind.toLowerCase()), h('td', null, inr(p.amount)), h('td', null, p.status.toLowerCase()), h('td', { class: 'small' }, [p.method, p.reference].filter(Boolean).join(' · ')))))) : h('p', { class: 'mute' }, 'No payments recorded yet.')));
}

// ---------- Users and audit ----------

export async function adminUsers() {
  const users = await store.users();
  const label: Record<string, string> = { SUPER_ADMIN: 'Super admin', HALL_ADMIN: 'Hall admin', CUSTOMER: 'Customer' };
  const rows = users.map((u) => {
    const actions: Node[] = [];
    if (store.setRole && u.email && u.email !== store.me?.email) {
      const isSuper = u.roles.includes('SUPER_ADMIN');
      actions.push(h('button', { class: 'btn ghost sm', onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { await store.setRole!(u.email, isSuper ? 'CUSTOMER' : 'SUPER_ADMIN'); await adminUsers(); }, 'Role changed. It applies when they next sign in.') }, isSuper ? 'Remove super admin' : 'Make super admin'));
    }
    return h('tr', null, h('td', null, u.name || '–'), h('td', null, u.email), h('td', null, u.roles.map((r) => label[r] ?? r).join(', ') || 'Customer'), h('td', { class: 'small' }, u.created ? fmtDate(u.created) : ''), h('td', null, actions));
  });
  render(head('People', 'Users and roles', store.kind === 'aws' ? 'Everyone with a SHAADI account. Make hall admins from the hall’s page.' : 'People who have booked through this page. The owner is the super admin; Editors added to a hall are its admins.'),
    h('div', { class: 'card' }, users.length ? h('div', { class: 'scroll' }, h('table', null, h('tr', null, h('th', null, 'Name'), h('th', null, store.kind === 'aws' ? 'Email' : 'Person'), h('th', null, 'Role'), h('th', null, 'Joined'), h('th', null, '')), rows)) : empty('No users yet')));
}

export async function adminAudit() {
  const rows = (await store.audit()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 300);
  render(head('Audit log', 'Admin activity', 'Approvals, payments, hall changes and role changes, newest first.'),
    h('div', { class: 'card' }, rows.length ? h('div', { class: 'scroll' }, h('table', null, h('tr', null, h('th', null, 'When'), h('th', null, 'Who'), h('th', null, 'What'), h('th', null, 'Details')),
      rows.map((r) => h('tr', null, h('td', { class: 'small' }, fmtTime(r.createdAt)), h('td', { class: 'small' }, r.actorEmail ?? ''), h('td', null, r.action.replace(/_/g, ' ').toLowerCase()), h('td', { class: 'small mute' }, r.details ? Object.entries(r.details).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · ') : ''))))) : empty('Nothing logged yet')));
}

void errText;
