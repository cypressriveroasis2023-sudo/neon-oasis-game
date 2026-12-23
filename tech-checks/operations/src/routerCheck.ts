import {indexRouters, routerCurrent, unitKeyOf, ROUTER_DETAIL_FRESH_MS, type RouterDetail, type RouterDetails, type RouterInventory} from './routerDetails';

export type RouterDiagnosis = {
  kind: 'address'|'name'|'product'|'installation'|'held'|'serial'|'external'|'reading'|'matched'|'review'|'shop';
  title: string; evidence: string; step: string;
  reading?: {status: 'online'|'offline'; at: string};
};

// Confirmed exceptions stay visible in the field census. A conflicting link always takes priority.
export function otherProvider(item: RouterInventory, router?: RouterDetail) {
  const c = item.checks;
  if (item.placement !== 'FIELD' || !c?.provider || c.hold || c.reportedBy || c.sharedWith || router) return undefined;
  if (c.provider === 'Stand' && !item.unit && c.category === 'Wall-E') return c.provider;
  if (c.provider === 'Witness' && !item.unit && ['1713914','2036036'].includes(item.productId)) return c.provider;
  if (c.provider === 'Reconeyez' && item.unit && c.cameras && ['Recon','Recon II'].includes(c.category || '')) return c.provider;
  if (item.unit && (c.provider === 'MoFi' || c.provider === 'Cradlepoint')) return c.provider;
  return undefined;
}

export function diagnoseRouter(item: RouterInventory, details: RouterDetails, now: number, index = indexRouters(details.routers)): RouterDiagnosis {
  const key = item.unit, id = 'A#' + item.productId, c = item.checks;
  const r = key ? index.get(unitKeyOf(key)) : undefined;
  const external = otherProvider(item, r);
  const answer = (kind: RouterDiagnosis['kind'], title: string, evidence: string, step: string) => ({kind, title, evidence, step});
  if (item.placement !== 'FIELD') return answer('shop','In shop',id + ' is in the shop.','No field link is required.');
  if (external === 'Stand') return answer('external','Stand only','Wall-E supports a Recon unit.','Check the mounted Recon unit for camera status. This stand needs no router.');
  if (external === 'Witness') return answer('external','Witness camera','COS lists ' + id + ' as an unmonitored Witness camera.','Use Witness to view the camera. No InHand check is expected here.');
  if (external) return answer('external',external,external === 'Reconeyez' ? 'The active detectors use Reconeyez.' : 'COS has a ' + external + ' router on file.',
    'Check connectivity in ' + external + '. No InHand link is required.');
  const serial = r?.serial ? 'Saved serial ends in ' + r.serial.slice(-5) + '.' : '';
  const fresh = !!r?.at && Date.parse(r.at) <= now && Date.parse(r.at) >= now - ROUTER_DETAIL_FRESH_MS;
  const address = c?.ipAgrees && fresh && r?.status === 'online' && c.cameras ?
    (c.cameras === 1 ? '1 camera address agrees' : 'All ' + c.cameras + ' camera addresses agree') + ' with InHand.' : '';
  const where = c?.site ? 'mHelp lists ' + c.site + '.' : '';
  const facts = (...parts: (string|undefined)[]) => parts.filter(Boolean).join(' ');
  const peer = c?.reportedBy || c?.sharedWith || r?.linkDoubt;
  if (peer) {
    const other = index.get(unitKeyOf(peer));
    const otherSerial = other?.serial ? 'The serial on ' + peer + ' ends in ' + other.serial.slice(-5) + '.' : '';
    const crossed = c?.reportedBy && key && other?.linkDoubt && unitKeyOf(other.linkDoubt) === unitKeyOf(key) && r?.linkDoubt && unitKeyOf(r.linkDoubt) === unitKeyOf(peer);
    const reason = crossed ? 'Each router reports the other unit’s camera IP.' :
      c?.reportedBy ? peer + ' reports this camera IP.' : c?.sharedWith ? peer + ' has the same camera IP saved.' : 'This router reports the camera IP saved on ' + peer + '.';
    return answer('address', crossed ? 'Crossed IPs with ' + peer : 'IP conflict with ' + peer,
      facts(reason,serial,otherSerial), c?.sharedWith && !c.reportedBy && !r?.linkDoubt ?
        'Compare the active camera IPs on both units with VCC. On the unit with the old address, open Fix record → Correct IP.' :
        'Compare both installed serials and SIMs with the last swap record. If they match, verify the IPs in VCC before using Fix record → Correct IP. If they differ, have IT correct the router assignment.');
  }
  if (r?.issue && r.issue !== item.issue) return answer('review','Conflicting router records',r.issue,'Compare the installed serial with the unit record. Have IT remove the duplicate assignment first.');
  if (c?.hold === 'name') {
    const more = !key ? ' The camera still needs an A# link after this.' : c.cameras === 0 ? ' IT must also confirm the active camera record.' : '';
    return answer('name','Confirm the mHelp name',facts(c.priorLabel && 'Previous label was “' + c.priorLabel + '”.',where,serial,address),
      'Check that ' + id + ' belongs to “' + item.label + '” at this site. Confirm the name only if it matches.' + more);
  }
  if (c?.hold === 'oldSerial' || c?.hold === 'it') return answer('held', c.hold === 'oldSerial' ? 'Old router link on hold' : 'IT review required',
    facts(serial, c.hold === 'oldSerial' ? 'The previous link stopped reporting.' : 'IT placed a hold on this assignment.'),
    'Check the installed serial against the last modem and SIM swap. Give IT the serial and ' + id + ' to verify the link in InHand and clear the hold.');
  if (c?.hold || /mHelp identity on hold/i.test(item.issue || '')) {
    const title = c?.hold === 'owner' ? 'Owner installation review' : c?.hold === 'identity' ? 'Product label changed' : 'Verify the installation';
    return answer('installation',title,facts(where,serial,address) || item.issue || 'The mHelp assignment changed.',
      (c?.hold === 'owner' ? 'The owner must confirm ' : 'Compare ') + id + ' and the current site with the install ticket. ' +
      (c?.hold === 'identity' ? 'Check the new mHelp label before IT revalidates the Product ID.' :
      'Correct any mismatch in mHelp, then have the owner or IT review the saved installation in COS.') + (!r?.serial ? ' Record the installed modem serial too.' : ''));
  }
  if (/conflicting|multiple|duplicate/i.test(item.issue || '')) return answer('review','Conflicting records',item.issue!,
    'Have IT check each record for ' + id + ' and remove the incorrect association before linking.');
  if (!key) return answer('product','Link the Product ID', 'No camera unit is linked to ' + id + '.',
    'Verify ' + id + ' on the install record. Enter the full serial from the installed InHand router, or open the verified camera card → Fix record → Add A#.');
  if (/address/i.test(item.issue || '')) return answer('address','Verify the camera IP',facts(item.issue,serial),
    'Compare the installed serial with InHand and confirm the camera address in VCC. Use Fix record → Correct IP only after they agree.');
  if (item.issue && !/No InHand serial/i.test(item.issue)) return answer('review','Check the unit record',item.issue,
    'Compare ' + id + ' and the installed serial with the latest installation record. Ask IT to correct the conflicting entry.');
  if (!r?.serial) return answer('serial','Identify the modem','No InHand serial is saved for ' + id + '.',
    'Check the modem label. For InHand, enter the full installed serial. For MoFi or Cradlepoint, have the owner save the model and verified IP under Router / network.');
  if (!r.status || !r.at || !routerCurrent(r,now)) return answer('reading','Waiting for InHand',facts(serial,'No current InHand status.'),
    'Check again after the next 30-minute InHand update. If still missing, confirm this serial is reporting in InHand.');
  return {kind:'matched', reading:{status:r.status,at:r.at},
    title:r.status==='online' ? 'Linked and online' : 'Linked but offline',
    evidence:facts(id + ' matches the saved router.',serial),
    step:r.status==='online' ? 'No action needed for this link.' : 'Check power, SIM and signal. The router link is correct.'};
}

export function fieldChecks(details: RouterDetails, now: number) {
  const index = indexRouters(details.routers);
  return (details.inventory || []).filter(i=>i.placement === 'FIELD').map(item=>({item, ...diagnoseRouter(item,details,now,index)}));
}

// Carry a single selection across COS navigation. No equipment identifiers in URLs or browser storage.
let requested: {productId: string; until: number} | undefined;
const clearRequest = () => { requested = undefined; };
export function requestRouterCheck(productId: string) {
  requested = {productId, until: Date.now() + 15000};
  window.addEventListener('cos-private-data-invalidated',clearRequest,{once:true});
}
export function consumeRouterCheck() {
  const item = requested;
  clearRequest();
  window.removeEventListener('cos-private-data-invalidated',clearRequest);
  return item && Date.now() < item.until ? item.productId : '';
}
