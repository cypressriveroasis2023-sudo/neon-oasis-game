import {api} from './api';
import {readParentAccessToken} from './cosPowerAlarms';
import {readFixList, releaseHold} from './fixList';
import {inhandRouterBrand} from './inhandRouterStatus';
import {
  linkRouter, readRouterDetails, ROUTER_DETAIL_FRESH_MS, routerCurrent, unitKeyOf,
  type RouterDetails, type RouterInventory,
} from './routerDetails';

export type RouterSave = {type: 'name'} | {type: 'serial'; serial: string} | {type: 'product'; serial: string};
type Check = {allowed: boolean; message: string; unit?: string};
const changed = 'This record changed. Run Check & Fix again before saving.';
const unconfirmed = 'COS could not confirm the save. Run Check & Fix again before making another change.';
const refuse = (message: string): Check => ({allowed: false, message});
const serialOf = (value: string) => value.trim().toUpperCase();
const fresh = (at: string | undefined, now: number) => {
  const age = now - Date.parse(at || '');
  return age >= 0 && age <= ROUTER_DETAIL_FRESH_MS;
};
const sameRecord = (a: RouterInventory, b: RouterInventory) =>
  a.productId === b.productId && a.placement === b.placement && a.label === b.label &&
  a.unit === b.unit && a.issue === b.issue && JSON.stringify(a.checks) === JSON.stringify(b.checks);

/** The entered serial must come from the installed equipment. Never generate it from a unit name or IP. */
export function validateRouterSave(item: RouterInventory, details: RouterDetails, action: RouterSave, now: number): Check {
  const c = item.checks, inventory = details.inventory || [];
  const hits = inventory.filter(i => i.productId === item.productId);
  if (!c || item.placement !== 'FIELD' || !/^[1-9]\d{0,14}$/.test(item.productId) ||
      hits.length !== 1 || !sameRecord(item, hits[0]) || c.provider || c.reportedBy || c.sharedWith) return refuse(changed);
  const key = unitKeyOf(item.unit || '');
  const byUnit = details.routers.filter(r => unitKeyOf(r.unit) === key);
  if (key && inventory.filter(i => i.unit && unitKeyOf(i.unit) === key).length !== 1) return refuse(changed);

  if (action.type === 'name') {
    if (c.hold !== 'name' || byUnit.length > 1 || byUnit.some(r => r.linkDoubt ||
        details.routers.filter(other => serialOf(other.serial) === serialOf(r.serial)).length !== 1)) return refuse(changed);
    return {allowed: true, unit: item.unit, message: 'Confirm that “' + item.label + '” is the correct name for A#' + item.productId + '.'};
  }
  if (c.hold) return refuse('Resolve the hold first, then run Check & Fix again.');
  const serial = serialOf(action.serial);
  if (!/^[A-Z0-9-]{6,40}$/.test(serial)) return refuse('Enter the full serial from the installed InHand router.');
  const linked = details.routers.filter(r => serialOf(r.serial) === serial);
  const unlinked = details.unmatched.filter(r => serialOf(r.serial) === serial);
  if (action.type === 'serial') {
    if (c.serialEntry !== true || !item.unit || byUnit.length ||
        details.units.filter(u => unitKeyOf(u) === key).length !== 1 || !details.units.includes(item.unit)) return refuse(changed);
    if (linked.length) return refuse('This serial already has a COS link. Check both units before changing either.');
    const r = unlinked[0];
    if (unlinked.length !== 1 || !r.online || !fresh(r.at, now))
      return refuse('Find this serial in InHand and confirm it is online. Check again after the next InHand update.');
    if (/bad|broken|test|retired|do not use/i.test(r.name || '') || inhandRouterBrand(null, r.model) !== 'other')
      return refuse('This router is flagged or uses a different provider. Verify the installed equipment with IT.');
    return {allowed: true, unit: item.unit, message: 'Link ' + serial + ' to ' + item.unit + ' (A#' + item.productId + ').'};
  }

  // Unassigned routers deliberately have a missing-ID warning. The database separately checks
  // that no Product ID exists, all their active cameras agree, and the address is unique.
  const label = unitKeyOf(item.label), r = linked[0];
  if (action.type !== 'product' || c.allowProduct !== true || key || !label || unlinked.length ||
      linked.length !== 1 || r.productEntry !== true || r.linkDoubt || r.status !== 'online' ||
      !fresh(r.at, now) || inhandRouterBrand(null, r.model) !== 'other' || unitKeyOf(r.unit) !== label ||
      details.routers.filter(other => unitKeyOf(other.unit) === label).length !== 1 ||
      inventory.filter(i => unitKeyOf(i.label) === label).length !== 1 ||
      inventory.some(i => i.unit && unitKeyOf(i.unit) === label))
    return refuse('COS cannot verify this serial against one available camera unit. Check the installed label and the mHelp A# with IT.');
  return {allowed: true, unit: r.unit, message: 'Link A#' + item.productId + ' to ' + r.unit + ' with router ' + serial + '.'};
}

const saving = new Set<string>();

/** One explicitly confirmed action only. Check the original selection again before writing and
 * read back the affected record. A provider sync may take longer than the request. */
export async function saveRouterCheck(item: RouterInventory, details: RouterDetails, action: RouterSave,
  current: () => boolean): Promise<{confirmed: boolean; message: string; updated: RouterDetails}> {
  const initial = validateRouterSave(item, details, action, Date.now());
  if (!initial.allowed || !current()) throw Error(initial.allowed ? changed : initial.message);
  const {productId, label} = item;
  if (saving.has(productId)) throw Error('A save is already in progress for this unit.');
  saving.add(productId);
  try {
    const token = await readParentAccessToken();
    if (!token || !current()) throw Error('Reopen COS to verify your sign-in.');
    const checkSession = async () => {
      if (!current() || await readParentAccessToken() !== token || !current()) throw Error('Your session changed. Run Check & Fix again.');
    };
    const request: typeof fetch = (url, init) => fetch(url, {...init, signal: AbortSignal.timeout(35000)});
    const [before, fixes] = await Promise.all([readRouterDetails(request, token),
      action.type === 'name' ? readFixList(request, token) : null]);
    if (!before.ok) throw Error(before.message);
    if (action.type === 'name') {
      const holds = fixes?.holds?.filter(h => h.productId === productId);
      if (!holds || fixes?.holdsError) throw Error('Cannot check name holds. Try again when the COS Fix list loads.');
      if (holds.length !== 1 || holds[0].unitNumber !== label || holds[0].placement !== 'FIELD' ||
          holds[0].customer.trim() !== (item.checks?.site || '') || holds[0].category.trim() !== (item.checks?.category || ''))
        throw Error('This name hold is no longer an exact match. Refresh the mHelp record and check again.');
    }
    await checkSession();
    const check = validateRouterSave(item, before.data, action, Date.now());
    if (!check.allowed || check.unit !== initial.unit || check.message !== initial.message) throw Error(changed);
    const unit = check.unit;
    if (action.type === 'name' && unit) {
      const saved = (source: RouterDetails) => source.routers.find(r => unitKeyOf(r.unit) === unitKeyOf(unit))?.serial;
      if (saved(details) !== saved(before.data)) throw Error(changed);
    }
    const serial = action.type === 'name' ? '' : serialOf(action.serial);
    let accepted = false;
    try {
      if (action.type === 'name') {
        await releaseHold(productId, label, request, token);
        accepted = true;
      } else if (action.type === 'serial' && unit) {
        accepted = (await linkRouter(unit, serial, request, token)).ok;
      } else if (action.type === 'product' && unit) {
        const {data} = await api.post('/api/unit-camera-status/link-a', {unitKey: unit, productId});
        accepted = data?.linked?.unit === unit && data.linked.productId === productId;
      }
    } catch { /* A lost response may follow a committed save. Only reread. */ }
    if (!current()) throw Error(unconfirmed);
    const after = await readRouterDetails(request, token);
    await checkSession();
    if (!after.ok) throw Error(unconfirmed);
    const updated = after.data;
    const row = updated.inventory?.find(i => i.productId === productId);
    if (!accepted || !row || row.placement !== 'FIELD' || row.unit !== unit || row.label !== label) return {confirmed:false, message: unconfirmed, updated};
    if (action.type === 'name') {
      if (row.checks?.hold === 'name' || (row.issue && !row.checks))
        return {confirmed:false, message: 'Waiting for the next mHelp update. Check again in 15 minutes before confirming the name again.', updated};
      return {confirmed:true, message: 'Name hold cleared for A#' + productId + '.' + (row.issue ? ' Follow the next step for this unit.' : ''), updated};
    }
    const matches = updated.routers.filter(r => serialOf(r.serial) === serial || unitKeyOf(r.unit) === unitKeyOf(unit || ''));
    const r = matches[0];
    if (matches.length !== 1 || r.unit !== unit || serialOf(r.serial) !== serial ||
        updated.unmatched.some(u => serialOf(u.serial) === serial)) return {confirmed:false, message: unconfirmed, updated};
    const next = row.issue || r.issue || r.linkDoubt ? ' Check the remaining issue before using this link.'
      : !routerCurrent(r) ? ' Waiting for an InHand reading. Check again after the next update.' : '';
    return {confirmed:true, message: 'COS confirmed ' + unit + ', A#' + productId + ' and serial ' + serial + '.' + next, updated};
  } finally {
    saving.delete(productId);
  }
}
