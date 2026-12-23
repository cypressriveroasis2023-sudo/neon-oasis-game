/* Unknown Field Snipers and CAM Vs on the Fix list (James, 15 Dec 2026: "there should be a button where i can push it
   and it fixes what the issues are and if its not fixed it will tell me what i need to do"). Pure: it words what the
   server sent and what the press came to. It decides nothing, and it sends nothing. */
export type TrackerItem = {productId: string; unitNumber: string; customer: string; unitId: string | null; trackerName: string;
  deviceId: string | null; checkStatus: string; verdict: 'link' | 'needs'; need: string | null};

/** The lines the one press sends: only those the server marked ready, each with exactly its unit and camera check. */
export function trackerLinks(items: TrackerItem[]): {productId: string; unitId: string; deviceId: string}[] {
  return items.filter(i => i.verdict === 'link' && i.unitId && i.deviceId).map(i => ({productId: i.productId, unitId: i.unitId as string, deviceId: i.deviceId as string}));
}

/** After the press and a fresh reading: what came of it, in plain words. A unit linked but not yet on a new board run
    reads as linked, waiting; it is not counted as still needing James. */
export function trackerOutcome(asked: number, saved: number, before: TrackerItem[], after: TrackerItem[]): string {
  const waiting = after.filter(a => a.need === 'already_linked').length;
  const left = after.filter(a => a.need !== 'already_linked');
  const gone = before.filter(b => !after.some(a => a.productId === b.productId)).length;
  const down = before.filter(b => b.verdict === 'link' && b.checkStatus === 'offline').length;
  if (!asked) return left.length ? 'Nothing here can be fixed with the button. ' + left.length + ' need you, listed below.' : 'Nothing is unknown any more.';
  const parts = ['Linked ' + saved + ' of ' + asked + '.'];
  if (saved < asked) parts.push((asked - saved) + ' changed just before the press and were left alone.');
  if (gone) parts.push(gone + ' are off the unknown list now.');
  if (waiting) parts.push(waiting + ' show on the board after its next run, within about 10 minutes.');
  if (down) parts.push(down + ' have their cameras off, so they will show Down, not Unknown.');
  parts.push(left.length ? left.length + ' still need you, listed below with what to do.' : 'Nothing else needs you.');
  return parts.join(' ');
}

/** What James needs to do, in plain words, for each reason a Sniper can't be linked by the button. */
export function trackerNeedSteps(u: Pick<TrackerItem, 'need' | 'unitNumber' | 'trackerName' | 'customer'>): string[] {
  const name = u.unitNumber, t = u.trackerName || 'the tracker';
  switch (u.need) {
    case 'no_check': return [`${name} had no camera check on the last board run.`, 'Check again after the next board update. If it stays, check the unit has power and signal.'];
    case 'no_cos_unit': return [`${name} is not in the 2027 tracker.`, `Add ${name} to the 2027 tracker with the IP verified in InHand.`];
    case 'name_differs': return [`mHelp calls it "${name}" and the tracker calls it "${t}".`, `Rename the verified tracker entry to match mHelp after confirming the A# (${name}).`];
    case 'tracker_mhelp_disagree': return [`The tracker and mHelp give ${name} different sites.`, `Check the A# and correct the tracker site to match mHelp (${u.customer || 'site missing'}).`];
    case 'many_units': return [`More than one tracker unit is named like ${name}.`, 'Check the A# on both entries before correcting a duplicate in the 2027 tracker.'];
    case 'no_tracker_ip': return [`${t} has no router IP in the tracker.`, 'Verify the router in InHand, then correct its IP and port in the tracker.'];
    case 'device_taken': return [`${t}'s camera check is already linked to another A#.`, 'Confirm both A# records in mHelp and refer the link conflict to the owner.'];
    case 'placement_held': return [`${name} has an mHelp name hold.`, 'Verify the A# and name on the name hold card first.'];
    case 'has_identity': return [`${name} is already matched another way, so the button leaves it alone.`, 'Open its card on the board to see why it still shows unknown.'];
    case 'not_tracker_unit': return [`${name} is not a tracker unit.`, 'Check its category in mHelp.'];
    case 'already_linked': return [`${name} is already linked.`, 'Wait for the next board update.'];
    default: return [`${name} changed since the list was read.`, 'Reload the tracker list.'];
  }
}

/* Recons on the Fix list (James, 15 Dec 2026: "Yes" to having the Fix list say what to do for each Recon). A Recon
   shows Unknown when one of its site's detectors is silent or never reported, and Down when its detectors report
   offline. Pure: it words what the server sent; it decides nothing and sends nothing. */
export type ReconDetectorItem = {name: string; status: string; observedAt: string | null; battery: number | null};
export type ReconItem = {unitNumber: string; status: string; site: string; detectors: ReconDetectorItem[]};
const RECON_WINDOW_MS = 6 * 60 * 60 * 1000, LOW_BATTERY = 15;

function ago(at: string, now: number): string {
  const min = Math.max(0, Math.floor((now - Date.parse(at)) / 60000));
  return min < 60 ? min + ' min ago' : min < 2880 ? Math.floor(min / 60) + ' hr ago' : Math.floor(min / 1440) + ' days ago';
}

/** One {what, do} for each detector that keeps this Recon from reading online, in plain words. */
export function reconProblems(u: ReconItem, now = Date.now()): {what: string; do: string}[] {
  const site = u.site || 'its site';
  if (!u.detectors.length) return [{what: `${u.unitNumber} has no Reconeyez site linked to it in COS.`,
    do: 'Make sure its site in Reconeyez is named with its number (like RII022).'}];
  const out: {what: string; do: string}[] = [];
  for (const d of u.detectors) {
    if (!d.observedAt) { out.push({what: `${d.name} has never reported to Reconeyez.`,
      do: `If it was swapped out, remove it from ${site} in Reconeyez. If not, check it is switched on and paired to the site.`}); continue; }
    const stale = now - Date.parse(d.observedAt) > RECON_WINDOW_MS, when = ago(d.observedAt, now);
    if (d.battery !== null && d.battery <= LOW_BATTERY) out.push({what: `${d.name} battery is at ${d.battery}%, last heard ${when}.`,
      do: 'Swap or charge its battery at the site.'});
    else if (stale) out.push({what: `${d.name} last reported ${when}.`, do: 'Check it at the site: power, signal and that it is still mounted.'});
    else if (d.status === 'offline') out.push({what: `${d.name} reports offline (${when}).`, do: 'Check it at the site: battery, signal and that nothing blocks it.'});
    else if (d.status !== 'online') out.push({what: `${d.name} sent a reading COS could not use (${when}).`, do: 'Open it in Reconeyez to check it.'});
  }
  return out.length ? out : [{what: `All of ${u.unitNumber}'s detectors reported in the last few hours.`,
    do: 'It shows on the board after its next run, within about 10 minutes.'}];
}
