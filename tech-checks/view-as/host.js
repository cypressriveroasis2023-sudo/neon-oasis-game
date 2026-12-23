// View as IT / Service, for the Owner (James, 23 Dec 2026: "I just don't like the way it looks and feels between the
// techs and IT and service and me if I am testing from my account"; he chose a switch that shows the exact screens).
//
// The COS app's Tech Check page asks for it (COS_VIEW_AS_OPEN). This lays the real Tech Check page over the manager's
// own, in a frame, once for IT and once for Service. Each frame keeps its own sign-in (view-as/session.js), so the
// manager stays signed in as himself underneath and goes back and forth with one tap. Nothing here signs anyone in:
// the frame shows the ordinary sign-in screen the first time, and the person types the test login themselves.
//
// It is the real app on a real login, so what is done in it is saved like any tech's work. The bar says so.
const ROLES = {it: {word: 'IT', login: 'Test IT'}, service: {word: 'Service', login: 'Test Service'}};
const context = () => window.TechCheckContext;
const owner = () => {
  const c = context(), p = c?.getProfile?.(), id = c?.getSession?.()?.user?.id;
  return Boolean(!window.COS_VIEW_AS && c?.getRole?.() === 'owner' && c.getEffectiveRole?.() === 'owner' && id && p?.user_id === id &&
    p.active === true && !p.archived_at && !document.getElementById('appView')?.classList.contains('hidden'));
};
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
let panel = null, shown = null, asker = null, before = null, watch = 0;
const frames = {};

function ensureStyle() {
  if (document.querySelector('link[data-cos-view-as]')) return;
  const sheet = make('link', {rel: 'stylesheet', href: new URL('./style.css?v=view-as-20261223', import.meta.url).href});
  sheet.dataset.cosViewAs = '';
  document.head.append(sheet);
}

// What the frame is showing, read from the frame's own page (same site).
function reading(role) {
  let c = null;
  try { c = frames[role]?.contentWindow?.TechCheckContext; } catch { c = null; }
  if (!c) return {state: 'loading'};
  const p = c.getProfile?.(), id = c.getSession?.()?.user?.id;
  if (!id || !p || p.user_id !== id) return {state: 'signin'};
  const name = p.full_name || p.username || 'This login';
  if (p.role !== role) return {state: 'wrong', name};
  return {state: /^test\b/i.test(name) ? 'test' : 'real', name};
}
function words(role) {
  const r = ROLES[role], now = reading(role);
  if (now.state === 'loading') return ['', 'Opening Tech Check as ' + r.word + '…'];
  if (now.state === 'signin') return ['warn', 'Sign in below with the ' + r.login + ' login. You do this once on this device.'];
  if (now.state === 'wrong') return ['bad', now.name + ' is not ' + (role === 'it' ? 'an IT' : 'a Service') + ' login. Sign out below, then sign in with the ' + r.login + ' login.'];
  if (now.state === 'real') return ['bad', 'This is ' + now.name + '’s own login. Anything you do here is saved as their work.'];
  return ['ok', 'Signed in as ' + now.name + '. This is the real ' + r.word + ' Tech Check: what you do is saved, on real shop units.'];
}
function paint() {
  if (!panel || !shown) return;
  for (const role of Object.keys(ROLES)) {
    panel.querySelector('[data-view-as-pick="' + role + '"]').setAttribute('aria-pressed', String(role === shown));
    if (frames[role]) frames[role].hidden = role !== shown;
  }
  const [tone, text] = words(shown), line = panel.querySelector('.cos-view-as-line');
  if (line.textContent !== text) line.textContent = text;
  line.dataset.tone = tone;
  panel.setAttribute('aria-label', 'Tech Check as ' + ROLES[shown].word);
}
function show(role) {
  shown = role;
  if (!frames[role]) {
    frames[role] = make('iframe', {title: 'Tech Check as ' + ROLES[role].word, src: new URL('../index.html?viewas=' + role, import.meta.url).href});
    frames[role].setAttribute('allow', 'camera; geolocation; clipboard-write');
    panel.querySelector('.cos-view-as-stage').append(frames[role]);
  } else {
    // The other side may have just sent or signed something: read again so it is on this side's screen.
    try { frames[role].contentWindow?.TechCheckContext?.refresh?.(); } catch { /* it reads again by itself */ }
  }
  paint();
}
function close() {
  if (!panel || panel.hidden) return;
  panel.hidden = true;
  document.documentElement.classList.remove('cos-view-as-open');
  clearInterval(watch); watch = 0; shown = null;
  try { asker?.postMessage({type: 'COS_VIEW_AS_CLOSED'}, location.origin); } catch { /* the page that asked is gone */ }
  try { context()?.refresh?.(); } catch { /* the manager's own page reads again on its own */ }
  if (before?.isConnected) before.focus();
  asker = null; before = null;
}
function open(role, source) {
  ensureStyle();
  if (!panel) {
    const pick = key => make('button', {type: 'button', className: 'cos-view-as-pick', textContent: ROLES[key].word, onclick: () => show(key)});
    const picks = Object.keys(ROLES).map(key => { const b = pick(key); b.dataset.viewAsPick = key; return b; });
    panel = make('section', {className: 'cos-view-as', hidden: true},
      make('header', {className: 'cos-view-as-bar'},
        make('div', {className: 'cos-view-as-who'}, make('span', {textContent: 'Viewing as'}), make('div', {className: 'cos-view-as-picks'}, ...picks)),
        make('button', {type: 'button', className: 'cos-view-as-back', textContent: 'Back to me', onclick: close}),
        make('p', {className: 'cos-view-as-line'})),
      make('div', {className: 'cos-view-as-stage'}));
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
    panel.querySelector('.cos-view-as-line').setAttribute('role', 'status');
    panel.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(); } });
    document.body.append(panel);
  }
  asker = source || null;
  before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  panel.hidden = false;
  document.documentElement.classList.add('cos-view-as-open');
  show(role);
  panel.querySelector('[data-view-as-pick="' + role + '"]').focus();
  clearInterval(watch);
  watch = setInterval(() => { if (!owner()) close(); else paint(); }, 1500);
}

window.addEventListener('message', event => {
  const data = event.data;
  if (event.origin !== location.origin || data?.type !== 'COS_VIEW_AS_OPEN' || !event.source) return;
  // Only a page this page itself is showing may ask.
  if (![...document.querySelectorAll('iframe')].some(frame => frame.contentWindow === event.source)) return;
  const ok = owner() && Object.hasOwn(ROLES, data.role);
  if (ok) open(data.role, event.source);
  event.source.postMessage({type: 'COS_VIEW_AS_OPENED', role: data.role, ok}, location.origin);
});
// Signing out, or another person signing in, takes the view away with it.
window.addEventListener('techcheck:view-changed', () => { if (panel && !panel.hidden && !owner()) close(); });
