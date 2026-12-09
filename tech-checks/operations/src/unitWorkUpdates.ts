export const WORK_KINDS = {
  pickup: 'Pickup',
  delivery: 'Delivery',
  service: 'Service call',
  customer_email: 'Customer emailed',
} as const;
export type WorkKind = keyof typeof WORK_KINDS;
export type WorkUpdate = {
  id: string; productId: string; kind: WorkKind; status: 'planned' | 'done';
  workDate: string; note: string; actor: string; recordedAt: string;
};
export type WorkRecord = Pick<WorkUpdate, 'productId' | 'kind' | 'status' | 'workDate' | 'note'> & {requestId: string};
export function workProductId(nativeId: unknown, matchedId: unknown, fuzzy: boolean): string | null {
  if (nativeId == null || matchedId == null || fuzzy || String(nativeId) !== String(matchedId)) return null;
  const id = String(nativeId);
  return /^[1-9][0-9]{0,14}$/.test(id) ? id : null;
}
export function workLabel(row: WorkUpdate) {
  return row.kind === 'customer_email' ? WORK_KINDS.customer_email
    : WORK_KINDS[row.kind] + (row.status === 'done' ? ' done' : ' planned');
}
export function workDateLabel(value: string) {
  return new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'}).format(new Date(value + 'T12:00:00Z'));
}
export function workUpdates(value: unknown): WorkUpdate[] {
  const v = value as {contract?: unknown; rows?: unknown};
  if (v?.contract !== 'COS_UNIT_WORK_UPDATES_V1' || !Array.isArray(v.rows)) throw new Error('Work updates could not be verified.');
  return v.rows.filter((row): row is WorkUpdate => !!row && typeof row.id === 'string' &&
    /^[1-9][0-9]{0,14}$/.test(row.productId) && Object.hasOwn(WORK_KINDS,row.kind) &&
    (row.status === 'planned' || row.status === 'done') && typeof row.actor === 'string' &&
    typeof row.note === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.workDate) &&
    Number.isFinite(Date.parse(row.workDate)) && Number.isFinite(Date.parse(row.recordedAt)));
}
