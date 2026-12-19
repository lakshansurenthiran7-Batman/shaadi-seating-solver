import { a, defineData, type ClientSchema } from '@aws-amplify/backend';
import { startReseat } from '../functions/start-reseat/resource';
import { getReseat } from '../functions/get-reseat/resource';
import { hallOps } from '../functions/hall-ops/resource';

/**
 * SHAADI data model (Amazon DynamoDB through AWS AppSync).
 *
 * Who can see what:
 *  - SUPER_ADMIN: everything.
 *  - Hall admins: records of the halls they run (their `sub::username` is listed in `adminIds`).
 *  - Customers: only their own records (`owner` / `customerOwner`).
 *  - Visitors who are not signed in: enabled halls only.
 * Bookings, approvals, payments, invoices, notifications and audit logs are written only by
 * the hallOps Lambda, which checks the caller's role first. Customers cannot edit them directly.
 */
const schema = a.schema({
  BookingStatus: a.enum(['PENDING', 'APPROVED', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'COMPLETED']),
  TimeSlot: a.enum(['MORNING', 'EVENING', 'FULL_DAY']),
  Side: a.enum(['BRIDE', 'GROOM', 'BOTH']),
  Rsvp: a.enum(['PENDING', 'CONFIRMED', 'DECLINED']),
  PaymentKind: a.enum(['ADVANCE', 'BALANCE', 'REFUND']),
  PaymentStatus: a.enum(['CREATED', 'CAPTURED', 'FAILED', 'REFUNDED']),

  Hall: a
    .model({
      name: a.string().required(),
      description: a.string(),
      address: a.string(),
      city: a.string(),
      capacity: a.integer().required(),
      tableCount: a.integer(),
      seatsPerTable: a.integer(),
      facilities: a.string().array(),
      photos: a.string().array(),
      priceFullDay: a.float().required(),
      priceHalfDay: a.float(),
      advancePercent: a.integer(),
      enabled: a.boolean(),
      blockedDates: a.string().array(),
      adminIds: a.string().array(),
      adminEmails: a.string().array(),
    })
    .authorization((allow) => [
      allow.guest().to(['read']),
      allow.authenticated().to(['read']),
      allow.group('SUPER_ADMIN'),
      allow.ownersDefinedIn('adminIds').to(['read']),
    ]),

  Booking: a
    .model({
      hallId: a.id().required(),
      hallName: a.string(),
      customerOwner: a.string(),
      customerEmail: a.email(),
      customerName: a.string(),
      phone: a.string(),
      brideName: a.string().required(),
      groomName: a.string().required(),
      date: a.date().required(),
      slot: a.ref('TimeSlot'),
      eventType: a.string(),
      guestCount: a.integer(),
      requirements: a.string(),
      status: a.ref('BookingStatus'),
      total: a.float(),
      advanceDue: a.float(),
      paid: a.float(),
      refunded: a.float(),
      adminIds: a.string().array(),
      history: a.json(),
      adminNote: a.string(),
    })
    .secondaryIndexes((index) => [index('hallId')])
    .authorization((allow) => [
      allow.ownerDefinedIn('customerOwner').to(['read']),
      allow.ownersDefinedIn('adminIds').to(['read']),
      allow.group('SUPER_ADMIN').to(['read']),
    ]),

  Wedding: a
    .model({
      bookingId: a.id().required(),
      hallId: a.id(),
      title: a.string(),
      brideName: a.string(),
      groomName: a.string(),
      ceremonies: a.string(),
      menuNotes: a.string(),
      decorNotes: a.string(),
      contactName: a.string(),
      contactPhone: a.string(),
      adminIds: a.string().array(),
      owner: a.string(),
    })
    .secondaryIndexes((index) => [index('bookingId')])
    .authorization((allow) => [
      allow.owner(),
      allow.ownersDefinedIn('adminIds').to(['read']),
      allow.group('SUPER_ADMIN'),
    ]),

  Guest: a
    .model({
      bookingId: a.id().required(),
      hallId: a.id(),
      name: a.string().required(),
      side: a.ref('Side'),
      family: a.string(),
      phone: a.string(),
      email: a.string(),
      rsvp: a.ref('Rsvp'),
      attended: a.boolean(),
      dietary: a.string(),
      elderly: a.boolean(),
      wheelchair: a.boolean(),
      keepApart: a.string(),
      lateRsvp: a.boolean(),
      tableNo: a.integer(),
      adminIds: a.string().array(),
      owner: a.string(),
    })
    .secondaryIndexes((index) => [index('bookingId')])
    .authorization((allow) => [
      allow.owner(),
      allow.ownersDefinedIn('adminIds').to(['read', 'update', 'create', 'delete']),
      allow.group('SUPER_ADMIN'),
    ]),

  GuestGroup: a
    .model({
      bookingId: a.id().required(),
      name: a.string().required(),
      side: a.ref('Side'),
      notes: a.string(),
      adminIds: a.string().array(),
      owner: a.string(),
    })
    .secondaryIndexes((index) => [index('bookingId')])
    .authorization((allow) => [
      allow.owner(),
      allow.ownersDefinedIn('adminIds').to(['read', 'update', 'create', 'delete']),
      allow.group('SUPER_ADMIN'),
    ]),

  SeatingPlan: a
    .model({
      bookingId: a.id().required(),
      hallId: a.id(),
      name: a.string(),
      tableCount: a.integer(),
      seatsPerTable: a.integer(),
      tables: a.json(),
      assignments: a.json(),
      result: a.json(),
      adminIds: a.string().array(),
      owner: a.string(),
    })
    .secondaryIndexes((index) => [index('bookingId')])
    .authorization((allow) => [
      allow.owner(),
      allow.ownersDefinedIn('adminIds').to(['read', 'update', 'create']),
      allow.group('SUPER_ADMIN'),
    ]),

  Payment: a
    .model({
      bookingId: a.id().required(),
      hallId: a.id(),
      customerOwner: a.string(),
      kind: a.ref('PaymentKind'),
      amount: a.float().required(),
      status: a.ref('PaymentStatus'),
      method: a.string(),
      reference: a.string(),
      gateway: a.string(),
      gatewayOrderId: a.string(),
      recordedBy: a.string(),
      invoiceId: a.string(),
      adminIds: a.string().array(),
    })
    .secondaryIndexes((index) => [index('bookingId')])
    .authorization((allow) => [
      allow.ownerDefinedIn('customerOwner').to(['read']),
      allow.ownersDefinedIn('adminIds').to(['read']),
      allow.group('SUPER_ADMIN').to(['read']),
    ]),

  Invoice: a
    .model({
      bookingId: a.id().required(),
      hallId: a.id(),
      paymentId: a.id(),
      customerOwner: a.string(),
      number: a.string().required(),
      amount: a.float(),
      lines: a.json(),
      billTo: a.json(),
      issuedAt: a.datetime(),
      adminIds: a.string().array(),
    })
    .secondaryIndexes((index) => [index('bookingId')])
    .authorization((allow) => [
      allow.ownerDefinedIn('customerOwner').to(['read']),
      allow.ownersDefinedIn('adminIds').to(['read']),
      allow.group('SUPER_ADMIN').to(['read']),
    ]),

  Notification: a
    .model({
      userOwner: a.string(),
      title: a.string().required(),
      body: a.string(),
      kind: a.string(),
      bookingId: a.id(),
      read: a.boolean(),
    })
    .authorization((allow) => [allow.ownerDefinedIn('userOwner').to(['read', 'update', 'delete'])]),

  AuditLog: a
    .model({
      actor: a.string(),
      actorEmail: a.string(),
      action: a.string().required(),
      target: a.string(),
      hallId: a.id(),
      details: a.json(),
      adminIds: a.string().array(),
    })
    .authorization((allow) => [allow.group('SUPER_ADMIN').to(['read']), allow.ownersDefinedIn('adminIds').to(['read'])]),

  SlotLock: a
    .model({ hallId: a.id(), date: a.date(), half: a.string(), bookingId: a.id() })
    .authorization((allow) => [allow.group('SUPER_ADMIN').to(['read'])]),

  // ---- Operations that must be checked on the server ----
  requestBooking: a.mutation().arguments({ input: a.json().required() }).returns(a.json())
    .authorization((allow) => [allow.authenticated()]).handler(a.handler.function(hallOps)),
  setBookingStatus: a.mutation().arguments({ bookingId: a.id().required(), status: a.string().required(), note: a.string() }).returns(a.json())
    .authorization((allow) => [allow.authenticated()]).handler(a.handler.function(hallOps)),
  changeBookingDate: a.mutation().arguments({ bookingId: a.id().required(), date: a.string().required(), slot: a.string().required(), note: a.string() }).returns(a.json())
    .authorization((allow) => [allow.authenticated()]).handler(a.handler.function(hallOps)),
  recordPayment: a.mutation().arguments({ bookingId: a.id().required(), kind: a.string().required(), amount: a.float().required(), method: a.string(), reference: a.string() }).returns(a.json())
    .authorization((allow) => [allow.groups(['SUPER_ADMIN', 'HALL_ADMIN'])]).handler(a.handler.function(hallOps)),
  createPaymentOrder: a.mutation().arguments({ bookingId: a.id().required(), kind: a.string().required() }).returns(a.json())
    .authorization((allow) => [allow.authenticated()]).handler(a.handler.function(hallOps)),
  verifyPayment: a.mutation().arguments({ bookingId: a.id().required(), orderId: a.string().required(), paymentId: a.string().required(), signature: a.string().required() }).returns(a.json())
    .authorization((allow) => [allow.authenticated()]).handler(a.handler.function(hallOps)),
  saveHall: a.mutation().arguments({ input: a.json().required() }).returns(a.json())
    .authorization((allow) => [allow.groups(['SUPER_ADMIN', 'HALL_ADMIN'])]).handler(a.handler.function(hallOps)),
  assignHallAdmin: a.mutation().arguments({ hallId: a.id().required(), email: a.string().required(), remove: a.boolean() }).returns(a.json())
    .authorization((allow) => [allow.group('SUPER_ADMIN')]).handler(a.handler.function(hallOps)),
  setUserRole: a.mutation().arguments({ email: a.string().required(), role: a.string().required() }).returns(a.json())
    .authorization((allow) => [allow.group('SUPER_ADMIN')]).handler(a.handler.function(hallOps)),
  listUsers: a.query().returns(a.json())
    .authorization((allow) => [allow.group('SUPER_ADMIN')]).handler(a.handler.function(hallOps)),
  dashboardStats: a.query().returns(a.json())
    .authorization((allow) => [allow.groups(['SUPER_ADMIN', 'HALL_ADMIN'])]).handler(a.handler.function(hallOps)),
  hallAvailability: a.query().arguments({ hallId: a.id().required(), month: a.string().required() }).returns(a.json())
    .authorization((allow) => [allow.authenticated(), allow.guest()]).handler(a.handler.function(hallOps)),

  // ---- Seating workflow (AWS Step Functions) ----
  reseat: a.mutation().arguments({ payload: a.json().required() }).returns(a.json())
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()]).handler(a.handler.function(startReseat)),
  reseatStatus: a.query().arguments({ executionArn: a.string().required() }).returns(a.json())
    .authorization((allow) => [allow.publicApiKey(), allow.authenticated()]).handler(a.handler.function(getReseat)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
    apiKeyAuthorizationMode: { expiresInDays: 365 },
  },
});
