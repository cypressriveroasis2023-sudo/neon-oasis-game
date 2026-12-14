// Watchful alarms for one site, READ ONLY in Watchful (James, 13 Dec 2026, a text from the field: "Blazer Clay Road has
// somebody on property taking pictures and Mario trying to figure out if we dispatched on them" -> "I need to be able to
// get it"). Signs in as the Watchful automation user (the same sign-in as the nightly schedule check), lists the Cameras
// Onsite sites, picks the one asked for, and reads its alarms with what was done about each (police called, guard
// requested, talk-down, keyholder reached). GET only; nothing is kept in COS.
import { signIn } from '../cos-sd-check/watchful.ts';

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
  const keys = asked.map(norm).filter((k) => k.length >= 4);
  for (const k of keys) { const s = sites.find((x) => norm(x.name) === k); if (s) return { site: s, maybe: [] }; }
  // "Customer: Site" -> the site part alone, then the whole label inside a longer Watchful name
  const parts = asked.flatMap((a) => String(a).split(/[:\-–|]/)).map(norm).filter((k) => k.length >= 6);
  for (const k of [...keys, ...parts]) {
    const hits = sites.filter((x) => norm(x.name).includes(k));
    if (hits.length === 1) return { site: hits[0], maybe: [] };
    if (hits.length > 1) return { site: null, maybe: hits.slice(0, 8) };
  }
  // words: every word of 3+ letters found in the name
  const words = asked.join(' ').toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length >= 3);
  if (words.length) {
    const hits = sites.filter((x) => { const n = norm(x.name); return words.every((w) => n.includes(w)); });
    if (hits.length === 1) return { site: hits[0], maybe: [] };
    if (hits.length) return { site: null, maybe: hits.slice(0, 8) };
  }
  return { site: null, maybe: [] };
}

const KIND: Record<string, string> = { 'police-called': 'police', 'guard-requested': 'guard', 'talkdown-issued': 'talkdown', 'contact-reached': 'keyholder' };
export type Alarm = {
  ref: string; at: string; status: string; title: string; seen: string; by: string; outcome: string;
  done: string[]; doneAt: string | null; open: boolean; handled: string;
};

/** The site's alarms since `hours` ago, newest first, with what was done about each. */
export async function siteAlarms(site: Site, hours: number): Promise<Alarm[]> {
  const after = new Date(Date.now() - hours * 3600_000).toISOString();
  const out: Alarm[] = [];
  let cursor: string | null = null;
  for (let page = 1; page <= 4; page++) {
    const q = new URLSearchParams({ pageNumber: String(page), pageSize: '100', siteId: site.id, openedAfter: after });
    if (cursor) q.set('cursor', cursor);
    const j: any = await wget('monitoring/incidents/search?' + q.toString(), await token());
    for (const x of (j?.incidents ?? []) as any[]) {
      const a = x?.alert ?? {}, p = x?.progression ?? {};
      if (a.siteId && String(a.siteId) !== site.id) continue;
      const resp = Array.isArray(p.response) ? p.response : [];
      const done = [...new Set(resp.map((r: any) => KIND[String(r?.kind)] ?? String(r?.kind ?? '')).filter(Boolean))] as string[];
      const firstAt = resp.map((r: any) => String(r?.at ?? '')).filter(Boolean).sort()[0] ?? null;
      const by = p?.classifiedBy?.kind === 'INCIDENT_AUTHOR_KIND_AI' ? 'AI' : String(p?.classifiedBy?.name ?? '').replace(/\s+/g, ' ').trim();
      out.push({
        ref: String(a.reference ?? '').slice(0, 30), at: String(a.occurred ?? ''), status: String(a.status ?? '').slice(0, 40),
        title: String(a.title ?? '').slice(0, 80), seen: String(p?.observation?.text ?? '').slice(0, 300), by: by.slice(0, 60),
        outcome: String(p?.outcome?.resolvedAs ?? '').slice(0, 80), done: done.slice(0, 6), doneAt: firstAt,
        open: !a.closedAt, handled: String(a.closedBy ?? p?.handledBy?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
      });
    }
    cursor = j?.nextCursor || null;
    const total = Number(j?.totalCount ?? 0);
    if ((!cursor && (!total || out.length >= total)) || (j?.incidents ?? []).length < 100) break;
  }
  return out.sort((x, y) => (y.at > x.at ? 1 : -1)).slice(0, 300);
}
