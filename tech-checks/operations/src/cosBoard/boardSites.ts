/* Sites view (James, 28 Dec 2026 6:43 PM CT: "Do you see a better way for me to have a better grasp on the cameras and
   locations and when they are up and down? All in one?"; chose A at 6:48 PM: Sites first, then up/down history).
   One card per customer location: every camera unit there with its own state, how many cameras answer, since when a
   unit has been down, the router and power words, and what COS has already done. Down sites first.
   Pure: the board hands in plain rows; nothing here reads a feed, the clock or the page. */

export type SiteUnit = {
  id: string; name: string; site: string;
  /** The board's own field state: down, issues, unknown, up, nm (not monitored) or stand. */
  status: string;
  /** Cameras answering, as the board prints it ("3/4"), or "". */
  side?: string;
  /** When the unit last answered (ms), 0 if never. */
  lo?: number;
  router?: 'on' | 'off' | '';
  power?: 'solar' | '110' | 'unsure' | '';
  /** What COS has already done, one short line each. */
  done?: string[];
  pin?: boolean;
  /** Drops in the last 7 days from COS's up / down history, and the history's one line ("" when none was read). */
  drops7?: number;
  history?: string;
};
export type Site = {
  key: string; name: string; units: SiteUnit[]; stands: number;
  counts: { down: number; issues: number; unknown: number; up: number; nm: number };
  /** The worst state on the site: down > issues > unknown > up > nm. */
  worst: 'down' | 'issues' | 'unknown' | 'up' | 'nm';
  /** The oldest "last answered" among down units (ms), 0 if none or never answered. */
  downSince: number;
  /** A unit on this site the map can show, or "". */
  pinId: string;
  /** A unit here dropped 3 or more times in the last 7 days. */
  repeat: boolean;
};

export const NO_SITE = 'No site on record';
const RANK: Record<string, number> = { down: 0, issues: 1, unknown: 2, up: 3, nm: 4 };
const siteKey = (s: string) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

export function sitesOf(units: SiteUnit[]): Site[] {
  const by = new Map<string, Site>();
  for (const u of units) {
    if (!u || !u.id) continue;
    const name = String(u.site || '').trim() || NO_SITE, key = siteKey(name) || NO_SITE;
    let s = by.get(key);
    if (!s) { s = { key, name, units: [], stands: 0, counts: { down: 0, issues: 0, unknown: 0, up: 0, nm: 0 }, worst: 'nm', downSince: 0, pinId: '', repeat: false }; by.set(key, s); }
    if (u.status === 'stand') { s.stands++; continue; }
    const st = u.status in RANK ? u.status as Site['worst'] : 'unknown';
    s.units.push(u); s.counts[st]++;
    if (RANK[st] < RANK[s.worst]) s.worst = st;
    if (st === 'down' && u.lo && (!s.downSince || u.lo < s.downSince)) s.downSince = u.lo;
    if (!s.pinId && u.pin) s.pinId = u.id;
    if ((u.drops7 || 0) >= 3) s.repeat = true;
  }
  const out = [...by.values()].filter(s => s.units.length);
  for (const s of out) s.units.sort((a, b) => (RANK[a.status] ?? 2) - (RANK[b.status] ?? 2) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  /* Down first, then camera issues, then no reading; among those the one down longest first. A site with no
     site name goes last of its kind, so a real address is never hidden behind it. */
  return out.sort((a, b) => RANK[a.worst] - RANK[b.worst]
    || (a.worst === 'down' ? (a.downSince || Infinity) - (b.downSince || Infinity) : 0)
    || Number(a.name === NO_SITE) - Number(b.name === NO_SITE)
    || (b.counts.down + b.counts.issues) - (a.counts.down + a.counts.issues)
    || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** "2 down · 1 camera issues · 3 up" in the order a manager reads it; nothing for a zero. */
export function siteCountLine(s: Site) {
  const c = s.counts, bits: string[] = [];
  if (c.down) bits.push(c.down + ' down');
  if (c.issues) bits.push(c.issues + ' with camera issues');
  if (c.unknown) bits.push(c.unknown + ' no reading');
  if (c.up) bits.push(c.up + ' up');
  if (c.nm) bits.push(c.nm + ' not monitored');
  if (s.stands) bits.push(s.stands + (s.stands === 1 ? ' stand' : ' stands'));
  return bits.join(' · ');
}

/** Totals for the head of the tab, from the same sites the cards show. */
export function sitesTally(sites: Site[]) {
  const t = { sites: sites.length, down: 0, issues: 0, unknown: 0, allUp: 0 };
  for (const s of sites) { if (s.worst === 'down') t.down++; else if (s.worst === 'issues') t.issues++; else if (s.worst === 'unknown') t.unknown++; else t.allUp++; }
  return t;
}

export function siteMatches(s: Site, q: string) {
  const w = String(q || '').trim().toLowerCase(); if (!w) return true;
  return (s.name + ' ' + s.units.map(u => u.name).join(' ')).toLowerCase().includes(w);
}
