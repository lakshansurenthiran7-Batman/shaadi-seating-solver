// Daily: remind couples (and hall admins) of confirmed weddings 7 days and 1 day away.
import { notify, scanAll } from '../shared/db';

export const handler = async () => {
  const ist = (d: number) => new Date(Date.now() + 5.5 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
  const targets = new Map([[ist(7), 'in one week'], [ist(1), 'tomorrow']]);
  const bookings = (await scanAll('Booking')).filter((b) => ['APPROVED', 'CONFIRMED'].includes(b.status) && targets.has(b.date));
  const halls = new Map((await scanAll('Hall')).map((h) => [h.id, h]));
  for (const b of bookings) {
    const when = targets.get(b.date);
    const due = Math.max(0, b.total - (b.paid ?? 0));
    await notify({ owner: b.customerOwner, email: b.customerEmail, phone: b.phone, kind: 'REMINDER', bookingId: b.id,
      title: `Your wedding at ${b.hallName} is ${when}`,
      body: `${b.brideName} & ${b.groomName}: ${b.hallName}, ${b.date} (${String(b.slot).replace('_', ' ').toLowerCase()}).${due ? ` Balance due: ₹${due.toLocaleString('en-IN')}.` : ''} Please finish your guest list and seating plan.` });
    await notify({ email: halls.get(b.hallId)?.adminEmails ?? [], kind: 'REMINDER', bookingId: b.id, title: `Wedding ${when}: ${b.brideName} & ${b.groomName}`, body: `${b.hallName}, ${b.date}, about ${b.guestCount} guests. Status: ${b.status}.` });
  }
  return { reminded: bookings.length };
};
