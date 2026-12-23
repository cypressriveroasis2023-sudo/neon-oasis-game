/** Both sides hash the same A#-ordered list. Nothing customer-specific needs to
 * be returned by the refresh endpoint. Field addresses follow cos-mhelp-field-list. */
type Row = Record<string, any>;
const tidy = (s: unknown) => {
  if (s == null) return '';
  if (typeof s !== 'string') throw Error('Invalid inventory text.');
  return s.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
};
function address(value: unknown) {
  if (typeof value !== 'object' || value === null) return tidy(value);
  return ['street', 'city', 'state', 'zip'].map(k => tidy((value as Row)[k])).filter(Boolean).join(', ');
}
export async function inventoryProof(rows: Row[], side: 'board' | 'source') {
  if (!Array.isArray(rows) || !rows.length || rows.length > 5000) throw Error('Incomplete inventory.');
  const ids = new Set<string>();
  let field = 0;
  const lines = rows.map(row => {
    const id = row.productId, place = row.placement;
    const label = tidy(side === 'board' ? row.sourceUnitNumber ?? row.unitNumber : row.unitNumber);
    const lifecycle = side === 'board' ? row.uploadLifecycle : row.lifecycle;
    if (typeof id !== 'string' || !/^[1-9][0-9]{0,14}$/.test(id) || ids.has(id) || !label ||
        !['FIELD','SHOP'].includes(place) || !['UNFLAGGED','MISSING','DO_NOT_USE'].includes(lifecycle))
      throw Error('Duplicate or incomplete mHelp record.');
    ids.add(id);
    if (place === 'FIELD') field++;
    return [id, label, tidy(row.category), place, lifecycle, place === 'FIELD' ? tidy(row.customer) : '',
      place === 'FIELD' ? address(row.sourceAddress) : ''];
  }).sort((a,b) => Number(a[0]) - Number(b[0]));
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(lines)));
  return {total: rows.length, field, shop: rows.length - field,
    digest: Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('')};
}
