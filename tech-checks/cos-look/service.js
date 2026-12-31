// The COS look for Tech Check's Service home, IT phone home and handoff screens: every button gets its own COS icon (never an emoji),
// on the same graphite-and-champagne cards as the COS app, so the two read as one program.
// Only looks change: no button, label, rule or status colour is added, removed or moved.
import {cosIcon} from './icons.js';

export const COS_BUTTON_ICONS = [
  ['[data-wl-service-open-job]', 'ticket'],
  ["[data-wl-svc='inspect']", 'truckCheck'],
  ['[data-wl-service-trailer-inspection]', 'trailer'],
  ['[data-wl-service-truck-inventory]', 'inventory'],
  ['[data-wl-service-return]', 'returnIT'],
  ['[data-cos-my-truck]', 'truck'],
  ['[data-cos-ticketfree-returns]', 'swaps'],
  ['[data-cos-watchful-setup]', 'watchful'],
  ['[data-watchful-next]', 'install'],
  // IT phone home and the handoff screens (IT and Service)
  ["[data-cos-it-view='handoffs']", 'handOver'],
  ["[data-cos-it-view='fleet']", 'map'],
  ['[data-tc-checkout]', 'outToTech'],
  ['[data-tc-return]', 'checkIn'],
  ['[data-tc-checkin]', 'checkIn'],
  ['[data-tc-cancel]', 'cancelHandoff'],
  ['[data-tc-receive]', 'signFor'],
  ['[data-tc-purpose]', 'flag'],
  ['[data-tc-reload]', 'refresh'],
  ['[data-tc-photo]', 'photo'],
];
const EMOJI = /^[\s\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}️‍]+/u;

// Take a leading emoji off a button's words (the icon replaces it), leaving the words themselves alone.
export function dropLeadingEmoji(button) {
  const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.nodeValue.trim()) continue;
    if (EMOJI.test(t.nodeValue)) t.nodeValue = t.nodeValue.replace(EMOJI, '');
    return;
  }
}
export function decorate(root = document) {
  for (const [sel, name] of COS_BUTTON_ICONS) {
    for (const b of root.querySelectorAll(sel)) {
      if (b.tagName !== 'BUTTON' || b.querySelector(':scope > .cl-ico')) continue;
      dropLeadingEmoji(b);
      b.prepend(cosIcon(name));
      b.classList.add('cl-has-ico');
    }
  }
}
if (typeof document !== 'undefined') {
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./service.css?v=black-page-20261231', import.meta.url).href; document.head.append(css);
  const desk = document.createElement('link'); desk.rel = 'stylesheet'; desk.href = new URL('./desk.css?v=big-tiles-20261217', import.meta.url).href; document.head.append(desk);
  let queued = false;
  const run = () => { if (queued) return; queued = true; queueMicrotask(() => { queued = false; decorate(); }); };
  new MutationObserver(run).observe(document.body, {subtree: true, childList: true});
  run();
}
