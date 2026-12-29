// The Owner's own shelf (James, 28 Dec 2026: "Will I be able to add the shelf units myself? For my owner board?"). The Shelf stock
// box in his manager view asks for it (COS_SHELF_OPEN); this opens IT's own shelf over the page: same tests, same photo, same
// rules, with his name as the tester. When something changed, the box is told (COS_SHELF_CHANGED) and reads again.
import {sheet} from './sheet.js?v=shelf-wait-20261229';
import {shelfStock} from './shelf.js?v=shelf-checkin-20261229';

const context = () => window.TechCheckContext;
const owner = () => {
  const c = context(), p = c?.getProfile?.(), id = c?.getSession?.()?.user?.id;
  return Boolean(!window.COS_VIEW_AS && c?.getRole?.() === 'owner' && c.getEffectiveRole?.() === 'owner' && id && p?.user_id === id &&
    p.active === true && !p.archived_at && !document.getElementById('appView')?.classList.contains('hidden'));
};
// Read from the page, not kept: a sheet's own close event comes a moment after it is gone.
// IT has the same Shelf tab on its COS (James, 29 Dec 2026: "Is it set up on victors log in also? That way he has the same
// thing I do for the shelf?"). An IT sign-in has no manager read, so this page also reads the shelf for it (COS_SHELF_REQUEST).
const it = () => {
  const c = context(), p = c?.getProfile?.(), id = c?.getSession?.()?.user?.id;
  return Boolean(!window.COS_VIEW_AS && c?.getRole?.() === 'it' && id && p?.user_id === id && p.active === true && !p.archived_at &&
    !document.getElementById('appView')?.classList.contains('hidden') && !document.body.classList.contains('owner-test-role-preview'));
};
const open = () => Boolean(document.querySelector('dialog.sh-shelf[open]'));
function ensureStyle() {
  if (document.querySelector('link[href*="start-here/style.css"]')) return;
  const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = new URL('./style.css?v=shelf-checkin-20261229', import.meta.url).href; document.head.append(css);
}
// New install or Swap at a site is an ordinary handoff: the Owner's own handoff page opens with the unit in it.
function startJob(unit, intent) {
  if (it()) {
    // IT's desk is on this same page, behind its COS: show it, then hand it the unit.
    window.dispatchEvent(new CustomEvent('cos:it-open-desk'));
    const until = Date.now() + 15000, wait = setInterval(() => {
      if (!document.querySelector('#cosITDailyHost .tc-transfer')) { if (Date.now() > until) clearInterval(wait); return; }
      clearInterval(wait);
      window.dispatchEvent(new CustomEvent('techcheck:start-job', {detail: {kind: 'checkout', unit, intent}}));
    }, 100);
    return;
  }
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
  const ok = (owner() || it()) && !open();
  tell({type: 'COS_SHELF_OPENED', ok});
  if (!ok) return;
  ensureStyle();
  const {add, unit, act} = event.data;
  void shelfStock({context: context(), sheet, job: startJob, start: {add, unit, act}, changed: () => tell({type: 'COS_SHELF_CHANGED'}), closed: () => { if (!open()) tell({type: 'COS_SHELF_CLOSED'}); }});
});

// What IT's Shelf tab reads: the shelf, and today's handoffs for "Sent to techs today". Same shapes as the Owner's manager read.
const TYPES = ['Sniper','Ranger','Spotter','Solar Spotter'];
const PURPOSE = {installation:'Installation', truck_replenishment:'Truck replenishment', swap:'Swap', return:'Return'};
const text = (v, max = 120) => (typeof v === 'string' || typeof v === 'number') ? String(v).replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, max) : '';
const time = v => { const at = typeof v === 'string' ? Date.parse(v) : NaN; return Number.isFinite(at) ? new Date(at).toISOString() : null; };
const PHOTO = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f]{64}\.jpg$/i;
let photos = new Set();
function shelfOf(data, paths) {
  if (!Array.isArray(data?.ready) || !Array.isArray(data?.techs)) return null;
  return {want: Math.max(2, Math.min(50, data.techs.length)),
    units: data.ready.slice(0, 200).filter(r => r && TYPES.includes(r.type)).map(r => {
      const photo = typeof r.photo === 'string' && PHOTO.test(r.photo) ? r.photo : '';
      if (photo) paths.add(photo);
      return {key: text(r.key, 120), type: r.type, tag: text(r.tag, 40), by: text(r.tested_by, 80) || 'IT', at: time(r.tested_at), photo};
    }).filter(r => r.tag),
    waiting: !Array.isArray(data.waiting) ? null : data.waiting.slice(0, 200).filter(r => r && TYPES.includes(r.type)).map(r => {
      const needs = (Array.isArray(r.needs) ? r.needs : []).map(n => text(n, 40)).filter(n => n && n !== 'Something else'), note = text(r.note, 200);
      return {key: text(r.key, 120), type: r.type, tag: text(r.tag, 40), needs: needs.length ? needs.join(', ') + (note ? ': ' + note : '') : note || 'something else', by: text(r.by, 80) || 'IT', at: time(r.at)};
    }).filter(r => r.tag)};
}
const exchangeOf = row => typeof row?.id !== 'string' ? null : {id: row.id.toLowerCase(), purpose: PURPOSE[row.purpose] || 'Purpose not set',
  items: (Array.isArray(row.manifest) ? row.manifest : []).slice(0, 20).map(i => [text(i?.family, 40), text(i?.unit_tag, 40)].filter(Boolean).join(' ')).filter(Boolean),
  from: text(row.it_name, 80) || 'IT', to: text(row.service_name, 80) || 'Service', state: text(row.state, 40) || 'unknown', at: time(row.updated_at) || time(row.created_at),
  events: (Array.isArray(row.events) ? row.events : []).slice(-40).map(e => ({kind: e?.kind === 'checkout' ? 'checkout' : e?.kind === 'receipt' ? 'receipt' : 'other', who: text(e?.actor_name, 80) || 'Unknown', at: time(e?.signed_at), photos: [], differences: 0, report: null}))};
async function shelfRead() {
  const db = context().db, paths = new Set();
  const read = await db.rpc('shelf_v1');
  const shelf = read?.error ? null : shelfOf(read?.data, paths);
  if (!shelf) throw new Error('unavailable');
  let exchanges = null;
  try { const h = await db.rpc('techcheck_transfer_context_v1'); if (!h?.error && Array.isArray(h?.data?.transfers)) exchanges = h.data.transfers.slice(0, 100).map(exchangeOf).filter(Boolean); } catch { /* the shelf still shows */ }
  photos = paths;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(new Date()).map(x => [x.type, x.value]));
  return {day: [p.year, p.month, p.day].join('-'), at: new Date().toISOString(), techs: [], it: [], shelf, exchanges};
}
window.addEventListener('message', async event => {
  const data = event.data;
  if (event.origin !== location.origin || data?.type !== 'COS_SHELF_REQUEST' || typeof data.requestId !== 'string' || !/^[a-zA-Z0-9-]{1,100}$/.test(data.requestId)) return;
  if (![...document.querySelectorAll('iframe')].some(f => f.contentWindow === event.source)) return;
  // The Owner's shelf comes with his manager read; this answers IT only, and never hands one account's read to another.
  const who = context()?.getSession?.()?.user?.id;
  if (!it()) return;
  let reply = {error: 'unavailable'};
  try {
    if (data.kind === 'read') reply = {snapshot: await shelfRead()};
    else if (data.kind === 'photo' && typeof data.path === 'string' && photos.has(data.path)) {
      const signed = await context().db.storage.from('techcheck-transfer-evidence').createSignedUrl(data.path, 300);
      if (!signed?.error && typeof signed?.data?.signedUrl === 'string') reply = {url: signed.data.signedUrl};
    } else reply = {error: 'invalid'};
  } catch { /* answered as unavailable */ }
  if (!it() || context()?.getSession?.()?.user?.id !== who) return;
  try { event.source.postMessage({...reply, type: 'COS_SHELF_RESPONSE', requestId: data.requestId}, location.origin); } catch { /* the page that asked is gone */ }
});
