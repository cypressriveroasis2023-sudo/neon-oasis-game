// The owner's site picker. No imports, so the worker and the API can both use it.
type Row = { unit: string; customer: string; address: string };
const words = (s: string | null) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const siteKey = (r: Row) => words(r.customer).join(' ') + '|' + words(r.address).join(' ');

// Lines the owner's own form writes when a site (and unit) were picked from the COS register.
// They are exact register names, so they take the place of Vision's reading of the request.
// The newest note wins. They can only ever name a site that is in the register.
export function pickedSite(texts: (string | null | undefined)[]) {
  let site = '', unit = '';
  for (const t of texts) {
    for (const line of String(t || '').split(/\r?\n/)) {
      const m = /^\s*COS (site|unit):\s*(.{2,200}?)\s*$/i.exec(line);
      if (!m) continue;
      if (m[1].toLowerCase() === 'site') { site = m[2]; unit = ''; } else unit = m[2];
    }
  }
  return site ? { site, unit } : null;
}

// One entry per register location, for the owner's site picker.
export function siteList(rows: Row[]) {
  const out = new Map<string, { site: string; units: Set<string> }>();
  for (const r of rows) {
    if (!r.unit || !r.customer || !r.address) continue;
    const key = siteKey(r);
    if (!out.has(key)) out.set(key, { site: r.customer + ' · ' + r.address, units: new Set() });
    out.get(key)!.units.add(r.unit);
  }
  return [...out.values()].map((v) => ({ site: v.site, units: [...v.units].sort() }))
    .sort((a, b) => a.site.localeCompare(b.site));
}

