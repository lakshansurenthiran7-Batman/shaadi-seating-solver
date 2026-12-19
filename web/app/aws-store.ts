// Back end on AWS: Cognito sign-in, AppSync + DynamoDB data, S3 photos, Lambda checks, Step Functions seating.
import { signOut, signInWithRedirect } from 'aws-amplify/auth';
import { Hub } from 'aws-amplify/utils';
import 'aws-amplify/auth/enable-oauth-listener';
import { getUrl, uploadData } from 'aws-amplify/storage';
import { client, connect, listAll, loadMe, me as awsMe, clearMe, ops, outputs, readMode } from './api';
import type { Store, Me, Hall, Booking, Guest, Seating } from './store';

const j = (v: any) => (typeof v === 'string' ? JSON.parse(v) : v);
const clean = <T>(x: any): T => { if (!x) return x; const o: any = {}; for (const [k, v] of Object.entries(x)) if (typeof v !== 'function') o[k] = v; return o as T; };
const bk = (x: any): Booking => ({ ...clean<any>(x), history: j(x.history) ?? [], adminIds: (x.adminIds ?? []).filter(Boolean), paid: x.paid ?? 0, refunded: x.refunded ?? 0 });
const toMe = (): Me | null => awsMe && ({ id: awsMe.owner, email: awsMe.isSuper ? '' : awsMe.email, name: awsMe.isSuper ? (document.documentElement.dataset.site === 'admin' ? 'Admin' : 'Client') : awsMe.name, phone: awsMe.phone, roles: awsMe.groups, isSuper: awsMe.isSuper, isHallAdmin: awsMe.isHallAdmin, isAdmin: awsMe.isAdmin, canWrite: true, registered: true });
const unwrap = (r: any) => { if (r?.errors?.length) throw new Error(r.errors[0].message); return r?.data; };
const urlCache = new Map<string, string>();

export async function awsStore(): Promise<Store | null> {
  if (!(await connect())) return null;
  await loadMe();
  // Cognito names → the names signInWithRedirect expects.
  const NAMES: Record<string, string> = { GOOGLE: 'Google', SIGN_IN_WITH_APPLE: 'Apple', FACEBOOK: 'Facebook', LOGIN_WITH_AMAZON: 'Amazon' };
  const social = ((outputs?.auth?.oauth?.identity_providers ?? []) as string[]).map((p) => NAMES[p]).filter(Boolean);
  // Coming back from Google / Apple / Facebook / Amazon: Amplify finishes the sign-in, then the portal refreshes.
  Hub.listen('auth', async ({ payload }) => {
    if (payload.event === 'signInWithRedirect') { await s.refreshMe(true); dispatchEvent(new CustomEvent('shaadi:auth', { detail: 'in' })); }
    if (payload.event === 'signInWithRedirect_failure') dispatchEvent(new CustomEvent('shaadi:auth', { detail: 'failed' }));
  });
  const s: Store = {
    kind: 'aws', me: toMe(),
    features: { passwordAuth: true, onlinePay: !!outputs?.custom?.razorpayEnabled, email: true, manageRoles: true },
    async refreshMe(force) { await loadMe(force); s.me = toMe(); return s.me; },
    async signOut() { await signOut(); clearMe(); s.me = null; },
    social,
    async socialSignIn(provider) { await signInWithRedirect({ provider: provider as any }); },

    async listHalls() { return (await listAll((o) => client.models.Hall.list({ ...o, ...readMode() }))).map((x) => clean<Hall>(x)); },
    async getHall(id) { return clean<Hall>(unwrap(await client.models.Hall.get({ id }, readMode()))); },
    async saveHall(input) { return (await ops.saveHall(input)).hall; },
    async uploadPhoto(hallId, file) {
      const path = `halls/${hallId}/${Date.now()}-${file.name.replace(/[^\w.-]/g, '_')}`;
      await uploadData({ path, data: file, options: { contentType: file.type } }).result;
      return path;
    },
    async photoUrl(path) {
      if (/^https?:/.test(path)) return path;
      if (!urlCache.has(path)) urlCache.set(path, (await getUrl({ path, options: { expiresIn: 3600 } })).url.toString());
      return urlCache.get(path)!;
    },
    async assignHallAdmin(hallId, who, remove) { await ops.assignHallAdmin(hallId, who, remove); },
    async availability(hallId, month) { return ops.hallAvailability(hallId, month); },

    async requestBooking(input) { return bk((await ops.requestBooking(input)).booking); },
    async myBookings() { return (await listAll((o) => client.models.Booking.list(o))).filter((b) => b.customerOwner === awsMe?.owner).map(bk); },
    async adminBookings() {
      const all = (await listAll((o) => client.models.Booking.list(o))).map(bk);
      return awsMe?.isSuper ? all : all.filter((b) => b.adminIds.includes(awsMe!.owner));
    },
    async getBooking(id) {
      const b = unwrap(await client.models.Booking.get({ id }));
      if (!b) return null;
      const [payments, invoices] = await Promise.all([
        listAll((o) => client.models.Payment.listPaymentByBookingId({ bookingId: id }, o)),
        listAll((o) => client.models.Invoice.listInvoiceByBookingId({ bookingId: id }, o)),
      ]);
      return { booking: bk(b), payments: payments.map((p) => clean<any>(p)), invoices: invoices.map((i) => ({ ...clean<any>(i), lines: j(i.lines) ?? [], billTo: j(i.billTo) ?? {} })) };
    },
    async setStatus(id, status, note) { await ops.setBookingStatus(id, status, note); },
    async changeDate(id, date, slot, note) { await ops.changeBookingDate(id, date, slot, note); },
    async recordPayment(a) { await ops.recordPayment(a); },
    async payOnline(b, kind) {
      const order = await ops.createPaymentOrder(b.id, kind);
      if (!(window as any).Razorpay) await new Promise<void>((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://checkout.razorpay.com/v1/checkout.js'; sc.onload = () => res(); sc.onerror = () => rej(new Error('Could not load Razorpay checkout.')); document.head.append(sc); });
      await new Promise<void>((resolve, reject) => {
        const rzp = new (window as any).Razorpay({
          key: order.keyId, order_id: order.orderId, amount: order.amount, currency: order.currency, name: order.name, description: order.description, prefill: order.prefill, theme: { color: '#c99a45' },
          handler: (r: any) => ops.verifyPayment({ bookingId: b.id, orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }).then(() => resolve(), reject),
          modal: { ondismiss: () => resolve() },
        });
        rzp.on('payment.failed', (r: any) => reject(new Error('Payment failed: ' + (r?.error?.description ?? 'please try again'))));
        rzp.open();
      });
    },
    async getInvoice(id) {
      const i = unwrap(await client.models.Invoice.get({ id }));
      if (!i) return null;
      const b = unwrap(await client.models.Booking.get({ id: i.bookingId }));
      return { invoice: { ...clean<any>(i), lines: j(i.lines) ?? [], billTo: j(i.billTo) ?? {} }, booking: b ? bk(b) : null };
    },

    async getWedding(b) { return clean((await listAll((o) => client.models.Wedding.listWeddingByBookingId({ bookingId: b.id }, o)))[0] ?? null); },
    async saveWedding(b, w) {
      const cur = (await listAll((o) => client.models.Wedding.listWeddingByBookingId({ bookingId: b.id }, o)))[0];
      unwrap(cur ? await client.models.Wedding.update({ id: cur.id, ...w }) : await client.models.Wedding.create({ bookingId: b.id, hallId: b.hallId, title: `${b.brideName} & ${b.groomName}`, adminIds: b.adminIds, ...w }));
    },
    async guests(b) { return (await listAll((o) => client.models.Guest.listGuestByBookingId({ bookingId: b.id }, o))).map((g) => clean<Guest>(g)); },
    async addGuests(b, list, progress) {
      let n = 0;
      for (let i = 0; i < list.length; i += 10) {
        await Promise.all(list.slice(i, i + 10).map(async (g) => { unwrap(await client.models.Guest.create({ ...(g as any), bookingId: b.id, hallId: b.hallId, adminIds: b.adminIds })); n++; }));
        progress?.(n);
      }
      return n;
    },
    async updateGuest(_b, id, patch) { unwrap(await client.models.Guest.update({ id, ...(patch as any) })); },
    async deleteGuests(_b, ids) { for (let i = 0; i < ids.length; i += 10) await Promise.all(ids.slice(i, i + 10).map(async (id) => unwrap(await client.models.Guest.delete({ id })))); },
    async getSeating(b) {
      const p = (await listAll((o) => client.models.SeatingPlan.listSeatingPlanByBookingId({ bookingId: b.id }, o)))[0];
      return p ? { bookingId: b.id, tableCount: p.tableCount ?? 50, state: j(p.assignments), result: j(p.result), savedAt: p.updatedAt } as Seating : null;
    },
    async saveSeating(b, st) {
      const cur = (await listAll((o) => client.models.SeatingPlan.listSeatingPlanByBookingId({ bookingId: b.id }, o)))[0];
      const f = { tableCount: st.tableCount, assignments: JSON.stringify(st.state), result: JSON.stringify(st.result ?? null) };
      unwrap(cur ? await client.models.SeatingPlan.update({ id: cur.id, ...f }) : await client.models.SeatingPlan.create({ bookingId: b.id, hallId: b.hallId, adminIds: b.adminIds, name: 'Seating plan', ...f }));
    },
    async solve(payload, onStep) {
      const { executionArn } = await ops.reseat(payload);
      for (let i = 0; i < 120; i++) {
        await new Promise((r) => setTimeout(r, 800));
        const r = await ops.reseatStatus(executionArn);
        onStep(r.steps ?? []);
        if (r.status !== 'RUNNING') return { engine: 'the live workflow', steps: r.steps ?? [], status: r.status, output: r.output, error: r.cause ?? r.error ?? undefined };
      }
      throw new Error('The seating workflow is taking too long. Try again.');
    },

    async notifications() { return (await listAll((o) => client.models.Notification.list(o))).map((n) => clean<any>(n)); },
    async markRead(ids) { await Promise.all(ids.map((id) => client.models.Notification.update({ id, read: true }))); },
    async stats() { return ops.dashboardStats(); },
    async payments() {
      const [ps, bs] = await Promise.all([listAll((o) => client.models.Payment.list(o)), s.adminBookings()]);
      return ps.filter((p) => p.status !== 'CREATED').map((p) => ({ ...clean<any>(p), booking: bs.find((b) => b.id === p.bookingId) }));
    },
    async audit() { return (await listAll((o) => client.models.AuditLog.list(o))).map((a) => ({ ...clean<any>(a), details: j(a.details) })); },
    async users() { return (await ops.listUsers()).users.map((u: any) => ({ email: u.email, name: u.name, roles: u.groups, created: u.created, status: u.status })); },
    async setRole(email, role) { await ops.setUserRole(email, role); },
  };
  return s;
}
