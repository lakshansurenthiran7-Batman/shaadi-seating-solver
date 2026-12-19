// Back end for the Claude artifact: its database (db), sign-in (user) and file store (assets).
// Who is who:
//  - Super admin: the artifact's owner.
//  - Hall admin: someone listed in a hall's admins who holds Editor access to the artifact.
//  - Customer: anyone signed in with Contributor access (or above).
// Database rules (declared with the page) keep each customer's records to themselves and let only
// Editors and the owner approve bookings, record payments and change halls.
import type { Store, Me, Hall, Booking, Payment, Invoice, Guest, Note, Seating } from './store';
import { validateBooking, price, canChange, checkPayment, checkDateChange, lockIds, invoiceNumber, type Status, type Slot } from '../../amplify/functions/shared/booking-rules';
import { computeStats } from './stats';
import { localSolve } from './local-solve';
import { todayIST, toast } from './ui';

declare const claude: { use(n: string): Promise<any> };
const nowISO = () => new Date().toISOString();
const rid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-zA-Z0-9-]/g, '');
const plain = <T>(s: any): T => ({ id: s.id, ...structuredClone(s.data()) }) as T;
const money = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

const SITE = 'https://claude.ai/artifact/WeZ6FfqzDxVnATuE6CQ8nL';
export async function artifactStore(): Promise<Store | null> {
  const withTimeout = <T>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
  if (typeof (window as any).claude?.use !== 'function') return null;
  const [db, user] = await Promise.all([withTimeout(claude.use('db'), 20000), withTimeout(claude.use('user'), 20000)]);
  const assets: any = await withTimeout(claude.use('assets'), 5000).catch(() => null);
  if (!db || !user) return null;

  let uid: string | null = null, owner = false, editor = false, myName = '', myEmail = '';
  const halls = () => db.collection('halls');
  const people = () => db.collection('people');
  const mine = (sub: string) => db.collection(`people/${uid}/${sub}`);
  const theirs = (u: string, sub: string) => db.collection(`people/${u}/${sub}`);
  const ledger = (u: string, sub: string) => db.collection(`ledger/${u}/${sub}`);
  const all = async (q: any) => (await q.get()).docs.filter((d: any) => d.exists).map((d: any) => plain<any>(d));

  async function refreshMe(): Promise<Me | null> {
    uid = await user.id();
    owner = !!(await user.isOwner());
    editor = !!(await user.canEdit());
    const canWrite = (await user.can?.('data.write')) ?? true;
    try { const p = await user.me(); myName = p?.name || ''; myEmail = p?.email || ''; } catch { /* names are optional */ }
    // The hall owner is shown and recorded only as "Admin": their own name and email never appear on either site.
    // On the admin site the owner is "Admin"; on the client site the same account is "Client".
    const ownerLabel = document.documentElement.dataset.site === 'admin' ? 'Admin' : 'Client';
    if (owner) { myName = ownerLabel; myEmail = ''; }
    if (!uid) return (s.me = null);
    let hallAdmin = false;
    if (editor && !owner) hallAdmin = (await all(halls())).some((h: Hall) => (h.adminIds ?? []).includes(uid!));
    const prof = await db.doc(`people/${uid}`).get().catch(() => null);
    const pd: any = prof?.exists ? prof.data() : {};
    const roles: Me['roles'] = owner ? ['SUPER_ADMIN', 'CUSTOMER'] : hallAdmin ? ['HALL_ADMIN', 'CUSTOMER'] : ['CUSTOMER'];
    s.account = { id: uid, email: owner ? '' : pd.email || myEmail, name: owner ? ownerLabel : pd.name || myName, phone: owner ? '' : pd.phone || '', city: owner ? '' : pd.city || '', registered: !!pd.registeredAt, roles, isSuper: owner, isHallAdmin: hallAdmin, isAdmin: owner || hallAdmin, canWrite: canWrite !== false };
    // SHAADI keeps its own logged-in state on top of the Claude account, so people can log out of SHAADI on a shared device.
    s.me = session() === 'in' ? s.account : null;
    return s.me;
  }
  async function emailClient(b: Booking, status: string, sentence: string, n?: string) {
    try {
      const mcp: any = await Promise.race([claude.use('mcp'), new Promise((r) => setTimeout(() => r(null), 8000))]);
      if (!mcp) { toast('Saved. The email to the client was not sent: Gmail is not available on this page.', 'err'); return; }
      const word: Record<string, string> = { APPROVED: 'accepted', REJECTED: 'not accepted', CONFIRMED: 'confirmed', CANCELLED: 'cancelled' };
      const lines = [
        `Dear ${b.customerName || 'Sir/Madam'},`, '',
        `Your booking request for ${b.brideName} & ${b.groomName} at ${b.hallName} on ${b.date} (${b.slot.replace('_', ' ').toLowerCase()}) was ${sentence}`,
        ...(n ? ['', `Note from the hall: ${n}`] : []),
        '', `See your booking, guest list and seating plan on SHAADI: ${SITE}`, '', 'Regards,', 'SHAADI',
      ];
      await mcp.callTool('Gmail', 'send_message', { to: [b.customerEmail], subject: `SHAADI: your booking was ${word[status]} (${b.hallName}, ${b.date})`, body: lines.join('\n') });
      toast(`Email sent to ${b.customerEmail}.`);
    } catch (e: any) {
      toast(`Saved. The email to the client did not send (${e?.code || e?.message || 'Gmail error'}).`, 'err');
    }
  }
  const sessionKey = () => `shaadi.session.${uid}`;
  function session(): 'in' | 'out' { try { return localStorage.getItem(sessionKey()) === 'in' ? 'in' : 'out'; } catch { return 'in'; } }
  function setSession(v: 'in' | 'out') { try { localStorage.setItem(sessionKey(), v); } catch { /* storage blocked: stays logged in */ } }
  const need = () => { if (!s.me) throw new Error('Please sign in to Claude to continue.'); return s.me; };
  const adminOf = (h: { adminIds?: string[] } | null | undefined) => !!s.me && (s.me.isSuper || (s.me.isHallAdmin && !!h && (h.adminIds ?? []).includes(s.me.id)));

  // A booking is two documents: the customer's request (people/<uid>/bookings/<id>) and the hall's decision
  // and payments (ledger/<uid>/status/<id>), which only admins can write.
  async function merge(u: string, req: any): Promise<Booking> {
    const st = await db.doc(`ledger/${u}/status/${req.id}`).get();
    const d: any = st.exists ? st.data() : {};
    return {
      ...req, customerOwner: u,
      status: d.status ?? 'PENDING', history: [...(req.history ?? []), ...(d.history ?? [])].sort((a: any, b: any) => a.at.localeCompare(b.at)),
      total: d.total ?? req.total, advanceDue: d.advanceDue ?? req.advanceDue, paid: d.paid ?? 0, refunded: d.refunded ?? 0, adminNote: d.adminNote ?? '',
      adminIds: req.adminIds ?? [],
      ledgerStatus: d.status ?? 'PENDING',
      ...(req.cancelRequested && !['CANCELLED', 'REJECTED', 'COMPLETED'].includes(d.status ?? 'PENDING') ? { status: 'CANCELLED', cancelPending: true } : {}),
    } as Booking;
  }
  async function customers(): Promise<string[]> { return (await people().get()).docs.filter((d: any) => d.exists).map((d: any) => d.id); }
  async function allBookings(): Promise<Booking[]> {
    const out: Booking[] = [];
    for (const u of await customers()) for (const r of await all(theirs(u, 'bookings'))) out.push(await merge(u, r));
    return out;
  }
  async function findBooking(id: string): Promise<Booking | null> {
    const me = need();
    const own = await db.doc(`people/${me.id}/bookings/${id}`).get();
    if (own.exists) return merge(me.id, plain(own));
    if (!me.isAdmin) return null;
    for (const u of await customers()) { const d = await db.doc(`people/${u}/bookings/${id}`).get(); if (d.exists) return merge(u, plain(d)); }
    return null;
  }
  async function note(u: string, title: string, body: string, kind: string, bookingId?: string) {
    await ledger(u, 'notes').doc(rid()).set({ title, body, kind, bookingId: bookingId ?? null, createdAt: nowISO() });
  }
  async function audit(action: string, target: string, details: any) {
    await db.collection('audit').doc(rid()).set({ actorEmail: myEmail || myName || s.me?.id, actor: s.me?.id, action, target, details: details ?? null, createdAt: nowISO() }).catch(() => {});
  }
  async function writeStatus(b: Booking, patch: Record<string, any>, entry: Record<string, any>) {
    const ref = db.doc(`ledger/${b.customerOwner}/status/${b.id}`);
    const cur = await ref.get();
    const d: any = cur.exists ? structuredClone(cur.data()) : {};
    const hist = [...(d.history ?? []), { at: nowISO(), by: myEmail || myName || 'Hall', ...entry }];
    await ref.set({ ...d, ...patch, history: hist, updatedAt: nowISO() });
  }

  const s: Store = {
    kind: 'artifact', me: null,
    features: { passwordAuth: false, onlinePay: false, email: false, manageRoles: false },
    refreshMe,
    account: null,
    async signOut() { setSession('out'); s.me = null; },
    async logIn() { if (!s.account) throw new Error('Please sign in to Claude first.'); setSession('in'); s.me = s.account; },
    async register(p) {
      const me = s.account;
      if (!me) throw new Error('Please sign in to Claude first.');
      setSession('in');
      const ref = db.doc(`people/${me.id}`); const cur = await ref.get();
      const old: any = cur.exists ? structuredClone(cur.data()) : { joined: nowISO() };
      await ref.set({ ...old, name: p.name, phone: p.phone, email: p.email, city: p.city ?? '', registeredAt: old.registeredAt ?? nowISO(), updatedAt: nowISO() });
      await refreshMe();
    },

    async listHalls() { return (await all(halls())) as Hall[]; },
    async getHall(id) { const d = await db.doc(`halls/${id}`).get(); return d.exists ? plain<Hall>(d) : null; },
    async saveHall(input) {
      const me = need();
      const num = (v: any) => (v === '' || v === null || v === undefined ? undefined : Number(v));
      const f: any = { ...input };
      for (const k of ['capacity', 'tableCount', 'seatsPerTable', 'priceFullDay', 'priceHalfDay', 'advancePercent']) f[k] = num(f[k]);
      Object.keys(f).forEach((k) => f[k] === undefined && delete f[k]);
      delete f.adminIds; delete f.adminEmails;
      if (input.id) {
        const cur = await s.getHall(input.id);
        if (!cur) throw new Error('Hall not found.');
        if (!adminOf(cur)) throw new Error('You can only edit halls you manage.');
        const next = { ...cur, ...f, updatedAt: nowISO() };
        delete (next as any).id;
        await db.doc(`halls/${input.id}`).set(next);
        await audit('HALL_UPDATED', input.id, f);
        return { id: input.id, ...next } as Hall;
      }
      if (!me.isSuper) throw new Error('Only the owner can add halls.');
      if (!f.name || !f.capacity || f.priceFullDay === undefined) throw new Error('A new hall needs a name, capacity and full-day price.');
      const id = rid();
      const hall = { enabled: true, advancePercent: 25, tableCount: 50, seatsPerTable: 10, facilities: [], photos: [], blockedDates: [], adminIds: [], ...f, createdAt: nowISO() };
      delete hall.id;
      await db.doc(`halls/${id}`).set(hall);
      await audit('HALL_CREATED', id, { name: f.name });
      return { id, ...hall } as Hall;
    },
    async uploadPhoto(_hallId, file) {
      if (!assets) throw new Error('Photo upload is not available here.');
      const a = await assets.upload(file);
      return 'asset:' + a.id;
    },
    async photoUrl(path) {
      if (path.startsWith('asset:')) { const id = path.slice(6); return id.startsWith('data:') ? id : '/_blob/' + id; }
      return path;
    },
    async assignHallAdmin(hallId, who, remove) {
      const hall = await s.getHall(hallId);
      if (!hall) throw new Error('Hall not found.');
      if (!need().isSuper) throw new Error('Only the owner can choose hall admins.');
      const ids = new Set(hall.adminIds ?? []);
      remove ? ids.delete(who) : ids.add(who);
      const next: any = { ...hall, adminIds: [...ids] }; delete next.id;
      await db.doc(`halls/${hallId}`).set(next);
      // Their bookings carry the hall's admins, so the new admin sees them.
      for (const b of (await allBookings()).filter((x) => x.hallId === hallId)) await db.doc(`people/${b.customerOwner}/bookings/${b.id}`).update({ adminIds: [...ids] });
      await audit(remove ? 'HALL_ADMIN_REMOVED' : 'HALL_ADMIN_ADDED', hallId, { person: who });
    },
    async peopleSearch(q) { const r = (await user.search?.(q)) ?? []; return r.map((x: any) => ({ id: x.id, label: owner && x.id === uid ? myName : [x.name, x.email].filter(Boolean).join(' · ') || 'Someone' })); },
    async peopleNames(ids) {
      const ps = (await user.profiles?.(ids)) ?? {};
      return Object.fromEntries(ids.map((i) => [i, owner && i === uid ? myName : [ps[i]?.name, ps[i]?.email].filter(Boolean).join(' · ') || 'Someone']));
    },
    async availability(hallId, month) {
      const taken: Record<string, string[]> = {};
      for (const d of await all(db.collection('slots').where('hallId', '==', hallId))) if (String(d.date).startsWith(month)) (taken[d.date] ??= []).push(d.half);
      const h = await s.getHall(hallId);
      return { taken, blocked: (h?.blockedDates ?? []).filter((d) => d.startsWith(month)) };
    },

    async requestBooking(raw) {
      const me = need();
      const hall = await s.getHall(String(raw.hallId));
      const v = validateBooking(raw, todayIST(), hall);
      if (!hall) v.errors.unshift('That hall does not exist.');
      if (!v.ok || !hall) throw new Error(v.errors.join(' '));
      const b = v.value;
      for (const lid of lockIds(hall.id, b.date, b.slot)) if ((await db.doc(`slots/${lid.replace(/#/g, '_')}`).get()).exists) throw new Error('That date and time slot is already booked at this hall. Please choose another.');
      const existing = await all(mine('bookings'));
      for (const x of existing) {
        if (x.hallId !== hall.id || x.date !== b.date || x.slot !== b.slot) continue;
        const st = await db.doc(`ledger/${me.id}/status/${x.id}`).get();
        if (['PENDING', 'APPROVED', 'CONFIRMED'].includes((st.exists && (st.data() as any).status) || 'PENDING')) throw new Error('You already have a request for this hall, date and slot.');
      }
      const { total, advanceDue } = price(hall, b.slot);
      const id = rid();
      const pref = db.doc(`people/${me.id}`); const pc = await pref.get();
      await pref.set({ ...(pc.exists ? structuredClone(pc.data()) : { joined: nowISO() }), lastBooking: nowISO() });
      const doc = { ...b, hallName: hall.name, total, advanceDue, adminIds: hall.adminIds ?? [], createdAt: nowISO(), history: [{ at: nowISO(), status: 'PENDING', by: b.customerEmail, note: 'Booking requested' }] };
      await db.doc(`people/${me.id}/bookings/${id}`).set(doc);
      return merge(me.id, { id, ...doc });
    },
    async myBookings() { const me = need(); const out: Booking[] = []; for (const r of await all(mine('bookings'))) out.push(await merge(me.id, r)); return out; },
    async adminBookings() { const me = need(); const list = await allBookings(); return me.isSuper ? list : list.filter((b) => (b.adminIds ?? []).includes(me.id)); },
    async getBooking(id) {
      const b = await findBooking(id);
      if (!b) return null;
      const payments = (await all(ledger(b.customerOwner, 'payments'))).filter((p: Payment) => p.bookingId === id);
      const invoices = (await all(ledger(b.customerOwner, 'invoices'))).filter((p: Invoice) => p.bookingId === id);
      return { booking: b, payments, invoices };
    },
    async setStatus(id, status, n) {
      const me = need();
      const b = await findBooking(id);
      if (!b) throw new Error('Booking not found.');
      const hall = await s.getHall(b.hallId);
      const admin = adminOf(hall) || adminOf(b), isOwnerOfBooking = b.customerOwner === me.id;
      if (!admin && !isOwnerOfBooking) throw new Error('You cannot change this booking.');
      const from = (admin ? (b as any).ledgerStatus : b.status) as Status;
      const err = canChange(from, status as Status, admin ? 'ADMIN' : 'OWNER');
      if (err) throw new Error(err);
      if (!admin) {
        // A customer cancelling: recorded on their own request; an admin applies it to the hall's records.
        await db.doc(`people/${me.id}/bookings/${id}`).update({ cancelRequested: nowISO(), cancelNote: n ?? '', history: [...((await db.doc(`people/${me.id}/bookings/${id}`).get()).data() as any).history, { at: nowISO(), status: 'CANCELLED', by: myEmail || 'Customer', note: n || 'Cancelled by customer' }] });
        return;
      }
      const locks = lockIds(b.hallId, b.date, b.slot).map((l) => l.replace(/#/g, '_'));
      if (status === 'APPROVED') {
        // Claim both halves of the day with a short lease, so two admins can't approve overlapping bookings at once.
        for (const l of locks) {
          const ref = db.doc(`slots/${l}`);
          const lease = await ref.acquire({ holder: me.id + ':' + id, ttlMs: 8000 });
          if (!lease.acquired) throw new Error('Someone else is approving this slot right now. Try again in a few seconds.');
          const cur = await ref.get();
          const held = cur.exists && (cur.data() as any).bookingId;
          if (held && held !== id) throw new Error('This slot is already taken by another approved booking.');
        }
        for (const l of locks) await db.doc(`slots/${l}`).set({ hallId: b.hallId, date: b.date, half: l.split('_').pop(), bookingId: id, takenAt: nowISO() });
        const p = hall ? price(hall, b.slot) : { total: b.total, advanceDue: b.advanceDue };
        await writeStatus(b, { status, adminNote: n ?? '', total: p.total, advanceDue: p.advanceDue, paid: b.paid, refunded: b.refunded }, { status, note: n ?? '' });
      } else {
        await writeStatus(b, { status, adminNote: n ?? b.adminNote ?? '', total: b.total, advanceDue: b.advanceDue, paid: b.paid, refunded: b.refunded }, { status, note: n ?? '' });
        if (status === 'CANCELLED' || status === 'REJECTED') for (const l of locks) { const r = db.doc(`slots/${l}`); const c = await r.get(); if (c.exists && (c.data() as any).bookingId === id) await r.delete(); }
      }
      const words: Record<string, string> = { APPROVED: `approved. Please pay the advance of ${money(b.advanceDue)} to confirm it.`, REJECTED: 'not accepted by the hall.', CONFIRMED: 'confirmed.', CANCELLED: 'cancelled.', COMPLETED: 'completed. Thank you for celebrating with us.' };
      await note(b.customerOwner, `Booking ${status.toLowerCase()}: ${b.hallName}, ${b.date}`, `Your booking for ${b.brideName} & ${b.groomName} was ${words[status]}${n ? `\nNote from the hall: ${n}` : ''}`, `BOOKING_${status}`, id);
      // The reply to the client is emailed from the admin's own Gmail (the connector of whoever is approving).
      if (['APPROVED', 'REJECTED', 'CONFIRMED', 'CANCELLED'].includes(status) && b.customerEmail) void emailClient(b, status, words[status], n);
      await audit(`BOOKING_${status}`, id, { from: b.status, to: status, note: n ?? '' });
    },
    async changeDate(id, date, slot, n) {
      const me = need();
      const b = await findBooking(id);
      if (!b) throw new Error('Booking not found.');
      const hall = await s.getHall(b.hallId);
      const admin = adminOf(hall) || adminOf(b);
      if (!admin && b.customerOwner !== me.id) throw new Error('You cannot change this booking.');
      const st = ((b as any).ledgerStatus ?? b.status) as Status;
      const err = checkDateChange({ status: st, date: b.date, slot: b.slot }, date, slot, todayIST(), admin ? 'ADMIN' : 'OWNER', hall);
      if (err) throw new Error(err);
      const key = (l: string) => l.replace(/#/g, '_');
      const oldL = lockIds(b.hallId, b.date, b.slot).map(key), newL = lockIds(b.hallId, date, slot as Slot).map(key);
      for (const l of newL) { const d = await db.doc(`slots/${l}`).get(); if (d.exists && (d.data() as any).bookingId !== id) throw new Error('That date and slot is already booked at this hall.'); }
      const p = hall ? price(hall, slot as Slot) : { total: b.total, advanceDue: b.advanceDue };
      const line = `Date changed from ${b.date} (${b.slot.replace('_', ' ').toLowerCase()}) to ${date} (${slot.replace('_', ' ').toLowerCase()})${n ? ': ' + n : ''}`;
      if (st === 'APPROVED' || st === 'CONFIRMED') {
        for (const l of newL.filter((x) => !oldL.includes(x))) {
          const ref = db.doc(`slots/${l}`);
          const lease = await ref.acquire({ holder: me.id + ':' + id, ttlMs: 8000 });
          if (!lease.acquired) throw new Error('Someone else is booking that slot right now. Try again in a few seconds.');
          const cur = await ref.get();
          if (cur.exists && (cur.data() as any).bookingId !== id) throw new Error('That date and slot is already booked at this hall.');
          await ref.set({ hallId: b.hallId, date, half: l.split('_').pop(), bookingId: id, takenAt: nowISO() });
        }
        for (const l of oldL.filter((x) => !newL.includes(x))) { const r = db.doc(`slots/${l}`); const c = await r.get(); if (c.exists && (c.data() as any).bookingId === id) await r.delete(); }
      }
      // The request holds the date (the customer's own record); the hall's record holds the price.
      const reqRef = db.doc(`people/${b.customerOwner}/bookings/${id}`);
      const req: any = structuredClone((await reqRef.get()).data());
      if (admin) {
        await reqRef.set({ ...req, date, slot, total: p.total, advanceDue: p.advanceDue });
        await writeStatus(b, { status: st, total: p.total, advanceDue: p.advanceDue, paid: b.paid, refunded: b.refunded, adminNote: b.adminNote ?? '' }, { note: line });
        await note(b.customerOwner, `Wedding date changed to ${date}`, `${b.brideName} & ${b.groomName} at ${b.hallName} is now on ${date} (${slot.replace('_', ' ').toLowerCase()}).${p.total !== b.total ? ` New total: ${money(p.total)}.` : ''}${n ? `\nNote: ${n}` : ''}`, 'BOOKING_DATE', id);
        await audit('BOOKING_DATE_CHANGED', id, { from: `${b.date} ${b.slot}`, to: `${date} ${slot}`, note: n ?? '' });
      } else {
        await reqRef.set({ ...req, date, slot, total: p.total, advanceDue: p.advanceDue, history: [...(req.history ?? []), { at: nowISO(), by: myEmail || 'Customer', note: line }] });
      }
    },
    async recordPayment(a) {
      const b = await findBooking(a.bookingId);
      if (!b) throw new Error('Booking not found.');
      if (!adminOf(await s.getHall(b.hallId)) && !adminOf(b)) throw new Error('Only this hall’s admins can record payments.');
      const err = checkPayment(b as any, a.kind, a.amount);
      if (err) throw new Error(err);
      const refund = a.kind === 'REFUND';
      const pid = rid(), iid = refund ? undefined : rid();
      const paid = b.paid + (refund ? 0 : a.amount), refunded = b.refunded + (refund ? a.amount : 0);
      const confirm = !refund && b.status === 'APPROVED' && paid + 0.001 >= b.advanceDue;
      if (iid) await ledger(b.customerOwner, 'invoices').doc(iid).set({
        bookingId: b.id, number: invoiceNumber(new Date(), pid.replace(/-/g, '')), amount: a.amount, issuedAt: nowISO(),
        billTo: { name: b.customerName, email: b.customerEmail, phone: b.phone, couple: `${b.brideName} & ${b.groomName}` },
        lines: [{ label: `${b.hallName}: ${b.eventType ?? 'Wedding'} on ${b.date}`, amount: b.total }, { label: 'Paid before this receipt', amount: -b.paid },
          { label: `${a.kind === 'ADVANCE' ? 'Advance' : 'Balance'} paid now (${a.method || 'Cash'}${a.reference ? ', ref ' + a.reference : ''})`, amount: -a.amount }, { label: 'Balance still due', amount: Math.max(0, b.total - paid) }],
      });
      await ledger(b.customerOwner, 'payments').doc(pid).set({ bookingId: b.id, hallId: b.hallId, kind: a.kind, amount: a.amount, status: refund ? 'REFUNDED' : 'CAPTURED', method: a.method || 'Cash', reference: a.reference ?? '', invoiceId: iid ?? null, recordedBy: myEmail || myName, createdAt: nowISO() });
      await writeStatus(b, { status: confirm ? 'CONFIRMED' : b.status, paid, refunded, total: b.total, advanceDue: b.advanceDue, adminNote: b.adminNote ?? '' }, { payment: `${a.kind} ${money(a.amount)}`, ...(confirm ? { status: 'CONFIRMED', note: 'Advance received' } : {}) });
      await note(b.customerOwner, refund ? `Refund of ${money(a.amount)} recorded` : `Payment received: ${money(a.amount)}`, refund ? `A refund for ${b.hallName} on ${b.date} was recorded.` : `We received ${money(a.amount)}. Balance due: ${money(Math.max(0, b.total - paid))}.${confirm ? ' Your booking is now confirmed.' : ''}`, refund ? 'REFUND' : 'PAYMENT', b.id);
      await audit(`PAYMENT_${a.kind}`, b.id, { amount: a.amount, method: a.method, reference: a.reference });
    },
    async getInvoice(id) {
      const me = need();
      const owners = me.isAdmin ? await customers() : [me.id];
      for (const u of owners) {
        const d = await db.doc(`ledger/${u}/invoices/${id}`).get();
        if (d.exists) { const inv = plain<Invoice>(d); return { invoice: inv, booking: await findBooking(inv.bookingId) }; }
      }
      return null;
    },

    async getWedding(b) { const d = await db.doc(`people/${b.customerOwner}/weddings/${b.id}`).get(); return d.exists ? (d.data() as any) : null; },
    async saveWedding(b, w) { await db.doc(`people/${b.customerOwner}/weddings/${b.id}`).set({ ...w, updatedAt: nowISO() }); },
    async guests(b) { return (await all(theirs(b.customerOwner, 'guests').where('bookingId', '==', b.id))) as Guest[]; },
    async addGuests(b, list, progress) {
      let n = 0;
      for (const g of list) { await theirs(b.customerOwner, 'guests').doc(rid()).set({ ...g, bookingId: b.id }); n++; progress?.(n); }
      return n;
    },
    async updateGuest(b, id, patch) { await db.doc(`people/${b.customerOwner}/guests/${id}`).update(patch as any); },
    async deleteGuests(b, ids) { for (const id of ids) await db.doc(`people/${b.customerOwner}/guests/${id}`).delete(); },
    async getSeating(b) { const d = await db.doc(`people/${b.customerOwner}/seating/${b.id}`).get(); return d.exists ? (d.data() as any as Seating) : null; },
    async saveSeating(b, st) { await db.doc(`people/${b.customerOwner}/seating/${b.id}`).set(JSON.parse(JSON.stringify({ ...st, savedAt: nowISO() }))); },
    async solve(payload, onStep) { return localSolve(payload, onStep); },

    async notifications() {
      const me = need();
      const seen = await db.doc(`people/${me.id}`).get();
      const seenAt = (seen.exists && (seen.data() as any).seenAt) || '';
      const pd: any = seen.exists ? seen.data() : {};
      const list = (await all(ledger(me.id, 'notes'))) as Note[];
      if (pd.registeredAt) list.push({ id: 'welcome', title: 'Welcome to SHAADI', body: 'Your account is ready. Choose a hall, check which dates are free and send a booking request. Updates from the hall appear here.', kind: 'REGISTERED', createdAt: pd.registeredAt });
      return list.map((x) => ({ ...x, read: x.createdAt <= seenAt }));
    },
    async markRead() { const me = need(); const r = db.doc(`people/${me.id}`); const c = await r.get(); await r.set({ ...(c.exists ? structuredClone(c.data()) : {}), seenAt: nowISO() }); },
    async stats() {
      const me = need();
      const hs = (await s.listHalls()).filter((h) => me.isSuper || (h.adminIds ?? []).includes(me.id));
      const bs = await s.adminBookings();
      const ps = (await s.payments()) as Payment[];
      return computeStats(hs, bs, ps, me.isSuper ? (await customers()).length : new Set(bs.map((b) => b.customerOwner)).size, me.isSuper);
    },
    async payments() {
      const bs = await s.adminBookings();
      const owners = [...new Set(bs.map((b) => b.customerOwner))];
      const out: (Payment & { booking?: Booking })[] = [];
      for (const u of owners) for (const p of await all(ledger(u, 'payments'))) { const bk = bs.find((b) => b.id === p.bookingId); if (bk) out.push({ ...p, booking: bk }); }
      return out;
    },
    async audit() { return await all(db.collection('audit')); },
    async users() {
      const ids = await customers();
      const names = await s.peopleNames!(ids);
      const hs = await s.listHalls();
      const out = [];
      for (const id of ids) {
        const d = await db.doc(`people/${id}`).get(); const p: any = d.exists ? d.data() : {};
        out.push({ id, name: p.name || names[id], email: [p.email, p.phone].filter(Boolean).join(' · ') || names[id], created: p.registeredAt || p.joined, roles: [hs.some((h) => (h.adminIds ?? []).includes(id)) ? 'HALL_ADMIN' : 'CUSTOMER'] });
      }
      return out;
    },
  };
  await refreshMe();
  return s;
}
