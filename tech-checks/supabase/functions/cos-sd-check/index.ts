// cos-sd-check: the daily SD card check (James, 11 Dec 2026: "I have all of my stored video on sd card currently for my
// entire fleet. I need a good way to check this and get a daily report so I can see if something is not working,
// abnormal, or has 0 footage. That would be a service call." Chose email + board tab; replaces his Windows COS SD task).
// READ-ONLY at the camera: LAPI login PUT, GET DeviceInfo, GET record search, GET storage pages, GET intrusion week plan.
// v6 (11 Dec 2026, James: "Do it all"): recorders (.19, web port 81) too. One row per recorder: its hard drive and the
// record search of every channel that has a camera. One sign-in try only, with the saved password the recorder is known
// to take (camera_login_hints), and never again that day after a refusal, so a recorder's account is never locked.
// v11 (12 Dec 2026, James: "I need this report to be accurate on our video footage for the customer"): every reached
// camera and recorder also reports how many days of video it really holds (held(): oldest recording, ~7 record searches).
// v14 (17 Dec 2026, James: "COS should figure out on its own and report the solutions back"): a camera or recorder
// channel also saves its missing stretches (gaps: [begin, end]; a recorder [begin, end, channel, channels]; then its short
// breaks under 10 min as {n, s} or, per recorder channel, {n, s, ch, chs}), which cos_sd_why_v1 matches against the router, the unit's other
// cameras and COS's own restarts. Action 'gaps' fills them for a day already checked (short cameras only, read only).
// No setting is written. The week plan feeds the Watchful schedule check (11 Dec 2026, James: option A).
// The camera login comes from get_camera_playback_secrets() on the server and is never returned.
// Callers:
//   cron (x-camera-cron-secret) {action:'run'}   -> check up to 40 cameras not yet checked for yesterday (Central)
//   cron (x-camera-cron-secret) {action:'watchful'} -> read every Watchful site's arming schedule (read only in Watchful)
//   cron (x-camera-cron-secret) {action:'email'} -> once a day, email the report (SD cards + schedule gaps) to James and IT@
//   COS Owner / IT on their own sign-in {action:'read', day?} -> the report for the board's SD cards tab
import { createClient } from 'npm:@supabase/supabase-js@2';
import { get, guarded, login, PLAN, REC_CHANNELS, recSearch, SEARCH } from './camera.ts';
import { readSchedules, signIn } from './watchful.ts';
import { centralDay, dayWindow, gapsOf, holesOf, judge, judgeRecorder, mailFor, rawEmail, unionSeconds } from './rules.ts';
import type { SdMail } from './rules.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const DETAIL = '/LAPI/V1.0/Storage/Containers/DetailInfos';
const BATCH = 40, WORKERS = 8, BUDGET_MS = 110_000;
const SENDER = 'jmartin@camerasonsite.com';
const TO = ['jmartin@camerasonsite.com', 'IT@camerasonsite.com'];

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
async function ownerOrIt(token: string): Promise<boolean> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return false;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return false;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return false;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  return !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === 'owner' || p.role === 'it');
}

type Target = { camera_device_id: number; unit_key: string; camera: string; serial: string | null; host: string; port: number; placement: string | null; customer: string | null; kind?: string };
type Seg = { b: number; e: number; motion: boolean };

/** All recorded segments in [b, e). A page that says it holds fewer than its Total is split in half and asked again. */
async function segments(s: any, b: number, e: number, depth = 0, path = SEARCH): Promise<Seg[]> {
  const r = await get(s, path, `Begin=${b}&End=${e}`);
  if (r.http !== 200 || !r.json?.Data) throw new Error('record search HTTP ' + r.http);
  const d = r.json.Data, list = Array.isArray(d.RecordInfos) ? d.RecordInfos : [];
  // a camera says Total; a recorder says Nums
  if (Number(d.Total ?? d.Nums ?? list.length) > list.length && depth < 5 && e - b > 600) {
    const m = Math.floor((b + e) / 2);
    return [...await segments(s, b, m, depth + 1, path), ...await segments(s, m, e, depth + 1, path)];
  }
  // camera: RecordType 1 = all-day recording; recorder: 128 = normal, 132 (bit 4) = motion
  const motion = (t: number) => path === SEARCH ? t !== 1 : (t & 4) !== 0;
  return list.map((x: any) => ({ b: Number(x.Begin), e: Number(x.End), motion: motion(Number(x.RecordType)) })).filter((x: Seg) => x.b > 0 && x.e > x.b);
}

/** How many days of video the card / drive really holds (James, 12 Dec 2026: "I need this report to be accurate on our
 *  video footage for the customer"). Recording is kept as one stretch that is overwritten from its oldest end, so: find
 *  the furthest day back (1..60) that still has video at this hour by halving, then the earliest recording on that day.
 *  About 7 record searches, read only. Any failure gives nulls, never a wrong number. */
async function held(s: any, path: string): Promise<{ days_held: number | null; oldest_at: string | null }> {
  try {
    const now = Math.floor(Date.now() / 1000);
    // begins of the recordings in [b, e); a search with no recordings may answer without Data (counts as none)
    const begins = async (b: number, e: number) => {
      const r = await get(s, path, `Begin=${b}&End=${e}`);
      if (r.http !== 200) throw new Error('record search HTTP ' + r.http);
      return ((r.json?.Data?.RecordInfos ?? []) as any[]).map(x => Number(x.Begin)).filter(x => x > 0);
    };
    const has = async (d: number) => (await begins(now - d * 86400, now - d * 86400 + 3600)).length > 0;
    let lo = 0, hi = 61;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (await has(mid)) lo = mid; else hi = mid; }
    const b = now - (lo + 1) * 86400, e = now - lo * 86400 + 3600;
    const first = await segments(s, b, e, 0, path).then(x => x.map(y => y.b)).catch(() => begins(b, e));
    const oldest = first.length ? Math.min(...first) : null;
    if (!oldest) return { days_held: lo ? lo : null, oldest_at: null };
    return { days_held: Math.round(((now - oldest) / 86400) * 10) / 10, oldest_at: new Date(oldest * 1000).toISOString() };
  } catch { return { days_held: null, oldest_at: null }; }
}

/** A recorder: hard drive, then each channel that has a camera. Read only; one sign-in try with its known password. */
async function checkRecorder(t: Target, day: string, user: string, pass: string) {
  const base = { camera_device_id: t.camera_device_id, unit_key: t.unit_key, camera: t.camera, placement: t.placement, customer: t.customer };
  try {
    const s = await login(guarded(t.host), t.host, t.port, user, pass);
    const det = (await get(s, DETAIL)).json?.Data ?? {};
    const hdds = Array.isArray(det.LocalHDDList) ? det.LocalHDDList : [];
    const chs = ((await get(s, REC_CHANNELS)).json?.Data?.DeviceInfos ?? []) as any[];
    const cams = chs.filter(c => String(c?.SerialNumber ?? '').trim()).map(c => Number(c.ID)).filter(n => n >= 1 && n <= 32);
    const [b, e] = dayWindow(day);
    const chans: { n: number; rec: number }[] = [];
    const gaps: any[] = [];
    let segs = 0, motion = 0;
    for (const n of cams) {
      const got: Seg[] = [];
      // a channel whose camera the recorder cannot list (no Data) counts as nothing recorded, not the recorder offline
      try { for (let x = b; x < e; x += 6 * 3600) got.push(...await segments(s, x, Math.min(e, x + 6 * 3600), 0, recSearch(n))); }
      catch { got.length = 0; }
      chans.push({ n, rec: unionSeconds(got, b, e) });
      for (const [x, y] of gapsOf(got, b, e)) if (gaps.length < 120) gaps.push([x, y, n, cams.length]);
      const ho = holesOf(got, b, e); if (ho.n) gaps.push({ ...ho, ch: n, chs: cams.length });
      segs += got.filter(x => !x.motion).length; motion += got.filter(x => x.motion).length;
    }
    const weekB = b - 7 * 86400;
    const old = cams.length ? await segments(s, weekB + 12 * 3600, weekB + 13 * 3600, 0, recSearch(cams[0])).catch(() => null) : null;
    const h0 = hdds[0];
    const keep = cams.length ? await held(s, recSearch(cams[0])) : { days_held: null, oldest_at: null };
    const row = { ...base, reached: true, error: null, ...keep,
      sd_num: Number.isFinite(Number(det.LocalHDDNum)) ? Number(det.LocalHDDNum) : hdds.length,
      sd_status: h0 ? Number(h0.Status) : null, total_mb: h0 ? Number(h0.TotalCapacity) : null, free_mb: h0 ? Number(h0.RemainCapacity) : null,
      recorded_s: chans.length ? Math.min(...chans.map(c => c.rec)) : 0, segments: segs, motion_events: motion,
      week_old: old === null ? null : old.length > 0, gaps };
    return { ...row, ...judgeRecorder({ placement: t.placement, hdd_num: row.sd_num, hdd_status: row.sd_status, total_mb: row.total_mb, chans, week_old: row.week_old, days_held: row.days_held }) };
  } catch (err) {
    const m = String((err as Error)?.message || err).slice(0, 160);
    return { ...base, reached: false, error: m, sd_num: null, sd_status: null, total_mb: null, free_mb: null, recorded_s: null, segments: null, motion_events: null, week_old: null,
      ...judge({ reached: false, error: m, placement: t.placement } as any) };
  }
}

/** The stored password, then the spares (Rangers refuse the first one). One try each, stopping at the first that works. */
async function camLogin(t: Target, user: string, passes: string[], from = 0) {
  let last: unknown = null;
  for (let i = from; i < passes.length; i++) {
    try { return { s: await login(guarded(t.host), t.host, t.port, user, passes[i]), i }; }
    catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
  }
  throw last ?? new Error('no stored camera login');
}

/** Sign in, then prove this login may read recordings (12 Dec 2026: SS028_4 let a password in that answers the record
 *  search with 401). On a 401 the next saved password is tried, one try each; cameras only, never recorders. */
async function camReady(t: Target, user: string, passes: string[], b: number) {
  let from = 0, last: unknown = null;
  while (from < passes.length) {
    const { s, i } = await camLogin(t, user, passes, from);
    const probe = await get(s, SEARCH, `Begin=${b}&End=${b + 60}`);
    if (probe.http !== 401) return s;
    last = new Error('record search HTTP 401'); from = i + 1;
  }
  throw last ?? new Error('no stored camera login');
}

async function checkOne(t: Target, day: string, user: string, passes: string[]) {
  const base = { camera_device_id: t.camera_device_id, unit_key: t.unit_key, camera: t.camera, placement: t.placement, customer: t.customer };
  try {
    const [b, e] = dayWindow(day);
    const s = await camReady(t, user, passes, b);
    const det = (await get(s, DETAIL)).json?.Data ?? {};
    const sd = Array.isArray(det.SDList) ? det.SDList : [];
    const segs: Seg[] = [];
    for (let x = b; x < e; x += 6 * 3600) segs.push(...await segments(s, x, Math.min(e, x + 6 * 3600)));
    const weekB = b - 7 * 86400;
    const old = await segments(s, weekB + 12 * 3600, weekB + 13 * 3600).catch(() => null);
    // the intrusion week plan for the Watchful schedule check; a camera that will not answer it still gets its SD result
    const planData = await get(s, PLAN).then(r => r.json?.Data).catch(() => null);
    const plan = planData && Array.isArray(planData.Day) ? planData : null;
    const keep = await held(s, SEARCH);
    const row = { ...base, reached: true, error: null, ...keep,
      sd_num: Number.isFinite(Number(det.SDNum)) ? Number(det.SDNum) : sd.length,
      sd_status: sd[0] ? Number(sd[0].Status) : null, total_mb: sd[0] ? Number(sd[0].TotalCapacity) : null, free_mb: sd[0] ? Number(sd[0].RemainCapacity) : null,
      recorded_s: unionSeconds(segs.filter(x => !x.motion), b, e) || unionSeconds(segs, b, e),
      segments: segs.filter(x => !x.motion).length, motion_events: segs.filter(x => x.motion).length,
      week_old: old === null ? null : old.length > 0,
      gaps: gapsWithHoles(segs.some(x => !x.motion) ? segs.filter(x => !x.motion) : segs, b, e) };
    return { ...row, ...judge(row), plan };
  } catch (err) {
    const m = String((err as Error)?.message || err).slice(0, 160);
    return { ...base, reached: false, error: m, sd_num: null, sd_status: null, total_mb: null, free_mb: null, recorded_s: null, segments: null, motion_events: null, week_old: null,
      ...judge({ reached: false, error: m, placement: t.placement } as any) };
  }
}

/** A camera's gaps (10 min or longer, as [begin, end]) and, last, its short breaks as {n, s} when it had any. */
function gapsWithHoles(segs: Seg[], b: number, e: number): any[] {
  const ho = holesOf(segs, b, e);
  return [...gapsOf(segs, b, e), ...(ho.n ? [ho] : [])];
}

/** Only the missing stretches of a day already checked (action 'gaps'). Read only, no storage pages, no held() search.
 *  A recorder is read only when that night's check got in, with the one password it is known to take. */
async function gapsFor(t: Target, day: string, user: string, passes: string[], recPass: string) {
  const [b, e] = dayWindow(day);
  try {
    if (t.kind === 'recorder') {
      const s = await login(guarded(t.host), t.host, t.port, user, recPass);
      const chs = ((await get(s, REC_CHANNELS)).json?.Data?.DeviceInfos ?? []) as any[];
      const gaps: any[] = [];
      const cams = chs.filter(c => String(c?.SerialNumber ?? '').trim()).map(c => Number(c.ID)).filter(n => n >= 1 && n <= 32);
      for (const n of cams) {
        const got: Seg[] = [];
        try { for (let x = b; x < e; x += 6 * 3600) got.push(...await segments(s, x, Math.min(e, x + 6 * 3600), 0, recSearch(n))); } catch { got.length = 0; }
        for (const [x, y] of gapsOf(got, b, e)) if (gaps.length < 120) gaps.push([x, y, n, cams.length]);
        const ho = holesOf(got, b, e); if (ho.n) gaps.push({ ...ho, ch: n, chs: cams.length });
      }
      return { camera_device_id: t.camera_device_id, gaps };
    }
    const s = await camReady(t, user, passes, b);
    const segs: Seg[] = [];
    for (let x = b; x < e; x += 6 * 3600) segs.push(...await segments(s, x, Math.min(e, x + 6 * 3600)));
    return { camera_device_id: t.camera_device_id, gaps: gapsWithHoles(segs.some(x => !x.motion) ? segs.filter(x => !x.motion) : segs, b, e) };
  } catch { return null; }
}

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'The SD card check is unavailable.' }, 503);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const action = String(body.action ?? '');
  const askedDay = typeof body.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.day) ? body.day : null;

  const secret = request.headers.get('x-camera-cron-secret');
  if (secret) {
    const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: secret });
    if (valid !== true) return reply({ error: 'Forbidden' }, 403);
    const day = askedDay ?? centralDay(Date.now(), -1);
    if (action === 'run') {
      const { data: targets, error } = await db.rpc('cos_sd_targets_v2', { p_day: day, p_limit: BATCH });
      if (error) return reply({ ok: false, error: 'targets_failed' }, 502);
      const list = (targets ?? []) as Target[];
      if (!list.length) return reply({ ok: true, day, checked: 0, left: 0 });
      const { data: cred } = await db.rpc('get_camera_playback_secrets');
      const c0 = Array.isArray(cred) ? cred[0] : cred;
      if (!c0?.username) return reply({ ok: false, error: 'no stored camera login' }, 503);
      const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
      // recorders: the one saved password each is known to take (index only; passwords stay in the vault)
      const { data: hintRows } = await db.from('camera_login_hints').select('camera_device_id, password_index');
      const hints = new Map(((hintRows ?? []) as any[]).map(h => [Number(h.camera_device_id), Number(h.password_index)]));
      const recPass = (id: number) => { const k = hints.get(id) ?? 0; return k === 0 ? c0.password : ((c0.alt_passwords ?? [])[k - 1] ?? c0.password); };
      const started = Date.now(), rows: any[] = [];
      let i = 0;
      const worker = async () => { while (i < list.length && Date.now() - started < BUDGET_MS) { const t = list[i++]; rows.push(t.kind === 'recorder' ? await checkRecorder(t, day, c0.username, recPass(t.camera_device_id)) : await checkOne(t, day, c0.username, passes)); } };
      await Promise.all(Array.from({ length: WORKERS }, worker));
      const { error: saveError } = await db.rpc('cos_sd_save_v1', { p_day: day, p_rows: rows.map(({ plan: _p, ...r }: any) => r) });
      if (saveError) return reply({ ok: false, error: 'save_failed', detail: saveError.message }, 502);
      const plans = rows.filter(r => r.plan).map(r => ({ camera_device_id: r.camera_device_id, unit_key: r.unit_key, camera: r.camera, plan: r.plan }));
      const { data: planned } = plans.length ? await db.rpc('cos_sched_plan_save_v1', { p_rows: plans }) : { data: 0 };
      return reply({ ok: true, day, checked: rows.length, reached: rows.filter(r => r.reached).length, recorders: list.filter(t => t.kind === 'recorder').length, plans: planned ?? 0, ms: Date.now() - started });
    }
    if (action === 'gaps') {
      const { data: targets, error } = await db.rpc('cos_sd_gap_targets_v1', { p_day: day, p_limit: BATCH });
      if (error) return reply({ ok: false, error: 'targets_failed' }, 502);
      const list = (targets ?? []) as Target[];
      if (!list.length) return reply({ ok: true, day, read: 0 });
      const { data: cred } = await db.rpc('get_camera_playback_secrets');
      const c0 = Array.isArray(cred) ? cred[0] : cred;
      if (!c0?.username) return reply({ ok: false, error: 'no stored camera login' }, 503);
      const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
      const { data: hintRows } = await db.from('camera_login_hints').select('camera_device_id, password_index');
      const hints = new Map(((hintRows ?? []) as any[]).map(h => [Number(h.camera_device_id), Number(h.password_index)]));
      const recPass = (id: number) => { const k = hints.get(id) ?? 0; return k === 0 ? c0.password : ((c0.alt_passwords ?? [])[k - 1] ?? c0.password); };
      const started = Date.now(), rows: any[] = [];
      let i = 0;
      const worker = async () => { while (i < list.length && Date.now() - started < BUDGET_MS) { const t = list[i++]; const g = await gapsFor(t, day, c0.username, passes, recPass(t.camera_device_id)); rows.push(g ?? { camera_device_id: t.camera_device_id, gaps: null }); } };
      await Promise.all(Array.from({ length: WORKERS }, worker));
      const { data: saved, error: e2 } = await db.rpc('cos_sd_gaps_save_v1', { p_day: day, p_rows: rows });
      if (e2) return reply({ ok: false, error: 'save_failed', detail: e2.message }, 502);
      return reply({ ok: true, day, read: rows.filter(r => r.gaps).length, failed: rows.filter(r => !r.gaps).length, saved, ms: Date.now() - started });
    }
    if (action === 'watchful') {
      const user = (Deno.env.get('WATCHFUL_BOT_EMAIL') ?? '').trim(), pass = Deno.env.get('WATCHFUL_BOT_PASSWORD') ?? '';
      if (!user || !pass) return reply({ ok: false, error: 'watchful automation login not set' }, 503);
      try {
        const got = await readSchedules(await signIn(user, pass));
        const { data: saved, error: e2 } = await db.rpc('cos_sched_watchful_save_v1', { p_rows: got.read });
        if (e2) return reply({ ok: false, error: 'save_failed', detail: e2.message }, 502);
        return reply({ ok: true, sites: got.sites, saved, failed: got.failed.slice(0, 20) });
      } catch (e) { return reply({ ok: false, error: String((e as Error)?.message || e).slice(0, 160) }, 502); }
    }
    if (action === 'email') {
      // once a day: "Before it went offline" clips older than 30 days go (James, 11 Dec 2026: option A; Camera Desk clips stay).
      // Never blocks the email; a file Storage does not remove is handed back again the next day.
      try {
        const { data: old } = await db.rpc('cos_drop_clips_expire_v1', { p_days: 30 });
        const gone = (Array.isArray(old) ? old : []).filter((p: unknown) => typeof p === 'string' && p.startsWith('drops/')).slice(0, 1000);
        if (gone.length) await db.storage.from('incident-review').remove(gone);
      } catch { /* cleanup is best effort */ }
      const { data: report, error } = await db.rpc('cos_sd_report_v1', { p_day: day });
      if (error || !report) return reply({ ok: false, error: 'report_failed' }, 502);
      if ((report as any).mailed && body.force !== true) return reply({ ok: true, day, already: true });
      if (!((report as any).cameras ?? []).length) return reply({ ok: false, day, error: 'nothing_checked' }, 409);
      const { data: sched } = await db.rpc('cos_sched_report_v1');
      const mail = mailFor(report as any, TO, (sched as any) ?? null);
      const id = await sendGmail(mail, 'sd-' + day);
      await db.rpc('cos_sd_mail_mark_v1', { p_day: day, p_gmail: id, p_counts: (report as any).counts });
      return reply({ ok: true, day, gmail: id, counts: (report as any).counts });
    }
    return reply({ error: 'Invalid request' }, 400);
  }

  if (action !== 'read') return reply({ error: 'The request could not be read.' }, 400);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
  let ok = false;
  try { ok = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  if (!ok) return reply({ error: 'The SD card report is for COS Owner and IT accounts.' }, 403);
  const { data, error } = await db.rpc('cos_sd_report_v1', { p_day: askedDay });
  if (error) return reply({ error: 'The SD card report is unavailable right now.' }, 503);
  const { data: sched } = await db.rpc('cos_sched_report_v1');
  return reply({ ...(data as any), schedule: sched ?? null });
});

/** James's Gmail, the same connection and secrets as cos-down-unit-email and cos-vendor-request. */
async function sendGmail(mail: SdMail, id: string): Promise<string> {
  const c = ['TECHCHECK_GOOGLE_CLIENT_ID', 'TECHCHECK_GOOGLE_CLIENT_SECRET', 'TECHCHECK_GOOGLE_REFRESH_TOKEN'].map(n => String(Deno.env.get(n) || ''));
  if (c.some(v => !v)) throw new Error('google_not_set_up');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c[0], client_secret: c[1], refresh_token: c[2], grant_type: 'refresh_token' }), signal: AbortSignal.timeout(20000) });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) throw new Error('google_reconnect_needed');
  const a = { Authorization: 'Bearer ' + t.access_token };
  const who = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: a, signal: AbortSignal.timeout(20000) });
  const me = await who.json().catch(() => ({}));
  if (!who.ok || String(me.email || '').toLowerCase() !== SENDER || me.email_verified !== true) throw new Error('google_not_james');
  const s = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', headers: { ...a, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: rawEmail(mail, SENDER, id) }), signal: AbortSignal.timeout(30000) });
  const sent = await s.json().catch(() => ({}));
  if (!s.ok || !sent.id) throw new Error('gmail_refused_' + s.status);
  return String(sent.id);
}

