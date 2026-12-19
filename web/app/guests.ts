// Guest list: add, import from CSV or Excel, edit, search, RSVP and attendance, sides, needs.
import { store, type Booking, type Guest } from './store';
import { h, busy, empty, field, formData, modal, toast } from './ui';
import { head, render } from './main';

const SIDE: Record<string, string> = { BRIDE: "Bride's side", GROOM: "Groom's side", BOTH: 'Both' };
const RSVP: Record<string, string> = { PENDING: 'Not replied', CONFIRMED: 'Coming', DECLINED: 'Not coming' };
const yes = (v: unknown) => /^(y|yes|true|1|✓|x)$/i.test(String(v ?? '').trim());
const pick = (row: Record<string, any>, ...names: string[]) => {
  for (const k of Object.keys(row)) { const n = k.toLowerCase().replace(/[^a-z]/g, ''); if (names.some((x) => n === x || n.startsWith(x))) return row[k]; }
  return undefined;
};

/** Turns a spreadsheet row into a guest. Column names are matched loosely (Name, Side, Family, Phone, RSVP, Dietary, Elderly, Wheelchair, Keep apart). */
export function rowToGuest(row: Record<string, any>): Omit<Guest, 'id' | 'bookingId'> | null {
  const name = String(pick(row, 'name', 'guest', 'fullname') ?? '').trim();
  if (!name) return null;
  const sideRaw = String(pick(row, 'side') ?? '').toLowerCase();
  const rsvpRaw = String(pick(row, 'rsvp', 'response', 'coming', 'status') ?? '').toLowerCase();
  const apart = String(pick(row, 'keepapart', 'apart', 'separate') ?? '').trim().toUpperCase();
  return {
    name: name.slice(0, 80),
    side: sideRaw.startsWith('b') && sideRaw.includes('ri') ? 'BRIDE' : sideRaw.startsWith('g') ? 'GROOM' : sideRaw.startsWith('both') ? 'BOTH' : sideRaw.includes('bride') ? 'BRIDE' : 'BOTH',
    family: String(pick(row, 'family', 'group', 'household', 'party') ?? '').trim().slice(0, 60) || undefined,
    phone: String(pick(row, 'phone', 'mobile', 'contact') ?? '').trim().slice(0, 20) || undefined,
    email: String(pick(row, 'email', 'mail') ?? '').trim().slice(0, 120) || undefined,
    rsvp: /^(y|yes|coming|confirm|accept|attending)/.test(rsvpRaw) ? 'CONFIRMED' : /^(n|no|not|declin|regret)/.test(rsvpRaw) ? 'DECLINED' : 'PENDING',
    dietary: String(pick(row, 'dietary', 'diet', 'food', 'meal') ?? '').trim().slice(0, 80) || undefined,
    elderly: yes(pick(row, 'elderly', 'elder', 'senior', 'grandparent')),
    wheelchair: yes(pick(row, 'wheelchair', 'wheel', 'accessible', 'accessibility')),
    keepApart: apart === 'A' || apart === 'B' ? apart : undefined,
    attended: false,
  };
}

async function readSheet(file: File): Promise<Record<string, any>[]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sh = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sh, { defval: '' }) as Record<string, any>[];
}

function guestForm(g: Partial<Guest> | null) {
  return h('form', { id: 'guest-form' },
    h('div', { class: 'grid g2' },
      field('Name', h('input', { id: 'gf-name', name: 'name', required: true, value: g?.name ?? '' })),
      field('Family or group', h('input', { id: 'gf-family', name: 'family', value: g?.family ?? '', placeholder: 'Iyer family' }), 'People in the same family sit together.'),
      field('Side', h('select', { id: 'gf-side', name: 'side' }, Object.entries(SIDE).map(([k, v]) => h('option', { value: k, selected: (g?.side ?? 'BRIDE') === k }, v)))),
      field('RSVP', h('select', { id: 'gf-rsvp', name: 'rsvp' }, Object.entries(RSVP).map(([k, v]) => h('option', { value: k, selected: (g?.rsvp ?? 'PENDING') === k }, v)))),
      field('Phone', h('input', { id: 'gf-phone', name: 'phone', type: 'tel', value: g?.phone ?? '' })),
      field('Email', h('input', { id: 'gf-email', name: 'email', type: 'email', value: g?.email ?? '' })),
      field('Dietary needs', h('input', { id: 'gf-diet', name: 'dietary', value: g?.dietary ?? '', placeholder: 'Vegetarian, Jain, no onion-garlic…' })),
      field('Keep apart group', h('select', { id: 'gf-apart', name: 'keepApart' }, h('option', { value: '' }, 'None'), h('option', { value: 'A', selected: g?.keepApart === 'A' }, 'Group A'), h('option', { value: 'B', selected: g?.keepApart === 'B' }, 'Group B')), 'Families in group A are seated at least 3 tables from group B.')),
    h('div', { class: 'row', style: { gap: '18px', margin: '6px 0' } },
      h('label', { class: 'check' }, h('input', { id: 'gf-eld', name: 'elderly', type: 'checkbox', checked: !!g?.elderly }), 'Elderly: needs a warm seat'),
      h('label', { class: 'check' }, h('input', { id: 'gf-wc', name: 'wheelchair', type: 'checkbox', checked: !!g?.wheelchair }), 'Wheelchair user'),
      h('label', { class: 'check' }, h('input', { id: 'gf-att', name: 'attended', type: 'checkbox', checked: !!g?.attended }), 'Attended')),
    h('p', { class: 'err', role: 'alert' }));
}
const fromForm = (f: HTMLFormElement) => {
  const v = formData(f);
  return { name: v.name, family: v.family || undefined, side: v.side, rsvp: v.rsvp, phone: v.phone || undefined, email: v.email || undefined, dietary: v.dietary || undefined, keepApart: v.keepApart || undefined, elderly: !!v.elderly, wheelchair: !!v.wheelchair, attended: !!v.attended } as Omit<Guest, 'id' | 'bookingId'>;
};

export async function guestsPage(bookingId: string) {
  const got = await store.getBooking(bookingId);
  if (!got) return render(empty('Booking not found'));
  const b: Booking = got.booking;
  let guests = await store.guests(b);
  const hasPlan = !!(await store.getSeating(b));
  let q = '', side = '', rsvp = '', need = '';
  const selected = new Set<string>();
  const stats = h('div', { class: 'grid g4' });
  const body = h('div');
  const reload = async () => { guests = await store.guests(b); draw(); };

  const draw = () => {
    const count = (f: (g: Guest) => boolean) => guests.filter(f).length;
    stats.replaceChildren(...[
      [guests.length, 'invited'], [count((g) => g.rsvp === 'CONFIRMED'), 'coming'], [count((g) => g.rsvp === 'DECLINED'), 'not coming'], [count((g) => !!g.attended), 'attended'],
      [count((g) => g.side === 'BRIDE'), "bride's side"], [count((g) => g.side === 'GROOM'), "groom's side"], [count((g) => !!g.elderly), 'elderly'], [count((g) => !!g.wheelchair), 'wheelchair users'],
    ].map(([n, l]) => h('div', { class: 'card stat' }, h('b', null, n), h('span', null, l))));
    const list = guests.filter((g) => (!q || [g.name, g.family, g.phone, g.email, g.dietary].join(' ').toLowerCase().includes(q)) && (!side || g.side === side) && (!rsvp || g.rsvp === rsvp) &&
      (!need || (need === 'elderly' && g.elderly) || (need === 'wheelchair' && g.wheelchair) || (need === 'dietary' && g.dietary) || (need === 'late' && g.lateRsvp)))
      .sort((a, c) => (a.side ?? '').localeCompare(c.side ?? '') || (a.family ?? a.name).localeCompare(c.family ?? c.name) || a.name.localeCompare(c.name));
    if (!guests.length) { body.replaceChildren(empty('No guests yet', 'Add guests one by one, or import a CSV or Excel sheet.')); return; }
    const all = h('input', { type: 'checkbox', 'aria-label': 'Select all shown', checked: list.length > 0 && list.every((g) => selected.has(g.id)), onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; list.forEach((g) => on ? selected.add(g.id) : selected.delete(g.id)); draw(); } });
    let lastSide = '';
    const rows: Node[] = [];
    for (const g of list) {
      if (g.side !== lastSide) { lastSide = g.side ?? ''; rows.push(h('tr', null, h('td', { colspan: 7, style: { background: '#f3ead9', fontWeight: 700 } }, SIDE[lastSide] ?? 'Side not set'))); }
      const rs = h('select', { 'aria-label': `RSVP for ${g.name}`, style: { minHeight: '36px', padding: '4px 8px' }, onchange: (e: Event) => { const v = (e.target as HTMLSelectElement).value as Guest['rsvp']; busy(null, async () => { await store.updateGuest(b, g.id, { rsvp: v, ...(hasPlan && v === 'CONFIRMED' && g.rsvp !== 'CONFIRMED' && !g.tableNo ? { lateRsvp: true } : {}) }); g.rsvp = v; draw(); }); } },
        Object.entries(RSVP).map(([k, v]) => h('option', { value: k, selected: (g.rsvp ?? 'PENDING') === k }, v)));
      const at = h('input', { type: 'checkbox', 'aria-label': `${g.name} attended`, checked: !!g.attended, onchange: (e: Event) => { const v = (e.target as HTMLInputElement).checked; busy(null, async () => { await store.updateGuest(b, g.id, { attended: v }); g.attended = v; draw(); }); } });
      const sel = h('input', { type: 'checkbox', 'aria-label': `Select ${g.name}`, checked: selected.has(g.id), onchange: (e: Event) => { (e.target as HTMLInputElement).checked ? selected.add(g.id) : selected.delete(g.id); drawBulk(); } });
      rows.push(h('tr', null, h('td', null, sel),
        h('td', null, h('b', null, g.name), g.family ? h('div', { class: 'small mute' }, g.family) : null),
        h('td', { class: 'small' }, [g.elderly && 'Elderly', g.wheelchair && 'Wheelchair', g.dietary, g.keepApart && `Keep apart ${g.keepApart}`, g.lateRsvp && 'Late RSVP'].filter(Boolean).join(' · ') || '–'),
        h('td', null, rs), h('td', null, at), h('td', { class: 'small' }, g.tableNo ? `Table ${g.tableNo}` : '–'),
        h('td', null, h('button', { class: 'btn ghost sm', onclick: () => edit(g) }, 'Edit'))));
    }
    body.replaceChildren(h('div', { class: 'scroll' }, h('table', null, h('tr', null, h('th', null, all), h('th', null, 'Guest'), h('th', null, 'Needs'), h('th', null, 'RSVP'), h('th', null, 'Attended'), h('th', null, 'Table'), h('th', null, '')), rows)),
      h('p', { class: 'small mute', style: { marginTop: '10px' } }, `${list.length} of ${guests.length} guests shown.`));
    drawBulk();
  };
  const bulk = h('div', { class: 'row' });
  const drawBulk = () => {
    bulk.replaceChildren(...(selected.size ? [h('span', { class: 'small' }, `${selected.size} selected`),
      h('button', { class: 'btn ghost sm', onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { for (const id of selected) await store.updateGuest(b, id, { rsvp: 'CONFIRMED' }); await reload(); }, 'Marked as coming.') }, 'Mark coming'),
      h('button', { class: 'btn red sm', onclick: () => { const close = modal(`Delete ${selected.size} guests?`, h('p', null, 'This cannot be undone.'), [h('button', { class: 'btn red', onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { await store.deleteGuests(b, [...selected]); selected.clear(); close(); await reload(); }, 'Guests deleted.') }, 'Delete')]); } }, 'Delete')] : []));
  };

  const edit = (g: Guest | null) => {
    const f = guestForm(g);
    const close = modal(g ? `Edit ${g.name}` : 'Add a guest', f, [h('button', { class: 'btn', onclick: (e: Event) => {
      const v = fromForm(f);
      if (!v.name) { f.querySelector('.err')!.textContent = 'Enter the guest’s name.'; return; }
      busy(e.currentTarget as HTMLButtonElement, async () => {
        if (g) await store.updateGuest(b, g.id, v);
        else await store.addGuests(b, [{ ...v, lateRsvp: hasPlan }]);
        close(); await reload();
      }, g ? 'Guest updated.' : 'Guest added.');
    } }, g ? 'Save' : 'Add guest')]);
  };

  const fileIn = h('input', { id: 'g-import', type: 'file', accept: '.csv,.xlsx,.xls,text/csv', hidden: true });
  fileIn.addEventListener('change', async () => {
    const file = fileIn.files?.[0]; fileIn.value = '';
    if (!file) return;
    try {
      const rows = await readSheet(file);
      const list = rows.map(rowToGuest).filter(Boolean) as Omit<Guest, 'id' | 'bookingId'>[];
      if (!list.length) return toast('No guests found. The sheet needs a "Name" column.', 'err');
      const existing = new Set(guests.map((g) => `${g.name.toLowerCase()}|${(g.phone ?? '').replace(/\D/g, '')}`));
      const fresh = list.filter((g) => !existing.has(`${g.name.toLowerCase()}|${(g.phone ?? '').replace(/\D/g, '')}`));
      const skipped = list.length - fresh.length;
      const prog = h('p', null, `Adding 0 of ${fresh.length}…`);
      const close = modal('Importing guests', prog, []);
      await store.addGuests(b, fresh.map((g) => ({ ...g, lateRsvp: hasPlan })), (n) => { prog.textContent = `Adding ${n} of ${fresh.length}…`; });
      close(); toast(`${fresh.length} guests imported${skipped ? `, ${skipped} already on the list were skipped` : ''}.`); await reload();
    } catch (e) { toast('Could not read that file: ' + ((e as Error).message ?? e), 'err'); }
  });
  const template = () => {
    const text = 'Name,Side,Family,Phone,Email,RSVP,Dietary,Elderly,Wheelchair,Keep apart\nLakshmi Iyer,Bride,Iyer family,9876500001,,Yes,Vegetarian,Yes,No,\nRavi Iyer,Bride,Iyer family,,,Yes,,No,Yes,\n';
    navigator.clipboard?.writeText(text).then(() => toast('Template copied. Paste it into a spreadsheet, fill it in and save as CSV or Excel.'), () => toast('Columns: Name, Side, Family, Phone, Email, RSVP, Dietary, Elderly, Wheelchair, Keep apart'));
  };
  const exportCsv = () => {
    const cell = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const text = [['Name', 'Side', 'Family', 'Phone', 'Email', 'RSVP', 'Dietary', 'Elderly', 'Wheelchair', 'Keep apart', 'Attended', 'Table'],
      ...guests.map((g) => [g.name, SIDE[g.side ?? ''] ?? '', g.family, g.phone, g.email, RSVP[g.rsvp ?? 'PENDING'], g.dietary, g.elderly ? 'Yes' : 'No', g.wheelchair ? 'Yes' : 'No', g.keepApart, g.attended ? 'Yes' : 'No', g.tableNo ?? ''])].map((r) => r.map(cell).join(',')).join('\n');
    navigator.clipboard?.writeText(text).then(() => toast('Guest list copied as CSV. Paste it into Excel or Google Sheets.'), () => toast('Copy was blocked by the browser.', 'err'));
  };

  const filters = h('div', { class: 'row', style: { marginBottom: '12px' } },
    h('div', { style: { flex: '1 1 220px' } }, h('input', { id: 'g-q', type: 'search', placeholder: 'Search name, family, phone, diet', 'aria-label': 'Search guests', oninput: (e: Event) => { q = (e.target as HTMLInputElement).value.trim().toLowerCase(); draw(); } })),
    h('div', { style: { flex: '0 1 170px' } }, h('select', { id: 'g-side', 'aria-label': 'Side', onchange: (e: Event) => { side = (e.target as HTMLSelectElement).value; draw(); } }, h('option', { value: '' }, 'Both sides'), Object.entries(SIDE).map(([k, v]) => h('option', { value: k }, v)))),
    h('div', { style: { flex: '0 1 170px' } }, h('select', { id: 'g-rsvp', 'aria-label': 'RSVP', onchange: (e: Event) => { rsvp = (e.target as HTMLSelectElement).value; draw(); } }, h('option', { value: '' }, 'Any RSVP'), Object.entries(RSVP).map(([k, v]) => h('option', { value: k }, v)))),
    h('div', { style: { flex: '0 1 170px' } }, h('select', { id: 'g-need', 'aria-label': 'Needs', onchange: (e: Event) => { need = (e.target as HTMLSelectElement).value; draw(); } }, h('option', { value: '' }, 'Any needs'), h('option', { value: 'elderly' }, 'Elderly'), h('option', { value: 'wheelchair' }, 'Wheelchair'), h('option', { value: 'dietary' }, 'Dietary needs'), h('option', { value: 'late' }, 'Late RSVP'))));

  render(head(`${b.hallName} · ${new Date(b.date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`, `Guests of ${b.brideName} & ${b.groomName}`, 'Group guests by family so they sit together. Mark grandparents and wheelchair users so the seating plan looks after them.',
      h('a', { class: 'btn ghost', href: '#booking-' + b.id }, 'Booking'), h('a', { class: 'btn ghost', href: '#seating-' + b.id }, 'Seating plan')),
    stats,
    h('div', { class: 'card', style: { marginTop: '18px' } },
      h('div', { class: 'row between', style: { marginBottom: '12px' } },
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => edit(null) }, 'Add guest'), h('button', { class: 'btn dark', onclick: () => fileIn.click() }, 'Import CSV or Excel'), fileIn),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost sm', onclick: template }, 'Copy import template'), h('button', { class: 'btn ghost sm', onclick: exportCsv }, 'Copy as CSV'))),
      hasPlan ? h('p', { class: 'notice blue', style: { marginBottom: '12px' } }, 'A seating plan exists. Guests you add now are marked as late RSVPs, and the seating page fits them in with as few moves as possible.') : null,
      filters, bulk, body));
  draw();
}
