// Connection to the AWS backend: Amplify (Cognito sign-in, AppSync data, S3 photos).
import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/data';
import { fetchAuthSession, fetchUserAttributes, getCurrentUser } from 'aws-amplify/auth';
import type { Schema } from '../../amplify/data/resource';

export type Role = 'SUPER_ADMIN' | 'HALL_ADMIN' | 'CUSTOMER';
export type Me = { userId: string; owner: string; email: string; name: string; phone: string; groups: Role[]; isSuper: boolean; isHallAdmin: boolean; isAdmin: boolean };

export let outputs: any = null;
export let client: ReturnType<typeof generateClient<Schema>>;
export let me: Me | null = null;

export async function connect() {
  outputs = await fetch('./amplify_outputs.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!outputs?.auth || !outputs?.data) return false;
  Amplify.configure(outputs);
  client = generateClient<Schema>();
  return true;
}

export async function loadMe(force = false): Promise<Me | null> {
  try {
    const u = await getCurrentUser();
    const s = await fetchAuthSession({ forceRefresh: force });
    const p: any = s.tokens?.accessToken?.payload ?? {};
    const groups = (p['cognito:groups'] ?? []) as Role[];
    const a = await fetchUserAttributes();
    me = {
      userId: u.userId, owner: `${u.userId}::${u.username}`, email: a.email ?? u.signInDetails?.loginId ?? '', name: a.name ?? '', phone: a.phone_number ?? '',
      groups, isSuper: groups.includes('SUPER_ADMIN'), isHallAdmin: groups.includes('HALL_ADMIN'), isAdmin: groups.includes('SUPER_ADMIN') || groups.includes('HALL_ADMIN'),
    };
  } catch { me = null; }
  return me;
}
export const clearMe = () => { me = null; };

/** Signed-in calls use the user pool; visitors browse halls through the identity pool. */
export const readMode = () => (me ? ({ authMode: 'userPool' } as const) : ({ authMode: 'identityPool' } as const));

const unwrap = <T>(r: { data?: T | null; errors?: { message: string }[] | null }): T => {
  if (r.errors?.length) throw new Error(r.errors.map((e) => e.message).join(' '));
  return r.data as T;
};
const json = (v: any) => (typeof v === 'string' ? JSON.parse(v) : v);

/** Every page of a list call. */
export async function listAll<T>(fn: (o: { nextToken?: string | null }) => Promise<{ data: T[]; nextToken?: string | null; errors?: any }>): Promise<T[]> {
  const out: T[] = [];
  let nextToken: string | null | undefined = undefined;
  do {
    const r: any = await fn({ nextToken });
    if (r.errors?.length) throw new Error(r.errors[0].message);
    out.push(...(r.data ?? []).filter(Boolean));
    nextToken = r.nextToken;
  } while (nextToken);
  return out;
}

export const ops = {
  requestBooking: async (input: object) => json(unwrap(await client.mutations.requestBooking({ input: JSON.stringify(input) }))),
  setBookingStatus: async (bookingId: string, status: string, note?: string) => json(unwrap(await client.mutations.setBookingStatus({ bookingId, status, note }))),
  changeBookingDate: async (bookingId: string, date: string, slot: string, note?: string) => json(unwrap(await client.mutations.changeBookingDate({ bookingId, date, slot, note }))),
  recordPayment: async (a: { bookingId: string; kind: string; amount: number; method?: string; reference?: string }) => json(unwrap(await client.mutations.recordPayment(a))),
  createPaymentOrder: async (bookingId: string, kind: string) => json(unwrap(await client.mutations.createPaymentOrder({ bookingId, kind }))),
  verifyPayment: async (a: { bookingId: string; orderId: string; paymentId: string; signature: string }) => json(unwrap(await client.mutations.verifyPayment(a))),
  saveHall: async (input: object) => json(unwrap(await client.mutations.saveHall({ input: JSON.stringify(input) }))),
  assignHallAdmin: async (hallId: string, email: string, remove = false) => json(unwrap(await client.mutations.assignHallAdmin({ hallId, email, remove }))),
  setUserRole: async (email: string, role: string) => json(unwrap(await client.mutations.setUserRole({ email, role }))),
  listUsers: async () => json(unwrap(await client.queries.listUsers())),
  dashboardStats: async () => json(unwrap(await client.queries.dashboardStats())),
  hallAvailability: async (hallId: string, month: string) => json(unwrap(await client.queries.hallAvailability({ hallId, month }, readMode()))),
  reseat: async (payload: object) => json(unwrap(await client.mutations.reseat({ payload: JSON.stringify(payload) }))),
  reseatStatus: async (executionArn: string) => json(unwrap(await client.queries.reseatStatus({ executionArn }))),
};

export { unwrap, json };
