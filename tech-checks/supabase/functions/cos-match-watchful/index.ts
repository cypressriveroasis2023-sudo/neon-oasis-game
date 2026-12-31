// cos-match-watchful: the "Match Watchful" button on the COS unit card (Tech Check).
// James, 14 Dec 2026: "Make a thing where all I have to do is press a button on cos in the camera to fix the schedule to
// match with watchful including the lights and sounds".
//
// One press, for one unit:
//   1. reads the unit's Watchful site schedule live (automation login, GET only in Watchful);
//   2. for each Alibi camera of the unit (never recorders): logs in with the stored COS login, checks the serial, and reads
//      the intrusion schedule and the white light and voice warning schedules that intrusion sets off;
//   3. all three follow the site's regular armed hours. Match enables supported warning switches
//      only after verifying intrusion. Detection and disarm settings are never switched by this function.
//   4. saves what the camera had first (app_private.match_watchful_runs), writes, reads back, and says per camera
//      "Matches Watchful" or "Did not match" (a person has to look; it is never marked done by itself);
//   5. Undo puts back what the camera had, only where the camera still has what this wrote.
// A press recovers by itself where it safely can (James, 17 Dec 2026: "make sure that the programming is perfect to where
// it will update and not fail, but if it does there has to be a way to just start over"):
//   - a camera answer lost on the cellular link is asked for again, on a fresh sign-in when the camera dropped it;
//   - a save the camera did not take is sent once more; a camera that went quiet gets one more whole try in the same press;
//   - Watchful is read a second time when the first read is lost (never after a refused sign-in);
//   - the press stops starting work before the gateway gives up on it, so a save is never cut in half;
//   - one press per unit at a time. A camera whose try did not finish is marked `again`, and the answer carries
//     `start_over`, so the card can offer Start over: the same press again from the top.
// Every camera write is also logged in the camera settings log (cos_cam_setting_log_v1), so the card's Camera settings
// shows it with who did it.
//
// Callers: COS Owner and IT on their own sign-in (the card), or the camera cron secret (lab tests).
// Writes work on every unit unless MATCH_WATCHFUL_LIVE is "off" (then only the lab unit(s) below). Reads work everywhere.
// Actions: preview {unit} | apply {unit} | undo {run_id} | last {unit} | holiday {unit} (read only: the unit card's Holiday schedule)
// Recorder units (31 Dec 2026, James: "works with all the cameras on an nvr ... or one at a time on the recorder"): a unit
// whose only cameras sit behind an ALI-NR / ALI-HR recorder is matched channel by channel in recorder.ts; preview and apply
// take an optional {channel} to do one camera of the recorder.
// Holidays (James, 24 Dec 2026): a camera on its holiday 24-hour plan, or any camera of a unit whose holiday window is
// running, is left alone by preview, apply and undo (holiday.ts holdFor). The Watchful link is read from every holiday
// list that is not cancelled (holiday.ts pickLink); one list per unit was required before, and the copied lists stopped it.
//          lab only: {watchful_project_id} overrides the site (a lab unit is not linked to a Watchful site).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crypto } from 'jsr:@std/crypto@1';
import { CAM_PORTS, get, login, LOGIN } from './camera.ts';
import { readSite, signIn } from './watchful.ts';
import * as M from './match.ts';
import * as HOL from './holiday.ts';
import * as REC from './recorder.ts';
import {reconcileSite,BAD_OUTCOMES} from "../holiday-cal/coverage.ts";

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
// Live on every unit since 14 Dec 2026 (James: "Yes", then "Match"). Set MATCH_WATCHFUL_LIVE=off to go back to lab only.
const LIVE = (Deno.env.get('MATCH_WATCHFUL_LIVE') ?? 'on') !== 'off';
const LAB = new Set(['HELIOS 012']);
const setting = (key: string, fallback: number) => { const raw = Deno.env.get(key); const v = Number(raw); return raw !== undefined && raw !== '' && Number.isFinite(v) && v >= 0 ? v : fallback; };
// The gateway stops waiting for an answer at 150 s. No camera and no save is started once this much of a press is used.
const BUDGET_MS = setting('MATCH_WATCHFUL_BUDGET_MS', 95000);
const RETRY_MS = setting('MATCH_WATCHFUL_RETRY_MS', 1500);
// A press still marked running is treated as finished (it died) after this long.
const BUSY_MS = 180000;
const pause = (ms: number) => ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : Promise.resolve();
const OUT_OF_TIME = 'COS ran out of time on this press before finishing this camera. Nothing was left half saved. Press Start over to finish it.';
// A second try reports the earlier try's verdict for a setting it wrote, unless the second try learned more.
const laterPage = (first: any, second: any) => {
  if (!first || !second) return second ?? first;
  if (!['matched', 'undone', 'not_confirmed', 'undo_not_confirmed'].includes(first.result)) return second;
  if (['not_read', 'held', 'left'].includes(second.result)) return first;
  if (first.result === 'matched' && second.result === 'matches') return { ...second, result: 'matched' };
  if (['undone', 'undo_not_confirmed'].includes(first.result) && second.result === 'nothing_to_undo' && second.restore_verified === true) return { ...second, result: 'undone' };
  return second;
};
// IANA zone1970.tab US Central locations. Their current eras all use -06:00 with US DST
// (https://data.iana.org/time-zones/tzdb/northamerica). Keep the reported zone and
// local weekly hours intact. A matching offset today alone cannot establish summer time.
const WATCHFUL_CENTRAL_ZONES = new Set([
  'America/Chicago', 'America/Indiana/Knox', 'America/Indiana/Tell_City', 'America/Menominee',
  'America/North_Dakota/Beulah', 'America/North_Dakota/Center', 'America/North_Dakota/New_Salem',
]);
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const L = '/LAPI/V1.0/';
const INFO = L + 'System/DeviceInfo';
const PAGE = {
  intrusion: { path: L + 'Channels/0/Smart/IntrusionDetection/WeekPlan', key: 'intrusionPlan', label: 'Intrusion schedule' },
  outputs: { path: L + 'Channels/0/Smart/IntrusionDetection/LinkageActions', key: 'intrusionLink', label: 'Lights and sound schedule' },
} as const;
const DISARM = L + 'Channels/0/System/ShieldLinkage';        // read only
const LEGACY = L + 'Channel/0/Plan/WeekPlan/IntrosionZone'; // read only: what the nightly schedule check reads
const RULE = L + 'Channels/0/Smart/IntrusionDetection/Rule'; // read only: matching times does not enable detection
const CAPS = L + 'System/Capabilities';
const READS = new Set([INFO, PAGE.intrusion.path, PAGE.outputs.path, DISARM, LEGACY, RULE, CAPS]);
const WRITES = new Set([PAGE.intrusion.path, PAGE.outputs.path]);
type PageName = keyof typeof PAGE;

function headers(request: Request): Headers {
  const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const origin = request.headers.get('Origin');
  if (origin && ORIGINS.has(origin)) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Access-Control-Allow-Headers', 'authorization, content-type');
    h.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    h.set('Vary', 'Origin');
  }
  return h;
}
type Who = { id: string | null; email: string; lab: boolean };
async function ownerOrIt(token: string): Promise<Who | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  const ok = !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === 'owner' || p.role === 'it');
  return ok ? { id: u.id, email: typeof u.email === 'string' ? u.email.slice(0, 200) : '', lab: false } : null;
}
/** Only the login, the pages above (GET) and the two schedule pages (PUT), only to this camera's address. */
function fence(host: string): typeof fetch {
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    if (u.protocol !== 'http:' || u.hostname !== host || !CAM_PORTS.includes(Number(u.port || 80))) return Promise.reject(new Error('blocked host'));
    const ok = (m === 'PUT' && (u.pathname === LOGIN || WRITES.has(u.pathname))) || (m === 'GET' && READS.has(u.pathname));
    if (!ok) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
    return fetch(input, init);
  }) as typeof fetch;
}
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
const md5 = async (s: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(s)));
/** PUT the way cos-camera-settings does (proven on these pages on Helios 012, 14 Dec 2026). */
async function put(s: any, path: string, body: unknown) {
  const uri = s.key ? `${path}?randomKey=${encodeURIComponent(s.key)}` : path;
  s.nc++; const g = (k: string) => (s.ch.match(new RegExp(`${k}="?([^",]+)"?`, 'i')) || [])[1] || '';
  const realm = g('realm'), nonce = g('nonce'), qop = g('qop').split(',')[0], opaque = g('opaque');
  const nc = s.nc.toString(16).padStart(8, '0'), cn = hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1 = await md5(`${s.u}:${realm}:${s.p}`), ha2 = await md5(`PUT:${uri}`);
  const r = qop ? await md5(`${ha1}:${nonce}:${nc}:${cn}:${qop}:${ha2}`) : await md5(`${ha1}:${nonce}:${ha2}`);
  let h = `Digest username="${s.u}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${r}"`;
  if (qop) h += `, qop=${qop}, nc=${nc}, cnonce="${cn}"`; if (opaque) h += `, opaque="${opaque}"`;
  const res = await s.f(s.base + uri, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: h }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const t = await res.text().catch(() => ''); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
  const resp = j?.Response ?? j;
  return { http: res.status, code: resp?.ResponseCode, status: resp?.StatusCode, text: String(resp?.ResponseString ?? t.slice(0, 120)).slice(0, 120) };
}
const plainError = (e: unknown) => {
  const m = String((e as Error)?.message || e);
  if (/login refused|digest/i.test(m)) return 'The camera refused the stored COS login.';
  if (/refused|timed? ?out|abort|unreachable|connect|blocked host/i.test(m)) return 'The camera did not answer. It may be offline or its router may be down.';
  return m.slice(0, 200);
};
const same = M.same;

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'Match Watchful is unavailable.' }, 503);
  const started = Date.now();
  const timeLeft = (needMs: number) => Date.now() - started + needMs < BUDGET_MS;
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  let who: Who | null = null;
  const cron = request.headers.get('x-camera-cron-secret') ?? '';
  if (cron) {
    const { data: ok } = await db.rpc('verify_camera_health_cron_secret', { candidate: cron });
    if (ok === true) who = { id: null, email: 'lab test (Match Watchful)', lab: true };
  } else {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
    try { who = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  }
  if (!who) return reply({ error: 'Match Watchful is for COS Owner and IT accounts.' }, 403);

  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const action = String(body.action ?? '');
  if (!['preview', 'apply', 'undo', 'last', 'holiday', 'link_options', 'link_set'].includes(action)) return reply({ error: 'Unknown action.' }, 400);
  // Cached cards explicitly promise to leave warnings off. Require the updated button before any change.
  if (action === 'apply' && body.enable_supported_warnings !== true)
    return reply({ error: 'Reload COS before matching. The updated button turns on supported light and sound warnings during armed hours. Nothing was changed.' }, 409);

  // ---------- which unit
  let unit = String(body.unit ?? '').trim().toUpperCase();
  let undoRun: any = null;
  if (action === 'undo') {
    const { data } = await db.rpc('cos_match_watchful_get_v1', { p_id: Math.floor(Number(body.run_id)) || 0 });
    undoRun = data;
    if (!undoRun?.id) return reply({ error: 'That change could not be found.' }, 404);
    if (undoRun.undone_at) return reply({ error: 'That change was already undone.' }, 409);
    unit = String(undoRun.unit_key);
  }
  if (!unit || unit.length > 60) return reply({ error: 'Pick a valid unit.' }, 400);
  // ---------- the unit's Watchful site when no holiday list names it (31 Dec 2026, James: "A yes").
  // link_options reads the current link and every Watchful site (likely ones first); link_set saves the one a person picked,
  // or clears it with watchful_project_id null. Nothing at Watchful or the cameras is touched.
  if (action === 'link_options' || action === 'link_set') {
    if (who.lab) return reply({ error: 'Only an Owner or IT sign-in can link a unit to a Watchful site.' }, 403);
    if (action === 'link_set') {
      const raw = body.watchful_project_id;
      const pid = raw === null ? null : String(raw ?? '').trim();
      if (pid !== null && !/^[0-9a-f-]{20,40}$/i.test(pid)) return reply({ error: 'Pick a Watchful site.' }, 400);
      const { error } = await db.rpc('cos_unit_watchful_link_set_v1', { p_unit: unit, p_project: pid, p_by: (who.email || 'COS user').slice(0, 200) });
      if (error) return reply({ error: 'The link could not be saved (' + String(error.message || '').slice(0, 120) + ').' }, 400);
    }
    const { data, error } = await db.rpc('cos_unit_watchful_options_v1', { p_unit: unit });
    if (error || !data) return reply({ error: 'The Watchful sites could not be read just now.' }, 503);
    return reply({ ok: true, unit, link: data.link ?? null, mhelp_site: data.mhelpSite ?? null, sites: Array.isArray(data.sites) ? data.sites : [] });
  }
  // ---------- the unit's holiday schedule, from what the holiday writers saved (read only)
  const holidayOf = async () => {
    const q = async (p: any) => { const { data, error } = await p; if (error) throw new Error(error.message); return (data ?? []) as any[]; };
    const links = await q(db.from('holiday_site_units').select('holiday_label, site_label, send_status').eq('unit_key', unit).limit(200));
    const labels = [...new Set(links.map((l: any) => l.holiday_label).filter(Boolean))];
    if (!labels.length) return null;
    const [holidays, choices, plans, devices, events] = await Promise.all([
      q(db.from('holiday_calendar').select('label, name, status, legacy, practice, start_local, end_local, created_at, approved_at').in('label', labels)),
      q(db.from('holiday_schedule_choices').select('holiday_label, site_label, choice, responded_at, response_source').eq('unit_key', unit).in('holiday_label', labels)),
      q(db.from('holiday_schedule_baselines').select('holiday_label, camera_device_id, channel, rule_path, applied_at, applied_verified, restored_at, restored_verified, last_error').eq('unit_key', unit).in('holiday_label', labels)),
      q(db.from('camera_devices').select('id, device_name, device_model, activation_state, monitoring_enabled').eq('unit_key', unit)),
      q(db.from('holiday_schedule_events').select('camera_device_id, action, outcome, detail, observed_at').eq('unit_key', unit)
        .gte('observed_at', new Date(Date.now() - 3 * 86400_000).toISOString()).order('id', { ascending: false }).limit(80)),
    ]);
    const sites = [...new Set([...links.map((l: any) => l.site_label), ...choices.map((c: any) => c.site_label)].filter(Boolean))];
    const bySite = (t: string, cols: string) => sites.length ? q(db.from(t).select(cols).in('holiday_label', labels).in('site_label', sites)) : Promise.resolve([]);
    const [windows, bindings, normal, watchfulEvents] = await Promise.all([
      bySite('holiday_site_windows', 'holiday_label, site_label, christmas_start_local, christmas_end_local, newyear_start_local, newyear_end_local, created_at'),
      bySite('holiday_watchful_sites', 'holiday_label, site_label, watchful_project_id, watchful_name, confirmed'),
      bySite('holiday_watchful_schedules', 'holiday_label, site_label, armed_by_day, captured_at'),
      sites.length ? q(db.from('holiday_watchful_events').select('holiday_label, site_label, event_name, start_local, end_local, action, observed_at')
        .in('holiday_label', labels).in('site_label', sites).eq('live', true).order('id', { ascending: false }).limit(60)) : Promise.resolve([]),
    ]);
    const answer=HOL.unitHoliday({ now: Date.now(), unit, links, holidays, choices, windows, bindings, plans, events, devices, normal, watchfulEvents });
    // Display-only evidence. Do not change what the existing holiday write guard uses.
    if(action!=="holiday" || !answer || !answer.site) return answer;
    try {
      const label=answer.label, site=answer.site;
      // Defer query construction as well as execution so a synchronous builder failure
      // cannot leave another evidence query's rejected promise unobserved.
      const evidence = (build: () => any) => Promise.resolve().then(() => q(build()));
      const [p,d,r,w,ev]=await Promise.all([
        evidence(() => db.from("holiday_schedule_baselines").select("id,unit_key,camera_device_id,channel,rule_path,applied_at,applied_verified,restored_at,restored_verified,last_error").eq("holiday_label",label).eq("unit_key",unit)),
        evidence(() => db.from("camera_devices").select("id,unit_key,device_name,device_type,device_model,source,activation_state,monitoring_enabled,do_not_use").eq("unit_key",unit)),
        evidence(() => db.rpc("cos_nvr_read_v1").select("recorder,channel,unit_key,placement").eq("unit_key",unit)),
        evidence(() => db.from("holiday_watchful_events").select("id,run_id,site_label,action,observed_at,choice,watchful_project_id,start_local,end_local").eq("holiday_label",label).eq("site_label",site).eq("live",true).order("id",{ascending:false}).limit(100)),
        evidence(() => db.from("holiday_schedule_events").select("id,unit_key,camera_device_id,action,outcome,detail,observed_at,holiday_schedule_runs!inner(holiday_label,mode)").eq("holiday_schedule_runs.holiday_label",label).eq("holiday_schedule_runs.mode","live").eq("unit_key",unit).in("outcome",BAD_OUTCOMES).gte("observed_at",new Date(Date.now()-21*86400000).toISOString()).order("id",{ascending:false}).limit(1000)),
      ]);
      const complete=[p,d,r,ev].every(a=>a.length<1000)&&(w.length<100 || w[0]?.run_id!==w[w.length-1]?.run_id);
      const same=links.filter(l=>l.holiday_label===label && l.send_status!=="removed");
      const duplicateUnits=new Set<string>(new Set(same.map(l=>l.site_label)).size>1?[unit]:[]);
      const h=holidays.find(h=>h.label===label);
      const sw=windows.find(w=>w.holiday_label===label&&w.site_label===site);
      const coverage=h?reconcileSite(h,{site,units:[unit],answer:{choice:answer.choice,at:answer.answered_at}},sw??null,{plans:p,devices:d,roster:r,watchful:w,bindings:bindings.filter(b=>b.holiday_label===label),events:ev,complete,duplicateUnits,now:Date.now()}):null;
      return {...answer,coverage};
    } catch {return {...answer,coverage:null};}
  };
  if (action === 'holiday') {
    try { return reply({ ok: true, unit, holiday: await holidayOf(), checked_at: new Date().toISOString() }); }
    catch { return reply({ error: 'The holiday schedule could not be read just now.' }, 503); }
  }
  const newest = action === 'preview' ? null : ((await db.rpc('cos_match_watchful_last_v1', { p_unit: unit })).data ?? null);
  const newestAge = newest?.at ? Date.now() - Date.parse(newest.at) : NaN;
  const running = newest?.status === 'running' && !newest.undone_at && newestAge >= 0 && newestAge < BUSY_MS;
  if (action === 'last') {
    // Start over is offered when the newest press died before it finished, or left a camera it could not finish.
    const died = newest?.status === 'running' && !newest.undone_at && !running;
    const unfinished = !!newest && !newest.undone_at && Array.isArray(newest.summary) && newest.summary.some((c: any) => c?.again === true);
    return reply({ ok: true, unit, live: LIVE || LAB.has(unit), last: newest, running, start_over: died || unfinished });
  }
  const mayWrite = LIVE || LAB.has(unit);
  if ((action === 'apply' || action === 'undo') && !mayWrite) return reply({ error: 'Match Watchful is being tested on the lab unit first. It is not switched on for ' + unit + ' yet.', live: false }, 409);
  // One press per unit at a time: two presses writing the same cameras could each undo the other's check.
  if (running) return reply({ error: 'A match is already running on ' + unit + (newest.by ? ', started by ' + String(newest.by).slice(0, 80) : '') + '. Nothing was changed by this press. Give it a minute to finish, then press Start over.', busy: true, retry: true }, 409);

  // A camera on its holiday plan is never touched; while the unit's window runs, none of its cameras is.
  let hol: ReturnType<typeof HOL.unitHoliday> = null;
  if (action !== 'last') {
    try { hol = await holidayOf(); }
    catch { if (action !== 'preview') return reply({ error: 'COS could not check this unit\'s holiday schedule, so nothing was changed. Press Start over to try again.', retry: true }, 503); }
  }
  // A camera left for the holiday is answered without signing in to it. Nothing is saved for it and nothing is written.
  const heldCam = (cam: any, note: string) => ({ id: Number(cam.id), camera: cam.device_name ?? 'Camera ' + cam.id, result: 'holiday', holiday: true, note,
    warnings: [], tries: 1, again: false, compare_refreshed: false, checked_at: new Date().toISOString(),
    pages: { intrusion: { label: PAGE.intrusion.label, result: 'held', note }, outputs: { label: PAGE.outputs.label, result: 'held', note } } });
  const holidayReply = (list: any[]) => reply({ ok: true, action, unit, live: mayWrite, run_id: null, checked_at: new Date().toISOString(),
    watchful_checked_at: null, compare_refreshed: false, start_over: false, holiday: hol, nothing_changed: true,
    compare_note: 'On its holiday schedule: COS left the cameras alone, so the saved comparison was not refreshed.', site: null, cameras: list });
  if (hol?.paused) {
    // The whole unit waits while its window runs (the holiday job may be switching a camera this minute).
    const { data: d0 } = await db.from('camera_devices').select('id, device_name, device_model, activation_state').eq('unit_key', unit).order('device_name');
    const ids = action === 'undo' && Array.isArray(undoRun?.cameras) ? new Set(undoRun.cameras.map((c: any) => Number(c.id))) : null;
    const list = (d0 ?? []).filter((c: any) => ids ? ids.has(Number(c.id)) : /^ALI-/i.test(String(c.device_model ?? '')) && !/^ALI-(NR|HR)/i.test(String(c.device_model ?? '')) && c.activation_state !== 'deactivated');
    if (list.length) return holidayReply(list.map((c: any) => heldCam(c, HOL.holdFor(hol, c.id)!)));
  }

  // ---------- the Watchful site and its schedule (live)
  // These rows link a unit to a project only. Never take times from a holiday, a cached plan or another campaign.
  // Every holiday list carries the unit (the Holiday calendar copies the last list for each new holiday), so the link is
  // read from all of them; cancelled holidays and Removed rows do not count, and the newest list decides (holiday.ts).
  let linkNote: string | null = null;
  const holidayProject = async (): Promise<HOL.LinkPick> => {
    const { data: links, error } = await db.from('holiday_site_units').select('holiday_label, site_label, send_status').eq('unit_key', unit).limit(200);
    if (error) return { id: null, error: 'read_failed' };
    if (!links?.length) return { id: null };
    const labels = [...new Set((links as any[]).map(l => l.holiday_label).filter(Boolean))];
    const siteNames = [...new Set((links as any[]).map(l => l.site_label).filter(Boolean))];
    const [{ data: cal, error: calError }, { data: sites, error: siteError }] = await Promise.all([
      db.from('holiday_calendar').select('label, status, created_at').in('label', labels),
      db.from('holiday_watchful_sites').select('holiday_label, site_label, watchful_project_id, watchful_name, confirmed').in('holiday_label', labels).in('site_label', siteNames),
    ]);
    if (calError || siteError) return { id: null, error: 'read_failed' };
    return HOL.pickLink(links as any[], (cal ?? []) as any[], (sites ?? []) as any[]);
  };
  // No holiday list names the unit: the link a person picked, else the one Watchful site whose name is the unit's mHelp site
  // (31 Dec 2026). A holiday list that could not be read, or one that names two sites, is never stepped around.
  const linkedProject = async (): Promise<HOL.LinkPick & { source?: string; by?: string | null }> => {
    const pick = await holidayProject();
    if (pick.id || pick.error) return pick;
    const { data: fb, error } = await db.rpc('cos_unit_watchful_link_v1', { p_unit: unit });
    if (error) return { id: null, error: 'read_failed' };
    return fb?.id ? { id: String(fb.id), name: fb.name ?? null, source: fb.source === 'hand' ? 'hand' : 'mhelp', by: fb.by ?? null } : { id: null };
  };
  let armed: M.Armed | null = null, site: any = null, watchfulCheckedAt: string | null = null;
  if (action === 'undo') { armed = undoRun.armed; site = { id: undoRun.watchful_project_id, name: undoRun.watchful_name }; }
  else {
    let pid: string | null = null;
    if (body.watchful_project_id) {
      if (!who.lab || !LAB.has(unit)) return reply({ error: 'A site can only be picked by hand on the lab unit.' }, 400);
      pid = String(body.watchful_project_id);
    } else {
      const pick = await linkedProject();
      if (pick.error === 'two_sites') return reply({ error: 'The newest holiday site list puts this unit on two Watchful sites (' + (pick.sites ?? []).join(', ') + '). Fix the site list on the Holiday calendar before matching. Nothing was changed.', unlinked: true }, 409);
      if (pick.error === 'read_failed') return reply({ error: 'COS could not read which Watchful site this unit is on just now. Nothing was changed. Try again.', retry: true }, 503);
      pid = pick.id;
      if (pick.others?.length) linkNote = 'Older holiday site lists name ' + pick.others.join(', ') + '; COS used ' + (pick.name || 'the newest list') + '.';
      if (pick.source === 'hand') linkNote = 'Watchful site picked by hand' + (pick.by ? ' by ' + String(pick.by).slice(0, 80) : '') + ': ' + (pick.name || '') + '.';
      if (pick.source === 'mhelp') linkNote = 'Watchful site matched by the unit\'s mHelp site name: ' + (pick.name || '') + '.';
    }
    if (!pid) return reply({ error: 'COS does not know which Watchful site this unit is on. Pick it below, once, and COS will remember it.', unlinked: true }, 409);
    const email = Deno.env.get('WATCHFUL_BOT_EMAIL'), pw = Deno.env.get('WATCHFUL_BOT_PASSWORD');
    if (!email || !pw) return reply({ error: 'COS has no Watchful login for reading schedules.' }, 503);
    // A lost answer is asked for once more. A refused sign-in or an answer for the wrong site is never tried again.
    const readWatchful = async () => await readSite(await signIn(email, pw), pid!);
    const final = (e: unknown) => /password not accepted|second factor|bad site id|unexpected redirect|state mismatch|could not verify|blocked host|only reads/i.test(String((e as Error)?.message || e));
    try {
      try { site = await readWatchful(); }
      catch (e) { if (final(e)) throw e; await pause(RETRY_MS * 2); site = await readWatchful(); }
      watchfulCheckedAt = new Date().toISOString(); armed = site.armed;
    }
    catch (e) { return reply({ error: 'Watchful could not be read just now, so nothing was changed. Press Start over to try again. (' + String((e as Error)?.message || e).slice(0, 80) + ')', retry: !final(e) }, 502); }
    if (site.archived) return reply({ error: 'The Watchful site for this unit is archived, so nothing was changed.' }, 409);
    if (site.id !== pid || ![0, 1, 2, 3, 4, 5, 6].every(d => M.watchfulDay(armed!, d) !== null))
      return reply({ error: 'The linked Watchful site and its full regular week could not be verified. Nothing was changed.' }, 409);
    const reportedZone = typeof site.tz === 'string' ? site.tz : '';
    if (!WATCHFUL_CENTRAL_ZONES.has(reportedZone)) return reply({ error: 'The Watchful site’s Central time zone could not be verified (' + (reportedZone || 'not reported') + '), so COS will not copy the times across.', site: site.name }, 409);
  }

  // ---------- the unit's cameras
  const { data: devs } = await db.from('camera_devices').select('id, unit_key, device_name, device_model, device_serial, activation_state').eq('unit_key', unit).order('device_name');
  const eligible = (devs ?? []).filter((c: any) => /^ALI-/i.test(String(c.device_model ?? '')) && !/^ALI-(NR|HR)/i.test(String(c.device_model ?? '')) && c.activation_state !== 'deactivated');
  const attempted = (p: any) => p?.written === true || p?.attempted === true;
  let undoTargets: { id: number; camera: string; pages: string[] }[] = [];
  if (action === 'undo') {
    const savedCams = undoRun.cameras;
    if (!Array.isArray(savedCams) || savedCams.some((c: any) => !c?.pages || typeof c.pages !== 'object' || Array.isArray(c.pages)))
      return reply({ error: 'The saved restore record is incomplete. No camera was changed and the original record remains available for review.' }, 409);
    undoTargets = savedCams.map((c: any) => ({ id: Number(c.id), camera: String(c.camera ?? 'Camera ' + c.id),
      pages: Object.entries(c.pages).filter(([, p]) => attempted(p)).map(([name]) => name) })).filter(c => c.pages.length > 0);
    if (!undoTargets.length) return reply({ error: 'That run has no recorded camera write to restore.' }, 409);
    if (new Set(undoTargets.map(c => c.id)).size !== undoTargets.length || undoTargets.some(c => !Number.isInteger(c.id) || c.id <= 0 || c.pages.some(name => !Object.prototype.hasOwnProperty.call(PAGE, name))))
      return reply({ error: 'The saved restore targets could not be verified. No camera was changed and the original record remains available for review.' }, 409);
  }
  // Restore obligations come from the saved run. A moved, removed or deactivated camera must remain visible as blocked,
  // rather than disappearing from the loop and allowing the whole run to be incorrectly marked undone.
  const cams = action !== 'undo' ? eligible : undoTargets.map(saved => {
    const current = eligible.find((c: any) => Number(c.id) === saved.id);
    if (current) return current;
    const known = (devs ?? []).find((c: any) => Number(c.id) === saved.id);
    const reason = known?.activation_state === 'deactivated' ? 'This camera is now deactivated.'
      : known ? 'This camera is no longer an eligible Alibi camera.' : 'This camera is no longer listed on the original unit; it may have moved or been removed.';
    return { id: saved.id, device_name: saved.camera, restore_pages: saved.pages,
      restore_blocked: reason + ' Its saved original has not been verified restored. Confirm its identity and placement before retrying Undo.' };
  });
  // ---------- recorder units: every camera behind the recorder, one channel at a time (recorder.ts)
  const recorders = (devs ?? []).filter((c: any) => REC.isRecorder(c.device_model) && c.activation_state !== 'deactivated');
  const recUndo = action === 'undo' && undoTargets.length > 0 && undoTargets.every(c => REC.splitId(c.id) !== null);
  if ((action !== 'undo' && !eligible.length && recorders.length) || recUndo) {
    let channel: number | null = null;
    if (body.channel !== undefined && body.channel !== null && action !== 'undo') {
      channel = Number(body.channel);
      if (!Number.isInteger(channel) || channel < 1 || channel > 32) return reply({ error: 'Pick a valid recorder camera.' }, 400);
    }
    const out: any = await REC.runRecorder({ db, action: action as any, unit, armed: armed!, site: site ? { id: site.id, name: site.name } : null, who: { id: who.id, email: who.email },
      recorders: action === 'undo' ? (devs ?? []).filter((c: any) => REC.isRecorder(c.device_model)) : recorders, channel, undoRun, hol, timeLeft,
      siteStill: async () => !!body.watchful_project_id || (await linkedProject()).id === site?.id, now: () => Date.now(), mayWrite, linkNote, watchfulCheckedAt },
      { login, get, put, fetch, ports: CAM_PORTS, pause });
    if (out.error) return reply({ error: out.error, ...(out.retry ? { retry: true } : {}) }, out.status ?? 409);
    const results = out.reply.results as any[];
    if (action === 'undo' && undoTargets.every(t => results.find(r => Number(r.id) === t.id)?.restore_complete === true))
      await db.rpc('cos_match_watchful_undone_v1', { p_id: undoRun.id, p_by: who.email, p_summary: results.map(r => ({ id: r.id, camera: r.camera, result: r.result, pages: Object.fromEntries(Object.entries(r.pages ?? {}).map(([k, v]: any) => [k, v.result])) })) });
    return reply({ ok: true, action, unit, live: mayWrite, recorder: true, run_id: out.reply.run?.id ?? undoRun?.id ?? null, checked_at: new Date().toISOString(),
      watchful_checked_at: watchfulCheckedAt, compare_refreshed: false, start_over: action !== 'preview' && results.some(r => r.again === true),
      compare_note: 'Cameras behind a recorder are not in the saved Schedule vs Watchful comparison yet. This live read is the check.',
      site: site ? { name: site.name, week: M.weekLines(armed!) } : null, cameras: results, holiday: hol, link_note: linkNote });
  }
  if (!cams.length) return reply({ error: 'COS has no Alibi cameras on ' + unit + '.' }, 409);
  if (cams.length > 6) return reply({ error: 'This unit has more than six cameras. Review them in smaller groups before applying schedules; nothing was changed.' }, 409);
  let c0: any = null, passwords: string[] = [];
  if (cams.some((c: any) => !c.restore_blocked)) {
    const { data: cred } = await db.rpc('get_camera_playback_secrets');
    c0 = Array.isArray(cred) ? cred[0] : cred;
    if (!c0?.username) return reply({ error: 'COS has no stored camera login.' }, 503);
    passwords = [c0.password, ...((c0.alt_passwords ?? []) as string[])].filter((x, i, a) => !!x && a.indexOf(x) === i);
  }

  // the run is saved before any camera is written, and again after each camera
  let run: any = { id: null, unit_key: unit, watchful_project_id: site?.id ?? null, watchful_name: site?.name ?? null, armed, by_user: who.id, by_email: who.email, cameras: [] as any[] };
  const save = async () => { const { data, error } = await db.rpc('cos_match_watchful_save_v1', { p: run }); if (error) throw new Error('could not save the run: ' + error.message); run.id = data; };
  if (cams.every((c: any) => HOL.holdFor(hol, c.id))) return holidayReply(cams.map((c: any) => heldCam(c, HOL.holdFor(hol, c.id)!)));
  if (action === 'apply') { try { await save(); } catch (e) { return reply({ error: 'COS could not save what the cameras have now, so nothing was changed. Press Start over to try again.', retry: true }, 503); } }

  // The comparison card must use fresh observed data, not a second cache from before this check.
  // Undo uses a historical Watchful snapshot solely to describe what was restored. Never publish it as a fresh read.
  let watchfulSaved = false;
  if (action !== 'undo') {
    try { const r = await db.rpc('cos_sched_watchful_save_v1', { p_rows: [{ id: site.id, name: site.name, tz: site.tz, armed }] }); watchfulSaved = !r.error && Number(r.data) === 1; } catch { /* surfaced in compare_note */ }
  }
  const results: any[] = [];
  const verdict = (out: any) => {
    const rs = Object.values(out.pages).map((p: any) => p.result);
    out.result = rs.every((r: string) => ['matches', 'matched', 'not_supported', 'undone', 'nothing_to_undo'].includes(r)) ? (action === 'preview' ? 'matches' : action === 'undo' ? 'undone' : 'matched')
      : rs.some((r: string) => r === 'not_confirmed' || r === 'undo_not_confirmed') ? 'needs_a_person'
      : rs.includes('would_change') && !rs.some((r: string) => ['held', 'not_read'].includes(r)) ? 'would_change' : 'partly';
    if (out.warnings.length && ['matches', 'matched'].includes(out.result)) out.result = 'partly';
    if (out.warnings.length) out.note = out.warnings.join(' ');
  };
  for (const cam of cams as any[]) {
   let out: any = null;
   const holdNote = HOL.holdFor(hol, cam.id);
   if (holdNote) { results.push(heldCam(cam, holdNote)); continue; }
   for (let pass = 1; pass <= 2; pass++) {
    const earlier: any = out;
    out = { id: cam.id, camera: cam.device_name, result: 'read', pages: {}, warnings: [], compare_refreshed: false, tries: pass, again: false };
    const warn = (note: string) => { if (!out.warnings.includes(note)) out.warnings.push(note); };
    if (cam.restore_blocked) {
      out.result = 'partly'; out.note = cam.restore_blocked; warn(cam.restore_blocked);
      out.pages = Object.fromEntries(cam.restore_pages.map((name: PageName) => [name, { label: PAGE[name].label, result: 'left', note: cam.restore_blocked, restore_verified: false }]));
      break;
    }
    if (!timeLeft(25000)) {
      if (earlier) { out = earlier; break; }
      out.result = 'partly'; out.note = OUT_OF_TIME; out.again = true; warn(OUT_OF_TIME);
      break;
    }
    // lost: answers that never arrived, after every retry. unsettled: the try stopped for a reason another try can clear.
    // offer: a person may start over, but COS does not try again by itself (someone else may be changing this camera).
    let lost = 0, unsettled = false, offer = false;
    try {
      const { data: t } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: cam.id });
      const tg = (t ?? [])[0];
      if (!tg?.host || !CAM_PORTS.includes(Number(tg.port))) throw new Error('COS has no address for this camera right now (offline or in the shop).');
      if (Number(tg.camera_device_id) !== Number(cam.id) || tg.unit_key !== unit)
        throw new Error('The camera address no longer belongs to this unit. Verify its assignment before matching.');
      const f = fence(tg.host);
      let s: any = null, last: unknown = null, accepted = '';
      for (const pw of passwords) {
        try { s = await login(f, tg.host, Number(tg.port), c0.username, pw); accepted = pw; break; }
        catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
      }
      if (!s) throw last ?? new Error('login refused');
      // Only the password this camera just accepted is used again, so a retry can never lock the camera.
      const freshSignIn = async () => { try { s = await login(f, tg.host, Number(tg.port), c0.username, accepted); } catch { /* keep the sign-in COS has */ } };
      const shown = new Set<string>();
      // A camera that says "no" to a page it has not shown in this sign-in has answered. A lost or broken answer, a dropped
      // sign-in, or a "no" for a page it showed a moment ago is asked for once more. After one answer is lost for good the
      // camera has gone quiet: the rest of this try stops asking, so the press keeps its time for the other cameras.
      const read = async (path: string) => {
        if (lost > 0) throw new Error('The camera stopped answering. It may be offline or its router may be down.');
        let failure: unknown = null;
        for (let attempt = 1; attempt <= 2; attempt++) {
          let r: any = null; failure = null;
          try { r = await get(s, path); } catch (e) { failure = e; }
          if (!failure && r?.json?.ResponseCode === 0) { shown.add(path); return r.json.Data ?? null; }
          const http = Number(r?.http);
          const dropped = !failure && (http === 401 || http === 403);
          const broken = !failure && !r?.json && !(http >= 400 && http < 500);
          const flipped = !failure && !!r?.json && shown.has(path);
          if (!failure && !dropped && !broken && !flipped) return undefined;
          if (attempt === 2 || !timeLeft(20000)) break;
          await pause(RETRY_MS);
          if (dropped || flipped) await freshSignIn();
        }
        lost++;
        if (failure) throw failure;
        return undefined;
      };
      const info = await read(INFO);
      const expectedSerial = String(cam.device_serial ?? '').trim(), observedSerial = String(info?.SerialNumber ?? '').trim();
      if (expectedSerial && observedSerial && observedSerial !== expectedSerial) throw new Error('This is not the camera COS expects at that address (serial ' + observedSerial + '), so it was left alone.');
      if (!expectedSerial || !observedSerial) {
        const identityNote = 'The stored and live camera serial numbers could not both be verified. Confirm this camera’s identity before changing it.';
        if (action !== 'preview') throw new Error(identityNote);
        warn(identityNote);
      }
      const rule = await read(RULE).catch(() => undefined);
      out.intrusion_enabled = M.enabled(rule?.Enabled);
      if (out.intrusion_enabled === false) warn('Intrusion detection is switched off. Matching its times does not switch it on.');
      else if (out.intrusion_enabled === null) warn('The intrusion detection switch could not be verified.');
      const disarm = await read(DISARM).catch(() => undefined);
      const mode = disarm?.Mode;
      const knownMode = typeof mode === 'number' && Number.isInteger(mode) && mode >= 0 || typeof mode === 'string' && /^\d+$/.test(mode);
      if (!knownMode)
        out.disarm_note = 'The disarm override could not be verified; it may hold warnings off.';
      else if (Number(mode) !== 0) out.disarm_note = 'The camera\'s disarm schedule is switched on, so it can still hold the lights and sound off at some times. COS left it as it is.';
      if (out.disarm_note) warn(out.disarm_note);
      if (who.lab && body.raw === true) out.raw = { disarm, rule };
      const caps = action === 'undo' ? null : await read(CAPS).catch(() => undefined);
      let nativePlan: any, uncertainWrite = false;
      const lines = (days: { day: number; now: M.Range[]; want: M.Range[] }[], k: 'now' | 'want') => days.map(d => M.DAY_NAME[d.day] + ' ' + M.rangeText(d[k]));
      const planLines = (value: any): string[] => (M.readIntrusionDays(value) ?? []).map(d => M.DAY_NAME[d.day] + ' ' + M.rangeText(d.now));
      const observedView = (pg: any, name: PageName, value: any, restoreTarget?: any) => {
        if (name === 'intrusion') {
          pg.now = planLines(value);
          pg.want = action === 'undo' ? planLines(restoreTarget) : M.weekLines(armed!);
          pg.enabled = M.enabled(value?.Enabled);
        } else {
          const restored = action === 'undo' ? M.readOutputPlans(restoreTarget, armed!) : null;
          pg.acts = M.readOutputPlans(value, armed!).map(a => ({ act: a.act, on: M.warningOn(value, a.act), follows_week: a.mode === 0,
            now: lines(a.days, 'now'), want: restored ? lines(restored.find(r => r.act === a.act)?.days ?? [], 'now') : lines(a.days, 'want') }));
          out.outputs = M.alarmOutputs(value);
          for (const act of pg.acts) out.outputs[act.act] = act.on;
        }
      };
      const logChange = async (p: any) => {
        try { const r = await db.rpc('cos_cam_setting_log_v1', { p }); if (r.error) warn('The camera result was read back, but its settings audit record could not be saved.'); }
        catch { warn('The camera result was read back, but its settings audit record could not be saved.'); }
      };

      for (const name of ['intrusion', 'outputs'] as PageName[]) {
        const P = PAGE[name];
        const pg: any = { label: P.label };
        out.pages[name] = pg;
        const before = await read(P.path).catch(() => undefined);
        if (before === undefined || before === null) { pg.result = 'not_read'; pg.note = lost ? 'The camera stopped answering before COS could read this setting.' : 'The camera would not show this setting.'; continue; }
        pg.checked_at = new Date().toISOString();
        observedView(pg, name, before);
        if (name === 'intrusion') {
          nativePlan = before;
          if (Object.prototype.hasOwnProperty.call(before, 'Enabled')) {
            pg.enabled = M.enabled(before.Enabled);
            if (pg.enabled === false) warn('The intrusion schedule is switched off. Its times are checked separately; the switch was left as it is.');
            else if (pg.enabled === null) warn('The intrusion schedule switch could not be verified.');
          }
        }
        if (who.lab && body.raw === true) pg.raw = before;
        if (action === 'undo') {
          const saved = (undoRun.cameras ?? []).find((x: any) => Number(x.id) === Number(cam.id))?.pages?.[name];
          observedView(pg, name, before, saved?.before);
          if (!attempted(saved)) { pg.result = 'nothing_to_undo'; continue; }
          if (same(before, saved.before)) { pg.result = 'nothing_to_undo'; pg.restore_verified = true; pg.note = 'The saved original is already in place.'; continue; }
          if (saved.after === null || saved.after === undefined) {
            // The camera's answer to that save was lost. Restore only when the camera now shows exactly what was sent.
            const landed = saved.sent !== null && saved.sent !== undefined && (name === 'intrusion' ? same(before, saved.sent) : M.outputsMatch(before, armed!, saved.sent));
            if (!landed) { pg.result = 'left'; pg.note = 'The original save had no confirmed readback, and the camera does not show what was sent. Read and review this setting before restoring it.'; continue; }
          } else if (!same(before, saved.after)) { pg.result = 'left'; pg.note = 'Changed on the camera since, so it was left as it is.'; continue; }
          if (!timeLeft(20000)) { pg.result = 'left'; pg.note = OUT_OF_TIME; unsettled = true; continue; }
          // A transport failure can happen after the camera accepted PUT. Always read before classifying the outcome.
          let w: any, after: any, sends = 0;
          for (;;) {
            sends++;
            try { w = await put(s, P.path, M.orderLike(before, saved.before)); }
            catch (e) { w = { http: 0, code: null, text: plainError(e) }; }
            after = await read(P.path).catch(() => undefined);
            // The camera still shows exactly what it had and did not say no: the save did not land. Send it once more.
            const refusedIt = w.http !== 0 && !(w.http === 200 && w.code === 0);
            if (sends === 2 || refusedIt || after === undefined || after === null || !same(after, before) || !timeLeft(25000)) break;
            await pause(RETRY_MS); await freshSignIn();
          }
          pg.checked_at = new Date().toISOString();
          observedView(pg, name, after, saved.before);
          if (who.lab && body.raw === true) pg.raw_after = after ?? null;
          if (name === 'intrusion') nativePlan = after;
          pg.result = after !== undefined && after !== null && same(after, saved.before) ? 'undone' : 'undo_not_confirmed';
          pg.restore_verified = pg.result === 'undone';
          if (pg.result !== 'undone') pg.note = after === undefined || after === null ? 'The restore outcome is unknown because the camera did not read back. Verify before trying again.' : 'The camera read back different settings from the saved original. Review the camera before retrying.';
          await logChange({ camera_device_id: cam.id, unit_key: unit, camera: cam.device_name, setting: P.key,
            before, sent: saved.before, after: after ?? null, ok: pg.result === 'undone', answer: 'Match Watchful undo: ' + w.text + (sends === 2 ? ' (sent twice)' : ''), by_user: who.id, by_email: who.email });
          continue;
        }
        let target: any, activating = false;
        if (name === 'intrusion') {
          const b = M.build('intrusion', before, armed!);
          if (!b.ok) { pg.result = 'held'; pg.note = 'Not changed: ' + b.why + '.'; continue; }
          target = b.data; pg.now = lines(b.days, 'now'); pg.want = lines(b.days, 'want');
        } else {
          const b = M.buildWarningMatch(before, armed!, cam.device_model, info?.DeviceModel, caps);
          if (!b.ok) { pg.result = 'held'; pg.note = 'Not changed: ' + b.why + '.'; warn(pg.note); continue; }
          if (b.unsupported.length === 2) { pg.result = 'not_supported'; continue; }
          for (const missing of b.missing) warn('No independent ' + missing + ' warning week plan was reported. Check the camera’s ' + missing + ' warning controls before relying on it.');
          if (b.unsupported.length) pg.note = b.unsupported[0] === 'light' && String(cam.device_model).trim().toUpperCase() === 'ALI-PZ40-UZAI-D'
            ? 'This PTZ reports a sound schedule only. No separate warning light schedule is available.'
            : 'This camera does not support a ' + b.unsupported[0] + ' warning schedule.';
          activating = b.activate.length > 0;
          if (activating) {
            const ready = out.intrusion_enabled === true && !out.disarm_note && (!Object.hasOwn(nativePlan ?? {}, 'Enabled') || M.enabled(nativePlan.Enabled) === true);
            const intrusionReady = ['matches', 'matched'].includes(out.pages.intrusion.result)
              || (action === 'preview' && out.pages.intrusion.result === 'would_change');
            if (!ready || !intrusionReady) {
              pg.result = 'held'; pg.note = 'Warnings left unchanged. Check intrusion detection, its schedule and the disarm override before enabling warnings.';
              continue;
            }
            if (action === 'preview') pg.note = ['Match Watchful will turn on ' + b.activate.join(' and ') + ' warnings during armed hours.', pg.note].filter(Boolean).join(' ');
          }
          target = b.data;
        }
        const isSame = same(target, before);
        if (action === 'preview') { pg.result = isSame ? 'matches' : 'would_change'; continue; }
        // What an earlier try in this same press saved for this setting, when it sent a save.
        const sentEarlier: any = run.cameras.find((x: any) => x.id === cam.id)?.pages?.[name];
        if (isSame && sentEarlier?.attempted === true && sentEarlier.verification === 'outcome_unknown') {
          // The earlier try sent this save and lost the camera's answer. The camera shows it now: judge it as a readback.
          const ok = name === 'intrusion' ? same(before, sentEarlier.sent) && M.matches('intrusion', before, armed!) : M.outputsMatch(before, armed!, sentEarlier.sent);
          Object.assign(sentEarlier, { after: before, written: true, ok, checked_at: pg.checked_at, verification: ok ? 'verified' : 'readback_mismatch' });
          try { await save(); } catch { warn('The camera was read back, but the saved change record could not be updated.'); }
          pg.result = ok ? 'matched' : 'not_confirmed';
          await logChange({ camera_device_id: cam.id, unit_key: unit, camera: cam.device_name, setting: P.key,
            before: sentEarlier.before, sent: sentEarlier.sent, after: before, ok, answer: 'Match Watchful: read back on a second try', by_user: who.id, by_email: who.email });
          if (!ok) { uncertainWrite = true; pg.note = 'The camera read back different settings from the requested change. Review its times, switches and warning settings.'; }
          continue;
        }
        if (isSame) { pg.result = 'matches'; continue; }
        if (uncertainWrite) { pg.result = 'held'; pg.note = 'The earlier save on this camera could not be verified, so this setting was left unchanged. Verify and review the camera first.'; continue; }
        if (!timeLeft(20000)) { pg.result = 'held'; pg.note = OUT_OF_TIME; unsettled = true; continue; }
        // apply: save the camera's own value first. A second try keeps the first try's original, so Undo still goes all the way back.
        const rc: any = run.cameras.find((x: any) => x.id === cam.id) ?? (run.cameras.push({ id: cam.id, camera: cam.device_name, pages: {} }), run.cameras[run.cameras.length - 1]);
        const original = sentEarlier?.attempted === true ? sentEarlier.before : before;
        rc.pages[name] = { before: original, sent: target, written: sentEarlier?.written === true, attempted: sentEarlier?.attempted === true };
        await save();
        const current = await read(P.path).catch(() => undefined);
        if (current === undefined || current === null || !same(current, before)) {
          offer = true;
          pg.result = 'held'; pg.note = 'The camera changed or could not be reread while preparing the change. Verify again before applying.';
          pg.checked_at = new Date().toISOString();
          observedView(pg, name, current);
          if (name === 'intrusion') nativePlan = current;
          continue;
        }
        if (!body.watchful_project_id && (await linkedProject()).id !== site.id) {
          pg.result = 'held'; pg.note = 'The Watchful site link changed or could not be verified again. Check this unit before retrying.';
          uncertainWrite = true;
          continue;
        }
        if (activating) {
          const fresh = await read(PAGE.intrusion.path).catch(() => undefined);
          const legacyNow = await read(LEGACY).catch(() => undefined);
          if (!same(fresh, nativePlan) || !M.matches('intrusion', fresh, armed!) || !M.legacyMatches(legacyNow, armed!)) {
            nativePlan = fresh;
            out.pages.intrusion.result = out.pages.intrusion.result === 'matched' ? 'not_confirmed' : 'held';
            observedView(out.pages.intrusion, 'intrusion', fresh);
            pg.result = 'held'; pg.note = 'Warnings left unchanged. COS could not reconfirm both intrusion schedules against Watchful.';
            continue;
          }
          const detection = await read(RULE).catch(() => undefined);
          const override = await read(DISARM).catch(() => undefined);
          if (M.enabled(detection?.Enabled) !== true || ![0, '0'].includes(override?.Mode)) {
            pg.result = 'held'; pg.note = 'Warnings left unchanged. Detection or the disarm override changed or could not be confirmed.';
            continue;
          }
        }
        rc.pages[name].attempted = true;
        await save();
        let w: any, after: any, sends = 0;
        for (;;) {
          sends++;
          try { w = await put(s, P.path, target); }
          catch (e) { w = { http: 0, code: null, text: plainError(e) }; }
          after = await read(P.path).catch(() => undefined);
          // The camera still shows exactly what it had and did not say no: the save did not land. Send it once more.
          const refusedIt = w.http !== 0 && !(w.http === 200 && w.code === 0);
          if (sends === 2 || refusedIt || after === undefined || after === null || !same(after, before) || !timeLeft(25000)) break;
          await pause(RETRY_MS); await freshSignIn();
        }
        pg.checked_at = new Date().toISOString();
        observedView(pg, name, after);
        if (who.lab && body.raw === true) pg.raw_after = after ?? null;
        if (name === 'intrusion') nativePlan = after;
        const took = w.http === 200 && w.code === 0;
        const ok = name === 'intrusion' ? same(after, target) && M.matches('intrusion', after, armed!) : M.outputsMatch(after, armed!, target);
        rc.pages[name] = { before: original, sent: target, after: after ?? null, attempted: true, written: took || sentEarlier?.written === true || after !== undefined && after !== null && !same(after, before), ok,
          checked_at: pg.checked_at, verification: ok ? 'verified' : after === undefined || after === null ? 'outcome_unknown' : 'readback_mismatch', answer: w.text + (sends === 2 ? ' (sent twice)' : '') };
        try { await save(); } catch { warn('The camera was read back, but the saved change record could not be updated.'); }
        pg.result = ok ? 'matched' : 'not_confirmed';
        await logChange({ camera_device_id: cam.id, unit_key: unit, camera: cam.device_name, setting: P.key,
          before, sent: target, after: after ?? null, ok, answer: 'Match Watchful: ' + w.text + (sends === 2 ? ' (sent twice)' : ''), by_user: who.id, by_email: who.email });
        if (!ok) uncertainWrite = true;
        if (!ok) pg.note = after === undefined || after === null ? 'The save outcome is unknown because the camera did not read back. Verify before trying again.' : 'The camera read back different settings from the requested change. Review its times, switches and warning settings.';
        if (!ok && name === 'outputs' && M.outputsMatch(after, armed!) &&
            same(pg.acts.map((a: any) => a.act).sort(), M.readOutputPlans(target, armed!).map(a => a.act).sort())) {
          const clip = (link: any) => link.Actions.find((a: any) => Number(a?.ActID) === 24)?.ActParam?.AudioFileID;
          pg.note = 'The weekly times match, but the camera read back different settings. ' +
            (clip(after) !== clip(target) ? 'The warning audio file ID changed. Check the selected recording before relying on it.'
              : 'Review the switches, audio file, volume and other warning settings.');
        }
      }
      // Always check the older page, including "already matched". These exact observed values feed Schedule vs Watchful.
      const legacy = await read(LEGACY).catch(() => undefined);
      out.checked_at = new Date().toISOString();
      if (who.lab && body.raw === true) out.raw.legacy = legacy ?? null;
      out.legacy_verified = M.legacyFollows(legacy, nativePlan);
      if (!out.legacy_verified) warn(legacy === undefined || legacy === null ? 'The separate schedule comparison page could not be read. Its previous result is not current verification.' : 'The native and older intrusion schedule pages do not report the same complete week. Review both before trusting the comparison.');
      if (out.legacy_verified && M.comparisonSafe(legacy)) {
        try {
          const stored = await db.rpc('cos_sched_plan_save_v1', { p_rows: [{ camera_device_id: cam.id, unit_key: unit, camera: cam.device_name, plan: legacy }] });
          out.compare_refreshed = !stored.error && Number(stored.data) === 1;
        } catch { /* surfaced below */ }
      }
      if (out.legacy_verified && !M.comparisonSafe(legacy)) warn('The older comparison cannot correctly count this plan’s disabled periods. Its saved result is not current verification.');
      if (!out.compare_refreshed) out.compare_note = 'The saved comparison was not refreshed for this camera. Use this live read and review any warnings.';
      if (earlier) for (const name of Object.keys(earlier.pages)) out.pages[name] = laterPage(earlier.pages[name], out.pages[name]);
      verdict(out);
    } catch (e) {
      const note = plainError(e), quiet = /did not answer|stopped answering/.test(note);
      if (earlier) {
        // The second try could not reach the camera. What the first try found still stands.
        out = { ...earlier, tries: pass, warnings: [...earlier.warnings] };
        if (quiet) lost++;
        else { out.warnings.push(note); out.note = out.warnings.join(' '); offer = earlier.again === true; }
      } else {
        out.result = 'failed'; out.note = note;
        if (quiet) lost++;
        const rc = run.cameras.find((x: any) => x.id === cam.id);
        if (rc) { rc.error = out.note; try { await save(); } catch { /* */ } }
      }
    }
    // Another try is worth it only when the camera's own settings did not stand in the way: an answer was lost, the press
    // ran short of time, or a save could not be confirmed. Start over is offered for the same cases.
    const finished = ['matches', 'matched', 'undone', 'would_change'].includes(out.result);
    const unconfirmed = Object.values(out.pages).some((p: any) => p?.result === 'not_confirmed' || p?.result === 'undo_not_confirmed');
    out.again = !finished && (lost > 0 || unsettled || unconfirmed || offer);
    if (finished || !(lost > 0 || unsettled) || pass === 2 || !timeLeft(30000)) break;
    await pause(RETRY_MS * 2);
   }
   results.push(out);
  }
  if (action === 'undo') {
    for (const saved of undoTargets) {
      const observed = results.find(r => Number(r.id) === saved.id);
      if (!observed) continue;
      observed.restore_complete = saved.pages.every(name => observed.pages[name]?.restore_verified === true);
      if (observed.restore_complete) observed.result = 'undone';
    }
  }
  if (action === 'apply') {
    run.status = results.every(r => r.result === 'matched') ? 'matched' : results.some(r => r.result === 'needs_a_person') ? 'needs_a_person' : 'partly';
    run.summary = results.map(r => ({ id: r.id, camera: r.camera, result: r.result, note: r.note ?? null, again: r.again === true, tries: r.tries ?? 1,
      checked_at: r.checked_at ?? null, warnings: r.warnings, compare_refreshed: r.compare_refreshed,
      pages: Object.fromEntries(Object.entries(r.pages).map(([k, v]: any) => [k, { result: v.result, note: v.note ?? null, checked_at: v.checked_at ?? null }])) }));
    try { await save(); } catch { /* the cameras are logged in the camera settings log too */ }
  }
  // A partial restore must remain recoverable; marking it wholly undone would disable a safe retry for remaining pages.
  if (action === 'undo' && undoTargets.length > 0 && undoTargets.every(saved => results.find(r => Number(r.id) === saved.id)?.restore_complete === true)) {
    await db.rpc('cos_match_watchful_undone_v1', { p_id: undoRun.id, p_by: who.email, p_summary: results.map(r => ({ id: r.id, camera: r.camera, result: r.result, pages: Object.fromEntries(Object.entries(r.pages).map(([k, v]: any) => [k, v.result])) })) });
  }
  const compareRefreshed = watchfulSaved && results.every(r => r.compare_refreshed);
  return reply({ ok: true, action, unit, live: mayWrite, run_id: run.id ?? undoRun?.id ?? null, checked_at: new Date().toISOString(),
    watchful_checked_at: watchfulCheckedAt, compare_refreshed: compareRefreshed, start_over: action !== 'preview' && results.some(r => r.again === true),
    compare_note: compareRefreshed ? null : action === 'undo' ? 'Restored camera readings were checked. Use Verify now to reread Watchful and refresh the full comparison.' : 'The saved comparison could not be fully refreshed. This live result is separate from older comparison readings.',
    site: site ? { name: site.name, week: M.weekLines(armed!) } : null, cameras: results, holiday: hol, link_note: linkNote });
});
