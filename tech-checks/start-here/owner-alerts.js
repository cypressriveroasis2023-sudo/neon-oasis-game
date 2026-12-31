// The Owner's phone is offered its notifications (James Martin, 29 Dec 2026: a morning summary on his phone). The COS
// app covers Tech Check's own menu for him, so a small card asks once. Sending is done by the server.
const KEY = 'cos.ownerAlerts.later';
const phone = () => window.matchMedia?.('(pointer: coarse)')?.matches && Math.min(screen.width, screen.height) < 700;
const installed = () => window.matchMedia?.('(display-mode: standalone)')?.matches || navigator.standalone === true;
const later = () => { try { return Number(localStorage.getItem(KEY)) > Date.now(); } catch { return false; } };

async function offer(tries = 0) {
  const c = window.TechCheckContext, n = window.TechCheckNotifications;
  const owner = c?.getRole?.() === 'owner' && !document.getElementById('appView')?.classList.contains('hidden');
  if (!owner || !n) { if (tries < 60) setTimeout(() => void offer(tries + 1), 1000); return; }
  if (window.top !== window || navigator.webdriver || !phone() || later()) return;
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent) && !installed()) return;
  const state = await n.pushAlertState();
  if (!state.supported || state.permission === 'denied') return;
  // Permission already given (this browser was signed up before): save it for this sign-in without asking again.
  if (state.permission === 'granted') { try { await n.registerPhonePush(); } catch { /* next open tries again */ } return; }

  const card = document.createElement('div');
  card.id = 'cosOwnerAlerts';
  card.setAttribute('role', 'dialog');
  card.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(88px + env(safe-area-inset-bottom));z-index:8500;background:radial-gradient(130% 90% at 0% 0%,#1d1d1d 0%,#111111 60%,#0b0b0b 100%);color:#f1f4f8;border:1px solid rgba(226,181,68,.5);border-radius:14px;padding:14px;box-shadow:0 12px 40px #000a;font:15px/1.35 system-ui';
  const words = document.createElement('div');
  words.textContent = 'Get your COS morning summary and down alerts on this phone.';
  const button = (label, solid) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.style.cssText = 'margin:10px 8px 0 0;padding:10px 14px;border-radius:10px;font:600 15px system-ui;' + (solid ? 'color:#1a1408;border:1px solid #f6dc84;background:linear-gradient(180deg,#f6dc84,#e2b544 55%,#c9962a)' : 'color:#f6dc84;border:1px solid rgba(226,181,68,.5);background:transparent');
    return b;
  };
  const on = button('Turn on notifications', true), no = button('Not now', false);
  on.onclick = async () => {
    on.disabled = true;
    try {
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications were not allowed.');
      await n.registerPhonePush();
      words.textContent = 'Notifications are on for this phone.';
      on.remove(); no.textContent = 'Close';
    } catch (e) { words.textContent = e?.message || 'That did not work. Try again.'; on.disabled = false; }
  };
  no.onclick = () => { try { localStorage.setItem(KEY, String(Date.now() + 86400000)); } catch { /* ask again next time */ } card.remove(); };
  card.append(words, on, no);
  document.body.append(card);
}
void offer();
