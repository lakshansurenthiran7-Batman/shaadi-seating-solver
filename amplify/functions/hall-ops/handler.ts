// hallOps: every operation that must be checked on the server, behind the AppSync API.
import { TransactWriteCommand, UpdateCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import {
  AdminAddUserToGroupCommand, AdminRemoveUserFromGroupCommand, AdminListGroupsForUserCommand,
  CognitoIdentityProviderClient, ListUsersCommand, ListUsersInGroupCommand, type UserType,
} from '@aws-sdk/client-cognito-identity-provider';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { audit, byField, ddb, get, item, money, newId, notify, now, put, scanAll, setFields, table } from '../shared/db';
import { canChange, checkDateChange, checkPayment, invoiceNumber, lockIds, price, validateBooking, ACTIVE, type Slot, type Status } from '../shared/booking-rules';

const cognito = new CognitoIdentityProviderClient({});
const POOL = () => process.env.USER_POOL_ID!;

type Caller = { owner: string; sub: string; email: string; groups: string[]; isSuper: boolean; isHallAdmin: boolean };
class UserError extends Error {}

function caller(event: any): Caller {
  const id = event?.identity;
  if (!id?.sub) throw new UserError('Please sign in first.');
  const groups: string[] = id.groups ?? id.claims?.['cognito:groups'] ?? [];
  return {
    owner: `${id.sub}::${id.username}`, sub: id.sub, email: String(id.claims?.email ?? ''), groups,
    isSuper: groups.includes('SUPER_ADMIN'), isHallAdmin: groups.includes('HALL_ADMIN'),
  };
}
const isAdminOf = (c: Caller, rec: { adminIds?: string[] | null }) => c.isSuper || (c.isHallAdmin && (rec.adminIds ?? []).includes(c.owner));
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // India date
const pushHistory = (b: any, entry: Record<string, unknown>) => [...(Array.isArray(b.history) ? b.history : typeof b.history === 'string' ? JSON.parse(b.history) : []), { at: now(), ...entry }];

// ---------- Bookings ----------

async function requestBooking(c: Caller, input: any) {
  const raw = typeof input === 'string' ? JSON.parse(input) : input;
  const hall = raw?.hallId ? await get('Hall', String(raw.hallId)) : null;
  const v = validateBooking({ ...raw, customerEmail: raw?.customerEmail || c.email }, today(), hall);
  if (!hall) v.errors.unshift('That hall does not exist.');
  if (!v.ok || !hall) throw new UserError(v.errors.join(' '));
  const b = v.value;

  // Availability: the slot must not be held by an approved or confirmed booking.
  for (const lid of lockIds(hall.id, b.date, b.slot)) {
    if (await get('SlotLock', lid)) throw new UserError('That date and time slot is already booked at this hall. Please choose another.');
  }
  // No duplicate requests from the same customer for the same hall, date and slot.
  const mine = await byField('Booking', 'customerOwner', c.owner);
  if (mine.some((x) => x.hallId === hall.id && x.date === b.date && x.slot === b.slot && ['PENDING', ...ACTIVE].includes(x.status)))
    throw new UserError('You already have a request for this hall, date and slot.');

  const { total, advanceDue } = price(hall, b.slot);
  const booking = item('Booking', {
    ...b, hallName: hall.name, customerOwner: c.owner, status: 'PENDING', total, advanceDue, paid: 0, refunded: 0,
    adminIds: hall.adminIds ?? [], history: [{ at: now(), status: 'PENDING', by: c.email, note: 'Booking requested' }],
  });
  await put('Booking', booking);
  await put('Wedding', item('Wedding', {
    bookingId: booking.id, hallId: hall.id, title: `${b.brideName} & ${b.groomName}`, brideName: b.brideName, groomName: b.groomName,
    contactName: b.customerName, contactPhone: b.phone, adminIds: hall.adminIds ?? [], owner: c.owner,
  }));
  const when = `${b.date} (${b.slot.replace('_', ' ').toLowerCase()})`;
  await notify({ owner: c.owner, email: b.customerEmail, phone: b.phone, kind: 'BOOKING_REQUESTED', bookingId: booking.id,
    title: `Booking request received: ${hall.name}`,
    body: `We have your request for ${hall.name} on ${when} for ${b.brideName} & ${b.groomName}. Total ${money(total)}, advance ${money(advanceDue)} after approval. We'll email you when the hall replies.` });
  await notify({ email: hall.adminEmails ?? [], kind: 'BOOKING_NEW', bookingId: booking.id,
    title: `New booking request: ${hall.name}, ${when}`,
    body: `${b.customerName} (${b.customerEmail}, ${b.phone}) asked for ${hall.name} on ${when}: ${b.eventType}, about ${b.guestCount} guests.\n${b.requirements ? 'Requirements: ' + b.requirements : ''}\nOpen the SHAADI admin panel to approve or reject it.` });
  for (const ownerId of hall.adminIds ?? []) await put('Notification', item('Notification', { userOwner: ownerId, title: `New booking request: ${hall.name}`, body: `${b.brideName} & ${b.groomName}, ${when}`, kind: 'BOOKING_NEW', bookingId: booking.id, read: false }));
  await audit(c, 'BOOKING_REQUESTED', booking.id, { hallId: hall.id, date: b.date, slot: b.slot }, hall);
  return { booking };
}

async function setBookingStatus(c: Caller, bookingId: string, status: Status, note?: string) {
  const b = await get('Booking', bookingId);
  if (!b) throw new UserError('Booking not found.');
  const admin = isAdminOf(c, b), owner = b.customerOwner === c.owner;
  if (!admin && !owner) throw new UserError('You cannot change this booking.');
  const err = canChange(b.status, status, admin ? 'ADMIN' : 'OWNER');
  if (err) throw new UserError(err);
  const hall = await get('Hall', b.hallId);
  const locks = lockIds(b.hallId, b.date, b.slot as Slot);
  const history = pushHistory(b, { status, by: c.email, note: note ?? '' });
  const t = now();

  if (status === 'APPROVED') {
    // Taking the slot and approving happen together, so two overlapping requests can never both be approved.
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: [
        { Update: { TableName: table('Booking'), Key: { id: b.id }, ConditionExpression: '#s = :from',
          UpdateExpression: 'SET #s = :to, history = :h, adminNote = :n, updatedAt = :t',
          ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':from': b.status, ':to': status, ':h': history, ':n': note ?? '', ':t': t } } },
        ...locks.map((id) => ({ Put: { TableName: table('SlotLock'), ConditionExpression: 'attribute_not_exists(id)',
          Item: { id, hallId: b.hallId, date: b.date, half: id.split('#')[2], bookingId: b.id, __typename: 'SlotLock', createdAt: t, updatedAt: t } } })),
      ] }));
    } catch (e: any) {
      if (e?.name === 'TransactionCanceledException') throw new UserError('This slot is already taken by another approved booking, or the booking changed. Refresh and try again.');
      throw e;
    }
  } else {
    await ddb.send(new UpdateCommand({ TableName: table('Booking'), Key: { id: b.id }, ConditionExpression: '#s = :from',
      UpdateExpression: 'SET #s = :to, history = :h, adminNote = :n, updatedAt = :t',
      ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':from': b.status, ':to': status, ':h': history, ':n': note ?? b.adminNote ?? '', ':t': t } }));
    if (status === 'CANCELLED' || status === 'REJECTED') {
      for (const id of locks) {
        await ddb.send(new DeleteCommand({ TableName: table('SlotLock'), Key: { id }, ConditionExpression: 'attribute_not_exists(id) OR bookingId = :b', ExpressionAttributeValues: { ':b': b.id } })).catch(() => {});
      }
    }
  }

  const words: Record<string, string> = {
    APPROVED: `approved. Please pay the advance of ${money(b.advanceDue)} to confirm it.`,
    REJECTED: 'not accepted by the hall.',
    CONFIRMED: 'confirmed.',
    CANCELLED: 'cancelled.' + ((b.paid ?? 0) - (b.refunded ?? 0) > 0 ? ' Any refund due will be shown in your payments.' : ''),
    COMPLETED: 'marked as completed. Thank you for celebrating with us.',
  };
  const title = `Booking ${status.toLowerCase()}: ${b.hallName}, ${b.date}`;
  const body = `Your booking for ${b.brideName} & ${b.groomName} at ${b.hallName} on ${b.date} was ${words[status]}${note ? `\nNote from the hall: ${note}` : ''}`;
  await notify({ owner: b.customerOwner, email: b.customerEmail, phone: b.phone, kind: `BOOKING_${status}`, bookingId: b.id, title, body });
  if (!admin) await notify({ email: hall?.adminEmails ?? [], kind: 'BOOKING_CANCELLED', bookingId: b.id, title: `Customer cancelled: ${b.hallName}, ${b.date}`, body: `${b.customerName} cancelled the booking for ${b.date}.` });
  await audit(c, `BOOKING_${status}`, b.id, { from: b.status, to: status, note }, hall ?? { id: b.hallId, adminIds: b.adminIds });
  return { booking: { ...b, status, history } };
}

/** Moves a wedding to a new date or slot. For approved bookings the old slot is freed and the new one taken in one step. */
async function changeBookingDate(c: Caller, bookingId: string, date: string, slot: Slot, note?: string) {
  const b = await get('Booking', bookingId);
  if (!b) throw new UserError('Booking not found.');
  const admin = isAdminOf(c, b), owner = b.customerOwner === c.owner;
  if (!admin && !owner) throw new UserError('You cannot change this booking.');
  const hall = await get('Hall', b.hallId);
  const err = checkDateChange(b, date, slot, today(), admin ? 'ADMIN' : 'OWNER', hall);
  if (err) throw new UserError(err);
  const oldLocks = lockIds(b.hallId, b.date, b.slot as Slot), newLocks = lockIds(b.hallId, date, slot);
  for (const id of newLocks) { const l = await get('SlotLock', id); if (l && l.bookingId !== b.id) throw new UserError('That date and slot is already booked at this hall.'); }
  const p = hall ? price(hall, slot) : { total: b.total, advanceDue: b.advanceDue };
  const t = now();
  const history = pushHistory(b, { by: c.email, note: `Date changed from ${b.date} (${String(b.slot).replace('_', ' ').toLowerCase()}) to ${date} (${slot.replace('_', ' ').toLowerCase()})${note ? ': ' + note : ''}` });
  const active = ACTIVE.includes(b.status);
  try {
    await ddb.send(new TransactWriteCommand({ TransactItems: [
      { Update: { TableName: table('Booking'), Key: { id: b.id }, ConditionExpression: '#s = :st AND #d = :od',
        UpdateExpression: 'SET #d = :nd, slot = :ns, total = :tot, advanceDue = :adv, history = :h, updatedAt = :t',
        ExpressionAttributeNames: { '#s': 'status', '#d': 'date' }, ExpressionAttributeValues: { ':st': b.status, ':od': b.date, ':nd': date, ':ns': slot, ':tot': p.total, ':adv': p.advanceDue, ':h': history, ':t': t } } },
      ...(active ? oldLocks.filter((id) => !newLocks.includes(id)).map((id) => ({ Delete: { TableName: table('SlotLock'), Key: { id }, ConditionExpression: 'bookingId = :b', ExpressionAttributeValues: { ':b': b.id } } })) : []),
      ...(active ? newLocks.filter((id) => !oldLocks.includes(id)).map((id) => ({ Put: { TableName: table('SlotLock'), ConditionExpression: 'attribute_not_exists(id)', Item: { id, hallId: b.hallId, date, half: id.split('#')[2], bookingId: b.id, __typename: 'SlotLock', createdAt: t, updatedAt: t } } })) : []),
    ] }));
  } catch (e: any) {
    if (e?.name === 'TransactionCanceledException') throw new UserError('That slot was just taken, or the booking changed. Refresh and try again.');
    throw e;
  }
  const msg = `${b.brideName} & ${b.groomName} at ${b.hallName} is now on ${date} (${slot.replace('_', ' ').toLowerCase()}).${p.total !== b.total ? ` New total: ${money(p.total)}.` : ''}${note ? `\nNote: ${note}` : ''}`;
  await notify({ owner: b.customerOwner, email: b.customerEmail, phone: b.phone, kind: 'BOOKING_DATE', bookingId: b.id, title: `Wedding date changed to ${date}`, body: msg });
  if (!admin) await notify({ email: hall?.adminEmails ?? [], kind: 'BOOKING_DATE', bookingId: b.id, title: `Customer moved a request to ${date}`, body: msg });
  await audit(c, 'BOOKING_DATE_CHANGED', b.id, { from: `${b.date} ${b.slot}`, to: `${date} ${slot}`, note }, hall ?? { id: b.hallId, adminIds: b.adminIds });
  return { booking: { ...b, date, slot, total: p.total, advanceDue: p.advanceDue, history } };
}

// ---------- Payments ----------

async function applyPayment(b: any, p: { kind: string; amount: number; method: string; reference: string; gateway: string; gatewayOrderId?: string; recordedBy: string; paymentId?: string }) {
  const err = checkPayment(b, p.kind, p.amount);
  if (err) throw new UserError(err);
  const refund = p.kind === 'REFUND';
  const paymentId = p.paymentId ?? newId();
  const inv = refund ? null : item('Invoice', {
    bookingId: b.id, hallId: b.hallId, paymentId, customerOwner: b.customerOwner, adminIds: b.adminIds ?? [],
    number: invoiceNumber(new Date(), paymentId.replace(/-/g, '')), amount: p.amount, issuedAt: now(),
    billTo: { name: b.customerName, email: b.customerEmail, phone: b.phone, couple: `${b.brideName} & ${b.groomName}` },
    lines: [
      { label: `${b.hallName}: ${b.eventType ?? 'Wedding'} on ${b.date} (${String(b.slot).replace('_', ' ').toLowerCase()})`, amount: b.total },
      { label: `Paid before this receipt`, amount: -(b.paid ?? 0) },
      { label: `${p.kind === 'ADVANCE' ? 'Advance' : 'Balance'} paid now (${p.method}${p.reference ? ', ref ' + p.reference : ''})`, amount: -p.amount },
      { label: 'Balance still due', amount: Math.max(0, b.total - (b.paid ?? 0) - p.amount) },
    ],
  });
  const t = now();
  const payment = { ...item('Payment', {
    bookingId: b.id, hallId: b.hallId, customerOwner: b.customerOwner, adminIds: b.adminIds ?? [], kind: p.kind, amount: p.amount,
    status: refund ? 'REFUNDED' : 'CAPTURED', method: p.method, reference: p.reference, gateway: p.gateway, gatewayOrderId: p.gatewayOrderId,
    recordedBy: p.recordedBy, invoiceId: inv?.id }), id: paymentId };
  const paid = (b.paid ?? 0) + (refund ? 0 : p.amount), refunded = (b.refunded ?? 0) + (refund ? p.amount : 0);
  const confirm = !refund && b.status === 'APPROVED' && paid + 0.001 >= b.advanceDue;
  const history = pushHistory(b, { payment: `${p.kind} ${money(p.amount)}`, by: p.recordedBy, ...(confirm ? { status: 'CONFIRMED', note: 'Advance received' } : {}) });
  // The amount check and the update are one conditional write, so a double click cannot pay twice past the total.
  await ddb.send(new TransactWriteCommand({ TransactItems: [
    { Update: { TableName: table('Booking'), Key: { id: b.id }, ConditionExpression: 'paid = :oldPaid AND refunded = :oldRef',
      UpdateExpression: 'SET paid = :paid, refunded = :ref, history = :h, updatedAt = :t' + (confirm ? ', #s = :conf' : ''),
      ExpressionAttributeNames: confirm ? { '#s': 'status' } : undefined,
      ExpressionAttributeValues: { ':oldPaid': b.paid ?? 0, ':oldRef': b.refunded ?? 0, ':paid': paid, ':ref': refunded, ':h': history, ':t': t, ...(confirm ? { ':conf': 'CONFIRMED' } : {}) } } },
    { Put: { TableName: table('Payment'), Item: payment, ConditionExpression: 'attribute_not_exists(id)' } },
    ...(inv ? [{ Put: { TableName: table('Invoice'), Item: inv } }] : []),
  ] })).catch((e: any) => {
    if (e?.name === 'TransactionCanceledException') throw new UserError('This booking was just updated by someone else. Refresh and try again.');
    throw e;
  });
  const title = refund ? `Refund of ${money(p.amount)} recorded` : `Payment received: ${money(p.amount)}`;
  const body = refund
    ? `A refund of ${money(p.amount)} for your booking at ${b.hallName} on ${b.date} has been recorded (${p.method}${p.reference ? ', ref ' + p.reference : ''}).`
    : `We received ${money(p.amount)} for ${b.brideName} & ${b.groomName} at ${b.hallName} on ${b.date}. Invoice ${inv!.number}. Balance due: ${money(Math.max(0, b.total - paid))}.${confirm ? '\nYour booking is now confirmed.' : ''}`;
  await notify({ owner: b.customerOwner, email: b.customerEmail, phone: b.phone, kind: refund ? 'REFUND' : 'PAYMENT', bookingId: b.id, title, body });
  return { payment, invoice: inv, booking: { ...b, paid, refunded, status: confirm ? 'CONFIRMED' : b.status } };
}

async function recordPayment(c: Caller, a: any) {
  const b = await get('Booking', a.bookingId);
  if (!b) throw new UserError('Booking not found.');
  if (!isAdminOf(c, b)) throw new UserError('Only this hall’s admins can record payments.');
  const method = String(a.method ?? 'Cash').slice(0, 40), reference = String(a.reference ?? '').slice(0, 80);
  const r = await applyPayment(b, { kind: String(a.kind), amount: Number(a.amount), method, reference, gateway: 'MANUAL', recordedBy: c.email });
  await audit(c, `PAYMENT_${a.kind}`, b.id, { amount: Number(a.amount), method, reference }, { id: b.hallId, adminIds: b.adminIds });
  return r;
}

const rzpKeys = () => ({ id: process.env.RAZORPAY_KEY_ID ?? '', secret: process.env.RAZORPAY_KEY_SECRET ?? '' });

async function createPaymentOrder(c: Caller, bookingId: string, kind: string) {
  const { id, secret } = rzpKeys();
  if (!id || !secret) throw new UserError('Online payment is not switched on yet. Please pay the hall directly; the hall will record your payment.');
  const b = await get('Booking', bookingId);
  if (!b || b.customerOwner !== c.owner) throw new UserError('Booking not found.');
  const due = kind === 'ADVANCE' ? Math.max(0, b.advanceDue - (b.paid ?? 0)) : Math.max(0, b.total - (b.paid ?? 0));
  const err = checkPayment(b, kind, due);
  if (err) throw new UserError(due <= 0 ? 'Nothing is due right now.' : err);
  const r = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'content-type': 'application/json' },
    body: JSON.stringify({ amount: Math.round(due * 100), currency: 'INR', receipt: b.id.slice(0, 40), notes: { bookingId: b.id, kind } }),
  });
  const order: any = await r.json();
  if (!r.ok) throw new UserError('Razorpay could not create the order: ' + (order?.error?.description ?? r.status));
  await put('Payment', item('Payment', { bookingId: b.id, hallId: b.hallId, customerOwner: b.customerOwner, adminIds: b.adminIds ?? [], kind, amount: due, status: 'CREATED', gateway: 'RAZORPAY', gatewayOrderId: order.id, method: 'Razorpay', recordedBy: c.email }));
  return { keyId: id, orderId: order.id, amount: order.amount, currency: 'INR', name: 'SHAADI', description: `${kind === 'ADVANCE' ? 'Advance' : 'Balance'} for ${b.hallName}, ${b.date}`, prefill: { name: b.customerName, email: b.customerEmail, contact: b.phone } };
}

export const verifyCheckoutSignature = (orderId: string, paymentId: string, signature: string, secret: string) => {
  const want = createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
  return want.length === signature.length && timingSafeEqual(Buffer.from(want), Buffer.from(signature));
};

/** Never trusts the browser: checks the checkout signature, then asks Razorpay itself whether the payment was captured. */
async function verifyPayment(c: Caller, a: any) {
  const { id, secret } = rzpKeys();
  if (!id || !secret) throw new UserError('Online payment is not switched on.');
  if (!verifyCheckoutSignature(String(a.orderId), String(a.paymentId), String(a.signature), secret)) throw new UserError('Payment signature did not match. Nothing was recorded.');
  const pending = (await byField('Payment', 'gatewayOrderId', String(a.orderId)))[0];
  if (!pending || pending.bookingId !== a.bookingId || pending.customerOwner !== c.owner) throw new UserError('Unknown payment order.');
  if (pending.status === 'CAPTURED') return { alreadyRecorded: true };
  const r = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(a.paymentId)}`, { headers: { authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64') } });
  const pay: any = await r.json();
  if (!r.ok || pay.order_id !== a.orderId || !['captured', 'authorized'].includes(pay.status)) throw new UserError('Razorpay has not confirmed this payment yet.');
  const b = await get('Booking', pending.bookingId);
  const out = await applyPayment(b, { kind: pending.kind, amount: pay.amount / 100, method: `Razorpay ${pay.method ?? ''}`.trim(), reference: pay.id, gateway: 'RAZORPAY', gatewayOrderId: a.orderId, recordedBy: c.email });
  await ddb.send(new DeleteCommand({ TableName: table('Payment'), Key: { id: pending.id } }));
  return out;
}

// ---------- Halls and admins ----------

const HALL_FIELDS = ['name', 'description', 'address', 'city', 'capacity', 'tableCount', 'seatsPerTable', 'facilities', 'photos', 'priceFullDay', 'priceHalfDay', 'advancePercent', 'enabled', 'blockedDates'];
function cleanHall(raw: any) {
  const h: Record<string, unknown> = {};
  for (const k of HALL_FIELDS) if (raw?.[k] !== undefined) h[k] = raw[k];
  const num = (k: string, min: number, max: number) => { if (h[k] === undefined || h[k] === null || h[k] === '') return; const n = Number(h[k]); if (!Number.isFinite(n) || n < min || n > max) throw new UserError(`${k} must be between ${min} and ${max}.`); h[k] = n; };
  num('capacity', 1, 10000); num('tableCount', 1, 500); num('seatsPerTable', 2, 20); num('priceFullDay', 0, 1e8); num('priceHalfDay', 0, 1e8); num('advancePercent', 0, 100);
  for (const k of ['name', 'description', 'address', 'city']) if (typeof h[k] === 'string') h[k] = (h[k] as string).trim().slice(0, k === 'description' ? 2000 : 160);
  for (const k of ['facilities', 'photos', 'blockedDates']) if (h[k] !== undefined) h[k] = (Array.isArray(h[k]) ? h[k] as unknown[] : []).map(String).slice(0, 200);
  if (h.blockedDates) h.blockedDates = (h.blockedDates as string[]).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
  if (typeof h.enabled !== 'undefined') h.enabled = !!h.enabled;
  return h;
}

async function saveHall(c: Caller, input: any) {
  const raw = typeof input === 'string' ? JSON.parse(input) : input;
  const fields = cleanHall(raw);
  if (raw?.id) {
    const hall = await get('Hall', String(raw.id));
    if (!hall) throw new UserError('Hall not found.');
    if (!isAdminOf(c, hall)) throw new UserError('You can only edit halls you manage.');
    await setFields('Hall', hall.id, fields);
    await audit(c, 'HALL_UPDATED', hall.id, fields, hall);
    return { hall: { ...hall, ...fields } };
  }
  if (!c.isSuper) throw new UserError('Only the super admin can add halls.');
  if (!fields.name || !fields.capacity || fields.priceFullDay === undefined) throw new UserError('A new hall needs a name, capacity and full-day price.');
  const hall = item('Hall', { enabled: true, advancePercent: 25, tableCount: 50, seatsPerTable: 10, facilities: [], photos: [], blockedDates: [], adminIds: [], adminEmails: [], ...fields });
  await put('Hall', hall);
  await audit(c, 'HALL_CREATED', hall.id, fields, null);
  return { hall };
}

async function findUser(email: string): Promise<UserType | null> {
  const r = await cognito.send(new ListUsersCommand({ UserPoolId: POOL(), Filter: `email = "${email.replace(/"/g, '')}"`, Limit: 1 }));
  return r.Users?.[0] ?? null;
}
const attr = (u: UserType, n: string) => u.Attributes?.find((x) => x.Name === n)?.Value ?? '';
const ownerOf = (u: UserType) => `${attr(u, 'sub')}::${u.Username}`;

async function assignHallAdmin(c: Caller, hallId: string, email: string, remove: boolean) {
  const hall = await get('Hall', hallId);
  if (!hall) throw new UserError('Hall not found.');
  const e = email.trim().toLowerCase();
  const u = await findUser(e);
  if (!u) throw new UserError(`No SHAADI account uses ${e}. Ask them to sign up first.`);
  const o = ownerOf(u);
  const ids = new Set<string>(hall.adminIds ?? []), emails = new Set<string>(hall.adminEmails ?? []);
  if (remove) { ids.delete(o); emails.delete(e); } else { ids.add(o); emails.add(e); }
  const adminIds = [...ids];
  await setFields('Hall', hallId, { adminIds, adminEmails: [...emails] });
  if (!remove) await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: POOL(), Username: u.Username!, GroupName: 'HALL_ADMIN' }));
  else {
    const others = (await scanAll('Hall')).filter((h) => h.id !== hallId && (h.adminIds ?? []).includes(o));
    if (!others.length) await cognito.send(new AdminRemoveUserFromGroupCommand({ UserPoolId: POOL(), Username: u.Username!, GroupName: 'HALL_ADMIN' }));
  }
  // Give the hall's admins access to every record of this hall.
  for (const m of ['Booking', 'Wedding', 'Guest', 'SeatingPlan', 'Payment', 'Invoice', 'GuestGroup'] as const) {
    const rows = m === 'GuestGroup' ? [] : await byField(m, 'hallId', hallId);
    for (const r of rows) await setFields(m, r.id, { adminIds });
  }
  await audit(c, remove ? 'HALL_ADMIN_REMOVED' : 'HALL_ADMIN_ADDED', hallId, { email: e }, { id: hallId, adminIds });
  if (!remove) await notify({ owner: o, email: e, kind: 'ROLE', title: `You now manage ${hall.name} on SHAADI`, body: `You were made an admin of ${hall.name}. Sign out and sign in again to open the hall admin panel.` });
  return { adminIds, adminEmails: [...emails] };
}

async function setUserRole(c: Caller, email: string, role: string) {
  if (!['SUPER_ADMIN', 'CUSTOMER'].includes(role)) throw new UserError('Use the hall page to make someone a hall admin.');
  const u = await findUser(email.trim().toLowerCase());
  if (!u) throw new UserError('No account uses that email.');
  if (ownerOf(u) === c.owner && role !== 'SUPER_ADMIN') throw new UserError('You cannot remove your own super admin access.');
  if (role === 'SUPER_ADMIN') await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: POOL(), Username: u.Username!, GroupName: 'SUPER_ADMIN' }));
  else await cognito.send(new AdminRemoveUserFromGroupCommand({ UserPoolId: POOL(), Username: u.Username!, GroupName: 'SUPER_ADMIN' })).catch(() => {});
  await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: POOL(), Username: u.Username!, GroupName: 'CUSTOMER' })).catch(() => {});
  await audit(c, 'ROLE_CHANGED', attr(u, 'email'), { role }, null);
  return { ok: true };
}

async function listUsers() {
  const users: any[] = [];
  let PaginationToken: string | undefined;
  do {
    const r = await cognito.send(new ListUsersCommand({ UserPoolId: POOL(), PaginationToken, Limit: 60 }));
    for (const u of r.Users ?? []) {
      const g = await cognito.send(new AdminListGroupsForUserCommand({ UserPoolId: POOL(), Username: u.Username! }));
      users.push({ email: attr(u, 'email'), name: attr(u, 'name'), verified: attr(u, 'email_verified') === 'true', status: u.UserStatus, enabled: u.Enabled, created: u.UserCreateDate?.toISOString(), groups: (g.Groups ?? []).map((x) => x.GroupName) });
    }
    PaginationToken = r.PaginationToken;
  } while (PaginationToken && users.length < 2000);
  return { users };
}

async function countGroup(g: string) {
  let n = 0, NextToken: string | undefined;
  do { const r = await cognito.send(new ListUsersInGroupCommand({ UserPoolId: POOL(), GroupName: g, NextToken, Limit: 60 })); n += r.Users?.length ?? 0; NextToken = r.NextToken; } while (NextToken);
  return n;
}

async function dashboardStats(c: Caller) {
  const allHalls = await scanAll('Hall');
  const halls = c.isSuper ? allHalls : allHalls.filter((h) => (h.adminIds ?? []).includes(c.owner));
  const ids = new Set(halls.map((h) => h.id));
  const bookings = (await scanAll('Booking')).filter((b) => ids.has(b.hallId));
  const payments = (await scanAll('Payment')).filter((p) => ids.has(p.hallId));
  const t = today();
  const live = bookings.filter((b) => ['APPROVED', 'CONFIRMED', 'COMPLETED'].includes(b.status));
  const revenue = payments.filter((p) => p.status === 'CAPTURED').reduce((s, p) => s + p.amount, 0) - payments.filter((p) => p.status === 'REFUNDED').reduce((s, p) => s + p.amount, 0);
  const pendingPayments = live.filter((b) => b.status !== 'COMPLETED').reduce((s, b) => s + Math.max(0, b.total - (b.paid ?? 0)), 0);
  const months: string[] = [];
  const d0 = new Date(t + 'T00:00:00Z'); d0.setUTCDate(1); d0.setUTCMonth(d0.getUTCMonth() - 5);
  for (let i = 0; i < 12; i++) { const d = new Date(d0); d.setUTCMonth(d0.getUTCMonth() + i); months.push(d.toISOString().slice(0, 7)); }
  const monthly = months.map((m) => ({
    month: m,
    bookings: bookings.filter((b) => b.date?.startsWith(m) && b.status !== 'REJECTED' && b.status !== 'CANCELLED').length,
    revenue: payments.filter((p) => p.createdAt?.startsWith(m)).reduce((s, p) => s + (p.status === 'CAPTURED' ? p.amount : p.status === 'REFUNDED' ? -p.amount : 0), 0),
  }));
  const statusCounts: Record<string, number> = {};
  for (const b of bookings) statusCounts[b.status] = (statusCounts[b.status] ?? 0) + 1;
  // Occupancy: share of the next 90 days each hall is booked (a full day counts as two halves).
  const in90 = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const occupancy = halls.map((h) => {
    const halvesBooked = live.filter((b) => b.hallId === h.id && b.date >= t && b.date <= in90).reduce((s, b) => s + (b.slot === 'FULL_DAY' ? 2 : 1), 0);
    return { hallId: h.id, name: h.name, percent: Math.round((halvesBooked / 180) * 1000) / 10 };
  });
  return {
    scope: c.isSuper ? 'ALL' : 'MY_HALLS',
    totals: {
      halls: halls.length, bookings: bookings.length,
      pending: bookings.filter((b) => b.status === 'PENDING').length,
      confirmed: bookings.filter((b) => b.status === 'CONFIRMED').length,
      upcoming: live.filter((b) => b.date >= t && b.status !== 'COMPLETED').length,
      customers: c.isSuper ? await countGroup('CUSTOMER') : new Set(bookings.map((b) => b.customerOwner)).size,
      revenue, pendingPayments,
    },
    monthly, statusCounts, occupancy,
    upcoming: live.filter((b) => b.date >= t && b.status !== 'COMPLETED').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8)
      .map((b) => ({ id: b.id, date: b.date, slot: b.slot, hallName: b.hallName, couple: `${b.brideName} & ${b.groomName}`, status: b.status })),
  };
}

async function hallAvailability(hallId: string, month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new UserError('month must look like 2027-01');
  const locks = await byField('SlotLock', 'hallId', hallId);
  const hall = await get('Hall', hallId);
  const taken: Record<string, string[]> = {};
  for (const l of locks) if (String(l.date).startsWith(month)) (taken[l.date] ??= []).push(l.half);
  return { taken, blocked: (hall?.blockedDates ?? []).filter((d: string) => d.startsWith(month)) };
}

// ---------- Router ----------

export const handler = async (event: any) => {
  const f = event?.info?.fieldName as string;
  const a = event?.arguments ?? {};
  try {
    if (f === 'hallAvailability') return await hallAvailability(String(a.hallId), String(a.month));
    const c = caller(event);
    switch (f) {
      case 'requestBooking': return await requestBooking(c, a.input);
      case 'setBookingStatus': return await setBookingStatus(c, String(a.bookingId), String(a.status) as Status, a.note ? String(a.note).slice(0, 500) : undefined);
      case 'changeBookingDate': return await changeBookingDate(c, String(a.bookingId), String(a.date), String(a.slot) as Slot, a.note ? String(a.note).slice(0, 300) : undefined);
      case 'recordPayment': return await recordPayment(c, a);
      case 'createPaymentOrder': return await createPaymentOrder(c, String(a.bookingId), String(a.kind));
      case 'verifyPayment': return await verifyPayment(c, a);
      case 'saveHall': return await saveHall(c, a.input);
      case 'assignHallAdmin': if (!c.isSuper) throw new UserError('Super admin only.'); return await assignHallAdmin(c, String(a.hallId), String(a.email), !!a.remove);
      case 'setUserRole': if (!c.isSuper) throw new UserError('Super admin only.'); return await setUserRole(c, String(a.email), String(a.role));
      case 'listUsers': if (!c.isSuper) throw new UserError('Super admin only.'); return await listUsers();
      case 'dashboardStats': if (!c.isSuper && !c.isHallAdmin) throw new UserError('Admins only.'); return await dashboardStats(c);
      default: throw new Error('Unknown operation ' + f);
    }
  } catch (e: any) {
    if (e instanceof UserError) throw new Error(e.message);
    console.error(f, e);
    throw new Error('Something went wrong on the server. Please try again.');
  }
};
