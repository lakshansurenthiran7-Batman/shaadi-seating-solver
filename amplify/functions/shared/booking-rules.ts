// Pure booking rules: validation, prices, overlap keys and status changes. Unit-tested in tests/booking-rules.test.ts.

export type Slot = 'MORNING' | 'EVENING' | 'FULL_DAY';
export type Status = 'PENDING' | 'APPROVED' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED' | 'COMPLETED';
export type Role = 'SUPER_ADMIN' | 'HALL_ADMIN' | 'CUSTOMER';

export const SLOTS: Slot[] = ['MORNING', 'EVENING', 'FULL_DAY'];
export const ACTIVE: Status[] = ['APPROVED', 'CONFIRMED'];

/** A full day holds both halves, so it clashes with a morning or an evening booking on the same date. */
export const halves = (slot: Slot) => (slot === 'MORNING' ? ['AM'] : slot === 'EVENING' ? ['PM'] : ['AM', 'PM']);
export const lockIds = (hallId: string, date: string, slot: Slot) => halves(slot).map((h) => `${hallId}#${date}#${h}`);
export const overlaps = (a: Slot, b: Slot) => halves(a).some((h) => halves(b).includes(h));

export function price(hall: { priceFullDay: number; priceHalfDay?: number | null; advancePercent?: number | null }, slot: Slot) {
  const total = slot === 'FULL_DAY' ? hall.priceFullDay : hall.priceHalfDay ?? Math.round(hall.priceFullDay * 0.6);
  const pct = hall.advancePercent ?? 25;
  return { total, advanceDue: Math.round((total * pct) / 100) };
}

export type BookingInput = {
  hallId: string; brideName: string; groomName: string; customerName: string; phone: string; customerEmail: string;
  date: string; slot: Slot; eventType: string; guestCount: number; requirements?: string;
};

const clean = (v: unknown, max = 120) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);

/** Checks a customer's booking form. Returns the cleaned input or a list of problems. */
export function validateBooking(raw: any, today: string, hall?: { capacity: number; enabled?: boolean | null; blockedDates?: (string | null)[] | null } | null) {
  const errors: string[] = [];
  const v: BookingInput = {
    hallId: clean(raw?.hallId, 64),
    brideName: clean(raw?.brideName, 80),
    groomName: clean(raw?.groomName, 80),
    customerName: clean(raw?.customerName, 80),
    phone: clean(raw?.phone, 20),
    customerEmail: clean(raw?.customerEmail, 120).toLowerCase(),
    date: clean(raw?.date, 10),
    slot: clean(raw?.slot, 10) as Slot,
    eventType: clean(raw?.eventType, 40) || 'Wedding',
    guestCount: Math.floor(Number(raw?.guestCount)),
    requirements: clean(raw?.requirements, 1000),
  };
  if (!v.hallId) errors.push('Choose a hall.');
  if (v.brideName.length < 2) errors.push("Enter the bride's name.");
  if (v.groomName.length < 2) errors.push("Enter the groom's name.");
  if (v.customerName.length < 2) errors.push('Enter your name.');
  if (!/^\+?[0-9 ()-]{10,16}$/.test(v.phone)) errors.push('Enter a phone number with at least 10 digits.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.customerEmail)) errors.push('Enter a valid email address.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || isNaN(Date.parse(v.date))) errors.push('Choose a wedding date.');
  else if (v.date < today) errors.push('The wedding date has already passed.');
  if (!SLOTS.includes(v.slot)) errors.push('Choose a time slot.');
  if (!Number.isFinite(v.guestCount) || v.guestCount < 1) errors.push('Enter the expected number of guests.');
  if (hall) {
    if (hall.enabled === false) errors.push('This hall is not taking bookings right now.');
    if (v.guestCount > hall.capacity) errors.push(`This hall seats up to ${hall.capacity} guests.`);
    if ((hall.blockedDates ?? []).includes(v.date)) errors.push('The hall is closed on that date.');
  }
  return { ok: errors.length === 0, value: v, errors };
}

/**
 * Who may move a booking to which status.
 * Admins (of that hall, or super admins): PENDING→APPROVED/REJECTED, APPROVED→CONFIRMED, CONFIRMED→COMPLETED, and cancel.
 * Customers: cancel their own booking while it is pending, approved or confirmed.
 */
export function canChange(from: Status, to: Status, who: 'ADMIN' | 'OWNER'): string | null {
  const admin: Record<Status, Status[]> = {
    PENDING: ['APPROVED', 'REJECTED', 'CANCELLED'],
    APPROVED: ['CONFIRMED', 'CANCELLED'],
    CONFIRMED: ['COMPLETED', 'CANCELLED'],
    REJECTED: [], CANCELLED: [], COMPLETED: [],
  };
  const owner: Record<Status, Status[]> = {
    PENDING: ['CANCELLED'], APPROVED: ['CANCELLED'], CONFIRMED: ['CANCELLED'], REJECTED: [], CANCELLED: [], COMPLETED: [],
  };
  const allowed = (who === 'ADMIN' ? admin : owner)[from] ?? [];
  if (allowed.includes(to)) return null;
  return `A ${from.toLowerCase()} booking cannot be changed to ${to.toLowerCase()}${who === 'OWNER' ? ' by the customer' : ''}.`;
}

/** Checks a payment against what is still owed (or, for refunds, what was paid). */
export function checkPayment(b: { total: number; paid?: number | null; refunded?: number | null; status: Status }, kind: string, amount: number) {
  const paid = b.paid ?? 0, refunded = b.refunded ?? 0;
  if (!Number.isFinite(amount) || amount <= 0) return 'Enter an amount above zero.';
  if (!['ADVANCE', 'BALANCE', 'REFUND'].includes(kind)) return 'Unknown payment type.';
  if (kind === 'REFUND') {
    if (amount > paid - refunded + 0.001) return 'A refund cannot be more than the amount paid.';
    return null;
  }
  if (!['APPROVED', 'CONFIRMED', 'COMPLETED'].includes(b.status)) return 'Payments can be taken only after the booking is approved.';
  if (amount > b.total - paid + 0.001) return `Only ${Math.round(b.total - paid)} is left to pay.`;
  return null;
}

/** Moving a wedding to another date: who may do it, and that the new date and slot are valid. */
export function checkDateChange(b: { status: Status; date: string; slot: Slot }, date: string, slot: string, today: string, who: 'ADMIN' | 'OWNER', hall?: { blockedDates?: (string | null)[] | null } | null) {
  if (!['PENDING', 'APPROVED', 'CONFIRMED'].includes(b.status)) return `A ${b.status.toLowerCase()} booking cannot be moved.`;
  if (who === 'OWNER' && b.status !== 'PENDING') return 'Once the hall has approved your booking, please ask the hall to change the date.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) return 'Choose the new date.';
  if (date < today) return 'The new date has already passed.';
  if (!SLOTS.includes(slot as Slot)) return 'Choose a time slot.';
  if (date === b.date && slot === b.slot) return 'That is already the booking’s date and slot.';
  if ((hall?.blockedDates ?? []).includes(date)) return 'The hall is closed on that date.';
  return null;
}

export const balance = (b: { total: number; paid?: number | null }) => Math.max(0, Math.round(b.total - (b.paid ?? 0)));

export function invoiceNumber(date: Date, seq: string) {
  return `SHD-${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}-${seq.slice(0, 6).toUpperCase()}`;
}
