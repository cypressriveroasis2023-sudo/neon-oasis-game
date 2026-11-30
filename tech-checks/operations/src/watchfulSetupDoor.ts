// The Watchful setup check lives in the Tech Check page that holds this app (watchful-setup/host.js).
// This asks that page to open it; the page checks who is signed in, as it does for its own button.
// If the page does not answer (an older copy, this app opened on its own, a nested frame), it opens
// the Tech Check page itself with ?watchful=1, which opens the check once the account is confirmed.
export const WATCHFUL_SETUP_TOOL = 'Watchful setup check';
const techCheckPage = () => new URL('../../index.html?watchful=1', location.href).href;
export function openWatchfulSetup(): void {
  if (location.origin === 'null') return;
  if (window.parent === window) { location.assign(techCheckPage()); return; }
  let answered = false;
  const onAnswer = (event: MessageEvent) => {
    if (event.origin === location.origin && event.data?.type === 'COS_WATCHFUL_OPENED') answered = true;
  };
  window.addEventListener('message', onAnswer);
  const ask = { type: 'COS_WATCHFUL_OPEN' };
  window.parent.postMessage(ask, location.origin);
  try { if (window.top && window.top !== window.parent) window.top.postMessage(ask, location.origin); } catch { /* another site above */ }
  window.setTimeout(() => {
    window.removeEventListener('message', onAnswer);
    if (answered) return;
    try { (window.top || window).location.assign(techCheckPage()); } catch { location.assign(techCheckPage()); }
  }, 2500);
}
