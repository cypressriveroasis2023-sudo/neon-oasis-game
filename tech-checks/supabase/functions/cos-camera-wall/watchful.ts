// Watchful backup pictures for the video wall (15 Dec 2026, James picked "Fallback only" after asking: "use watchful sites
// that have snipers and cam vs and use their pics. have cos import the pics from there instead ... Unless you found a work
// around for them"). The direct still picture (avigilon.ts) stays first. Only a Sniper or CAM V with no direct picture in the
// last 3 hours gets its cameras' newest Watchful ALARM picture: Watchful keeps a picture only when an alarm fires, so the tile
// says so and shows its age. READ ONLY in Watchful (automation login, GET only; the same sign-in as the schedule check).
// Camera addresses still come from COS, never from Watchful; nothing here reaches a camera.
//
// Unit -> Watchful site: COS's site list (holiday_site_units -> holiday_watchful_sites.watchful_project_id).
// Picture -> unit: the Watchful camera name starts with the unit number ("328- Camera 1 (New)", "193 - Camera 2 (new)");
// a name with no number counts only when that site has one Sniper or CAM V.
//
// Kept in the private bucket camera-wall:
//   watchful/<camera_devices id>-<Watchful camera id, 8>-<camera n, 0 = unnamed>-<alarm time, unix s>.jpg
//                                          newest alarm picture of that camera; the name carries everything the wall needs,
//                                          because the bucket takes only pictures and clips (no JSON state file)
import { signIn } from '../cos-sd-check/watchful.ts';

const DIR = 'watchful';
const ADMIN = 'https://api.admin.watchful.cloud/';
const TENANT = 'fa90f66b-5a94-4dbd-a26e-ff892de0633e';
const DIRECT_FRESH_H = 3, LOOK_BACK_H = 168, PAGES = 3;

export type WfFile = { name: string; device: number; cam: string; n: number; at: string };
/** "619-d2abc56a-1-1765800000.jpg" -> its parts; anything else -> null */
export function wfFile(name: string): WfFile | null {
  const m = /^(\d+)-([0-9a-f]{8})-(\d{1,2})-(\d{9,11})\.jpg$/.exec(String(name ?? ''));
  return m ? { name, device: Number(m[1]), cam: m[2], n: Number(m[3]), at: new Date(Number(m[4]) * 1000).toISOString() } : null;
}
export const wfName = (device: number, cam: string, n: number, at: string) => `${device}-${cam.slice(0, 8).toLowerCase()}-${n}-${Math.floor(Date.parse(at) / 1000)}.jpg`;
export const unitNo = (unit: string) => (String(unit).match(/(\d+)\s*$/) || [])[1] ?? '';
/** "328- Camera 1 (New)" -> {no:'328', n:1}; "Camera 2" -> {no:'', n:2}; "8.0C-H5A-BO1-IR(4236812)" -> {no:'', n:0} */
export function camName(name: string): { no: string; n: number } {
  const s = String(name ?? '').trim();
  const no = (s.match(/^(\d{2,4})(?=\s*[-–:]|\s+cam)/i) || [])[1] ?? '';
  const n = Number((s.match(/cam(?:era)?\s*0*(\d{1,2})\b/i) || [])[1] ?? 0);
  return { no, n };
}
/** Which unit of the site a Watchful camera belongs to, or null when it cannot be told apart. */
export function ownerOf(name: string, siteUnits: string[]): string | null {
  const { no } = camName(name);
  if (no) return siteUnits.find(u => unitNo(u) === no) ?? null;
  return siteUnits.length === 1 ? siteUnits[0] : null;
}
const isJpeg = (b: Uint8Array) => b.length > 500 && b[0] === 0xff && b[1] === 0xd8;

async function wget(path: string, token: string) {
  const u = new URL(path, ADMIN);
  if (u.hostname !== 'api.admin.watchful.cloud') throw new Error('blocked host');
  const r = await fetch(u, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(20000),
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', 'X-Tenant-Id': TENANT } });
  if (!r.ok) throw new Error(`Watchful answered ${r.status}`);
  return await r.json();
}
async function listFiles(db: any): Promise<WfFile[]> {
  const { data } = await db.storage.from('camera-wall').list(DIR, { limit: 1000 });
  return ((data ?? []) as any[]).flatMap(f => { const w = wfFile(f.name); return w ? [w] : []; });
}

/** Units that need the backup: Sniper / CAM V with no direct picture in the last DIRECT_FRESH_H hours. */
async function needy(db: any) {
  const { data: devs } = await db.from('camera_devices').select('id,unit_key,device_model,device_type,do_not_use')
    .or('device_model.eq.Sniper,device_type.eq.CAMV').limit(500);
  const list = ((devs ?? []) as any[]).filter(d => d.do_not_use !== true && d.unit_key);
  const { data: files } = await db.storage.from('camera-wall').list('avigilon', { limit: 1000 });
  const fresh = new Set<number>();
  for (const f of (files ?? []) as any[]) {
    const m = /^(\d+)-\d+\.jpg$/.exec(f.name ?? '');
    if (m && Date.now() - Date.parse(f.updated_at ?? f.created_at ?? '') < DIRECT_FRESH_H * 3600_000) fresh.add(Number(m[1]));
  }
  return { all: list, needy: list.filter(d => !fresh.has(Number(d.id))) };
}

/** Cron: copy the newest Watchful alarm picture of each camera of each unit that has no direct picture. */
export async function watchfulRun(db: any, budgetMs = 90_000) {
  const email = (Deno.env.get('WATCHFUL_BOT_EMAIL') ?? '').trim(), pass = Deno.env.get('WATCHFUL_BOT_PASSWORD') ?? '';
  if (!email || !pass) return { ok: false, error: 'the Watchful sign-in is not set up on COS' };
  const started = Date.now();
  const { all, needy: want } = await needy(db);
  if (!want.length) return { ok: true, units: 0, taken: 0, kept: 0, sites: 0, ms: Date.now() - started };
  const avKeys = new Set(all.map(d => String(d.unit_key).toUpperCase()));
  // unit -> newest site label -> Watchful site
  const { data: su } = await db.from('holiday_site_units').select('unit_key,site_label,created_at').order('created_at', { ascending: false }).limit(5000);
  const siteOf = new Map<string, string>();
  for (const r of (su ?? []) as any[]) { const k = String(r.unit_key ?? '').toUpperCase(); if (k && !siteOf.has(k)) siteOf.set(k, String(r.site_label)); }
  const { data: ws } = await db.from('holiday_watchful_sites').select('site_label,watchful_project_id').not('watchful_project_id', 'is', null);
  const wfOf = new Map<string, string>(((ws ?? []) as any[]).map(r => [String(r.site_label), String(r.watchful_project_id)]));
  const unitsAt = new Map<string, string[]>();   // Watchful site -> every Sniper / CAM V unit COS places there
  for (const [k, label] of siteOf) { if (!avKeys.has(k)) continue; const w = wfOf.get(label); if (!w) continue; unitsAt.set(w, [...(unitsAt.get(w) ?? []), k]); }
  const byKey = new Map<string, any>(want.map(d => [String(d.unit_key).toUpperCase(), d]));
  const sites = [...unitsAt.entries()].filter(([, us]) => us.some(u => byKey.has(u)));
  const token = await signIn(email, pass);
  const have = new Map<string, WfFile>((await listFiles(db)).map(f => [f.device + '-' + f.cam, f]));
  const after = new Date(Date.now() - LOOK_BACK_H * 3600_000).toISOString();
  let taken = 0, kept = 0, failed = 0;
  for (const [site, us] of sites) {
    if (Date.now() - started > budgetMs) break;
    // newest picture per Watchful camera at this site
    const newest = new Map<string, { name: string; at: string; url: string }>();
    try {
      for (let page = 1; page <= PAGES; page++) {
        const q = new URLSearchParams({ pageNumber: String(page), pageSize: '100', siteId: site, openedAfter: after, includeSnapshots: 'true' });
        const j: any = await wget('monitoring/incidents/search?' + q, token);
        const inc: any[] = Array.isArray(j?.incidents) ? j.incidents : [];
        for (const x of inc) {
          if (x?.alert?.siteId && String(x.alert.siteId) !== site) continue;
          const sn = x?.snapshot; if (!sn?.cameraId || typeof sn.url !== 'string' || !sn.at) continue;
          const prev = newest.get(String(sn.cameraId));
          if (!prev || String(sn.at) > prev.at) newest.set(String(sn.cameraId), { name: String(sn.camera ?? ''), at: String(sn.at), url: sn.url });
        }
        if (inc.length < 100) break;
      }
    } catch { failed++; continue; }
    for (const [cid, p] of newest) {
      const owner = ownerOf(p.name, us); if (!owner) continue;
      const d = byKey.get(owner); if (!d) continue;   // that unit already has a direct picture
      const { n } = camName(p.name);
      if (!/^[0-9a-f]{8}/i.test(cid) || !isFinite(Date.parse(p.at))) { failed++; continue; }
      const file = wfName(Number(d.id), cid, n, p.at), old = have.get(d.id + '-' + cid.slice(0, 8).toLowerCase());
      if (old?.name === file) { kept++; continue; }
      try {
        const u = new URL(p.url);
        if (u.protocol !== 'https:' || u.hostname !== 'storage.googleapis.com') { failed++; continue; }
        const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
        const b = new Uint8Array(await r.arrayBuffer());
        if (r.status !== 200 || !isJpeg(b) || b.length > 2_000_000) { failed++; continue; }
        const { error } = await db.storage.from('camera-wall').upload(`${DIR}/${file}`, new Blob([b], { type: 'image/jpeg' }), { contentType: 'image/jpeg', upsert: true, cacheControl: '60' });
        if (error) { failed++; continue; }
        // the older picture of the same camera goes (only this folder's own files)
        if (old) await db.storage.from('camera-wall').remove([`${DIR}/${old.name}`]).catch(() => {});
        taken++;
      } catch { failed++; }
    }
  }
  return { ok: true, units: want.length, sites: sites.length, taken, kept, failed, ms: Date.now() - started };
}

export type WfPic = { device: number; unit: string; port: number; camera: string; at: string; url: string | null; skip: null; src: 'watchful' };
/** For the wall: backup pictures of units that still have no direct picture (1-hour links). */
export async function watchfulWall(db: any, direct: Set<number>): Promise<WfPic[]> {
  const files = (await listFiles(db)).filter(f => !direct.has(f.device));
  if (!files.length) return [];
  const { data: devs } = await db.from('camera_devices').select('id,unit_key').in('id', [...new Set(files.map(f => f.device))]);
  const unit = new Map<number, string>(((devs ?? []) as any[]).map(d => [Number(d.id), String(d.unit_key ?? '')]));
  const urls = new Map<string, string>();
  const { data: signed } = await db.storage.from('camera-wall').createSignedUrls(files.map(f => `${DIR}/${f.name}`), 3600);
  for (const s of signed ?? []) if (s.signedUrl && s.path && !s.error) urls.set(s.path, s.signedUrl);
  return files.filter(f => unit.get(f.device)).map(f => ({ device: f.device, unit: unit.get(f.device)!, port: 0, camera: f.n ? 'Camera ' + f.n : 'Camera', at: f.at,
    url: urls.get(`${DIR}/${f.name}`) ?? null, skip: null, src: 'watchful' as const }))
    .sort((a, b) => a.unit.localeCompare(b.unit) || a.camera.localeCompare(b.camera))
    // cameras Watchful names without a number become Camera 1, 2 ... within their unit
    .map((p, i, all) => p.camera !== 'Camera' ? p : { ...p, camera: 'Camera ' + (all.slice(0, i + 1).filter(q => q.device === p.device && q.camera === 'Camera').length) });
}
