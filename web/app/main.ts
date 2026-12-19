// SHAADI portal: opens over the 3D home page when the address ends in a portal page name (#halls, #my, #admin…).
import { store, setStore, type Booking, type Hall } from './store';
import { h, $, busy, chip, empty, errText, field, fmtDate, fmtTime, formData, inr, loading, modal, slotName, toast, todayIST } from './ui';
import { adminDashboard, adminBookings, adminHalls, adminUsers, adminAudit, adminPayments, adminActions } from './admin';
import { guestsPage } from './guests';
import { seatingPage } from './seating';
import { PORTAL_CSS } from './portal-css';

// ---------- Which site ----------
// Two sites share one set of data: the client site (index.html: 3D hall + booking portal for families)
// and the admin site (admin.html, or the client page opened with {site:'admin'} as embed input) for the hall owner.
declare const claude: { use(n: string): Promise<any> } | undefined;
let ADMIN = document.documentElement.dataset.site === 'admin';
export const adminSite = () => ADMIN;
const homeRoute = () => (ADMIN ? (store.me ? 'admin' : 'login') : store.me ? 'my' : 'halls');

// ---------- Shell ----------

const portal = h('div', { id: 'portal', hidden: true },
  h('nav', { class: 'pnav' },
    h('a', { class: 'logo', href: '#top', 'aria-label': 'SHAADI home' }, h('span', { class: 'mark', 'aria-hidden': 'true' }), h('span', null, 'SHAADI')),
    h('div', { class: 'links', id: 'plinks' }), h('div', { class: 'nr', id: 'pnavr' })),
  h('main', { id: 'view' }));
document.head.append(h('style', null, PORTAL_CSS));
document.body.append(portal);
portal.querySelector('.mark')!.innerHTML = '<svg width="22" height="22" viewBox="-11 -11 22 22"><circle r="4.5" fill="#e7c57f"/><g fill="#f6efe2"><circle cx="8.5" r="1.6"/><circle cx="-8.5" r="1.6"/><circle cy="8.5" r="1.6"/><circle cy="-8.5" r="1.6"/><circle cx="6" cy="6" r="1.6"/><circle cx="-6" cy="6" r="1.6"/><circle cx="6" cy="-6" r="1.6"/><circle cx="-6" cy="-6" r="1.6"/></g></svg>';
const view = () => $('#view')!;

let leave: (() => void) | null = null;
export const onLeave = (fn: () => void) => { leave = fn; };
export const go = (name: string) => { if (location.hash === '#' + name) route(); else location.hash = name; };
export function render(...nodes: Node[]) { view().replaceChildren(...nodes); portal.scrollTo(0, 0); }
export const head = (eyebrow: string, title: string, text?: string, ...right: Node[]) =>
  h('div', { class: 'head' }, h('div', null, h('div', { class: 'eyebrow' }, eyebrow), h('h1', null, title), text ? h('p', null, text) : null), right.length ? h('div', { class: 'row' }, ...right) : null);

let unread = 0, landingY = 0;
const state: { next?: string; email?: string; date?: string } = {};
export const WFORM = 'https://docs.google.com/forms/d/e/1FAIpQLSdk7faaDLYGgPf-G0N6Ckww7rmVWukoYTis-yzPtgfPwjxftA/viewform';

function drawNav() {
  const r = location.hash.slice(1);
  const me = store.me;
  const L = (href: string, text: string) => h('a', { href: '#' + href, class: r === href ? 'on' : '' }, text);
  (portal.querySelector('.logo') as HTMLAnchorElement).href = ADMIN ? '#admin' : '#top';
  const links: Node[] = ADMIN ? [] : [h('a', { href: '#top' }, 'Home'), L('halls', 'Halls')];
  if (me && !ADMIN) links.push(L('my', 'My bookings'));
  if (me && ADMIN && me.isAdmin) {
    links.push(L('admin', 'Dashboard'), L('admin-bookings', 'Requests'), L('admin-halls', me.isSuper ? 'Halls' : 'My halls'), L('admin-payments', 'Payments'));
    if (me.isSuper) links.push(L('admin-users', 'Users'), L('admin-audit', 'Audit log'));
  }
  $('#plinks')!.replaceChildren(...links);
  $('#pnavr')!.replaceChildren(...(me && !me.registered && !me.isAdmin ? [h('a', { class: 'btn', href: '#signup' }, 'Finish sign-up'), h('button', { class: 'btn ghost', type: 'button', onclick: logOut }, 'Log out')] : me
    ? [h('a', { class: 'bell', href: '#alerts', 'aria-label': `Notifications, ${unread} unread` }, h('span', { class: 'bi', 'aria-hidden': 'true' }), unread ? h('b', null, unread) : null),
       h('a', { class: 'btn ghost', href: '#account' }, me.name?.split(' ')[0] || 'Account'),
       h('button', { class: 'btn ghost', type: 'button', onclick: logOut }, 'Log out')]
    : [h('a', { class: 'btn ghost', href: '#login' }, 'Log in'), h('a', { class: 'btn', href: '#signup' }, 'Sign up')]));
  const bell = $('#pnavr .bell .bi');
  if (bell) bell.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.4-2h-4.8A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.8V3a1.5 1.5 0 0 0-3 0v1.2A7 7 0 0 0 5 11v5l-2 2v1h18v-1Z"/></svg>';
}
async function logOut() {
  try { await store.signOut(); } catch (e) { return toast(errText(e), 'err'); }
  unread = 0; state.next = undefined;
  toast('You have logged out of SHAADI.');
  go('login');
}

async function refreshUnread() {
  if (!store.me) { unread = 0; drawNav(); return; }
  try { unread = (await store.notifications()).filter((n) => !n.read).length; } catch { unread = 0; }
  drawNav();
}

// ---------- Router ----------

type Route = { re: RegExp; page: (...a: string[]) => Promise<void> | void; auth?: 'user' | 'admin' | 'super' };
const signRoutes: Route[] = [{ re: /^login$/, page: loginPage }, { re: /^signup$/, page: signupPage }, { re: /^verify$/, page: verifyPage }, { re: /^forgot$/, page: forgotPage }];
const clientRoutes: Route[] = [
  { re: /^halls$/, page: hallsPage }, { re: /^hall-(.+)$/, page: hallPage },
  { re: /^book-(.+)$/, page: bookPage, auth: 'user' }, { re: /^my$/, page: myPage, auth: 'user' },
];
const sharedRoutes: Route[] = [
  { re: /^booking-(.+)$/, page: bookingPage, auth: 'user' },
  { re: /^guests-(.+)$/, page: guestsPage, auth: 'user' }, { re: /^seating-(.+)$/, page: seatingPage, auth: 'user' },
  { re: /^invoice-(.+)$/, page: invoicePage, auth: 'user' },
  { re: /^alerts$/, page: notificationsPage, auth: 'user' }, { re: /^account$/, page: profilePage, auth: 'user' },
];
const adminRoutes: Route[] = [
  { re: /^admin$/, page: adminDashboard, auth: 'admin' }, { re: /^admin-bookings$/, page: adminBookings, auth: 'admin' },
  { re: /^admin-halls$/, page: adminHalls, auth: 'admin' }, { re: /^admin-payments$/, page: adminPayments, auth: 'admin' },
  { re: /^admin-users$/, page: adminUsers, auth: 'super' }, { re: /^admin-audit$/, page: adminAudit, auth: 'super' },
  { re: /^hall-(.+)$/, page: hallPage, auth: 'admin' },
];
// The client site has no admin pages at all; the admin site has no booking pages for families.
const routes = () => (ADMIN ? [...signRoutes, ...adminRoutes, ...sharedRoutes] : [...signRoutes, ...clientRoutes, ...sharedRoutes]);
export const isPortalHash = (hash: string) => { const n = hash.replace(/^#/, ''); return n === 'portal' || routes().some((r) => r.re.test(n)); };

function open(on: boolean) {
  if (on === !portal.hidden) return;
  if (on) { landingY = scrollY; document.body.classList.add('po'); portal.hidden = false; }
  else { portal.hidden = true; document.body.classList.remove('po'); requestAnimationFrame(() => scrollTo(0, landingY)); }
}

function signInNeeded() { go('login'); }

async function route() {
  leave?.(); leave = null;
  let name = location.hash.slice(1);
  if (ADMIN && !isPortalHash(name)) return go(homeRoute());
  if (!isPortalHash(name)) return open(false);
  open(true);
  if (name === 'portal') return go(homeRoute());
  drawNav();
  for (const r of routes()) {
    const m = name.match(r.re);
    if (!m) continue;
    if (r.auth && !store.me) { state.next = name; return signInNeeded(); }
    if (r.auth && !store.me!.registered && !store.me!.isAdmin && name !== 'account') { state.next = name; return go('signup'); }
    if ((r.auth === 'admin' && !store.me!.isAdmin) || (r.auth === 'super' && !store.me!.isSuper))
      return render(empty('This site is for the hall owner', 'Your account is a customer account. Families book halls and plan their wedding on the main SHAADI site.', h('button', { class: 'btn', onclick: logOut }, 'Log out')));
    render(loading());
    try { await r.page(...m.slice(1)); } catch (e) { render(empty('Something went wrong', errText(e), h('button', { class: 'btn', onclick: () => route() }, 'Try again'))); }
    return;
  }
}

// ---------- Sign in (AWS: email + password with Amazon Cognito) ----------

const authBox = (title: string, text: string, form: HTMLFormElement, foot?: Node) =>
  h('div', { class: 'auth' }, h('div', { class: 'card' }, h('div', { class: 'eyebrow' }, 'SHAADI'), h('h1', null, title), h('p', { class: 'mute' }, text), form, foot ? h('div', { class: 'small', style: { marginTop: '16px' } }, foot) : null));
const errBox = () => h('p', { class: 'err', role: 'alert' });
const pwRule = 'At least 8 characters, with upper and lower case letters, a number and a symbol.';
const pwOk = (p: string) => p.length >= 8 && /[a-z]/.test(p) && /[A-Z]/.test(p) && /\d/.test(p) && /[^A-Za-z0-9]/.test(p);
const cognito = () => import('aws-amplify/auth');

async function afterSignIn() {
  await store.refreshMe(true);
  await refreshUnread();
  const next = state.next; state.next = undefined;
  go(next ?? homeRoute());
}
/** Sign in / sign up on the Claude page: the visitor's Claude account is their sign-in, and this form creates their SHAADI customer profile. */
async function joinPage(mode: 'in' | 'up') {
  const me = store.me ?? store.account ?? null;
  const side = h('div', { class: 'joinside' },
    h('div', { class: 'eyebrow' }, 'SHAADI'),
    h('h2', null, ADMIN ? 'Hall owner.' : mode === 'in' ? 'Welcome back.' : 'Find your wedding hall.'),
    h('ul', null, (ADMIN ? ['Approve or decline booking requests', 'Add halls, prices and closed dates', 'Record payments and issue receipts', 'See bookings and revenue at a glance'] : ['See halls, prices and which dates are free', 'Send a booking request and follow it live', 'Pay the advance and keep every receipt', 'Plan guests and seating in one place']).map((t) => h('li', null, t))));
  if (!me) {
    return render(h('div', { class: 'join' }, side, h('div', { class: 'joinform' },
      h('h1', null, mode === 'in' ? 'Log in' : 'Create your account'),
      h('p', { class: 'mute' }, 'SHAADI signs you in with your Claude account. On claude.ai you can sign in with Google or your email, so there is no extra password to remember.'),
      h('ol', { class: 'steps' }, h('li', null, 'Sign in to claude.ai in this browser with Google or your email, or create a free Claude account.'), h('li', null, 'Open this SHAADI link again.'), h('li', null, 'Add your name and phone to finish signing up.')),
      h('div', { class: 'row' }, h('a', { class: 'btn', href: 'https://claude.ai/login', target: '_blank', rel: 'noopener' }, 'Sign in to Claude'), h('a', { class: 'btn ghost', href: '#halls' }, 'Browse halls first')))));
  }
  if (mode === 'in') {
    if (store.me) return go(state.next ?? homeRoute());
    const err = errBox();
    const btn: HTMLButtonElement = h('button', { class: 'btn', type: 'button', onclick: () => busy(btn, async () => {
      try {
        await store.logIn!();
        await refreshUnread();
        fillHomeDate();
        if (!store.me!.registered && !store.me!.isAdmin) { toast('Logged in. Add your details to finish signing up.'); return go('signup'); }
        toast(`Welcome back${store.me!.name ? ', ' + store.me!.name.split(' ')[0] : ''}!`);
        const next = state.next; state.next = undefined;
        go(next ?? homeRoute());
      } catch (x) { err.textContent = errText(x); }
    }) }, 'Log in');
    return render(h('div', { class: 'join' }, side, h('div', { class: 'joinform' },
      h('h1', null, 'Log in'),
      h('p', { class: 'mute' }, ADMIN ? 'Log in to manage halls, booking requests and payments.' : 'Log in to see your bookings, guest list, seating plan and payments.'),
      h('div', { class: 'acct' }, h('span', { class: 'dot' }, (me.name || me.email || '?')[0].toUpperCase()), h('div', null, h('b', null, me.name || 'Your Claude account'), h('div', { class: 'small mute' }, me.email || 'Claude account'))),
      err, btn,
      h('p', { class: 'small mute' }, 'Not you? ', h('a', { href: 'https://claude.ai/login', target: '_blank', rel: 'noopener' }, 'Switch account on claude.ai'), '. You log in with your Claude account, which can use Google or your email.'),
      h('p', { class: 'small' }, 'New to SHAADI? ', h('a', { href: '#signup' }, 'Create an account')))));
  }
  const err = errBox();
  const f = h('form', { novalidate: true },
    h('div', { class: 'acct' }, h('span', { class: 'dot' }, (me.name || me.email || '?')[0].toUpperCase()), h('div', null, h('b', null, me.name || 'Your Claude account'), h('div', { class: 'small mute' }, me.email || 'Signed in with Claude'))),
    field('Full name', h('input', { id: 'jn-name', name: 'name', autocomplete: 'name', required: true, value: me.name })),
    field('Mobile number', h('input', { id: 'jn-phone', name: 'phone', type: 'tel', autocomplete: 'tel', required: true, value: me.phone, placeholder: '+91 98765 43210' }), 'The hall calls this number about your booking.'),
    field('Email', h('input', { id: 'jn-email', name: 'email', type: 'email', autocomplete: 'email', required: true, value: me.email })),
    field('City', h('input', { id: 'jn-city', name: 'city', autocomplete: 'address-level2', value: me.city ?? '', placeholder: 'Coimbatore' })),
    h('label', { class: 'check' }, h('input', { id: 'jn-ok', name: 'agree', type: 'checkbox', checked: me.registered }), 'I agree that the hall may contact me about my booking.'),
    err, h('button', { class: 'btn', type: 'submit' }, me.registered ? 'Save and continue' : 'Create my account'));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const v = formData(f);
    if (v.name.length < 2) return void (err.textContent = 'Enter your full name.');
    if (v.phone.replace(/\D/g, '').length < 10) return void (err.textContent = 'Enter a mobile number with at least 10 digits.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) return void (err.textContent = 'Enter a valid email address.');
    if (!v.agree) return void (err.textContent = 'Please tick the box so the hall can contact you.');
    await busy(f.querySelector('button[type=submit]'), async () => {
      try {
        const first = !store.me!.registered;
        await store.register!({ name: v.name, phone: v.phone, email: v.email.toLowerCase(), city: v.city });
        drawNav();
        toast(first ? `Welcome to SHAADI, ${v.name.split(' ')[0]}!` : 'Profile saved.');
        const next = state.next; state.next = undefined;
        go(next ?? (ADMIN ? 'admin' : 'halls'));
      } catch (x) { err.textContent = errText(x); }
    });
  });
  render(h('div', { class: 'join' }, side, h('div', { class: 'joinform' },
    h('h1', null, me.registered ? 'Your details' : 'Create your account'),
    h('p', { class: 'mute' }, me.registered ? 'Keep your contact details up to date.' : 'You are using your Claude account. Add your details once to start booking halls.'), f)));
}

function socialBlock(): Node | null {
  const list = store.social ?? [];
  if (!list.length || !store.socialSignIn) return null;
  return h('div', { class: 'social' },
    list.map((p) => {
      const b: HTMLButtonElement = h('button', { class: 'btn ghost sbtn', type: 'button', onclick: () => busy(b, async () => {
        try { sessionStorage.setItem('shaadi.next', state.next ?? ''); } catch { /* optional */ }
        await store.socialSignIn!(p);
      }) }, h('span', { class: 'sicon', 'aria-hidden': 'true' }, p[0]), `Continue with ${p}`);
      return b;
    }),
    h('div', { class: 'or' }, h('span', null, 'or use your email')));
}

async function loginPage() {
  if (!store.features.passwordAuth) return joinPage('in');
  if (store.me) return go('portal');
  const { signIn, resendSignUpCode } = await cognito();
  const err = errBox();
  const f = h('form', { novalidate: true },
    field('Email', h('input', { id: 'li-email', name: 'email', type: 'email', autocomplete: 'email', required: true, value: state.email ?? '' })),
    field('Password', h('input', { id: 'li-pw', name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    err, h('button', { class: 'btn', type: 'submit' }, 'Log in'));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const v = formData(f);
    if (!v.email || !v.password) return void (err.textContent = 'Enter your email and password.');
    await busy(f.querySelector('button'), async () => {
      try {
        const r = await signIn({ username: v.email.toLowerCase(), password: v.password });
        if (r.nextStep.signInStep === 'CONFIRM_SIGN_UP') { await resendSignUpCode({ username: v.email.toLowerCase() }).catch(() => {}); state.email = v.email.toLowerCase(); return go('verify'); }
        if (r.nextStep.signInStep === 'DONE') return afterSignIn();
        err.textContent = 'Another sign-in step is needed: ' + r.nextStep.signInStep;
      } catch (x) { err.textContent = errText(x).replace('Incorrect username or password.', 'That email and password do not match.'); }
    });
  });
  const sb = socialBlock(); if (sb) f.prepend(sb);
  render(authBox('Welcome back', 'Sign in to see your bookings, guests and seating.', f,
    h('div', { class: 'row between' }, h('a', { href: '#forgot' }, 'Forgot password?'), h('a', { href: '#signup' }, 'Create an account'))));
}

async function signupPage() {
  if (!store.features.passwordAuth) return joinPage('up');
  if (store.me) return go('portal');
  const { signUp } = await cognito();
  const err = errBox();
  const f = h('form', { novalidate: true },
    field('Full name', h('input', { id: 'su-name', name: 'name', autocomplete: 'name', required: true })),
    field('Email', h('input', { id: 'su-email', name: 'email', type: 'email', autocomplete: 'email', required: true })),
    field('Password', h('input', { name: 'password', type: 'password', autocomplete: 'new-password', required: true }), pwRule),
    field('Confirm password', h('input', { name: 'password2', type: 'password', autocomplete: 'new-password', required: true })),
    err, h('button', { class: 'btn', type: 'submit' }, 'Create account'));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const v = formData(f);
    if (v.name.length < 2) return void (err.textContent = 'Enter your name.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) return void (err.textContent = 'Enter a valid email address.');
    if (!pwOk(v.password)) return void (err.textContent = 'Password: ' + pwRule);
    if (v.password !== v.password2) return void (err.textContent = 'The passwords do not match.');
    await busy(f.querySelector('button'), async () => {
      try {
        await signUp({ username: v.email.toLowerCase(), password: v.password, options: { userAttributes: { email: v.email.toLowerCase(), name: v.name } } });
        state.email = v.email.toLowerCase(); go('verify');
      } catch (x) { err.textContent = errText(x).replace('User already exists', 'An account with this email already exists. Sign in instead.'); }
    });
  });
  const sb = socialBlock(); if (sb) f.prepend(sb);
  render(authBox('Create your account', 'Book a hall, track approvals and payments, and plan your guests and seating.', f, h('span', null, 'Already have an account? ', h('a', { href: '#login' }, 'Log in'))));
}

async function verifyPage() {
  if (!store.features.passwordAuth) return go('signup');
  const { confirmSignUp, resendSignUpCode } = await cognito();
  const err = errBox();
  const f = h('form', { novalidate: true },
    field('Email', h('input', { id: 'vf-email', name: 'email', type: 'email', value: state.email ?? '', required: true })),
    field('Verification code', h('input', { name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', required: true }), 'We emailed you a 6-digit code. Check spam if it is not there.'),
    err, h('button', { class: 'btn', type: 'submit' }, 'Verify email'));
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const v = formData(f);
    await busy(f.querySelector('button'), async () => {
      try { await confirmSignUp({ username: v.email.toLowerCase(), confirmationCode: v.code }); state.email = v.email.toLowerCase(); toast('Email verified. Please sign in.'); go('login'); }
      catch (x) { err.textContent = errText(x); }
    });
  });
  const resend: HTMLButtonElement = h('button', { class: 'btn ghost sm', type: 'button', onclick: () => busy(resend, () => resendSignUpCode({ username: (f.elements.namedItem('email') as HTMLInputElement).value.toLowerCase() }), 'A new code is on its way.') }, 'Send a new code');
  render(authBox('Check your email', 'Enter the code we sent to confirm your email address.', f, resend));
}

async function forgotPage() {
  if (!store.features.passwordAuth) return go('signup');
  const { resetPassword, confirmResetPassword } = await cognito();
  const err = errBox();
  let sent = false;
  const codeF = h('div', { hidden: true, class: 'grid' },
    field('Code from the email', h('input', { name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code' })),
    field('New password', h('input', { name: 'password', type: 'password', autocomplete: 'new-password' }), pwRule));
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Email me a reset code');
  const f = h('form', { novalidate: true }, field('Email', h('input', { id: 'fp-email', name: 'email', type: 'email', required: true, autocomplete: 'email' })), codeF, err, btn);
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const v = formData(f);
    await busy(btn, async () => {
      try {
        if (!sent) { await resetPassword({ username: v.email.toLowerCase() }); sent = true; codeF.hidden = false; toast('Reset code sent. Check your email.'); }
        else {
          if (!pwOk(v.password)) { err.textContent = 'Password: ' + pwRule; return; }
          await confirmResetPassword({ username: v.email.toLowerCase(), confirmationCode: v.code, newPassword: v.password });
          state.email = v.email.toLowerCase(); toast('Password changed. Please sign in.'); go('login');
        }
      } catch (x) { err.textContent = errText(x); }
    });
    btn.textContent = sent ? 'Set new password' : 'Email me a reset code';
  });
  render(authBox('Reset your password', 'We will email you a code to set a new password.', f, h('a', { href: '#login' }, 'Back to sign in')));
}

// ---------- Halls ----------

export function hallPhoto(hall: Hall) {
  const ph = h('div', { class: 'ph' }, h('span', null, hall.name?.[0] ?? 'S'));
  const p = hall.photos?.[0];
  if (p) store.photoUrl(p).then((u) => ph.replaceChildren(h('img', { src: u, alt: hall.name, loading: 'lazy' }))).catch(() => {});
  return ph;
}

async function hallsPage() {
  const halls = (await store.listHalls()).filter((x) => x.enabled !== false).sort((a, b) => a.name.localeCompare(b.name));
  render(head('Wedding halls', 'Choose your hall', 'See capacity, facilities and prices, check which dates are free, and send a booking request. The hall replies with an approval or a note.'),
    halls.length ? h('div', { class: 'grid g3' }, halls.map((x) =>
      h('a', { class: 'card hallcard', href: '#hall-' + x.id }, hallPhoto(x),
        h('div', { class: 'in' }, h('h3', null, x.name), h('p', { class: 'mute small' }, [x.city, `Up to ${x.capacity} guests`].filter(Boolean).join(' · ')),
          h('div', { class: 'tags' }, (x.facilities ?? []).slice(0, 4).map((f) => h('span', null, f))),
          h('div', { class: 'row between', style: { marginTop: 'auto' } }, h('b', null, inr(x.priceFullDay), h('span', { class: 'mute small' }, ' a full day')), x.enabled === false ? h('span', { class: 'chip s-cancelled' }, 'Hidden') : null))))
    ) : h('div', { class: 'card' }, empty('No halls yet', 'Halls appear here once the owner adds them.')));
}

function calendar(hallId: string, holder: HTMLElement) {
  let month = todayIST().slice(0, 7);
  const draw = async () => {
    holder.replaceChildren(loading('Checking dates…'));
    try {
      const a = await store.availability(hallId, month);
      const [y, m] = month.split('-').map(Number);
      const first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const cells: Node[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('b', null, d));
      for (let i = 0; i < (first.getUTCDay() + 6) % 7; i++) cells.push(h('i'));
      const t = todayIST();
      for (let d = 1; d <= days; d++) {
        const ds = `${month}-${String(d).padStart(2, '0')}`, k = a.taken?.[ds] ?? [];
        const cls = a.blocked?.includes(ds) ? 'blk' : k.length >= 2 ? 'full' : k.length ? 'half' : '';
        const what = cls === 'blk' ? 'closed' : cls === 'full' ? 'fully booked' : cls === 'half' ? `${k.includes('AM') ? 'morning' : 'evening'} booked` : 'free';
        const free = cls !== 'blk' && cls !== 'full' && ds >= t;
        cells.push(free
          ? h('button', { type: 'button', class: 'day ' + cls, title: `${fmtDate(ds)}: ${what}. Book this date`, 'aria-label': `${fmtDate(ds)}: ${what}. Book this date`, onclick: () => { state.date = ds; go('book-' + hallId); } }, d)
          : h('span', { class: cls + (ds < t ? ' past' : ''), title: `${fmtDate(ds)}: ${what}`, 'aria-label': `${fmtDate(ds)}: ${what}` }, d));
      }
      const label = first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
      const shift = (n: number) => { const d = new Date(Date.UTC(y, m - 1 + n, 1)); month = d.toISOString().slice(0, 7); draw(); };
      holder.replaceChildren(
        h('div', { class: 'row between', style: { marginBottom: '8px' } }, h('button', { class: 'btn ghost sm', onclick: () => shift(-1), disabled: month <= todayIST().slice(0, 7), 'aria-label': 'Previous month' }, '‹'), h('b', null, label), h('button', { class: 'btn ghost sm', onclick: () => shift(1), 'aria-label': 'Next month' }, '›')),
        h('div', { class: 'cal' }, cells),
        h('p', { class: 'small', style: { marginTop: '10px' } }, h('span', { class: 'key' }, h('i', { class: 'kf' }), 'Free'), h('span', { class: 'key' }, h('i', { class: 'kh' }), 'Half booked'), h('span', { class: 'key' }, h('i', { class: 'kb' }), 'Booked'), h('span', { class: 'key' }, h('i', { class: 'kc' }), 'Closed')));
    } catch (e) { holder.replaceChildren(h('p', { class: 'err' }, errText(e))); }
  };
  draw();
}

async function hallPage(id: string) {
  const x = await store.getHall(id);
  if (!x) return render(empty('Hall not found', undefined, h('a', { class: 'btn', href: '#halls' }, 'All halls')));
  const cal = h('div');
  const gallery = h('div', { class: 'photos' });
  for (const p of (x.photos ?? []).slice(1)) store.photoUrl(p).then((u) => gallery.append(h('figure', null, h('img', { src: u, alt: x.name, loading: 'lazy' })))).catch(() => {});
  const half = x.priceHalfDay ?? Math.round(x.priceFullDay * 0.6);
  render(head(x.city || 'Wedding hall', x.name, x.address || undefined, x.enabled === false ? h('span', { class: 'chip s-cancelled' }, 'Not taking bookings') : h('a', { class: 'btn', href: '#book-' + x.id }, 'Request a booking')),
    h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, hallPhoto(x), h('div', { style: { marginTop: '12px' } }, gallery),
        h('p', { style: { marginTop: '14px', whiteSpace: 'pre-line' } }, x.description ?? ''),
        h('div', { class: 'grid g3', style: { margin: '16px 0' } },
          h('div', { class: 'stat' }, h('b', null, x.capacity), h('span', null, 'guests')), h('div', { class: 'stat' }, h('b', null, x.tableCount ?? '–'), h('span', null, 'tables')),
          h('div', { class: 'stat' }, h('b', null, `${x.advancePercent ?? 25}%`), h('span', null, 'advance to confirm'))),
        h('p', null, h('b', null, 'Full day: '), inr(x.priceFullDay), h('br'), h('b', null, 'Morning or evening: '), inr(half)),
        h('div', { class: 'tags' }, (x.facilities ?? []).map((f) => h('span', null, f)))),
      h('div', { class: 'card' }, h('h3', null, 'Which dates are free'), h('p', { class: 'mute small' }, 'Choose a free date to book it. Dates already approved for another wedding are marked, and a request for a taken slot is refused automatically.'), cal)));
  calendar(x.id, cal);
}

async function bookPage(hallId: string) {
  const x = await store.getHall(hallId);
  if (!x || x.enabled === false) return render(empty('This hall is not taking bookings', undefined, h('a', { class: 'btn', href: '#halls' }, 'See other halls')));
  const me = store.me!;
  const err = errBox();
  const half = x.priceHalfDay ?? Math.round(x.priceFullDay * 0.6);
  const priceLine = h('p', { class: 'notice blue' });
  const f = h('form', { novalidate: true },
    h('div', { class: 'grid g2' },
      field("Bride's name", h('input', { id: 'bk-bride', name: 'brideName', required: true })),
      field("Groom's name", h('input', { id: 'bk-groom', name: 'groomName', required: true })),
      field('Your name', h('input', { id: 'bk-name', name: 'customerName', required: true, value: me.name, autocomplete: 'name' })),
      field('Phone', h('input', { id: 'bk-phone', name: 'phone', type: 'tel', required: true, value: me.phone, autocomplete: 'tel', placeholder: '+91 98765 43210' })),
      field('Email', h('input', { id: 'bk-email', name: 'customerEmail', type: 'email', required: true, value: me.email, autocomplete: 'email' })),
      field('Wedding date', h('input', { id: 'bk-date', name: 'date', type: 'date', required: true, min: todayIST(), value: state.date ?? '' })),
      field('Time slot', h('select', { id: 'bk-slot', name: 'slot', required: true }, h('option', { value: 'FULL_DAY' }, `Full day: ${inr(x.priceFullDay)}`), h('option', { value: 'MORNING' }, `Morning: ${inr(half)}`), h('option', { value: 'EVENING' }, `Evening: ${inr(half)}`))),
      field('Event', h('select', { id: 'bk-event', name: 'eventType' }, ['Wedding', 'Reception', 'Engagement', 'Mehendi / Sangeet', 'Wedding + Reception'].map((t) => h('option', null, t)))),
      field('Expected guests', h('input', { id: 'bk-guests', name: 'guestCount', type: 'number', min: 1, max: x.capacity, required: true }), `This hall seats up to ${x.capacity}.`)),
    field('Anything else the hall should know', h('textarea', { id: 'bk-req', name: 'requirements', placeholder: 'Catering, decoration, wheelchair access, parking, rooms for family…' })),
    h('div', { style: { margin: '16px 0' } }, priceLine), err,
    h('div', { class: 'row' }, h('button', { class: 'btn', type: 'submit' }, 'Send booking request'), h('a', { class: 'btn ghost', href: '#hall-' + x.id }, 'Back')));
  const updatePrice = () => {
    const s = (f.elements.namedItem('slot') as HTMLSelectElement).value;
    const total = s === 'FULL_DAY' ? x.priceFullDay : half, adv = Math.round(total * (x.advancePercent ?? 25) / 100);
    priceLine.textContent = `Total ${inr(total)}. Nothing is charged now. After the hall approves, an advance of ${inr(adv)} confirms the date.`;
  };
  f.addEventListener('change', updatePrice); updatePrice();
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    const v: Record<string, any> = { ...formData(f), hallId: x.id };
    const miss = [['brideName', "the bride's name"], ['groomName', "the groom's name"], ['customerName', 'your name'], ['phone', 'a phone number'], ['customerEmail', 'your email'], ['date', 'the wedding date'], ['guestCount', 'the number of guests']].filter(([k]) => !v[k]).map(([, l]) => l);
    if (miss.length) return void (err.textContent = 'Please add ' + miss.join(', ') + '.');
    await busy(f.querySelector('button[type=submit]'), async () => {
      try { const b = await store.requestBooking(v); f.reset(); toast(store.features.email ? 'Booking request sent. We emailed you a copy.' : 'Booking request sent to the hall.'); go('booking-' + b.id); }
      catch (x2) { err.textContent = errText(x2); }
    });
  });
  render(head('Booking request', x.name, 'Fill in the wedding details. The hall checks the date and replies here.'), h('div', { class: 'card' }, f));
}

// ---------- Customer portal ----------

async function myPage() {
  const me = store.me!;
  const all = (await store.myBookings()).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const notes = (await store.notifications()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
  render(head('My weddings', `Hello${me.name ? ', ' + me.name.split(' ')[0] : ''}`, 'Your bookings, guest lists, seating plans and payments.', h('a', { class: 'btn', href: '#halls' }, 'Book a hall')),
    all.length ? h('div', { class: 'grid g2' }, all.map((b) => h('a', { class: 'card', href: '#booking-' + b.id },
      h('div', { class: 'row between' }, h('h3', null, `${b.brideName} & ${b.groomName}`), chip(b.status)),
      h('p', { class: 'mute' }, `${b.hallName} · ${fmtDate(b.date)} · ${slotName(b.slot)}`),
      h('p', { class: 'small' }, `Paid ${inr(b.paid)} of ${inr(b.total)}`)))) : h('div', { class: 'card' }, empty('No bookings yet', 'Choose a hall and send a booking request.', h('a', { class: 'btn', href: '#halls' }, 'See halls'))),
    h('div', { class: 'card', style: { marginTop: '18px' } }, h('div', { class: 'row between' }, h('h3', null, 'Latest updates'), h('a', { href: '#alerts', class: 'small' }, 'See all')),
      notes.length ? notes.map((n) => h('p', null, h('b', null, n.title), h('br'), h('span', { class: 'mute small' }, fmtTime(n.createdAt)))) : h('p', { class: 'mute' }, 'Nothing yet. Updates from the hall appear here.')));
}

async function bookingPage(id: string) {
  const draw = async (quiet = false) => {
    const got = await store.getBooking(id);
    if (!got) return render(empty('Booking not found', 'It may belong to another account.', h('a', { class: 'btn', href: '#portal' }, 'Go back')));
    const { booking: b, payments, invoices } = got;
    const me = store.me!;
    const isOwner = b.customerOwner === me.id;
    const isAdmin = ADMIN && (me.isSuper || (me.isHallAdmin && (b.adminIds ?? []).includes(me.id)));
    const w = await store.getWedding(b);
    const due = Math.max(0, b.total - b.paid), advLeft = Math.max(0, b.advanceDue - b.paid);
    const live = ['APPROVED', 'CONFIRMED'].includes(b.status);

    const custActions: Node[] = [];
    if (isOwner && live && due > 0) {
      if (store.features.onlinePay && store.payOnline) {
        const kind = b.status === 'APPROVED' && advLeft > 0 ? 'ADVANCE' : 'BALANCE';
        const pb: HTMLButtonElement = h('button', { class: 'btn', onclick: () => busy(pb, async () => { await store.payOnline!(b, kind); await draw(); }, 'Payment checked with Razorpay and recorded.') }, kind === 'ADVANCE' ? `Pay advance ${inr(advLeft)}` : `Pay balance ${inr(due)}`);
        custActions.push(pb);
      } else custActions.push(h('p', { class: 'notice' }, `Pay the hall by UPI, bank transfer or cash. The hall records it here and a receipt appears below. ${b.status === 'APPROVED' ? `Advance due now: ${inr(advLeft)}.` : `Balance due: ${inr(due)}.`}`));
    }
    const canMove = isAdmin ? ['PENDING', 'APPROVED', 'CONFIRMED'].includes((b as any).ledgerStatus ?? b.status) : isOwner && b.status === 'PENDING';
    const moveBtn = canMove ? h('button', { class: 'btn ghost sm', onclick: () => {
      const d = h('input', { id: 'mv-date', type: 'date', min: todayIST(), value: b.date });
      const sl = h('select', { id: 'mv-slot' }, ['FULL_DAY', 'MORNING', 'EVENING'].map((v) => h('option', { value: v, selected: v === b.slot }, slotName(v))));
      const n = h('input', { id: 'mv-note', placeholder: 'Reason (optional)' });
      const close = modal('Change the wedding date', h('div', { class: 'grid' }, h('p', { class: 'small mute', style: { margin: 0 } }, 'The new date shows everywhere: this booking, the guest list, the seating plan, receipts, the wheelchair form and the hall calendar.'), field('New date', d), field('Time slot', sl), field('Note', n)),
        [h('button', { class: 'btn', onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { await store.changeDate(b.id, (d as HTMLInputElement).value, (sl as HTMLSelectElement).value, (n as HTMLInputElement).value || undefined); close(); await draw(); }, 'Date changed.') }, 'Change date')]);
    } }, 'Change date') : null;
    const wfUrl = `${WFORM}?${new URLSearchParams({ 'entry.1092542881': b.date, 'entry.428395095': `${b.hallName} · ${b.brideName} & ${b.groomName}` }).toString()}`;
    if (isOwner && ['PENDING', 'APPROVED', 'CONFIRMED'].includes(b.status)) {
      custActions.push(h('button', { class: 'btn red', onclick: () => {
        const n = h('textarea', { id: 'cx-note', placeholder: 'Reason (optional)' });
        const close = modal('Cancel this booking?', h('div', null, h('p', null, `This frees ${b.hallName} on ${fmtDate(b.date)}. It cannot be undone.${b.paid > 0 ? ' Refunds follow the hall’s policy and are recorded by the hall.' : ''}`), n),
          [h('button', { class: 'btn red', onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { await store.setStatus(b.id, 'CANCELLED', (n as HTMLTextAreaElement).value); close(); await draw(); }, 'Booking cancelled.') }, 'Cancel booking')]);
      } }, 'Cancel booking'));
    }

    const wf = h('form', null,
      h('div', { class: 'grid g2' },
        field('Ceremonies and timings', h('textarea', { id: 'w-cer', name: 'ceremonies', value: w?.ceremonies ?? '', placeholder: 'Muhurtham 7:30 am, lunch 12:30 pm…' })),
        field('Menu notes', h('textarea', { id: 'w-menu', name: 'menuNotes', value: w?.menuNotes ?? '', placeholder: 'Vegetarian banana-leaf lunch, Jain options…' })),
        field('Decoration notes', h('textarea', { id: 'w-dec', name: 'decorNotes', value: w?.decorNotes ?? '' })),
        h('div', { class: 'grid' }, field('Family contact', h('input', { id: 'w-cn', name: 'contactName', value: w?.contactName ?? '' })), field('Contact phone', h('input', { id: 'w-cp', name: 'contactPhone', value: w?.contactPhone ?? '' })))),
      isOwner ? h('button', { class: 'btn dark', type: 'submit' }, 'Save wedding details') : null);
    if (!isOwner) for (const el of Array.from(wf.elements) as HTMLInputElement[]) el.readOnly = true;
    wf.addEventListener('submit', (e) => { e.preventDefault(); busy(wf.querySelector('button'), () => store.saveWedding(b, formData(wf)), 'Wedding details saved.'); });

    render(
      head(`${b.hallName} · ${slotName(b.slot)}`, `${b.brideName} & ${b.groomName}`, `${fmtDate(b.date)} · ${b.eventType ?? 'Wedding'} · about ${b.guestCount} guests`, chip(b.status),
        h('a', { class: 'btn ghost', href: '#guests-' + b.id }, 'Guests'), h('a', { class: 'btn ghost', href: '#seating-' + b.id }, 'Seating')),
      h('div', { class: 'datebar' }, h('div', null, h('span', { class: 'small mute' }, 'Event date'), h('b', null, `${new Date(b.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${slotName(b.slot)}`)),
        h('div', { class: 'row' }, moveBtn, ['PENDING', 'APPROVED', 'CONFIRMED'].includes(b.status) ? h('a', { class: 'btn ghost sm', href: wfUrl, target: '_blank', rel: 'noopener' }, 'Reserve wheelchair space') : null)),
      h('div', { class: 'grid g2' },
        h('div', { class: 'card' }, h('h3', null, 'Status'),
          h('ul', { class: 'timeline' }, b.history.map((x) => h('li', null, h('i'), h('div', null,
            h('b', null, x.status ? x.status[0] + x.status.slice(1).toLowerCase() : x.payment ? `Payment: ${x.payment}` : 'Update'), x.note ? ` · ${x.note}` : '',
            h('small', null, `${fmtTime(x.at)}${x.by ? ' · ' + x.by : ''}`))))),
          (b as any).cancelPending ? h('p', { class: 'notice', style: { marginTop: '12px' } }, 'The customer cancelled. ', isAdmin ? 'Confirm the cancellation to free the date.' : 'The hall frees the date when it sees this.') : null,
          b.adminNote ? h('p', { class: 'notice', style: { marginTop: '12px' } }, 'Note from the hall: ', b.adminNote) : null,
          h('p', { class: 'mute small', style: { marginTop: '12px' } }, 'This page checks for updates every 15 seconds.'),
          isAdmin ? adminActions(b, () => draw()) : null),
        h('div', { class: 'card' }, h('h3', null, 'Payments'),
          h('div', { class: 'mini', style: { marginBottom: '12px' } }, h('div', { class: 'stat' }, h('b', null, inr(b.total)), h('span', null, 'total')), h('div', { class: 'stat' }, h('b', null, inr(b.paid)), h('span', null, 'paid')), h('div', { class: 'stat' }, h('b', null, inr(due)), h('span', null, 'balance'))),
          b.refunded > 0 ? h('p', { class: 'small' }, `Refunded: ${inr(b.refunded)}`) : null,
          h('p', { class: 'small mute' }, `Advance to confirm the date: ${inr(b.advanceDue)}`),
          h('div', { class: 'row', style: { margin: '10px 0' } }, custActions),
          payments.length ? h('div', { class: 'scroll' }, h('table', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'Type'), h('th', null, 'Amount'), h('th', null, 'Status'), h('th', null, 'Reference'), h('th', null, '')),
            payments.filter((p) => p.status !== 'CREATED').sort((a, c) => a.createdAt.localeCompare(c.createdAt)).map((p) => {
              const inv = invoices.find((i) => i.id === p.invoiceId);
              return h('tr', null, h('td', null, fmtDate(p.createdAt)), h('td', null, p.kind.toLowerCase()), h('td', null, inr(p.amount)), h('td', null, p.status.toLowerCase()), h('td', { class: 'small' }, [p.method, p.reference].filter(Boolean).join(' · ')),
                h('td', null, inv ? h('a', { href: '#invoice-' + inv.id }, 'Receipt') : ''));
            }))) : h('p', { class: 'mute' }, 'No payments yet.'))),
      h('div', { class: 'card', style: { marginTop: '18px' } }, h('h3', null, 'Wedding details'),
        h('p', { class: 'small mute' }, `Booked by ${b.customerName} · ${b.customerEmail} · ${b.phone}`), b.requirements ? h('p', null, h('b', null, 'Requirements: '), b.requirements) : null, wf));
    if (!quiet) portal.scrollTo(0, 0);
  };
  await draw();
  const timer = window.setInterval(() => {
    const active = document.activeElement as HTMLElement | null;
    if (!document.hidden && !$('.modal-back') && !active?.closest?.('form')) { const y = portal.scrollTop; draw(true).then(() => portal.scrollTo(0, y)).catch(() => {}); }
  }, 15000);
  onLeave(() => clearInterval(timer));
}

async function invoicePage(id: string) {
  const got = await store.getInvoice(id);
  if (!got) return render(empty('Receipt not found'));
  const { invoice: inv, booking: b } = got;
  if (b && inv.lines?.length) inv.lines = inv.lines.map((l, i) => (i === 0 ? { ...l, label: `${b.hallName}: ${b.eventType ?? 'Wedding'} on ${fmtDate(b.date)} (${slotName(b.slot).toLowerCase()})` } : l));
  const bill = inv.billTo ?? {};
  const doc = h('div', { class: 'invoice', id: 'invoice-doc' },
    h('div', { class: 'row between' }, h('div', null, h('h1', { style: { color: '#a97c2f', margin: 0 } }, 'SHAADI'), h('p', { class: 'mute' }, b?.hallName ?? '')), h('div', { style: { textAlign: 'right' } }, h('h2', { style: { margin: 0 } }, 'Payment receipt'), h('p', null, h('b', null, inv.number), h('br'), fmtDate(inv.issuedAt)))),
    h('hr'),
    h('div', { class: 'grid g2' }, h('div', null, h('div', { class: 'eyebrow' }, 'Billed to'), h('p', null, bill.name, h('br'), bill.email, h('br'), bill.phone)),
      h('div', null, h('div', { class: 'eyebrow' }, 'Event'), h('p', null, bill.couple, h('br'), `${fmtDate(b?.date)} · ${slotName(b?.slot)}`, h('br'), b?.hallName ?? ''))),
    h('table', { style: { marginTop: '24px' } }, h('tr', null, h('th', null, 'Description'), h('th', { style: { textAlign: 'right' } }, 'Amount')),
      inv.lines.map((l) => h('tr', null, h('td', null, l.label), h('td', { style: { textAlign: 'right', whiteSpace: 'nowrap' } }, (l.amount < 0 ? '− ' : '') + inr(Math.abs(l.amount)))))),
    h('p', { style: { marginTop: '24px', fontSize: '20px' } }, h('b', null, `Amount received: ${inr(inv.amount)}`)),
    h('p', { class: 'small mute', style: { marginTop: '28px' } }, 'This receipt was made by SHAADI when the payment was recorded.'));
  const dl: HTMLButtonElement = h('button', { class: 'btn', onclick: () => busy(dl, () => downloadInvoicePdf(inv, b)) }, 'Download PDF');
  render(h('div', { class: 'row between noprint', style: { marginBottom: '16px' } }, h('a', { class: 'btn ghost', href: '#booking-' + inv.bookingId }, 'Back to booking'), dl), doc);
}

async function downloadInvoicePdf(inv: any, b: Booking | null) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = pdf.internal.pageSize.getWidth();
  const rs = (n: number) => 'Rs ' + Math.round(Math.abs(n)).toLocaleString('en-IN');
  pdf.setFont('times', 'bold'); pdf.setFontSize(28); pdf.setTextColor(169, 124, 47); pdf.text('SHAADI', 48, 64);
  pdf.setFontSize(16); pdf.setTextColor(36, 27, 20); pdf.text('Payment receipt', W - 48, 60, { align: 'right' });
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(10);
  pdf.text([inv.number, fmtDate(inv.issuedAt)], W - 48, 78, { align: 'right' });
  pdf.text(b?.hallName ?? '', 48, 82);
  pdf.setDrawColor(220); pdf.line(48, 100, W - 48, 100);
  const bill = inv.billTo ?? {};
  pdf.setFont('helvetica', 'bold'); pdf.text('Billed to', 48, 124); pdf.text('Event', W / 2, 124);
  pdf.setFont('helvetica', 'normal');
  pdf.text([bill.name ?? '', bill.email ?? '', bill.phone ?? ''], 48, 140);
  pdf.text([bill.couple ?? '', `${fmtDate(b?.date)} · ${slotName(b?.slot)}`, b?.hallName ?? ''], W / 2, 140);
  let y = 210;
  pdf.setFont('helvetica', 'bold'); pdf.text('Description', 48, y); pdf.text('Amount', W - 48, y, { align: 'right' }); y += 8; pdf.line(48, y, W - 48, y); y += 18;
  pdf.setFont('helvetica', 'normal');
  for (const l of inv.lines) { const lines = pdf.splitTextToSize(l.label, W - 200); pdf.text(lines, 48, y); pdf.text((l.amount < 0 ? '- ' : '') + rs(l.amount), W - 48, y, { align: 'right' }); y += 16 * lines.length + 6; }
  y += 10; pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13); pdf.text(`Amount received: ${rs(inv.amount)}`, 48, y);
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(111, 98, 85); pdf.text('This receipt was made by SHAADI when the payment was recorded.', 48, y + 30);
  const blob = pdf.output('blob');
  const name = `SHAADI receipt ${inv.number}.pdf`;
  const dl = await Promise.resolve((window as any).claude?.use?.('downloads')).catch(() => null);
  if (dl?.save) { await dl.save({ filename: name, data: blob }); return; }
  const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
}

async function notificationsPage() {
  const list = (await store.notifications()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const unreadOnes = list.filter((n) => !n.read);
  render(head('Notifications', 'Updates', store.features.email ? 'Every email we send you also appears here.' : 'Approvals, payments and reminders from the hall.',
    unreadOnes.length ? h('button', { class: 'btn ghost', onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { await store.markRead(unreadOnes.map((n) => n.id)); await refreshUnread(); await notificationsPage(); }) }, 'Mark all as read') : h('span')),
    h('div', { class: 'card' }, list.length ? list.map((n) => h('div', { class: 'note' + (n.read ? ' read' : '') },
      h('div', { class: 'row between' }, h('b', null, n.title), h('span', { class: 'small mute' }, fmtTime(n.createdAt))),
      h('p', { style: { whiteSpace: 'pre-line', margin: '4px 0' } }, n.body ?? ''), n.bookingId ? h('a', { class: 'small', href: '#booking-' + n.bookingId }, 'Open booking') : null)) : empty('No notifications yet')));
}

async function profilePage() {
  const me = store.me!;
  const roles = me.roles.filter((g) => ADMIN || g === 'CUSTOMER').map((g) => ({ SUPER_ADMIN: 'Super admin', HALL_ADMIN: 'Hall admin', CUSTOMER: 'Customer' } as Record<string, string>)[g] ?? g).join(', ');
  const cards: Node[] = [];
  if (store.kind === 'aws') {
    const { updateUserAttributes, updatePassword } = await cognito();
    const pf = h('form', null, h('div', { class: 'grid g2' },
      field('Full name', h('input', { id: 'pf-name', name: 'name', value: me.name })),
      field('Mobile number', h('input', { id: 'pf-phone', name: 'phone', type: 'tel', value: me.phone, placeholder: '+919876543210' }), 'With country code, e.g. +91…')),
      h('button', { class: 'btn dark', type: 'submit' }, 'Save profile'));
    pf.addEventListener('submit', (e) => { e.preventDefault(); const v = formData(pf); busy(pf.querySelector('button'), async () => {
      if (v.phone && !/^\+\d{10,15}$/.test(v.phone)) throw new Error('Enter the mobile number with country code, like +919876543210.');
      await updateUserAttributes({ userAttributes: { name: v.name, ...(v.phone ? { phone_number: v.phone } : {}) } }); await store.refreshMe(); drawNav();
    }, 'Profile saved.'); });
    const pw = h('form', null, h('div', { class: 'grid g2' }, field('Current password', h('input', { name: 'old', type: 'password', autocomplete: 'current-password' })), field('New password', h('input', { name: 'nw', type: 'password', autocomplete: 'new-password' }), pwRule)),
      h('button', { class: 'btn dark', type: 'submit' }, 'Change password'));
    pw.addEventListener('submit', (e) => { e.preventDefault(); const v = formData(pw); busy(pw.querySelector('button'), async () => {
      if (!pwOk(v.nw)) throw new Error('New password: ' + pwRule);
      await updatePassword({ oldPassword: v.old, newPassword: v.nw }); pw.reset();
    }, 'Password changed.'); });
    cards.push(h('div', { class: 'card' }, h('h3', null, 'Profile'), pf), h('div', { class: 'card' }, h('h3', null, 'Password'), pw));
  } else {
    cards.push(h('div', { class: 'card' }, h('h3', null, 'Contact details'), h('p', null, `${me.name || '–'}`, h('br'), `${me.phone || 'No phone yet'}`, h('br'), `${me.email || ''}${me.city ? ' · ' + me.city : ''}`), h('a', { class: 'btn dark', href: '#signup' }, 'Edit details')),
      h('div', { class: 'card' }, h('h3', null, 'Signing in'), h('p', null, 'You log in to SHAADI with your Claude account, so there is no separate password here. Log out ends your SHAADI session on this device; to switch Claude accounts, sign out of claude.ai.')));
  }
  render(head('Your account', me.name || me.email || 'Your account', [me.email, roles].filter(Boolean).join(' · '),
      h('button', { class: 'btn ghost', onclick: (e: Event) => busy(e.currentTarget as HTMLButtonElement, async () => { await store.refreshMe(true); drawNav(); await profilePage(); }, 'Access refreshed.') }, 'Refresh my access'),
      h('button', { class: 'btn red', onclick: logOut }, 'Log out')),
    h('div', { class: 'grid g2' }, cards));
}

// ---------- Start ----------

export async function start(make: () => Promise<any>) {
  if (!ADMIN && typeof claude !== 'undefined') {
    // The admin site on Claude shows this same page with {site:'admin'} as its embed input, so both share one database.
    try { const e = await Promise.race([claude.use('embed'), new Promise((r) => setTimeout(() => r(null), 1500))]) as any; if (e?.input?.()?.site === 'admin') ADMIN = true; } catch { /* not embedded */ }
  }
  if (ADMIN) { document.documentElement.dataset.site = 'admin'; document.title = 'SHAADI · Hall owner'; if (!isPortalHash(location.hash)) history.replaceState(null, '', '#admin'); }
  addEventListener('hashchange', route);
  if (isPortalHash(location.hash)) { open(true); render(loading('Connecting…')); }
  let s = null;
  try { s = await make(); } catch (e) { console.warn(e); }
  if (!s) {
    setStore({ kind: 'artifact', me: null, features: { passwordAuth: false, onlinePay: false, email: false, manageRoles: false } } as any);
    document.body.classList.add('no-portal');
    if (isPortalHash(location.hash)) render(empty('Bookings are not connected here', 'Open this site with its backend, or inside Claude while signed in, to book halls and manage weddings.', h('a', { class: 'btn', href: '#top' }, 'Back to the 3D hall')));
    return;
  }
  setStore(s);
  document.body.classList.add('portal-ready');
  fillHomeDate();
  addEventListener('shaadi:auth', async (e) => {
    if ((e as CustomEvent).detail === 'failed') { open(true); render(empty('Sign-in did not finish', 'Please try again, or use your email and password.', h('a', { class: 'btn', href: '#login' }, 'Back to sign in'))); return; }
    let next = ''; try { next = sessionStorage.getItem('shaadi.next') ?? ''; sessionStorage.removeItem('shaadi.next'); } catch { /* optional */ }
    await refreshUnread();
    toast(`Signed in${store.me?.name ? ' as ' + store.me.name : ''}.`);
    go(next || homeRoute());
  });
  await route();
  refreshUnread();
  setInterval(() => { if (!document.hidden) refreshUnread(); }, 60000);
}

/** The home page's wheelchair form uses the signed-in customer's own wedding date, so every form shows the same date. */
async function fillHomeDate() {
  const inp = document.getElementById('axDate') as HTMLInputElement | null;
  if (!inp || !store.me || inp.value) return;
  try {
    const t = todayIST();
    const next = (await store.myBookings()).filter((b) => ['PENDING', 'APPROVED', 'CONFIRMED'].includes(b.status) && b.date >= t).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!next || inp.value) return;
    inp.value = next.date;
    for (const ev of ['input', 'change']) inp.dispatchEvent(new Event(ev, { bubbles: true }));
  } catch { /* the form still works with a date typed by hand */ }
}

export { refreshUnread, drawNav };
