// One interface for the portal's data, with two back ends:
//  - AWS (Cognito + AppSync/DynamoDB + Lambda + Step Functions), once the site runs on AWS Amplify;
//  - the Claude artifact's own database and sign-in, so the site works today inside Claude.

export type Role = 'SUPER_ADMIN' | 'HALL_ADMIN' | 'CUSTOMER';
export type Me = { id: string; email: string; name: string; phone: string; roles: Role[]; isSuper: boolean; isHallAdmin: boolean; isAdmin: boolean; canWrite: boolean; registered: boolean; city?: string };
export type Profile = { name: string; phone: string; email: string; city?: string };
export type Hall = {
  id: string; name: string; description?: string; address?: string; city?: string; capacity: number; tableCount?: number; seatsPerTable?: number;
  facilities?: string[]; photos?: string[]; priceFullDay: number; priceHalfDay?: number; advancePercent?: number; enabled?: boolean;
  blockedDates?: string[]; adminIds?: string[]; adminEmails?: string[];
};
export type HistoryItem = { at: string; status?: string; payment?: string; by?: string; note?: string };
export type Booking = {
  id: string; hallId: string; hallName: string; customerOwner: string; customerEmail: string; customerName: string; phone: string;
  brideName: string; groomName: string; date: string; slot: 'MORNING' | 'EVENING' | 'FULL_DAY'; eventType?: string; guestCount: number; requirements?: string;
  status: string; total: number; advanceDue: number; paid: number; refunded: number; adminIds: string[]; history: HistoryItem[]; adminNote?: string; createdAt?: string;
};
export type Payment = { id: string; bookingId: string; hallId?: string; kind: string; amount: number; status: string; method?: string; reference?: string; invoiceId?: string; recordedBy?: string; createdAt: string };
export type InvoiceLine = { label: string; amount: number };
export type Invoice = { id: string; bookingId: string; number: string; amount: number; lines: InvoiceLine[]; billTo: Record<string, string>; issuedAt: string };
export type Wedding = { ceremonies?: string; menuNotes?: string; decorNotes?: string; contactName?: string; contactPhone?: string };
export type Guest = {
  id: string; bookingId: string; name: string; side?: 'BRIDE' | 'GROOM' | 'BOTH'; family?: string; phone?: string; email?: string;
  rsvp?: 'PENDING' | 'CONFIRMED' | 'DECLINED'; attended?: boolean; dietary?: string; elderly?: boolean; wheelchair?: boolean; keepApart?: string; lateRsvp?: boolean; tableNo?: number | null;
};
export type Seating = { bookingId: string; tableCount: number; state: any; result?: any; savedAt?: string };
export type Note = { id: string; title: string; body?: string; kind?: string; bookingId?: string; read?: boolean; createdAt: string };
export type AuditRow = { id: string; actorEmail?: string; action: string; target?: string; details?: any; createdAt: string };
export type UserRow = { id?: string; email: string; name?: string; roles: string[]; created?: string; status?: string };
export type SolveRun = { engine: string; steps: string[]; status: string; output: any; error?: string };

export interface Store {
  kind: 'aws' | 'artifact';
  me: Me | null;
  features: { passwordAuth: boolean; onlinePay: boolean; email: boolean; manageRoles: boolean };
  refreshMe(force?: boolean): Promise<Me | null>;
  register?(p: Profile): Promise<void>;
  /** Claude page: the visitor's Claude account, known even while they are logged out of SHAADI. */
  account?: Me | null;
  logIn?(): Promise<void>;
  /** Social sign-in providers switched on for this site, e.g. ['Google', 'Apple']. */
  social?: string[];
  socialSignIn?(provider: string): Promise<void>;
  signOut(): Promise<void>;

  listHalls(): Promise<Hall[]>;
  getHall(id: string): Promise<Hall | null>;
  saveHall(input: Partial<Hall>): Promise<Hall>;
  uploadPhoto(hallId: string, file: File): Promise<string>;
  photoUrl(path: string): Promise<string>;
  assignHallAdmin(hallId: string, who: string, remove: boolean): Promise<void>;
  peopleSearch?(q: string): Promise<{ id: string; label: string }[]>;
  peopleNames?(ids: string[]): Promise<Record<string, string>>;
  availability(hallId: string, month: string): Promise<{ taken: Record<string, string[]>; blocked: string[] }>;

  requestBooking(input: Record<string, any>): Promise<Booking>;
  myBookings(): Promise<Booking[]>;
  adminBookings(): Promise<Booking[]>;
  getBooking(id: string): Promise<{ booking: Booking; payments: Payment[]; invoices: Invoice[] } | null>;
  setStatus(id: string, status: string, note?: string): Promise<void>;
  changeDate(id: string, date: string, slot: string, note?: string): Promise<void>;
  recordPayment(a: { bookingId: string; kind: string; amount: number; method?: string; reference?: string }): Promise<void>;
  payOnline?(b: Booking, kind: string): Promise<void>;
  getInvoice(id: string): Promise<{ invoice: Invoice; booking: Booking | null } | null>;

  getWedding(b: Booking): Promise<Wedding | null>;
  saveWedding(b: Booking, w: Wedding): Promise<void>;
  guests(b: Booking): Promise<Guest[]>;
  addGuests(b: Booking, list: Omit<Guest, 'id' | 'bookingId'>[], progress?: (n: number) => void): Promise<number>;
  updateGuest(b: Booking, id: string, patch: Partial<Guest>): Promise<void>;
  deleteGuests(b: Booking, ids: string[]): Promise<void>;
  getSeating(b: Booking): Promise<Seating | null>;
  saveSeating(b: Booking, s: Seating): Promise<void>;
  solve(payload: any, onStep: (steps: string[]) => void): Promise<SolveRun>;

  notifications(): Promise<Note[]>;
  markRead(ids: string[]): Promise<void>;
  stats(): Promise<any>;
  payments(): Promise<(Payment & { booking?: Booking })[]>;
  audit(): Promise<AuditRow[]>;
  users(): Promise<UserRow[]>;
  setRole?(email: string, role: string): Promise<void>;
}

export let store: Store;
export const setStore = (s: Store) => { store = s; };
