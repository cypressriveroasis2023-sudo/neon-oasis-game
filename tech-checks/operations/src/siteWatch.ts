// Is every field site being watched? (James Martin, 30 Dec 2026.) Reads Tech Check cos-site-watch, which compares mHelp's
// field sites with Watchful through the day. Owner and IT read; only the Owner says a site is, or is not, monitored.
import {readParentAccessToken} from './cosPowerAlarms';

const URL_ = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-site-watch';
export type WatchSite = {key: string; name: string; units: string[]; state: 'bad' | 'ask' | 'ok' | 'off'; code: string; problem: string; todo: string; reason: string; changedBy: string; changedAt: string | null; since: string | null};
export type SiteWatch = {okAt: number; sites: WatchSite[]};
export type WatchAnswer = {ok: true; data: SiteWatch} | {ok: false; error: string; status: number};
/** Checked four times a day; older than this and it is not "now". */
export const WATCH_FRESH_MS = 20 * 3600000;

const text = (v: unknown, max = 200) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, max) : '';
export function parseWatch(value: unknown): SiteWatch | null {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v !== 'object' || !Array.isArray(v.sites)) return null;
  const okAt = typeof v.okAt === 'string' ? Date.parse(v.okAt) : NaN;
  if (!Number.isFinite(okAt)) return null;
  const sites = (v.sites as Record<string, unknown>[]).filter(s => s && typeof s === 'object' && text(s.key) && ['bad', 'ask', 'ok', 'off'].includes(s.state as string)).map(s => ({
    key: text(s.key), name: text(s.name, 120) || text(s.key), units: Array.isArray(s.units) ? s.units.map(u => text(u, 60)).filter(Boolean).slice(0, 40) : [], state: s.state as WatchSite['state'], code: text(s.code, 40),
    problem: text(s.problem), todo: text(s.todo, 300), reason: text(s.reason, 300), changedBy: text(s.changedBy, 60), changedAt: typeof s.changedAt === 'string' ? s.changedAt : null, since: typeof s.since === 'string' ? s.since : null}));
  return sites.length ? {okAt, sites} : null;
}
async function call(body: Record<string, unknown>, fetcher: typeof fetch = fetch): Promise<WatchAnswer> {
  try {
    const access = await readParentAccessToken();
    if (!access) return {ok: false, error: 'Sign in to COS to continue.', status: 401};
    const r = await fetcher(URL_, {method: 'POST', headers: {Authorization: 'Bearer ' + access, 'Content-Type': 'application/json'}, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(30000)});
    const j = await r.json().catch(() => null);
    if (!r.ok) return {ok: false, error: text(j?.error) || `The site list did not answer (${r.status}).`, status: r.status};
    const data = parseWatch(j);
    return data ? {ok: true, data} : {ok: false, error: 'The sites have not been checked yet.', status: 200};
  } catch { return {ok: false, error: 'No connection. Try again.', status: 0}; }
}
export const readWatch = (fetcher?: typeof fetch) => call({action: 'read'}, fetcher);
export const setWatch = (key: string, status: 'monitored' | 'not_monitored', reason: string, fetcher?: typeof fetch) => call({action: 'set', key, status, reason}, fetcher);

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', {timeZone: 'America/Chicago', month: 'short', day: 'numeric'});
/** "In Test since Dec 9 (21 days), changed by Victor Garcia": Watchful's own log when it says, else when COS first saw it. */
export function watchWhen(s: WatchSite, now: number): string {
  const at = s.changedAt ?? s.since, ms = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(ms)) return '';
  const days = Math.floor((now - ms) / 86400000), long = days >= 1 ? ` (${days} ${days === 1 ? 'day' : 'days'})` : '';
  return s.changedAt ? `Since ${day(s.changedAt)}${long}` + (s.changedBy ? `, changed by ${s.changedBy}` : '') : `COS first saw it ${day(at!)}${long}`;
}
