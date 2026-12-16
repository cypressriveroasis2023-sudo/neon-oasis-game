// Avigilon pictures for the video wall (15 Dec 2026, James: "i need to figure out a way to get my avigilon cameras and camv
// units to send a snapshot of the camera like all the others on the video wall. make a work around to get it. i have logins
// for Avigilon on supabase."). Snipers and CAM Vs have one COS record for the whole unit, but each camera sits behind its
// own router port (1400, 1500, 1600 ...). Each camera answers a plain web request for its own still picture,
// /media/cam0/still.jpg, with a Digest login; the login is the Avigilon one kept in this function's secrets
// (avigilon_username, avigilon_password, avigilon_password_2). Tested 15 Dec 2026 on CAM V 008, CAM V 013, Sniper 311 and
// Sniper 315: a JPEG each time. READ-ONLY at the camera: one GET of its still picture, nothing else.
//
// Kept in the private bucket camera-wall:
//   avigilon/<camera_devices id>-<port>.jpg   the newest picture of that camera (overwritten)
//   avigilon/state.json                       per camera port: which login worked, or why it is skipped for now, so a
//                                             camera never sees a wrong password every run (no table change needed)
import { crypto } from 'jsr:@std/crypto@1';

const DIR = 'avigilon';
export const AV_PORTS = [1400, 1500, 1600, 1700, 1800, 1900];
const STATE = DIR + '/state.json';
const SKIP_NOT_CAMERA_H = 24, SKIP_REFUSED_H = 6, SKIP_CLOSED_H = 2, SKIP_SILENT_H = 0.4;   // silent: a camera that was slow once is asked again next run
const WORKERS = 4;

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
const md5 = async (s: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(s)));
const prm = (ch: string) => { const g = (k: string) => (ch.match(new RegExp(`${k}="?([^",]+)"?`, 'i')) || [])[1] || ''; return { realm: g('realm'), nonce: g('nonce'), qop: g('qop'), opaque: g('opaque') }; };
async function authFor(ch: string, user: string, pw: string, uri: string) {
  if (/^basic/i.test(ch)) return 'Basic ' + btoa(`${user}:${pw}`);
  const p = prm(ch), nc = '00000001', cn = hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer), q = p.qop.split(',')[0];
  const ha1 = await md5(`${user}:${p.realm}:${pw}`), ha2 = await md5(`GET:${uri}`);
  const r = q ? await md5(`${ha1}:${p.nonce}:${nc}:${cn}:${q}:${ha2}`) : await md5(`${ha1}:${p.nonce}:${ha2}`);
  return `Digest username="${user}", realm="${p.realm}", nonce="${p.nonce}", uri="${uri}", response="${r}"` + (q ? `, qop=${q}, nc=${nc}, cnonce="${cn}"` : '') + (p.opaque ? `, opaque="${p.opaque}"` : '');
}
const isJpeg = (b: Uint8Array) => b.length > 500 && b[0] === 0xff && b[1] === 0xd8;

type Seen = { login?: number; skip?: string; until?: number; at?: number };
type State = Record<string, Seen>;
const key = (id: number, port: number) => id + '-' + port;
const URI = '/media/cam0/still.jpg';

/** One camera port: its still picture, using the login that worked before when there is one (one try), else each login once. */
async function grab(host: string, port: number, user: string, pws: string[], seen: Seen | undefined): Promise<{ jpg?: Uint8Array<ArrayBuffer>; seen: Seen }> {
  const url = `http://${host}:${port}${URI}`, now = Date.now();
  const get = async (auth?: string) => {
    const r = await fetch(url, { headers: auth ? { Authorization: auth } : {}, redirect: 'manual', signal: AbortSignal.timeout(9000) });
    const b = new Uint8Array(await r.arrayBuffer());
    return { r, b };
  };
  let first;
  try { first = await get(); }
  catch (e) {
    const m = String((e as Error)?.message || e);
    return { seen: { ...(seen ?? {}), skip: /refused|reset|no route/i.test(m) ? 'closed' : 'no answer', until: now + (/refused|reset|no route/i.test(m) ? SKIP_CLOSED_H : SKIP_SILENT_H) * 3600_000, at: now } };
  }
  if (first.r.status === 200 && isJpeg(first.b)) return { jpg: first.b, seen: { at: now } };
  const ch = first.r.headers.get('www-authenticate') ?? '';
  if (first.r.status !== 401 || !ch) return { seen: { skip: 'not a camera', until: now + SKIP_NOT_CAMERA_H * 3600_000, at: now } };
  const order = seen?.login != null && seen.login < pws.length ? [seen.login] : pws.map((_, i) => i);
  for (const k of order) {
    const t = await get(await authFor(ch, user, pws[k], URI)).catch(() => null);
    if (!t) return { seen: { ...(seen ?? {}), skip: 'no answer', until: now + SKIP_SILENT_H * 3600_000, at: now } };
    if (t.r.status === 200 && isJpeg(t.b)) return { jpg: t.b, seen: { login: k, at: now } };
    if (t.r.status !== 401) return { seen: { skip: 'not a camera', until: now + SKIP_NOT_CAMERA_H * 3600_000, at: now } };
  }
  // every login refused once: leave this camera alone for a while (no lockout from trying every run)
  return { seen: { skip: 'refused the login', until: now + SKIP_REFUSED_H * 3600_000, at: now } };
}

async function readState(db: any): Promise<State> {
  try { const { data } = await db.storage.from('camera-wall').download(STATE); return data ? JSON.parse(await data.text()) : {}; } catch { return {}; }
}
async function writeState(db: any, s: State) {
  await db.storage.from('camera-wall').upload(STATE, new Blob([JSON.stringify(s)], { type: 'application/json' }), { contentType: 'application/json', upsert: true, cacheControl: '0' }).catch(() => {});
}

/** The Snipers and CAM Vs COS saw online in the last 2 hours, with a public address. */
async function units(db: any) {
  const since = new Date(Date.now() - 2 * 3600_000).toISOString();
  const { data } = await db.from('camera_devices').select('id,unit_key,public_ip,device_model,device_type,do_not_use,last_probe_online_at')
    .or('device_model.eq.Sniper,device_type.eq.CAMV').not('public_ip', 'is', null).gte('last_probe_online_at', since).limit(500);
  return ((data ?? []) as any[]).filter(d => d.do_not_use !== true && d.unit_key && /^\d{1,3}(\.\d{1,3}){3}$/.test(String(d.public_ip)));
}

/** Cron: a new picture of every camera of every online Sniper and CAM V. */
export async function avigilonRun(db: any, budgetMs = 100_000) {
  const user = Deno.env.get('avigilon_username') ?? '';
  const pws = [Deno.env.get('avigilon_password'), Deno.env.get('avigilon_password_2')].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  if (!user || !pws.length) return { ok: false, error: 'no stored Avigilon login' };
  const list = await units(db), state = await readState(db), started = Date.now();
  let i = 0, taken = 0, skipped = 0, failed = 0;
  const worker = async () => {
    while (i < list.length && Date.now() - started < budgetMs) {
      const d = list[i++];
      // the ports of one unit are different cameras, so they are asked at the same time
      await Promise.all(AV_PORTS.map(async port => {
        const k = key(d.id, port), s = state[k];
        if (s?.skip && (s.until ?? 0) > Date.now()) { skipped++; return; }
        const r = await grab(d.public_ip, port, user, pws, s);
        state[k] = r.seen;
        if (!r.jpg) { if (r.seen.skip === 'refused the login') failed++; else skipped++; return; }
        const { error } = await db.storage.from('camera-wall').upload(`${DIR}/${k}.jpg`, new Blob([r.jpg], { type: 'image/jpeg' }), { contentType: 'image/jpeg', upsert: true, cacheControl: '60' });
        if (error) { failed++; return; }
        taken++;
      }));
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  await writeState(db, state);
  return { ok: true, units: list.length, taken, skipped, failed, ms: Date.now() - started };
}

export type AvPic = { device: number; unit: string; port: number; camera: string; at: string; url: string | null; skip: string | null; src?: 'direct' | 'watchful' };
/** For the wall: each Avigilon camera's newest picture (1-hour links), named Camera 1, 2 ... in port order within its unit. */
export async function avigilonWall(db: any): Promise<AvPic[]> {
  const { data: files } = await db.storage.from('camera-wall').list(DIR, { limit: 1000, sortBy: { column: 'name', order: 'asc' } });
  const pics = ((files ?? []) as any[]).flatMap(f => { const m = /^(\d+)-(\d+)\.jpg$/.exec(f.name ?? ''); return m ? [{ device: Number(m[1]), port: Number(m[2]), at: String(f.updated_at ?? f.created_at ?? '') }] : []; });
  if (!pics.length) return [];
  const ids = [...new Set(pics.map(p => p.device))];
  const { data: devs } = await db.from('camera_devices').select('id,unit_key').in('id', ids);
  const unit = new Map<number, string>(((devs ?? []) as any[]).map(d => [Number(d.id), String(d.unit_key ?? '')]));
  const paths = pics.map(p => `${DIR}/${p.device}-${p.port}.jpg`);
  const urls = new Map<string, string>();
  const { data: signed } = await db.storage.from('camera-wall').createSignedUrls(paths, 3600);
  for (const s of signed ?? []) if (s.signedUrl && s.path && !s.error) urls.set(s.path, s.signedUrl);
  const state = await readState(db);
  const out: AvPic[] = [];
  for (const id of ids) {
    const u = unit.get(id); if (!u) continue;
    pics.filter(p => p.device === id).sort((a, b) => a.port - b.port).forEach((p, n) => {
      const s = state[key(id, p.port)];
      out.push({ device: id, unit: u, port: p.port, camera: 'Camera ' + (n + 1), at: p.at, url: urls.get(`${DIR}/${id}-${p.port}.jpg`) ?? null,
        skip: s?.skip && (s.until ?? 0) > Date.now() ? s.skip : null, src: 'direct' });
    });
  }
  return out;
}

/** The wall's list: direct pictures first; a unit with no direct picture in 3 hours shows its Watchful alarm pictures instead,
 *  when it has any (watchful.ts). */
export async function avigilonWallAll(db: any, backup: (db: any, direct: Set<number>) => Promise<AvPic[]>): Promise<AvPic[]> {
  const direct = await avigilonWall(db);
  const fresh = new Set(direct.filter(p => Date.now() - Date.parse(p.at) < 3 * 3600_000).map(p => p.device));
  const wf = await backup(db, fresh).catch(() => [] as AvPic[]);
  const hasWf = new Set(wf.filter(p => p.url).map(p => p.device));
  return [...direct.filter(p => !hasWf.has(p.device)), ...wf];
}

/** "Take a new picture" on one Sniper or CAM V camera (15 Dec 2026, James: "if i press "new pic" in the camera area will it
 *  grab a new pic from the camera and update it"). The same single read-only GET as the 30-minute run, for one port; port 0
 *  asks every port of the unit (a tile showing a Watchful backup picture has no port). A camera that refused every login
 *  recently is not asked again, so a tap can never lock the login out. */
export async function avigilonSnap(db: any, device: number, port: number): Promise<{ ok: boolean; error?: string; url?: string | null; at?: string; taken?: number }> {
  if (!(device > 0) || !(port === 0 || AV_PORTS.includes(port))) return { ok: false, error: 'Not a Sniper or CAM V camera.' };
  const user = Deno.env.get('avigilon_username') ?? '';
  const pws = [Deno.env.get('avigilon_password'), Deno.env.get('avigilon_password_2')].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  if (!user || !pws.length) return { ok: false, error: 'COS has no stored Avigilon login.' };
  const { data: d } = await db.from('camera_devices').select('id,public_ip,device_model,device_type,do_not_use').eq('id', device).maybeSingle();
  if (!d || !(d.device_model === 'Sniper' || d.device_type === 'CAMV') || d.do_not_use === true || !/^\d{1,3}(\.\d{1,3}){3}$/.test(String(d.public_ip ?? '')))
    return { ok: false, error: 'COS has no address for this camera.' };
  const state = await readState(db);
  const one = async (pt: number): Promise<{ path?: string; why?: string }> => {
    const k = key(device, pt), s = state[k];
    if (s?.skip === 'refused the login' && (s.until ?? 0) > Date.now()) return { why: 'refused' };
    if (port === 0 && s?.skip === 'not a camera' && (s.until ?? 0) > Date.now()) return { why: 'none' };
    const r = await grab(d.public_ip, pt, user, pws, s);
    state[k] = r.seen;
    if (!r.jpg) return { why: r.seen.skip === 'refused the login' ? 'refused' : 'none' };
    const path = `${DIR}/${k}.jpg`;
    const { error } = await db.storage.from('camera-wall').upload(path, new Blob([r.jpg], { type: 'image/jpeg' }), { contentType: 'image/jpeg', upsert: true, cacheControl: '60' });
    return error ? { why: 'save' } : { path };
  };
  const got = await Promise.all((port === 0 ? AV_PORTS : [port]).map(one));
  await writeState(db, state);
  const ok = got.filter(g => g.path);
  if (!ok.length) return { ok: false, error: got.some(g => g.why === 'refused') ? 'The camera refused the stored login.' : got.some(g => g.why === 'save') ? 'The picture came back but could not be saved.' : 'The camera did not answer, so this is still the last picture.' };
  const { data: sg } = await db.storage.from('camera-wall').createSignedUrl(ok[0].path!, 3600);
  return { ok: true, url: sg?.signedUrl ?? null, at: new Date().toISOString(), taken: ok.length };
}
