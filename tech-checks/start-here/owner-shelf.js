// The Owner's own shelf (James, 28 Dec 2026: "Will I be able to add the shelf units myself? For my owner board?"). The Shelf stock
// box in his manager view asks for it (COS_SHELF_OPEN); this opens IT's own shelf over the page: same tests, same photo, same
// rules, with his name as the tester. When something changed, the box is told (COS_SHELF_CHANGED) and reads again.
import {sheet} from './sheet.js?v=shelf-spots-20261228';
import {shelfStock} from './shelf.js?v=shelf-spots-20261228';

const context = () => window.TechCheckContext;
const owner = () => {
  const c = context(), p = c?.getProfile?.(), id = c?.getSession?.()?.user?.id;
  return Boolean(!window.COS_VIEW_AS && c?.getRole?.() === 'owner' && c.getEffectiveRole?.() === 'owner' && id && p?.user_id === id &&
    p.active === true && !p.archived_at && !document.getElementById('appView')?.classList.contains('hidden'));
};
// Read from the page, not kept: a sheet's own close event comes a moment after it is gone.
const open = () => Boolean(document.querySelector('dialog.sh-shelf[open]'));
function ensureStyle() {
  if (document.querySelector('link[href*="start-here/style.css"]')) return;
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./style.css?v=shelf-spots-20261228', import.meta.url).href; document.head.append(css);
}
// New install or Swap at a site is an ordinary handoff: the Owner's own handoff page opens with the unit in it.
function startJob(unit, intent) {
  location.hash = '#tech-checks/handoffs';
  const until = Date.now() + 15000, wait = setInterval(() => {
    if (!document.querySelector('#ownerEquipmentTransfers .tc-transfer')) { if (Date.now() > until) clearInterval(wait); return; }
    clearInterval(wait);
    window.dispatchEvent(new CustomEvent('techcheck:start-job', {detail: {kind: 'checkout', unit, intent}}));
  }, 100);
}
window.addEventListener('message', event => {
  if (event.origin !== location.origin || event.data?.type !== 'COS_SHELF_OPEN') return;
  if (![...document.querySelectorAll('iframe')].some(f => f.contentWindow === event.source)) return;
  const tell = message => { try { event.source.postMessage(message, location.origin); } catch { /* the page that asked is gone */ } };
  const ok = owner() && !open();
  tell({type: 'COS_SHELF_OPENED', ok});
  if (!ok) return;
  ensureStyle();
  const {add, unit, act} = event.data;
  void shelfStock({context: context(), sheet, job: startJob, start: {add, unit, act}, changed: () => tell({type: 'COS_SHELF_CHANGED'}), closed: () => { if (!open()) tell({type: 'COS_SHELF_CLOSED'}); }});
});
