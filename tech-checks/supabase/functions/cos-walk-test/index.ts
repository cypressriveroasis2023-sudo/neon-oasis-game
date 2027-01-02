// cos-walk-test (Tech Check). James Martin, 1 Jan 2027: the camera walk test, watched by COS. A tech stands at each camera and
// taps I'm here; COS takes one new live picture of that camera (the same read-only picture the Video Wall takes), the tech
// says whether he is in it, and Watchful's own alarm for that moment is marked when the site is armed (GET only in Watchful).
// The person's own sign-in on every call (verify_jwt off): Service, IT and Owner; a tech sees only his own tests.
// Touches: public.cos_walk_tests (RLS on, no policy), and pictures in the Operations Manager's Google Drive, "COS Camera Tests".
// It changes no camera, arms or disarms nothing, and sends no text or email. Deployed as a loader pinned to a commit.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { avigilonSnap, avigilonWallAll } from '../cos-camera-wall/avigilon.ts';
import { watchfulWall } from '../cos-camera-wall/watchful.ts';
import { siteAlarms } from '../cos-camera-desk/alarms.ts';
import { plainError } from '../cos-field-view/rules.ts';
import { readPhoto, savePhoto } from './drive.ts';
import { isId, sameUnit, type Ref, type Site, type Test } from './rules.ts';
import { handle, type Out, type Store, type Who } from './walk.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const FN = (name: string) => URL_ + '/functions/v1/' + name + '?forceFunctionRegion=us-east-1';
// deno-lint-ignore no-explicit-any
type Db = any;
const must = <T>(r: { data: T; error: unknown }): T => { if (r.error) throw new Error('db'); return r.data; };
const COLS = 'id, unit_key, customer, tech_id, tech_name, started_at, finished_at, status, cams, site, note, drive_folder, rev';
const ago = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();

async function signedIn(token: string): Promise<Who | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || !isId(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at,full_name&user_id=eq.' + u.id + '&limit=1', { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) throw new Error('profiles');
  const p = (await rows.json())?.[0];
  return p && p.user_id === u.id && !p.archived_at && p.active === true && ['owner', 'it', 'service'].includes(p.role) ? { id: u.id, role: p.role, name: String(p.full_name ?? '').trim().slice(0, 80) || 'COS user' } : null;
}
const storeOf = (db: Db): Store => ({
  get: async id => must(await db.from('cos_walk_tests').select(COLS).eq('id', id).maybeSingle()) as Test | null,
  mine: async tech => must(await db.from('cos_walk_tests').select(COLS).eq('tech_id', tech).gte('started_at', ago(14)).order('started_at', { ascending: false }).limit(20)) as Test[],
  list: async () => must(await db.from('cos_walk_tests').select(COLS).gte('started_at', ago(30)).neq('status', 'open').order('started_at', { ascending: false }).limit(60)) as Test[],
  add: async t => must(await db.from('cos_walk_tests').insert(t).select(COLS).single()) as Test,
  save: async (t, patch) => must(await db.from('cos_walk_tests').update({ ...patch, rev: t.rev + 1 }).eq('id', t.id).eq('rev', t.rev).select(COLS).maybeSingle()) as Test | null,
});
function outOf(db: Db): Out {
  const secret = async () => String(must(await db.rpc('cos_vendor_log_secret_v1')) || '');
  const sign = async (path: string) => { const u = (await db.storage.from('camera-wall').createSignedUrl(path, 3600)).data?.signedUrl; if (!u) throw new Error('link'); return u as string; };
  return {
    unit: async name => {
      const wall = (must(await db.rpc('cos_wall_read_v1')) as { camera_device_id: number; unit_key: string; camera: string; customer: string | null }[]).filter(r => sameUnit(r.unit_key, name));
      if (wall.length) {
        // A recorder is one COS record: the Wall reads its camera 1 and the recorder pictures its others.
        const nvr = (must(await db.rpc('cos_nvr_read_v1')) as { recorder: number; channel: number; unit_key: string }[]).filter(r => sameUnit(r.unit_key, name));
        const cams = wall.flatMap(r => { const more = nvr.filter(x => Number(x.recorder) === r.camera_device_id); const ref: Ref = { kind: 'alibi', id: r.camera_device_id };
          return more.length ? [{ name: 'Camera 1', ref }, ...more.map(x => ({ name: 'Camera ' + x.channel, ref: { kind: 'nvr', recorder: Number(x.recorder), channel: x.channel } as Ref }))] : [{ name: r.camera, ref }]; });
        return { unit: wall[0].unit_key, customer: wall.find(r => r.customer)?.customer ?? '', cams };
      }
      const av = (must(await db.rpc('cos_field_avigilon_units_v1')) as { camera_device_id: number; unit_key: string; customer: string | null }[]).find(u => sameUnit(u.unit_key, name));
      if (!av) return null;
      const pics = (await avigilonWallAll(db, watchfulWall)).filter(p => p.device === av.camera_device_id && p.port > 0).sort((a, b) => a.port - b.port);
      const cams = pics.length ? pics.map(p => ({ name: p.camera, ref: { kind: 'av', device: p.device, port: p.port } as Ref })) : [{ name: 'Camera 1', ref: { kind: 'av', device: av.camera_device_id, port: 0 } as Ref }];
      return { unit: av.unit_key, customer: av.customer ?? '', cams };
    },
    site: async unit => must(await db.rpc('cos_walk_site_v1', { p_unit: unit })) as Site,
    picture: async ref => {
      const busy = { ok: false as const, busy: true, why: 'COS is taking another picture right now. Wait a few seconds and tap again.' };
      if (ref.kind === 'av') {
        const s = await avigilonSnap(db, ref.device, ref.port);
        return s.ok && s.url && s.at ? { ok: true, at: s.at, url: s.url, video: false } : { ok: false, why: plainError(s.error || 'did not answer') };
      }
      const r = await fetch(FN(ref.kind === 'alibi' ? 'cos-camera-wall' : 'cos-nvr-pictures'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-camera-cron-secret': await secret() },
        body: JSON.stringify(ref.kind === 'alibi' ? { action: 'probe', camera_id: ref.id } : { action: 'probe', recorder: ref.recorder, channel: ref.channel }), signal: AbortSignal.timeout(50000) });
      if (r.status === 204 || r.status === 409) return busy;
      const j = await r.json().catch(() => null);
      if (ref.kind === 'nvr') return r.ok && j?.url && j?.takenAt ? { ok: true, at: j.takenAt, url: j.url, video: true } : { ok: false, why: plainError(j?.error || 'did not answer') };
      if (!r.ok || j?.row?.ok !== true) return { ok: false, why: plainError(j?.row?.error || j?.error || 'did not answer') };
      return { ok: true, at: new Date().toISOString(), url: await sign(ref.id + '.mp4'), video: true };
    },
    alarms: async (site, from, to) => { const r = await siteAlarms(site, { begin: Math.floor(from / 1000), end: Math.ceil(to / 1000) }); return { seen: r.alarms.map(a => ({ ref: a.ref, at: a.at, camera: a.camera ?? '' })), complete: r.complete }; },
    savePhoto, readPhoto,
  };
}

Deno.serve(async (req: Request) => {
  const H = { 'Access-Control-Allow-Origin': req.headers.get('origin') ?? '*', 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'authorization, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const reply = (b: unknown, st = 200) => new Response(JSON.stringify(b), { status: st, headers: H });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
  if (req.method !== 'POST') return reply({ ok: false, error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ ok: false, error: 'The camera test is unavailable.' }, 503);
  let b: Record<string, unknown> = {};
  try { const x = await req.json(); if (x && typeof x === 'object' && !Array.isArray(x)) b = x; } catch { /* empty body */ }
  const tok = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!tok || tok.length > 8192) return reply({ ok: false, error: 'Sign in to COS to continue.' }, 401);
  let who: Who | null = null;
  try { who = await signedIn(tok); } catch { return reply({ ok: false, error: 'Your sign-in could not be checked.' }, 503); }
  if (!who) return reply({ ok: false, error: 'This is for COS Owner, IT and Service accounts.' }, 403);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  try { const r = await handle(storeOf(db), outOf(db), who, b); return reply(r.body, r.status); }
  catch { return reply({ ok: false, error: 'COS could not answer just now. Try again.' }, 503); }
});
