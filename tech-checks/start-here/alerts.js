// Phone alerts: a tech hears about a unit sent to them (James Martin, 26 Dec 2026: "C" = a notification in the app at
// once, and a text from the office line if nobody opens it in 15 minutes).
// This screen only turns the phone's notifications on and saves the tech's own cell number; the sending is done by the
// server (database-maintenance/techcheck-handoff-notices-v1.sql and the techcheck-handoff-notify function).
// Opening Tech Check's home counts as seeing what waits, so no text follows (noticeSeen).

const node = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const missing = e => e?.code === 'PGRST202' || e?.code === '42883' || /could not find the function/i.test(e?.message || '');

export function alertsClient(context) {
  const rpc = async (name, args = {}) => {
    const {data, error} = await context.db.rpc(name, args);
    if (error) throw Object.assign(new Error(error.message || 'Tech Check could not answer. Try again.'), {missing: missing(error)});
    return data;
  };
  return {
    async phone() {
      const d = await rpc('techcheck_my_phone_v1');
      return {saved: d?.saved === true, last4: typeof d?.last4 === 'string' ? d.last4 : ''};
    },
    async savePhone(value) {
      const d = await rpc('techcheck_my_phone_set_v1', {p_phone: value});
      return {saved: d?.saved === true, last4: typeof d?.last4 === 'string' ? d.last4 : ''};
    },
    async seen() { return Number(await rpc('techcheck_notice_seen_v1')) || 0; },
  };
}

// The tech has the home on screen: what waits for them counts as seen. At most once every 30 seconds; never an error on screen.
let seenAt = 0, seenBy = '';
export async function noticeSeen(context, actor) {
  if (!context?.db || !actor || document.hidden) return;
  if (seenBy === actor && Date.now() - seenAt < 30000) return;
  seenBy = actor; seenAt = Date.now();
  try { await alertsClient(context).seen(); } catch { /* the server may not have it yet; nothing to show */ }
}

// New data reached the screen (a refresh, the handoff list read again): the next home drawn may mark it seen at once.
export function noticeSeenAgain() { seenAt = 0; }

// Ten digits, shown the way people write them. Pure.
export function phoneShape(value) {
  let d = String(value ?? '').replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : '';
}

// What this phone can do about notifications, in plain words. Pure (the state comes from TechCheckNotifications).
export function pushWords(state, {iphone = false, homeScreen = false} = {}) {
  if (state?.ready) return {on: true, line: 'On. This phone gets a notification when a unit is sent to you.', button: ''};
  if (state?.permission === 'denied') return {on: false, line: 'Blocked in this phone\u2019s settings. Open Settings, find Tech Check, and allow notifications.', button: ''};
  if (iphone && !homeScreen) return {on: false, line: 'On an iPhone, add Tech Check to the Home Screen first (Share, then Add to Home Screen), open it from there, and come back here.', button: ''};
  if (!state?.supported) return {on: false, line: 'This browser cannot get notifications. The text below still reaches you.', button: ''};
  return {on: false, line: 'Off on this phone.', button: 'Turn on notifications'};
}

export async function phoneAlerts({context, sheet}) {
  const {body} = sheet('Phone alerts');
  const client = alertsClient(context);
  body.append(node('p', 'When IT, Service or another tech sends you a unit, Tech Check tells you. If you do not open Tech Check within 15 minutes, a text comes from the office line.', 'sh-note'));

  // 1. Notifications on this phone
  const push = node('section', '', 'sh-alert-part'); push.dataset.shAlert = 'push';
  push.append(node('h3', 'Notifications on this phone'));
  const pushLine = node('p', 'Checking this phone\u2026', 'sh-note'), pushBtn = node('button', '', 'sh-go'); pushBtn.type = 'button'; pushBtn.hidden = true;
  push.append(pushLine, pushBtn);
  const iphone = /iPhone|iPad|iPod/i.test(navigator.userAgent || ''), homeScreen = window.matchMedia?.('(display-mode: standalone)')?.matches || navigator.standalone === true;
  const drawPush = async () => {
    const tn = window.TechCheckNotifications;
    const state = tn?.pushAlertState ? await tn.pushAlertState().catch(() => null) : null;
    const w = pushWords(state || {supported: false}, {iphone, homeScreen});
    pushLine.textContent = w.line; push.dataset.on = w.on ? 'yes' : 'no';
    pushBtn.textContent = w.button; pushBtn.hidden = !w.button;
  };
  pushBtn.onclick = async () => {
    pushBtn.disabled = true; pushLine.textContent = 'Asking this phone\u2026';
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') await window.TechCheckNotifications?.registerPhonePush?.();
    } catch (e) { pushLine.textContent = e?.message || 'This phone did not turn notifications on.'; pushBtn.disabled = false; return; }
    pushBtn.disabled = false; await drawPush();
  };

  // 2. A text if you miss it
  const text = node('section', '', 'sh-alert-part'); text.dataset.shAlert = 'text';
  text.append(node('h3', 'A text if you miss it'));
  const textLine = node('p', 'Reading your saved number\u2026', 'sh-note');
  const form = node('form', '', 'sh-alert-form'); form.hidden = true;
  const label = node('label', 'Your cell number'), input = node('input'); input.type = 'tel'; input.inputMode = 'tel'; input.autocomplete = 'tel';
  input.placeholder = '832 555 0142'; input.setAttribute('aria-label', 'Your cell number'); label.append(input);
  const save = node('button', 'Save my number', 'sh-go'); save.type = 'submit';
  const remove = node('button', 'Stop texts', 'sh-link'); remove.type = 'button'; remove.hidden = true;
  const msg = node('p', '', 'sh-msg'); msg.setAttribute('role', 'status');
  form.append(label, save, remove, msg);
  text.append(textLine, form);
  const drawPhone = p => {
    textLine.textContent = p.saved ? 'Texts go to your number ending ' + p.last4 + '. Type a new one to change it.' : 'No number saved yet. Texts come only to this number, only for handoffs, from 6 AM to 9 PM.';
    remove.hidden = !p.saved; form.hidden = false;
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const d = phoneShape(input.value);
    if (!d) { msg.textContent = 'Type your 10-digit cell number.'; input.focus(); return; }
    save.disabled = true; msg.textContent = 'Saving\u2026';
    try { drawPhone(await client.savePhone(d)); input.value = ''; msg.textContent = 'Saved.'; }
    catch (err) { msg.textContent = err.message; }
    finally { save.disabled = false; }
  };
  remove.onclick = async () => {
    remove.disabled = true; msg.textContent = 'Removing\u2026';
    try { drawPhone(await client.savePhone('')); msg.textContent = 'Texts are off. Notifications on this phone still work.'; }
    catch (err) { msg.textContent = err.message; }
    finally { remove.disabled = false; }
  };

  body.append(push, text);
  void drawPush();
  try { drawPhone(await client.phone()); }
  catch (e) { textLine.textContent = e.missing ? 'Texts are not set up on Tech Check yet.' : e.message; }
}
