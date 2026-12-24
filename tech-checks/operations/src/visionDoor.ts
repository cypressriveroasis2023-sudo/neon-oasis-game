// 18 Dec 2026 (James's screen recording: "‹ COS" from Vision reloaded all of COS, robot intro included).
// The Vision button asks the Tech Check page to open Ask Vision over COS, so COS stays loaded underneath
// and coming back is instant. With no parent page, or one that does not answer, it opens the page whole as before.
// 24 Dec 2026 (James: "vision ai when clicked only works when it wants to"): the button shows it is working from the
// tap until the page answers (aria-busy, styled in cosThemeApp.css), a second tap in that time is not a second
// request, and a parent that says the request arrived is given time to finish its check.
let opening = false;
export function openAskVision(): void {
  if (location.origin === 'null') return;
  const page = new URL('../../ask-vision.html', window.location.href).href;
  const whole = () => { try { (window.top || window).location.assign(page); } catch { window.location.assign(page); } };
  if (window.parent === window) { whole(); return; }
  if (opening) return;
  opening = true;
  let answered = false;
  let fallback = 0;
  const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  // A phone does not move the cursor to a tapped button, so the tap itself and the menu's own Vision buttons are marked too.
  const tapped = window.event?.target instanceof Element ? window.event.target.closest('button') : null;
  const buttons = new Set<Element>(document.querySelectorAll('button.cos-approved-vision'));
  if (tapped) buttons.add(tapped);
  if (trigger instanceof HTMLButtonElement) buttons.add(trigger);
  buttons.forEach(button => button.setAttribute('aria-busy', 'true'));
  const done = () => {
    opening = false;
    buttons.forEach(button => button.removeAttribute('aria-busy'));
    window.clearTimeout(fallback);
    window.removeEventListener('message', onAnswer);
  };
  const onClose = (event: MessageEvent) => {
    if (event.origin !== location.origin || event.source !== window.parent || event.data?.type !== 'COS_ASK_VISION_CLOSED') return;
    window.removeEventListener('message', onClose);
    if (event.data.restore === true && trigger?.isConnected) trigger.focus();
  };
  const giveUp = () => { if (!answered) { done(); whole(); } };
  const onAnswer = (event: MessageEvent) => {
    if (event.origin !== location.origin || event.source !== window.parent) return;
    if (event.data?.type === 'COS_ASK_VISION_OPENING') {
      // The page is there and checking: allow it its own limits (opening screen, sign-in renewal, two tries) before opening the page whole.
      window.clearTimeout(fallback);
      fallback = window.setTimeout(giveUp, 30000);
      return;
    }
    if (event.data?.type !== 'COS_ASK_VISION_OPENED') return;
    answered = true;
    done();
    // An explicit denial is not an older host: never navigate around it.
    if (event.data.ok !== true) window.dispatchEvent(new CustomEvent('cos-vision-access-denied'));
    else window.addEventListener('message', onClose);
  };
  window.addEventListener('message', onAnswer);
  window.parent.postMessage({type: 'COS_ASK_VISION_OPEN'}, location.origin);
  fallback = window.setTimeout(giveUp, 12000);
}
