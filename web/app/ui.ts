// Tiny DOM helpers for the SHAADI portal (no framework, like the main site).
type Attrs = Record<string, any> | null;
type Kid = Node | string | number | null | undefined | false | Kid[];

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value' && 'value' in el) (el as any).value = v;
    else if (k === 'checked' || k === 'selected' || k === 'disabled' || k === 'required' || k === 'multiple') (el as any)[k] = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  add(el, kids);
  return el;
}
function add(el: Node, kids: Kid[]) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.appendChild(typeof k === 'object' ? k : document.createTextNode(String(k)));
  }
}

export const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector(s) as T | null;
export const $$ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll(s)] as T[];

export const inr = (n: number | null | undefined) => '₹' + Math.round(n ?? 0).toLocaleString('en-IN');
export const fmtDate = (d?: string | null) => {
  if (!d) return '–';
  const x = new Date(d.length === 10 ? d + 'T00:00:00' : d);
  return isNaN(+x) ? d : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const fmtTime = (d?: string | null) => (d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–');
export const slotName = (s?: string | null) => ({ MORNING: 'Morning', EVENING: 'Evening', FULL_DAY: 'Full day' } as Record<string, string>)[s ?? ''] ?? s ?? '–';
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

export const STATUS_LABEL: Record<string, string> = { PENDING: 'Pending', APPROVED: 'Approved', CONFIRMED: 'Confirmed', REJECTED: 'Rejected', CANCELLED: 'Cancelled', COMPLETED: 'Completed' };
export const chip = (s?: string | null) => h('span', { class: `chip s-${(s ?? '').toLowerCase()}` }, STATUS_LABEL[s ?? ''] ?? s ?? '–');

let toastTimer = 0;
export function toast(msg: string, kind: 'ok' | 'err' = 'ok') {
  let t = $('#toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }); (document.getElementById('portal') ?? document.body).append(t); }
  t.textContent = msg;
  t.className = `show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t!.className = '', kind === 'err' ? 7000 : 3500);
}

export const errText = (e: unknown) => {
  const m = (e as any)?.errors?.[0]?.message ?? (e as any)?.message ?? String(e);
  return String(m).replace(/^(Error: )+/, '');
};

/** Runs an async action with a busy button and a toast for the error. */
export async function busy<T>(btn: HTMLButtonElement | null, fn: () => Promise<T>, okMsg?: string): Promise<T | undefined> {
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.classList.add('busy'); }
  try {
    const r = await fn();
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) {
    toast(errText(e), 'err');
    return undefined;
  } finally {
    if (btn) { btn.disabled = false; btn.classList.remove('busy'); if (label) btn.textContent = label; }
  }
}

export const loading = (text = 'Loading…') => h('div', { class: 'loading' }, h('i'), text);
export const empty = (title: string, text?: string, action?: Node) => h('div', { class: 'empty' }, h('h3', null, title), text ? h('p', null, text) : null, action ?? null);

export function field(label: string, input: HTMLElement, hint?: string) {
  return h('label', { class: 'field' }, h('span', null, label), input, hint ? h('small', null, hint) : null);
}

export function modal(title: string, body: Node, actions: Node[]) {
  const back = h('div', { class: 'modal-back', onclick: (e: Event) => { if (e.target === back) close(); } });
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  const close = () => { back.remove(); removeEventListener('keydown', onKey); };
  addEventListener('keydown', onKey);
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('h2', null, title), body, h('div', { class: 'row end' }, h('button', { class: 'btn ghost', type: 'button', onclick: close }, 'Close'), ...actions));
  back.append(box);
  (document.getElementById('portal') ?? document.body).append(back);
  (box.querySelector('input,select,textarea,button') as HTMLElement | null)?.focus();
  return close;
}

export function formData(form: HTMLFormElement) {
  const o: Record<string, any> = {};
  for (const el of Array.from(form.elements) as HTMLInputElement[]) {
    if (!el.name) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'number') o[el.name] = el.value === '' ? null : Number(el.value);
    else o[el.name] = el.value.trim();
  }
  return o;
}

export function downloadText(name: string, text: string, type = 'text/csv') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
}
