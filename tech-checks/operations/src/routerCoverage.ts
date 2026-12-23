import {otherProvider} from './routerCheck';
import type {RouterRow} from '../../supabase/functions/cos-operations-pages/routers';
import {inhandRouterReading, routerLiveReading, INHAND_LIVE_STATUS_SOURCE, type InhandRouterReading} from './inhandRouterStatus';
import {indexRouters, routerCurrent, unitKeyOf, type RouterDetails, type RouterInventory} from './routerDetails';

export type RouterPlacements = Map<string, 'field' | 'shop' | 'unknown'>;
export type CoverageRow = {
  id: string; unitKey: string; name: string; model: string; reportedAt: string | null; reportedSource: string;
  reading: InhandRouterReading; note?: string; productId?: string; serial?: string; unassigned?: boolean;
  legacy?: RouterRow; external?: string;
};

/** A placement belongs to an mHelp Product ID. Only a saved camera unit key can take it to a saved serial.
 * No attempt to infer a key by editing the mHelp label, comparing IPs, or selecting the first of several rows. */
export function routerCoverage(legacy: RouterRow[], placements: RouterPlacements, details: RouterDetails | null, now: number): CoverageRow[] {
  const indexed = indexRouters(details?.routers ?? []);
  if (!details?.inventory) {
    // Older deployments and readers without access to Owner/IT details retain their limited view.
    return legacy.map(row => {
      const place = row.match === 'exact_name' && row.candidateUnit ? placements.get(row.candidateUnit.id) : null;
      const saved = indexed.get(unitKeyOf(row.unitKey));
      const conflict = saved?.linkDoubt ? 'Address also reported for ' + saved.linkDoubt : saved?.issue;
      return {id: row.id, unitKey: row.unitKey, name: row.name, model: row.model, reportedAt: row.reportedAt,
        reportedSource: row.reportedSource, legacy: row, reading: routerLiveReading(row, conflict ? null : place, now),
        note: conflict || (row.match === 'ambiguous' ? 'Duplicate name · review' : row.match !== 'exact_name' ? 'No COS unit match' : undefined)};
    });
  }
  // parseRouterDetails rejects duplicated Product IDs and repeated camera keys before this join.
  const assigned = new Set<string>();
  const rows: CoverageRow[] = [];
  const add = (key: string, item?: RouterInventory) => {
    const router = indexed.get(key);
    const external = item && otherProvider(item, router);
    const note = router?.linkDoubt ? 'Address matches ' + router.linkDoubt + '. Check the router label.'
      : !item ? 'No confirmed Product ID. Check the unit record.'
      : item.issue || router?.issue || (!key ? 'Link the Product ID to its camera unit.'
        : !router?.serial ? 'No InHand serial linked. Check which modem is installed.' : undefined);
    const reading = inhandRouterReading({
      placement: item?.placement, matched: !!item && !note && routerCurrent(router, now),
      model: router?.model, statusSource: INHAND_LIVE_STATUS_SOURCE,
      reportedAt: router?.at, reportedStatus: router?.status,
    }, now);
    rows.push({id: item ? 'product-' + item.productId : 'unassigned-' + key, unassigned: !item,
      unitKey: item?.unit || item?.label || router!.unit, name: item?.label || '', productId: item?.productId,
      model: router?.model || '', serial: router?.serial, reportedAt: router?.at || null,
      reportedSource: router?.at ? INHAND_LIVE_STATUS_SOURCE : '', note: external ? undefined : note, external, reading});
  };
  for (const item of details.inventory) {
    const key = unitKeyOf(item.unit || '');
    assigned.add(key);
    add(key, item);
  }
  for (const key of indexed.keys()) if (!assigned.has(key)) add(key);
  const order = (row: CoverageRow) => row.unassigned ? 2 : row.reading.state === 'in_shop' ? 1 : 0;
  return rows.sort((a, b) => order(a) - order(b) || a.unitKey.localeCompare(b.unitKey, undefined, {numeric: true}));
}

export function coverageCounts(rows: CoverageRow[]) {
  const counts: Record<'online'|'offline'|'unknown'|'in_shop'|'field'|'review'|'unassigned', number> & {external?:number} = {online: 0, offline: 0, unknown: 0, in_shop: 0, field: 0, review: 0, unassigned: 0};
  for (const row of rows) {
    if (row.unassigned) { counts.unassigned++; continue; }
    if (row.external) { counts.field++; counts.external = (counts.external || 0) + 1; continue; }
    counts[row.reading.state]++;
    if (row.reading.state === 'in_shop') continue;
    counts.field++;
    if (row.note) counts.review++;
  }
  return counts;
}

export function coverageMatches(row: CoverageRow, filter: string, query: string) {
  const status = filter === 'all' || (row.unassigned ? filter === 'unassigned' :
    filter === 'needs_link' ? row.reading.state !== 'in_shop' && !!row.note :
    filter === 'field' ? row.reading.state !== 'in_shop' : row.external ? filter === 'external' : row.reading.state === filter);
  return status && [row.unitKey, row.name, row.external, row.model, row.serial, row.productId && 'A#' + row.productId]
    .filter(Boolean).join(' ').toLowerCase().includes(query.trim().toLowerCase());
}
