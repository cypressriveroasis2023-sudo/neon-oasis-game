// The Vision button (James, 18 Dec 2026). Ask Vision opens full screen over COS on the Tech Check page around this
// app (ask-vision-launcher.js), so COS stays loaded underneath and "‹ COS" comes straight back to it. If that page
// does not answer (an older copy, this app opened on its own), the Ask Vision page opens in the whole window instead.
export function openAskVision(): void {
  if (location.origin === 'null') return;
  const page = new URL('../../ask-vision.html', window.location.href).href;
  const whole = () => { try { (window.top || window).location.assign(page); } catch { window.location.assign(page); } };
  if (window.parent === window) { whole(); return; }
  let answered = false;
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const onClose = (event: MessageEvent) => {
    if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== 'COS_ASK_VISION_CLOSED') return;
    window.removeEventListener('message', onClose);
    if (event.data.restore === true && trigger?.isConnected) trigger.focus();
  };
  const onAnswer = (event: MessageEvent) => {
    if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== 'COS_ASK_VISION_OPENED') return;
    answered = true;
    window.removeEventListener('message', onAnswer);
    // An explicit denial is not an older host: never navigate around it.
    if (event.data.ok !== true) window.dispatchEvent(new CustomEvent('cos-vision-access-denied'));
    else window.addEventListener('message', onClose);
  };
  window.addEventListener('message', onAnswer);
  window.parent.postMessage({type: 'COS_ASK_VISION_OPEN'}, location.origin);
  window.setTimeout(() => { if (!answered) { window.removeEventListener('message', onAnswer); whole(); } }, 12000);
}
