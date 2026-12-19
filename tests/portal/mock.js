// In-browser stand-in for Claude's artifact runtime (db, user, assets, downloads) with the page's access rules.
(() => {
  const who = localStorage.getItem('mockuser') || 'owner';
  const USERS = { owner: { name: 'Lakshan S', email: 'lakshan@example.com', level: 'owner' }, cust1: { name: 'Priya Raman', email: 'priya@example.com', level: 'interact' }, cust2: { name: 'Arjun Mehta', email: 'arjun@example.com', level: 'interact' }, admin2: { name: 'Hall Manager', email: 'manager@example.com', level: 'admin' } };
  const me = USERS[who]; const rank = { view: 0, interact: 1, admin: 2, owner: 3 }[me.level];
  const load = () => JSON.parse(localStorage.getItem('mockdb') || '{}');
  const save = (d) => localStorage.setItem('mockdb', JSON.stringify(d));
  const deny = () => Promise.reject({ code: 'invalid_argument', message: 'not allowed: ' });
  const segs = (p) => p.split('/');
  const canRead = (p) => { const s = segs(p); if (s[0] === 'people' || s[0] === 'ledger') return s.length < 2 || s[1] === who || rank >= 2; if (s[0] === 'audit') return rank >= 2; return true; };
  const canWrite = (p) => { const s = segs(p); if (s[0] === 'people') return (s[1] === who && rank >= 1) || rank >= 2; if (s[0] === 'ledger' || s[0] === 'halls' || s[0] === 'slots' || s[0] === 'audit') return rank >= 2; return rank >= 1; };
  const snap = (id, data) => ({ id, exists: data !== undefined, data: () => (data === undefined ? undefined : JSON.parse(JSON.stringify(data))), metadata: { fromCache: false, hasPendingWrites: false } });
  const docRef = (path) => ({
    id: segs(path).pop(), path,
    async get() { const d = load(); return snap(segs(path).pop(), canRead(path) ? d[path] : undefined); },
    async set(v) { if (!canWrite(path)) { console.warn('DENIED set', path); return deny(); } const d = load(); d[path] = JSON.parse(JSON.stringify(v)); save(d); },
    async update(v) { if (!canWrite(path)) { console.warn('DENIED update', path); return deny(); } const d = load(); if (!d[path]) return deny(); d[path] = { ...d[path], ...JSON.parse(JSON.stringify(v)) }; save(d); },
    async delete() { if (!canWrite(path)) { console.warn('DENIED delete', path); return deny(); } const d = load(); delete d[path]; save(d); },
    async acquire() { return { acquired: true, version: 1, expiresAt: new Date(Date.now() + 8000).toISOString() }; },
    onSnapshot(n) { this.get().then(n); return () => {}; },
    collection: (c) => collRef(path + '/' + c),
  });
  const collRef = (path, filters = []) => {
    const q = {
      path,
      where: (f, op, v) => collRef(path, [...filters, [f, op, v]]),
      orderBy: () => q, limit: () => q,
      async get() {
        const d = load(); const n = segs(path).length;
        const docs = Object.keys(d).filter((k) => k.startsWith(path + '/') && segs(k).length === n + 1 && canRead(k))
          .filter((k) => filters.every(([f, op, v]) => op === '==' ? d[k][f] === v : true)).sort().map((k) => snap(segs(k).pop(), d[k]));
        return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: { fromCache: false } };
      },
      onSnapshot(n) { q.get().then(n); return () => {}; },
      doc: (id) => docRef(path + '/' + (id || Math.random().toString(36).slice(2))),
      async add(v) { const r = docRef(path + '/' + Math.random().toString(36).slice(2)); await r.set(v); return r; },
    };
    return q;
  };
  const db = { doc: docRef, collection: (p) => collRef(p) };
  const user = {
    id: async () => who, me: async () => ({ id: who, name: me.name, email: me.email }), isOwner: async () => me.level === 'owner', canEdit: async () => rank >= 2, can: async () => rank >= 1,
    profiles: async (ids) => Object.fromEntries(ids.map((i) => [i, { name: USERS[i]?.name || '', email: USERS[i]?.email || '' }])),
    search: async (q) => Object.entries(USERS).filter(([, u]) => (u.name + u.email).toLowerCase().includes((q || '').toLowerCase())).map(([id, u]) => ({ id, name: u.name, email: u.email })),
  };
  const assets = { upload: async (blob) => { const r = new FileReader(); const url = await new Promise((res) => { r.onload = () => res(r.result); r.readAsDataURL(blob); }); return { id: url, url }; } };
  const downloads = { save: async ({ filename, data }) => { window.__downloaded = { name: filename, size: data.size }; } };
  const mcp = { callTool: async (server, tool, input) => { const m = JSON.parse(localStorage.getItem('mockmail') || '[]'); m.push({ server, tool, input }); localStorage.setItem('mockmail', JSON.stringify(m)); return { payload: { id: 'm' + m.length } }; } };
  window.claude = { use: async (n) => ({ db, user, assets, downloads, mcp }[n] ?? null) };
})();
