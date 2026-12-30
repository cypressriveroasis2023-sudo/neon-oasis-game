/** Pure rules for cos-site-watch: which field sites nobody is watching. No reads here, so it is tested without a server. */
export type Profile = { id: string; name: string; role: string; active: boolean };
export type FieldRow = { customer: string; address: string; unit: string };
export type Choice = { key: string; status: 'monitored' | 'not_monitored'; reason: string; by: string; at: string; project?: string | null };
export type WSite = { id: string; name: string; address: string; profile: string; devices: number; disarmedUntil: string | null };
export type Detail = { companies: string[]; armedMinutes: number | null; account: string | null };
export type Change = { at: string; by: string; from: string; to: string };
export type Site = { key: string; name: string; address: string; units: string[] };
export type Row = Site & { state: 'bad' | 'ask' | 'ok' | 'off'; code: string; problem: string; todo: string; watchful: string | null; reason: string; changedBy: string; changedAt: string | null };

const clean = (v: unknown, max = 160) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, max) : '';
/** mHelp site names carry notes ("*Need extension Ladder*", "GATE CODE 1234"): a gate code must never reach a screen or a key. */
export function siteName(customer: string): string {
  return clean(customer, 300).replace(/\*[^*]*\*?/g, ' ').replace(/[-\u2013(\s]*\bGATE\s*(CODE|#|\d)[^:]*(?=:|$)/gi, '').replace(/\bNEED (EXTEN\w*|LADDER)[^:]*/gi, '')
    .replace(/\s+/g, ' ').replace(/\s+:/g, ':').trim();
}
export const siteKey = (name: string) => siteName(name).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const SKIP = new Set(['n', 's', 'e', 'w', 'north', 'south', 'east', 'west', 'northwest', 'southeast', 'old', 'the', 'tx', 'texas', 'st', 'rd', 'dr', 'ave', 'hwy', 'highway', 'state', 'us']);
const words = (v: string) => clean(v, 300).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
/** The street number and the first real word of the street: enough to tell 10201 Brewer from 10241 Brewer. */
export function street(address: string): { no: string; word: string } | null {
  const w = words(clean(address, 300).split(/,\s*(?=[A-Z][a-z]+,?\s*(tx|texas))/i)[0]);
  const i = w.findIndex(x => /^\d{2,6}$/.test(x));
  if (i < 0) return null;
  const word = w.slice(i + 1).find(x => !SKIP.has(x));
  return word ? { no: w[i], word } : null;
}
const COMMON = new Set(['construction', 'const', 'llc', 'inc', 'the', 'of', 'and', 'companies', 'site', 'group', 'builders', 'building', 'st', 'rd', 'dr', 'ave', 'tx', 'phase', 'lp', 'burn', 'in', 'live', 'office', 'project', 'park', 'center']);
const names = (v: string) => new Set(words(v).filter(w => w.length > 1 && !COMMON.has(w)));
export function overlap(a: string, b: string): number { const x = names(a), y = names(b); let n = 0; for (const w of x) if (y.has(w)) n++; return n; }

/** COS's own test and shop sites in Watchful. They are never a customer nobody is watching. */
export const testSite = (s: WSite) => /\btest\b|\bshop\b|warehouse$/i.test(s.name) && !/clifton/i.test(s.name) || /^9949 west sam houston/i.test(s.address);

export function fieldSites(rows: FieldRow[]): Site[] {
  const by = new Map<string, Site>();
  for (const r of rows) {
    const name = siteName(r.customer), key = siteKey(r.customer);
    if (!key) continue;
    const s = by.get(key) ?? { key, name, address: clean(r.address).replace(/\s*-?\s*GATE\s*(CODE|#|\d).*$/i, ''), units: [] };
    const unit = clean(r.unit, 80).replace(/\s*[-(]?\s*\(?SOLAR COMPATIBLE\)?/i, '').replace(/\s+/g, ' ').trim();
    if (unit && !s.units.includes(unit)) s.units.push(unit);
    by.set(key, s);
  }
  return [...by.values()].map(s => ({ ...s, units: s.units.sort() }));
}

/** The one Watchful site for a field site, or why there is none. Same street number and street first; else a clear name match.
 *  Two that fit equally well is never guessed: a wrong match would hide a site nobody is watching. */
export function matchSite(site: Site, all: WSite[], project?: string | null): { site: WSite | null; unsure: string[] } {
  const live = all.filter(s => !testSite(s));
  if (project) { const s = live.find(x => x.id === project); if (s) return { site: s, unsure: [] }; }
  const pick = (list: WSite[], least: number) => {
    const scored = list.map(s => ({ s, n: overlap(site.name, s.name) })).filter(x => x.n >= least).sort((a, b) => b.n - a.n);
    if (!scored.length) return null;
    return scored.length === 1 || scored[0].n > scored[1].n ? { site: scored[0].s, unsure: [] } : { site: null, unsure: scored.filter(x => x.n === scored[0].n).map(x => x.s.name) };
  };
  const here = street(site.address);
  const same = here ? live.filter(s => { const t = street(s.address); return !!t && t.no === here.no && t.word === here.word; }) : [];
  if (same.length === 1) return { site: same[0], unsure: [] };
  if (same.length > 1) return pick(same, 1) ?? { site: null, unsure: same.map(s => s.name) };
  // No street match: the name has to share two real words, and the numbers on both sides must not disagree about the phase.
  const phase = (v: string) => (clean(v, 300).match(/phase\s+(\w+)/i)?.[1] ?? '').toLowerCase().replace(/^1$/, 'i').replace(/^2$/, 'ii').replace(/^3$/, 'iii');
  return pick(live.filter(s => phase(s.name) === phase(site.name)), 2) ?? { site: null, unsure: [] };
}

const DAY = 86400000;
const PROFILE: Record<string, string> = { testmode: 'in Test', disarmed: 'Always Disarmed' };
export function judge(site: Site, choice: Choice | undefined, m: { site: WSite | null; unsure: string[] }, detail: Detail | null, change: Change | null, now: number): Row {
  const w = m.site, base = { ...site, watchful: w?.name ?? null, reason: choice?.reason ?? '', changedBy: '', changedAt: null as string | null };
  const row = (state: Row['state'], code: string, problem: string, todo: string, extra: Partial<Row> = {}): Row => ({ ...base, state, code, problem, todo, ...extra });
  if (choice?.status === 'not_monitored') return row('off', 'not_monitored', 'Not monitored', '');
  if (m.unsure.length) return row('ask', 'unsure', 'Could be more than one Watchful site: ' + m.unsure.slice(0, 3).join(', '), 'Say which Watchful site this is.');
  if (!w) return choice?.status === 'monitored'
    ? row('bad', 'missing', 'Not in Watchful', 'Add the site and its cameras in Watchful, put it on Auto, and send a test alarm.')
    : row('ask', 'missing', 'Not in Watchful', 'Is this site monitored? If yes, IT adds it today. If no, mark it Not monitored.');
  const mode = w.profile.toLowerCase();
  const who = change ? { changedBy: clean(change.by, 60), changedAt: change.at } : {};
  if (w.devices < 1) return row('bad', 'no_cameras', 'In Watchful with no cameras' + (mode !== 'auto' && PROFILE[mode] ? ', ' + PROFILE[mode] : ''), 'Add the cameras to the site in Watchful, then put it on Auto and send a test alarm.', who);
  if (mode !== 'auto' && mode !== 'armed') return row('bad', mode || 'unknown_mode', 'In Watchful but ' + (PROFILE[mode] ?? 'set to "' + clean(w.profile, 30) + '"'), 'Finish the test and put the site back on Auto in Watchful.', who);
  const until = w.disarmedUntil ? Date.parse(w.disarmedUntil) : 0;
  if (until - now > DAY / 2) return row('bad', 'disarmed_until', 'Disarmed for more than 12 hours', 'Check why, and arm it in Watchful if nobody asked for it.', { changedAt: null });
  if (!detail) return row('ask', 'unread', 'Watchful did not answer for this site', 'COS reads it again at the next check.');
  if (detail.armedMinutes === 0) return row('bad', 'no_hours', 'On Auto with no armed hours', 'Set the monitoring hours in Watchful.');
  if (!detail.companies.length) return row('bad', 'no_company', 'No monitoring company set in Watchful', 'Ask Becklar to connect the site.');
  if (!detail.account) return row('ask', 'no_account', 'On Auto, but no Becklar account number in Watchful', 'Ask Becklar if alarms from this site reach their operators.');
  return row('ok', 'ok', '', '');
}
export const needsLog = (w: WSite) => w.devices < 1 || !['auto', 'armed'].includes(w.profile.toLowerCase());
/** "Arm Profile changed from Auto to TestMode" -> the newest change that led to how the site is now. */
export function lastChange(rows: { occurred?: unknown; action?: unknown; userName?: unknown; description?: unknown }[], profile: string): Change | null {
  for (const r of rows) {
    if (r?.action !== 'ArmProfileChanged' || typeof r.occurred !== 'string') continue;
    const m = String(r.description ?? '').match(/from (\w+) to (\w+)/i);
    if (m && m[2].toLowerCase() === profile.toLowerCase()) return { at: r.occurred, by: clean(r.userName, 60) || 'someone', from: m[1], to: m[2] };
    if (m) return null;
  }
  return null;
}
export type Ask = { action: 'read' } | { action: 'set'; key: string; status: 'monitored' | 'not_monitored'; reason: string };
export function readRequest(body: unknown): Ask | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (b.action === 'read' && Object.keys(b).length === 1) return { action: 'read' };
  if (b.action !== 'set' || typeof b.key !== 'string' || (b.status !== 'monitored' && b.status !== 'not_monitored')) return null;
  const key = siteKey(b.key), reason = clean(b.reason, 300);
  if (!key || (b.status === 'not_monitored' && reason.length < 5)) return null;
  return { action: 'set', key, status: b.status, reason };
}
export const canRead = (p: Profile | null) => !!p && p.active && (p.role === 'owner' || p.role === 'it');
/** Saying nobody watches a site is James's call alone. */
export const canSet = (p: Profile | null) => !!p && p.active && p.role === 'owner';
