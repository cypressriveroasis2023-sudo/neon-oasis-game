// cos-cam-motion-probe-20261213 (Tech Check, read only): which LAPI pages hold an Alibi camera's motion detection and its
// recording linkage, so the "every camera marks motion" change can be planned (James, 13 Dec 2026). GET only, fixed list.
// Cron secret required. Body {ids: number[] (max 4)}. Answers HTTP status and the first 1500 characters of each page.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { get, login, LOGIN } from './camera.ts';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PATHS = [
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Rule',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Rule/Areas',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Rule/Area',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/RectangleAreas',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/GridAreas',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Grid',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Sensitivity',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Config',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/LinkageActions',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Actions',
  '/LAPI/V1.0/Channel/0/Plan/WeekPlan/Motion',
  '/LAPI/V1.0/Channel/0/Plan/WeekPlan/MotionDetect',
  '/LAPI/V1.0/Channel/0/Plan/WeekPlan/MotionAlarm',
  '/LAPI/V1.0/Channel/0/Plan/WeekPlan/Record',
  '/LAPI/V1.0/Channel/0/Plan/WeekPlan/LightAlarm',
  '/LAPI/V1.0/Channel/0/Plan/WeekPlan/AudioAlarm',
  '/LAPI/V1.0/Channel/0/Plan/WeekPlans',
  '/LAPI/V1.0/Channel/0/Alarm/LightAlarm',
  '/LAPI/V1.0/Channel/0/Alarm/AudioAlarm',
  '/LAPI/V1.0/System/LightAlarm',
  '/LAPI/V1.0/System/AudioAlarm',
  '/LAPI/V1.0/System/LightAlarm/Config',
  '/LAPI/V1.0/System/AudioAlarm/Config',
  '/LAPI/V1.0/Channel/0/Alarm/IntrosionZone',
  '/LAPI/V1.0/Channel/0/Alarm/IntrosionZone/Rule',
  '/LAPI/V1.0/Channel/0/Smart/IntrosionZone',
  '/LAPI/V1.0/Channel/0/Smart/IntrosionZone/Rule',
  '/LAPI/V1.0/Channel/0/Smart/Capabilities',
  '/LAPI/V1.0/Channel/0/Event/Linkage/MotionDetection',
  '/LAPI/V1.0/Channel/0/Alarm/MotionDetection/Linkages',
  '/LAPI/V1.0/Channel/0/Alarm/Linkages/MotionDetection',
  '/LAPI/V1.0/Channel/0/Media/Video/Streams/0/Records/Plan',
];
Deno.serve(async req => {
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: ok } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') ?? '' });
  if (ok !== true) return new Response('{"error":"Forbidden"}', { status: 403 });
  const body = await req.json().catch(() => ({}));
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(Number).filter((n: number) => n > 0).slice(0, 4);
  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
  const out: any[] = [];
  for (const id of ids) {
    const { data: t } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: id });
    const tg = (t ?? [])[0];
    if (!tg) { out.push({ id, error: 'no target' }); continue; }
    // GET-only fetch for the pages; the login PUT is the only other call
    const f = ((input: any, init?: RequestInit) => {
      const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
      if (u.hostname !== tg.host) return Promise.reject(new Error('blocked host'));
      if (!((m === 'PUT' && u.pathname === LOGIN) || (m === 'GET' && PATHS.includes(u.pathname)))) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
      return fetch(input, init);
    }) as typeof fetch;
    let s: any = null, err = '';
    for (const pw of passes) { try { s = await login(f, tg.host, tg.port, c0.username, pw); break; } catch (e) { err = String((e as Error).message); if (!/login refused/.test(err)) break; } }
    if (!s) { out.push({ id, camera: tg.camera, error: err }); continue; }
    const pages: any = {};
    for (const p of PATHS) {
      try {
        const r = await get(s, p);
        pages[p] = { http: r.http, body: JSON.stringify(r.json ?? r.text ?? null).slice(0, 1500) };
      } catch (e) { pages[p] = { error: String((e as Error).message).slice(0, 100) }; }
    }
    out.push({ id, camera: tg.camera, pages });
  }
  return new Response(JSON.stringify({ out }), { headers: { 'content-type': 'application/json' } });
});
