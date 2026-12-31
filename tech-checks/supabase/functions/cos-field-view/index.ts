// cos-field-view: what a Service tech can see of COS from Tech Check (James Martin, 31 Dec 2026: "i would like them
// to be able to populate the latest pics also"; "no shelf but yes on the pics"): Unit pictures.
// Owner, IT and Service, on their own sign-in. Read only, except Get new pictures, which asks cos-camera-wall for one new
// picture of each camera of one unit, one camera at a time (cellular routers), with the camera cron secret; that is the same
// read-only live-stream picture the Video Wall takes. No address, port, password or setting is ever returned or changed.
// Snipers and CAM Vs too (James, 31 Dec 2026, "yes"): their pictures and Take a new picture come from cos-camera-wall's
// avigilon.ts (one read-only still GET per camera port, one at a time; a camera that refused the login is not asked again).
// Deployed as a loader pinned to a commit, because it imports ../cos-camera-wall/avigilon.ts and watchful.ts.
// Actions: units | unit {unit} | pictures {unit}. verify_jwt off: the caller's sign-in is checked here.
import {avigCameras, avigUnitList, plainError, readAsk, sameUnit, thumbPath, unitList, type AvPic, type AvUnit, type WallRow} from './rules.ts';
import {createClient} from 'npm:@supabase/supabase-js@2';
import {avigilonSnap, avigilonWallAll} from '../cos-camera-wall/avigilon.ts';
import {watchfulWall} from '../cos-camera-wall/watchful.ts';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGIN = 'https://cypressriveroasis2023-sudo.github.io';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WALL = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-wall?forceFunctionRegion=us-east-1';
const BUDGET_MS = 110_000;

const db = createClient(URL_, SERVICE, {auth: {persistSession: false, autoRefreshToken: false}});
const svc = {apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json'};
async function rpc(name: string, args: Record<string, unknown> = {}) {
  const r = await fetch(URL_ + '/rest/v1/rpc/' + name, {method: 'POST', headers: svc, body: JSON.stringify(args), signal: AbortSignal.timeout(15000)});
  if (!r.ok) throw Error('db ' + r.status);
  return r.json();
}
async function who(token: string): Promise<string | null> {
  const r = await fetch(URL_ + '/auth/v1/user', {headers: {apikey: ANON || SERVICE, Authorization: 'Bearer ' + token}, signal: AbortSignal.timeout(10000)});
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return typeof j?.id === 'string' && UUID.test(j.id) ? j.id : null;
}
async function sign(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!paths.length) return out;
  const r = await fetch(URL_ + '/storage/v1/object/sign/camera-wall', {method: 'POST', headers: svc, body: JSON.stringify({expiresIn: 3600, paths}), signal: AbortSignal.timeout(15000)});
  if (!r.ok) return out;
  for (const s of await r.json().catch(() => []) as Array<{path?: string; signedURL?: string; error?: string | null}>)
    if (s.path && s.signedURL && !s.error) out.set(s.path, URL_ + '/storage/v1' + s.signedURL);
  return out;
}
async function wallRows(): Promise<WallRow[]> { const d = await rpc('cos_wall_read_v1'); return Array.isArray(d) ? d : []; }
async function avUnits(): Promise<AvUnit[]> { const d = await rpc('cos_field_avigilon_units_v1'); return Array.isArray(d) ? d : []; }
async function avPics(): Promise<AvPic[]> { return await avigilonWallAll(db, watchfulWall).catch(() => []) as AvPic[]; }
async function avView(u: AvUnit) {
  return {unit: u.unit_key, customer: u.customer ?? '', placement: u.placement ?? '', kind: 'avigilon', cameras: avigCameras(u, await avPics())};
}
async function unitView(unit: string) {
  const rows = (await wallRows()).filter(r => sameUnit(r.unit_key, unit));
  const paths = rows.flatMap(r => r.taken_at ? [thumbPath(r.camera_device_id, r.taken_at), r.camera_device_id + '.mp4'] : []);
  const urls = await sign(paths);
  return {unit: rows[0]?.unit_key ?? unit, customer: rows.find(r => r.customer)?.customer ?? '', placement: rows[0]?.placement ?? '',
    cameras: rows.map(r => ({id: r.camera_device_id, camera: r.camera, takenAt: r.taken_at, triedAt: r.tried_at, ok: r.ok,
      why: r.ok ? '' : plainError(r.error),
      thumb: r.taken_at ? urls.get(thumbPath(r.camera_device_id, r.taken_at)) ?? null : null,
      video: r.taken_at ? urls.get(r.camera_device_id + '.mp4') ?? null : null}))};
}

if (import.meta.main) Deno.serve(async req => {
  const headers = new Headers({'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
  if (req.headers.get('Origin') === ORIGIN) {
    headers.set('Access-Control-Allow-Origin', ORIGIN); headers.set('Access-Control-Allow-Headers', 'authorization, content-type');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS'); headers.set('Vary', 'Origin');
  }
  const reply = (b: unknown, s = 200) => new Response(JSON.stringify(b), {status: s, headers});
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers});
  if (req.method !== 'POST') return reply({error: 'Use POST.'}, 405);
  if (!URL_ || !SERVICE) return reply({error: 'COS is not set up for this.'}, 503);
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({error: 'Sign in to Tech Check.'}, 401);
  let actor: string | null = null, me: {role?: string} | null = null;
  try { actor = await who(token); me = actor ? await rpc('cos_field_view_actor_v1', {p_actor: actor}) : null; }
  catch { return reply({error: 'Your sign-in could not be checked.'}, 503); }
  if (!actor) return reply({error: 'Sign in to Tech Check.'}, 401);
  if (!me) return reply({error: 'This is for COS Service, IT and Owner accounts.'}, 403);
  const ask = readAsk(await req.json().catch(() => null));
  if (!ask) return reply({error: 'Unknown request.'}, 400);
  try {
    if (ask.action === 'units') {
      const [wall, av, pics] = await Promise.all([wallRows(), avUnits().catch(() => []), avPics()]);
      const list = [...unitList(wall), ...avigUnitList(av, pics)].sort((a, b) => a.unit.localeCompare(b.unit, 'en', {numeric: true}));
      return reply({ok: true, units: list});
    }
    const rows = (await wallRows()).filter(r => sameUnit(r.unit_key, ask.unit));
    const av = rows.length ? null : (await avUnits()).find(u => sameUnit(u.unit_key, ask.unit)) ?? null;
    if (ask.action === 'unit') return reply({ok: true, ...(av ? await avView(av) : await unitView(ask.unit))});
    if (av) {
      // Sniper / CAM V: one request at a time across the unit's router ports (avigilonSnap keeps one in flight).
      const claim = await rpc('cos_field_pictures_claim_v1', {p_actor: actor, p_unit: av.unit_key, p_cameras: 1});
      if (!claim?.ok) return reply({error: claim?.why === 'too_soon' ? 'Someone just asked for this unit\u2019s pictures. Try again in ' + (claim.wait || 120) + ' seconds.'
        : claim?.why === 'too_many' ? 'That is a lot of pictures this hour. Try again later.' : 'Not allowed.'}, 429);
      const t0 = Date.now() - 5000;
      const snap = await avigilonSnap(db, av.camera_device_id, 0).catch(() => ({ok: false, error: 'No picture came back.'} as {ok: boolean; error?: string}));
      const view = await avView(av);
      const results = view.cameras.length ? view.cameras.map(c => {
        const ok = c.src === 'direct' && !!c.takenAt && Date.parse(c.takenAt) >= t0;
        return {id: c.id, camera: c.camera, ok, why: ok ? '' : plainError(snap.error || 'did not answer')};
      }) : [{id: av.unit_key, camera: av.unit_key, ok: false, why: plainError(snap.error || 'did not answer')}];
      await rpc('cos_field_pictures_finish_v1', {p_id: claim.id, p_taken: results.filter(x => x.ok).length}).catch(() => null);
      return reply({ok: true, results, ...view});
    }
    // Get new pictures: one unit, one camera at a time.
    if (!rows.length) return reply({error: 'COS has no camera on this unit it can take a picture of.'}, 404);
    const claim = await rpc('cos_field_pictures_claim_v1', {p_actor: actor, p_unit: rows[0].unit_key, p_cameras: rows.length});
    if (!claim?.ok) return reply({error: claim?.why === 'too_soon' ? 'Someone just asked for this unit\u2019s pictures. Try again in ' + (claim.wait || 120) + ' seconds.'
      : claim?.why === 'too_many' ? 'That is a lot of pictures this hour. Try again later.' : 'Not allowed.'}, 429);
    const secret = String(await rpc('cos_vendor_log_secret_v1') || '');
    const started = Date.now(), results: Array<{id: number; camera: string; ok: boolean; why: string}> = [];
    for (const r of rows) {
      if (Date.now() - started > BUDGET_MS) { results.push({id: r.camera_device_id, camera: r.camera, ok: false, why: 'Out of time. Try again in 2 minutes.'}); continue; }
      try {
        const res = await fetch(WALL, {method: 'POST', headers: {'Content-Type': 'application/json', 'x-camera-cron-secret': secret},
          body: JSON.stringify({action: 'probe', camera_id: r.camera_device_id}), signal: AbortSignal.timeout(45000)});
        const j = await res.json().catch(() => null);
        const ok = res.ok && j?.row?.ok === true;
        results.push({id: r.camera_device_id, camera: r.camera, ok, why: ok ? '' : res.status === 204 || res.status === 409 ? 'Busy with another picture. Try again shortly.' : plainError(j?.row?.error || j?.error)});
      } catch { results.push({id: r.camera_device_id, camera: r.camera, ok: false, why: 'No picture came back.'}); }
    }
    await rpc('cos_field_pictures_finish_v1', {p_id: claim.id, p_taken: results.filter(x => x.ok).length}).catch(() => null);
    return reply({ok: true, results, ...(await unitView(ask.unit))});
  } catch { return reply({error: 'COS could not answer just now. Try again.'}, 503); }
});
