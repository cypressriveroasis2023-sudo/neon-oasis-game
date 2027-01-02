// Watchful alarms for one site, READ ONLY in Watchful (James, 13 Dec 2026, a text from the field: "Blazer Clay Road has
// somebody on property taking pictures and Mario trying to figure out if we dispatched on them" -> "I need to be able to
// get it"). Signs in as the Watchful automation user (the same sign-in as the nightly schedule check), lists the Cameras
// Onsite sites, picks the one asked for, and reads its alarms with what was done about each (police called, guard
// requested, talk-down, keyholder reached). GET only; nothing is kept in COS.

const ADMIN = 'https://api.admin.watchful.cloud/';
const TENANT = 'fa90f66b-5a94-4dbd-a26e-ff892de0633e';
const CUSTOMER = '2d635ff8-7d20-40be-a497-be09c7a635ab';
const norm = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

async function wget(path: string, token: string) {
  const url = new URL(path, ADMIN);
  if (url.hostname !== 'api.admin.watchful.cloud') throw new Error('blocked host');
  const r = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(20000),
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'X-Tenant-Id': TENANT } });
  if (!r.ok) throw new Error(`Watchful answered ${r.status}`);
  return await r.json();
}

// one sign-in and one site list per worker for a few minutes, so a busy night does not sign in on every tap
let cached: { token: string; at: number } | null = null;
let sitesCache: { list: Site[]; at: number } | null = null;
export type Site = { id: string; name: string };

async function token(): Promise<string> {
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.token;
  const email = (Deno.env.get('WATCHFUL_BOT_EMAIL') ?? '').trim(), pass = Deno.env.get('WATCHFUL_BOT_PASSWORD') ?? '';
  if (!email || !pass) throw new Error('The Watchful sign-in is not set up on COS.');
  const {signIn} = await import('../cos-sd-check/watchful.ts');
  const t = await signIn(email, pass);
  cached = { token: t, at: Date.now() };
  return t;
}

export async function watchfulSites(): Promise<Site[]> {
  if (sitesCache && Date.now() - sitesCache.at < 10 * 60_000) return sitesCache.list;
  const j: any = await wget(`Customer/${CUSTOMER}/project/search?pageSize=500`, await token());
  const list = ((j?.rows ?? []) as any[]).filter((x) => !x?.archivedAt && x?.id)
    .map((x) => ({ id: String(x.id), name: String(x.name ?? '').slice(0, 160) }));
  sitesCache = { list, at: Date.now() };
  return list;
}

/** The Watchful site for what the board knows: mHelp's "Customer: Site" label, a Watchful name, or a few words of one. */
export function pickSite(sites: Site[], asked: string[]): { site: Site | null; maybe: Site[] } {
  // Consider all supplied customer/site labels before deciding. A broad customer match must not hide a later
  // exact site, and conflicting labels must ask the user instead of selecting whichever appears first.
  const groups: Site[][] = [];
  for (const ask of asked) {
    const key = norm(ask); if (key.length < 4) continue;
    let hits = sites.filter(x => norm(x.name) === key);
    if (!hits.length) hits = sites.filter(x => norm(x.name).includes(key));
    if (!hits.length) {
      const words = String(ask).toUpperCase().split(/[^A-Z0-9]+/).filter(w => w.length >= 3);
      if (words.length) hits = sites.filter(x => words.every(w => norm(x.name).includes(w)));
    }
    if (!hits.length) {
      const parts = String(ask).split(/[:\-–|]/).map(norm).filter(k => k.length >= 6);
      hits = sites.filter(x => parts.some(k => norm(x.name).includes(k)));
    }
    if (hits.length) groups.push(hits);
  }
  if (!groups.length) return {site: null, maybe: []};
  const common = groups[0].filter(s => groups.every(g => g.some(x => x.id === s.id)));
  if (common.length === 1) return {site: common[0], maybe: []};
  const choices = common.length ? common : [...new Map(groups.flat().map(s => [s.id, s])).values()];
  return {site: null, maybe: choices.slice(0, 8)};
}

const KIND: Record<string, string> = { 'police-called': 'police', 'guard-requested': 'guard', 'talkdown-issued': 'talkdown', 'contact-reached': 'keyholder' };
export type Alarm = {
  ref: string; at: string; status: string; title: string; seen: string; by: string; outcome: string;
  done: string[]; doneAt: string | null; actions: {kind: string; at: string | null}[];
  reviewUrl: string | null; open: boolean; handled: string;
  /** The Watchful camera the alarm's picture came from, when Watchful names one (the walk test, 1 Jan 2027). */ camera?: string;
};

// The normal, observed Watchful site Alerts route filters by the A-reference.
// An incident summary's UUID is not assumed to be an event/alert playback UUID.
export function incidentReviewUrl(siteId: string, reference: string): string | null {
  if (!/^[0-9a-f-]{36}$/i.test(siteId) || !/^A-\d+$/.test(reference)) return null;
  const url = new URL(`customer/${CUSTOMER}/project/${siteId}`, 'https://v2.watchful.co.nz/');
  url.search = new URLSearchParams({tenant: TENANT, tab: 'alerts', alertId: reference}).toString();
  return url.toString();
}

export type AlarmWindow = {begin: number; end: number};
export type AlarmRead = {alarms: Alarm[]; complete: boolean; truncated: boolean; scanned: number; range: AlarmWindow; note: string};
export function alarmWindow(body: Record<string, unknown>, now = Date.now() / 1000): AlarmWindow | null {
  if (body.begin !== undefined || body.end !== undefined) {
    const begin = Number(body.begin), end = Number(body.end);
    return Number.isFinite(begin) && Number.isFinite(end) && begin > 1.7e9 && end > begin && end <= now + 60 && end - begin <= 72 * 3600
      ? {begin: Math.floor(begin), end: Math.floor(end)} : null;
  }
  const hours = Math.min(72, Math.max(1, Number(body.hours) || 24));
  return {begin: Math.floor(now - hours * 3600), end: Math.floor(now)};
}

/** Exact occurrence window, using the existing openedAfter API and filtering returned occurrence times locally.
 *  openedAfter is not proof that older-opened incidents cannot have an occurrence inside the requested range;
 *  the response explicitly states the scope, and a bounded/invalid read is never reported as complete. */
export async function siteAlarms(site: Site, range: AlarmWindow, read: (path: string) => Promise<any> = async path => wget(path, await token())): Promise<AlarmRead> {
  const after = new Date(range.begin * 1000).toISOString();
  const out: Alarm[] = [];
  const seen = new Set<string>(), cursors = new Set<string>();
  let cursor: string | null = null, complete = false, scanned = 0, invalid = false, note = '';
  const started = Date.now();
  for (let page = 1; page <= 8; page++) {
    const q = new URLSearchParams({ pageNumber: String(page), pageSize: '100', siteId: site.id, openedAfter: after });
    if (cursor) q.set('cursor', cursor);
    let j: any;
    try { j = await read('monitoring/incidents/search?' + q.toString()); }
    catch (e) { if (!scanned) throw e; note = 'Watchful stopped answering before all result pages were read.'; break; }
    if (!Array.isArray(j?.incidents)) throw new Error('Watchful returned an unreadable incident list.');
    const incidents = j.incidents as any[]; scanned += incidents.length;
    let newRows = 0;
    for (const x of incidents) {
      const a = x?.alert ?? {}, p = x?.progression ?? {};
      if (a.siteId && String(a.siteId) !== site.id) { invalid = true; continue; }
      const when = Date.parse(String(a.occurred ?? '')) / 1000;
      if (!Number.isFinite(when)) { invalid = true; continue; }
      const key = String(a.id ?? x.id ?? a.reference ?? '') + '|' + String(a.occurred);
      if (seen.has(key)) continue;
      seen.add(key); newRows++;
      if (when < range.begin || when > range.end) continue;
      const resp = Array.isArray(p.response) ? p.response : [];
      const actions = resp.map((r: any) => ({kind: (KIND[String(r?.kind)] ?? String(r?.kind ?? '')).slice(0, 40),
        at: typeof r?.at === 'string' && Number.isFinite(Date.parse(r.at)) ? r.at : null})).filter((r: any) => r.kind);
      const done = [...new Set(actions.map((r: any) => r.kind))] as string[];
      const firstAt = actions.map((r: any) => r.at).filter(Boolean).sort()[0] ?? null;
      const ref = String(a.reference ?? '').slice(0, 30);
      const by = p?.classifiedBy?.kind === 'INCIDENT_AUTHOR_KIND_AI' ? 'AI' : String(p?.classifiedBy?.name ?? '').replace(/\s+/g, ' ').trim();
      out.push({
        ref, at: String(a.occurred ?? ''), status: String(a.status ?? '').slice(0, 40),
        title: String(a.title ?? '').slice(0, 80), seen: String(p?.observation?.text ?? '').slice(0, 300), by: by.slice(0, 60),
        outcome: String(p?.outcome?.resolvedAs ?? '').slice(0, 80), done: done.slice(0, 6), doneAt: firstAt, actions,
        reviewUrl: incidentReviewUrl(site.id, ref),
        open: !a.closedAt, handled: String(a.closedBy ?? p?.handledBy?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
        ...(typeof x?.snapshot?.camera === 'string' && x.snapshot.camera ? { camera: x.snapshot.camera.slice(0, 80) } : {}),
      });
    }
    cursor = typeof j?.nextCursor === 'string' && j.nextCursor ? j.nextCursor : null;
    const total = typeof j?.totalCount === 'number' && Number.isFinite(j.totalCount) ? j.totalCount : null;
    if (!cursor && ((total !== null && seen.size >= total) || (total === null && incidents.length < 100))) { complete = !invalid; break; }
    if (!incidents.length || !newRows || (cursor && cursors.has(cursor))) { note = 'Watchful did not provide the remaining result pages.'; break; }
    if (cursor) cursors.add(cursor);
    if (Date.now() - started > 65_000) { note = 'The Watchful search reached its time limit before all pages were read.'; break; }
  }
  if (!complete && !note) note = invalid ? 'Some Watchful incidents had no usable occurrence time.' : 'Only the first 800 Watchful records after the requested start were checked. Older-window results may be missing; narrow the time or review Watchful directly.';
  return {alarms: out.sort((x, y) => y.at.localeCompare(x.at)), complete, truncated: !complete, scanned, range, note};
}
