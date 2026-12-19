// Shaadi Seating Solver: the seating engine shared by every Lambda function.
// Hall model: 50 round tables of 10 seats. A wheelchair guest uses two seat slots.

export type Guest = { id: number; wheel: boolean; elder: boolean };
export type Group = { id: number; name: string; size: number; elder: boolean; wheel: number; uncle: '' | 'A' | 'B'; late?: boolean; guests: Guest[] };
export type Table = { i: number; id: number; x: number; y: number; r: number; c: number; heat: number; draft: number; comfort: number; warm: boolean; acc: boolean };
export type Plan = { used: number[]; groups: number[][]; slots: number[][]; at: Record<string, number>; seat: Record<string, number[]> };

const COLS = [90, 174, 258, 342, 426, 574, 658, 742, 826, 910];
const ROWS = [150, 240, 330, 420, 510];
export const HEAT: [number, number, number][] = [[300, 60, 1], [700, 60, 1], [500, 105, .9], [975, 230, .9], [975, 430, .8]];
export const DRAFT: [number, number, number, number][] = [[500, 650, 1, 190], [40, 650, .9, 170], [-10, 180, .7, 150], [-10, 360, .7, 150], [-10, 520, .6, 150]];
export const WARM_TABLES = 16;
export const CAPACITY = 10;
export const UNCLE_GAP = 3;

export class NoRoom extends Error { constructor(msg: string) { super(msg); this.name = 'NoRoom'; } }

/** Scores the banquet hall's tables. `count` (1–50) keeps that many tables, nearest the stage first, for smaller weddings. */
export function scoreHall(count = 50): Table[] {
  let T: Table[] = [];
  ROWS.forEach((y, r) => COLS.forEach((x, c) => {
    let h = 0, d = 0;
    for (const [a, b, w] of HEAT) h += w * Math.exp(-((x - a) ** 2 + (y - b) ** 2) / 57800);
    for (const [a, b, w, s] of DRAFT) d += w * Math.exp(-((x - a) ** 2 + (y - b) ** 2) / (2 * s * s));
    T.push({ i: T.length, id: T.length + 1, x, y, r, c, heat: h, draft: d, comfort: 0, warm: false, acc: c === 4 || c === 5 });
  }));
  const mh = Math.max(...T.map(t => t.heat)), md = Math.max(...T.map(t => t.draft));
  T.forEach(t => { t.heat /= mh; t.draft /= md; t.comfort = t.heat * .6 + (1 - t.draft) * .4; });
  const n = Math.max(1, Math.min(T.length, Math.floor(count) || T.length));
  if (n < T.length) T = T.filter(t => t.r * COLS.length + t.c < n).map((t, i) => ({ ...t, i, id: i + 1 }));
  const warm = n === 50 ? WARM_TABLES : Math.max(1, Math.round(n * WARM_TABLES / 50));
  [...T].sort((a, b) => b.comfort - a.comfort).forEach((t, k) => { t.warm = k < warm; });
  return T;
}

export const units = (g: Group) => g.size + g.wheel;
const prio = (g: Group) => g.wheel && g.elder ? 4 : g.wheel ? 3 : g.elder ? 2 : g.uncle ? 1 : 0;
export const solveOrder = (list: Group[]) => [...list].sort((a, b) => prio(b) - prio(a) || units(b) - units(a) || a.id - b.id);

export function newPlan(T: Table[]): Plan { return { used: T.map(() => 0), groups: T.map(() => []), slots: T.map(() => Array(CAPACITY).fill(-1)), at: {}, seat: {} }; }
export function clonePlan(p: Plan): Plan { return { used: [...p.used], groups: p.groups.map(a => [...a]), slots: p.slots.map(a => [...a]), at: { ...p.at }, seat: { ...p.seat } }; }

export class Solver {
  byId: Map<number, Group>;
  constructor(public T: Table[], groups: Group[]) { this.byId = new Map(groups.map(g => [g.id, g])); }
  add(g: Group) { this.byId.set(g.id, g); }
  other(g: Group) { for (const o of this.byId.values()) if (o.uncle && o.uncle !== g.uncle) return o; return null; }
  ok(p: Plan, t: Table, g: Group, room = true, skip = -1) {
    if (t.i === skip) return false;
    if (room && p.used[t.i] + units(g) > CAPACITY) return false;
    if (g.wheel && !t.acc) return false;
    if (g.elder && !t.warm) return false;
    if (g.uncle) { const o = this.other(g); const oi = o ? p.at[o.id] : undefined; if (oi != null) { const u = this.T[oi]; if (Math.abs(u.r - t.r) + Math.abs(u.c - t.c) < UNCLE_GAP) return false; } }
    return true;
  }
  put(p: Plan, t: Table, g: Group) {
    const i = t.i, s = p.slots[i], need = units(g); p.used[i] += need; p.groups[i].push(g.id); p.at[g.id] = i;
    let free: number[] | null = null;
    for (let a = 0; a < CAPACITY && !free; a++) { let f: number[] | null = []; for (let k = 0; k < need; k++) { const q = (a + k) % CAPACITY; if (s[q] !== -1) { f = null; break; } f.push(q); } if (f) free = f; }
    if (!free) { free = []; for (let a = 0; a < CAPACITY; a++) if (s[a] === -1) free.push(a); }
    let j = 0; for (const u of g.guests) { const n = u.wheel ? 2 : 1, sl = free.slice(j, j + n); j += n; sl.forEach(q => s[q] = u.id); p.seat[u.id] = sl; }
  }
  rem(p: Plan, g: Group) {
    const i = p.at[g.id]; p.used[i] -= units(g); p.groups[i] = p.groups[i].filter(x => x !== g.id);
    for (const u of g.guests) { (p.seat[u.id] || []).forEach(q => p.slots[i][q] = -1); delete p.seat[u.id]; }
    delete p.at[g.id];
  }
  best(p: Plan, g: Group, skip = -1) { let bt: Table | null = null, bs = -1e9; for (const t of this.T) { if (!this.ok(p, t, g, true, skip)) continue; const s = t.comfort - .003 * (CAPACITY - p.used[t.i] - units(g)); if (s > bs) { bs = s; bt = t; } } return bt; }
  solve(list: Group[]) { const p = newPlan(this.T); for (const g of solveOrder(list)) { const t = this.best(p, g); if (!t) return null; this.put(p, t, g); } return p; }
  inPlan(p: Plan) { return Object.keys(p.at).map(id => this.byId.get(+id)!).filter(Boolean); }
  /** Seat one late group, moving as few seated guests as possible. Throws NoRoom when no local fix exists. */
  repair(p: Plan, g: Group) {
    this.add(g);
    const q = clonePlan(p), t0 = this.best(q, g);
    if (t0) { this.put(q, t0, g); return { plan: q, moved: [] as number[], dest: [] as number[], mode: 'fit', table: t0.id }; }
    let bo: { cost: number; table: Table; plan: Plan; set: Group[]; dest: Table[] } | null = null;
    for (const t of this.T) {
      if (!this.ok(q, t, g, false)) continue;
      const need = units(g) - (CAPACITY - q.used[t.i]);
      const mov = q.groups[t.i].map(id => this.byId.get(id)!).filter(x => !x.elder && !x.wheel && !x.uncle && !x.late);
      const sets: Group[][] = []; mov.forEach((a, i) => { if (units(a) >= need) sets.push([a]); mov.slice(i + 1).forEach(b => { if (units(a) + units(b) >= need) sets.push([a, b]); }); });
      for (const set of sets) {
        const cost = set.reduce((s, x) => s + x.size, 0);
        if (bo && (cost > bo.cost || (cost === bo.cost && t.comfort <= bo.table.comfort))) continue;
        const r = clonePlan(q); set.forEach(x => this.rem(r, x)); this.put(r, t, g);
        let fine = true; const dest: Table[] = [];
        for (const x of set) { const d = this.best(r, x, t.i); if (!d) { fine = false; break; } this.put(r, d, x); dest.push(d); }
        if (fine) bo = { cost, table: t, plan: r, set, dest };
      }
    }
    if (!bo) throw new NoRoom(`No local fix for ${g.name}`);
    return { plan: bo.plan, moved: bo.set.map(x => x.id), dest: bo.dest.map(d => d.id), mode: 'repair', table: bo.table.id };
  }
  /** Seat everyone from scratch and report who changed table compared with the previous plan. */
  fullSolve(prev: Plan | null, change: Group | null) {
    if (change) this.add(change);
    const all = prev ? this.inPlan(prev) : [...this.byId.values()].filter(g => !g.late);
    if (change && !all.includes(change)) all.push(change);
    const f = this.solve(all);
    if (!f) throw new Error('Hall is full: a hard rule cannot be met for every guest');
    const moved = prev ? all.filter(x => x !== change && prev.at[x.id] != null && f.at[x.id] !== prev.at[x.id]).map(x => x.id) : [];
    return { plan: f, moved, dest: [] as number[], mode: prev ? 'resolve' : 'initial', table: change ? this.T[f.at[change.id]].id : null };
  }
  check(p: Plan) {
    const gs = this.inPlan(p), us = gs.flatMap(g => g.guests.map(u => ({ u, g })));
    const elders = us.filter(x => x.u.elder), wheels = us.filter(x => x.u.wheel);
    const eldersWarm = elders.filter(x => this.T[p.at[x.g.id]].warm).length;
    const wheelsAisle = wheels.filter(x => this.T[p.at[x.g.id]].acc).length;
    const over = p.used.filter(u => u > CAPACITY).length;
    const ua = gs.find(g => g.uncle === 'A'), ub = gs.find(g => g.uncle === 'B');
    let apart = null as number | null;
    if (ua && ub) { const a = this.T[p.at[ua.id]], b = this.T[p.at[ub.id]]; apart = Math.abs(a.r - b.r) + Math.abs(a.c - b.c); }
    const checks = {
      familiesTogether: true,
      tablesWithinCapacity: over === 0,
      grandparentsWarm: eldersWarm === elders.length,
      wheelchairsOnAisle: wheelsAisle === wheels.length,
      unclesApart: apart == null || apart >= UNCLE_GAP,
    };
    return { valid: Object.values(checks).every(Boolean), checks, stats: { guests: us.length, elders: elders.length, eldersWarm, wheelchairs: wheels.length, wheelsAisle, unclesApart: apart, seatsUsed: p.used.reduce((a, b) => a + b, 0) } };
  }
}

/** Build the sample wedding: 400 guests in families and friend groups. */
export function sampleGroups(): Group[] {
  const rng = (a: number) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const SUR = ['Iyer', 'Sharma', 'Nair', 'Kapoor', 'Reddy', 'Menon', 'Gupta', 'Patel', 'Shah', 'Rao', 'Bose', 'Khanna', 'Pillai', 'Das', 'Joshi', 'Verma', 'Chatterjee', 'Singh', 'Malhotra', 'Kulkarni', 'Desai', 'Banerjee', 'Agarwal', 'Bhat', 'Saxena', 'Krishnan', 'Subramaniam', 'Naidu', 'Hegde', 'Mukherjee', 'Arora', 'Bajaj', 'Chandran', 'Ganesan', 'Rajan', 'Venkatesh', 'Murthy', 'Kamath', 'Shetty', 'Thakur', 'Mishra', 'Pandey', 'Sinha', 'Ahuja', 'Sethi', 'Grover', 'Puri', 'Rastogi', 'Lal', 'Raman', 'Sundaram', 'Natarajan', 'Ramaswamy', 'Balakrishnan', 'Varma', 'Kurian', 'Thomas', 'Fernandes', 'Dsouza', 'Qureshi', 'Ansari', 'Siddiqui', 'Hussain', 'Baig', 'Gill', 'Dhillon', 'Sandhu', 'Bedi', 'Kohli', 'Tandon', 'Bhalla', 'Chawla', 'Dutta', 'Ghosh', 'Sen', 'Roy', 'Mitra', 'Paul', 'Barua', 'Gogoi'];
  const FRIENDS = ["Bride's college friends", "Groom's college friends", 'Office team, Chennai', 'Office team, Bengaluru', 'Neighbours from Anna Nagar', "Groom's cricket team", "Bride's school friends", 'Cousins from Madurai', 'Cousins from Coimbatore', 'Music class friends'];
  const SIZES = [2, 2, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 7, 8];
  const R = rng(11); const G: Group[] = []; let total = 0, si = 0, fi = 0, pid = 0;
  const fam = new Set<number>();
  while (total < 400) {
    let size = SIZES[Math.floor(R() * SIZES.length)]; if (total + size > 400) size = 400 - total;
    const fr = fi < FRIENDS.length && R() < .12;
    const g: Group = { id: G.length, name: fr ? FRIENDS[fi++] : SUR[si++ % SUR.length] + ' family', size, elder: false, wheel: 0, uncle: '', guests: [] };
    for (let k = 0; k < size; k++) g.guests.push({ id: pid++, wheel: false, elder: false });
    if (!fr) fam.add(g.id); G.push(g); total += size;
  }
  const fams = G.filter(g => fam.has(g.id) && g.size >= 3);
  for (let i = fams.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [fams[i], fams[j]] = [fams[j], fams[i]]; }
  let el = 0; const eg: Group[] = [];
  for (const g of fams) { if (eg.length >= 20 || el >= 30) break; const n = g.size >= 5 && R() < .5 ? 2 : 1; for (let k = 0; k < n && el < 30; k++) { g.guests[k].elder = true; el++; } eg.push(g); }
  eg.slice(0, 4).forEach(g => g.guests[0].wheel = true);
  const rest = fams.filter(g => !eg.includes(g));
  rest.slice(0, 2).forEach(g => g.guests[1].wheel = true);
  const uA = rest[2], uB = rest[3];
  G.forEach(g => { g.elder = g.guests.some(u => u.elder); g.wheel = g.guests.filter(u => u.wheel).length; });
  uA.uncle = 'A'; uB.uncle = 'B';
  return G;
}

/** Plain-object input check, so bad requests fail with a clear message. */
export function readGroups(x: unknown): Group[] {
  if (!Array.isArray(x)) throw new Error('groups must be a list');
  return x.map((g: any) => ({
    id: Number(g.id), name: String(g.name ?? 'Guest group').slice(0, 60), size: Math.max(1, Math.min(10, Number(g.size) | 0)),
    elder: !!g.elder, wheel: Math.max(0, Number(g.wheel) | 0), uncle: g.uncle === 'A' || g.uncle === 'B' ? g.uncle : '', late: !!g.late,
    guests: Array.isArray(g.guests) ? g.guests.map((u: any) => ({ id: Number(u.id), wheel: !!u.wheel, elder: !!u.elder })) : [],
  }));
}
