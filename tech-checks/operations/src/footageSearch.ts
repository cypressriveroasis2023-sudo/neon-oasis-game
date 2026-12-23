/** Read-only discovery in the board's existing inventory. A suggestion never creates or changes a unit binding. */
type Placement = {place?: string; cust?: string; site?: string; addr?: string; label?: string};
export type FootageUnit = {
  id?: string; name: string; k: string; site?: string; fam?: string; mhOnly?: boolean;
  u?: {s?: string; ta?: string; ad?: string}; mh?: {rec?: Placement}; rec?: Placement;
};
const words = (value: unknown) => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
export const footageUnitKey = (value: unknown) => words(value).replace(/^SS(?=\s*\d)/, 'SOLAR SPOTTER ')
  .replace(/\d+/g, n => '#' + String(Number(n))).replace(/\s+/g, '');
// A typed family/number identifies a physical unit, not a substring of another unit's name.
const unitQuery = (query: string) => /^(?:SOLAR\s*SPOTTER|SS(?:\s*HYBRID)?|SPOTTER(?:\s*NVR)?|RANGER|HELIOS|SNIPER(?:\s*ALIBI)?|CAM\s*V|RECON(?:\s*II)?|RII)\s*\d+(?:\s+\d+)*(?:\s*HD)?$/.test(words(query));
export function footageCustomer(v: FootageUnit): string {
  const r = v.mh?.rec ?? v.rec;
  return (r?.place === 'field' && r.cust) || v.site || '';
}
export function footageAddress(v: FootageUnit): string {
  const r = v.mh?.rec ?? v.rec;
  return v.u?.ta || (r?.place === 'field' && r.addr) || v.u?.ad || '';
}
export function footageSource(v: FootageUnit): string {
  if (v.mhOnly) return 'Camera record not linked';
  return v.u?.s === 'v' ? 'Camera recordings' : v.u?.s === 'a' ? 'Avigilon' : v.u?.s === 'r' ? 'Reconeyez' : 'Recording source unavailable';
}
function textMatches(value: string, query: string): boolean {
  const text = words(value), terms = words(query).split(/\s+/).filter(Boolean);
  return terms.length > 0 && terms.every(term => text.includes(term));
}
export function footageUnitMatches(v: FootageUnit, query: string): boolean {
  if (words(query).length < 2) return false;
  const q = footageUnitKey(query);
  if (unitQuery(query)) return [v.name, v.k].some(name => footageUnitKey(name) === q);
  if ([v.name, v.k].some(name => footageUnitKey(name).includes(q))) return true;
  const r = v.mh?.rec ?? v.rec;
  return textMatches([v.name, v.k, footageCustomer(v), v.site, r?.site, r?.label, footageAddress(v)].filter(Boolean).join(' '), query);
}
export type FootageSuggestion<T> = {cust: string; units: T[]} | {v: T};
export function footageSuggestions<T extends FootageUnit>(units: T[], query: string): FootageSuggestion<T>[] {
  if (words(query).length < 2) return [];
  const customers = new Map<string, T[]>();
  for (const v of unitQuery(query) ? [] : units) {
    const customer = footageCustomer(v);
    if (customer && textMatches(customer, query)) customers.set(customer, [...(customers.get(customer) || []), v]);
  }
  const out: FootageSuggestion<T>[] = [...customers].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 6)
    .map(([cust, units]) => ({cust, units}));
  for (const v of units) if (out.length < 18 && footageUnitMatches(v, query)) out.push({v});
  return out;
}
