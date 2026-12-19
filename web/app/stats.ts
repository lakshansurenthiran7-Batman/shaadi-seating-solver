// Dashboard numbers from halls, bookings and payments (the AWS back end works these out in Lambda the same way).
import type { Booking, Hall, Payment } from './store';
import { todayIST } from './ui';

export function computeStats(halls: Hall[], bookings: Booking[], payments: Payment[], customers: number, all: boolean) {
  const t = todayIST();
  const live = bookings.filter((b) => ['APPROVED', 'CONFIRMED', 'COMPLETED'].includes(b.status));
  const captured = payments.filter((p) => p.status === 'CAPTURED').reduce((s, p) => s + p.amount, 0);
  const refunded = payments.filter((p) => p.status === 'REFUNDED').reduce((s, p) => s + p.amount, 0);
  const months: string[] = [];
  const d0 = new Date(t + 'T00:00:00Z'); d0.setUTCDate(1); d0.setUTCMonth(d0.getUTCMonth() - 5);
  for (let i = 0; i < 12; i++) { const d = new Date(d0); d.setUTCMonth(d0.getUTCMonth() + i); months.push(d.toISOString().slice(0, 7)); }
  const statusCounts: Record<string, number> = {};
  for (const b of bookings) statusCounts[b.status] = (statusCounts[b.status] ?? 0) + 1;
  const in90 = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  return {
    scope: all ? 'ALL' : 'MY_HALLS',
    totals: {
      halls: halls.length, bookings: bookings.length,
      pending: bookings.filter((b) => b.status === 'PENDING').length,
      confirmed: bookings.filter((b) => b.status === 'CONFIRMED').length,
      upcoming: live.filter((b) => b.date >= t && b.status !== 'COMPLETED').length,
      customers, revenue: captured - refunded,
      pendingPayments: live.filter((b) => b.status !== 'COMPLETED').reduce((s, b) => s + Math.max(0, b.total - (b.paid ?? 0)), 0),
    },
    monthly: months.map((m) => ({
      month: m,
      bookings: bookings.filter((b) => b.date?.startsWith(m) && !['REJECTED', 'CANCELLED'].includes(b.status)).length,
      revenue: payments.filter((p) => p.createdAt?.startsWith(m)).reduce((s, p) => s + (p.status === 'CAPTURED' ? p.amount : p.status === 'REFUNDED' ? -p.amount : 0), 0),
    })),
    statusCounts,
    occupancy: halls.map((h) => ({ hallId: h.id, name: h.name, percent: Math.round((live.filter((b) => b.hallId === h.id && b.date >= t && b.date <= in90).reduce((s, b) => s + (b.slot === 'FULL_DAY' ? 2 : 1), 0) / 180) * 1000) / 10 })),
    upcoming: live.filter((b) => b.date >= t && b.status !== 'COMPLETED').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8)
      .map((b) => ({ id: b.id, date: b.date, slot: b.slot, hallName: b.hallName, couple: `${b.brideName} & ${b.groomName}`, status: b.status })),
  };
}
