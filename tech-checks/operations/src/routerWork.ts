/* The Routers screen as a work list (James, 12 Dec 2026: "Fix how the InHand routers help us as a company to do
   work"). The screen opened on 35 unlinked routers and one long list; what a person can act on was not said anywhere.
   This turns the readings the screen already has into a short list of jobs, worst first, each with one "Do" line.

   Pure: it reads, decides nothing about a unit's Up or Down, and changes nothing. Shop units are never a job here
   except "online in the shop", which is a placement question. */
import {signalWord, unitKeyOf, indexRouters, routerCurrent, ROUTER_DETAIL_FRESH_MS, type RouterDetails} from './routerDetails';

export type RouterWorkRow = {unit: string; state: 'online' | 'offline' | 'unknown' | 'in_shop'; blocked?: boolean};
export type RouterJob = {key: string; title: string; todo: string; units: string[]; tone: 'bad' | 'warn' | 'info'};

const byName = (a: string, b: string) => a.localeCompare(b, undefined, {numeric: true});

export function routerWork(rows: RouterWorkRow[], details: RouterDetails | null, now = Date.now()): RouterJob[] {
  const state = new Map(rows.filter(r => !r.blocked).map(r => [unitKeyOf(r.unit), r.state]));
  const inField = (unit: string) => { const s = state.get(unitKeyOf(unit)); return s === 'online' || s === 'offline'; };
  const jobs: RouterJob[] = [];
  const add = (key: string, title: string, todo: string, units: string[], tone: RouterJob['tone']) => {
    const list = [...new Set(units)].sort(byName);
    if (list.length) jobs.push({key, title, todo, units: list, tone});
  };
  add('offline', 'Field routers offline', 'Check power, SIM and signal. Confirm camera status separately on the Fleet board.',
    rows.filter(r => r.state === 'offline' && !r.blocked).map(r => r.unit), 'bad');
  const saved = [...indexRouters(details?.routers ?? []).values()];
  const d = saved.filter(r => !r.linkDoubt && !r.issue && (!details?.inventory || routerCurrent(r, now)));
  // Asked by James, 12 Dec 2026: "Are all the routers attached to the correct unit?" The router's live address is on
  // record for another unit's cameras and not this one's. COS will not restart these; only the label on the router settles it.
  add('link', 'Linked to the wrong unit?', 'The router\'s address matches another unit\'s cameras. Read the label on the router, then fix the link. COS will not restart these.',
    saved.filter(r => !!r.linkDoubt).map(r => r.unit + ' (address of ' + r.linkDoubt + ')'), 'warn');
  add('night', 'Drop at night', 'Check power overnight. Bring a charged battery and check the panel.',
    d.filter(r => (r.nightDrops || 0) >= 2 && inField(r.unit)).map(r => r.unit), 'warn');
  add('signal', 'Weak signal', 'Raise or move the antenna, or try another carrier\'s SIM, before it starts dropping.',
    d.filter(r => r.status === 'online' && signalWord(r.sig) === 'Poor' && inField(r.unit)).map(r => r.unit), 'warn');
  add('ip', 'Address changed', 'Verify the installed serial and camera address before editing the saved IP.',
    d.filter(r => r.status === 'online' && r.cosDiffers === true && inField(r.unit)).map(r => r.unit), 'warn');
  add('shop', 'Online in the shop', 'Powered on but filed under shop. If it is on a site, fix its placement on the unit card.',
    d.filter(r => r.status === 'online' && state.get(unitKeyOf(r.unit)) === 'in_shop').map(r => r.unit), 'info');
  add('unlinked', 'Online, not linked to a unit', 'Confirm the serial on the installed modem before linking. Leave spares unlinked.',
    details ? details.unmatched.filter(r => r.online && (!details.inventory || (Date.parse(r.at) <= now && now - Date.parse(r.at) <= ROUTER_DETAIL_FRESH_MS))).map(r => r.name || r.serial) : [], 'info');
  return jobs;
}
