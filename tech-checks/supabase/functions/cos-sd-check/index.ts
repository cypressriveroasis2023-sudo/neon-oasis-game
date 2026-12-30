// cos-sd-check: the daily SD card check (James, 11 Dec 2026: "I have all of my stored video on sd card currently for my
// entire fleet. I need a good way to check this and get a daily report so I can see if something is not working,
// abnormal, or has 0 footage. That would be a service call." Chose email + board tab; replaces his Windows COS SD task).
// READ-ONLY at the camera: LAPI login PUT, GET DeviceInfo, GET record search, GET storage pages, GET intrusion week plan.
// v6 (11 Dec 2026, James: "Do it all"): recorders (.19, web port 81) too. One row per recorder: its hard drive and the
// record search of every channel that has a camera. One sign-in try only, with the saved password the recorder is known
// to take (camera_login_hints), and never again that day after a refusal, so a recorder's account is never locked.
// v11 (12 Dec 2026, James: "I need this report to be accurate on our video footage for the customer"): every reached
// camera and recorder also reports how many days of video it really holds (held(): oldest recording, ~7 record searches).
// v16 (20 Dec 2026): account for every field target. Verify its serial, storage and complete day before passing.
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
//   COS Owner / IT on their own sign-in {action:'schedule', unit, until|null, note?} -> mark a unit Tech scheduled (v30)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { get, guarded, login, INFO, PLAN, REC_CHANNELS, recSearch, SEARCH } from './camera.ts';
import { readSchedules, signIn } from './watchful.ts';
import { assertIdentity } from './evidence.ts';
import { inspect, recordingDay, safeFailure, segments } from './collector.ts';
import { channels } from './evidence.ts';
import { afterRestart, decide, dueNow, FIRST_HOUR, LAST_HOUR, listed, seedRows, type FixRow, type Look } from './autofix.ts';
import { reportFor, type Target } from './report.ts';
import { centralDay, dayWindow, mailFor, rawEmail } from './rules.ts';
import type { SdMail } from './rules.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const DETAIL = '/LAPI/V1.0/Storage/Containers/DetailInfos';
const PATHS={DETAIL,SEARCH,REC_CHANNELS,recSearch};
const BATCH = 40, WORKERS = 8, BUDGET_MS = 100_000;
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
async function ownerOrIt(token: string): Promise<{id: string; name: string} | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at,full_name,username&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  const ok = !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === 'owner' || p.role === 'it');
  return ok ? { id: u.id, name: String(p.full_name || p.username || 'COS').slice(0, 120) } : null;
}
/** v30 (29 Dec 2026): nights in a row and Tech scheduled units (cos_sd_followups_v1). Best effort: a failed read leaves the
 *  report as it was, and the tab then shows no nights and no Tech scheduled marks. */
async function withFollowups(db: any, data: any) {
  try {
    const { data: f, error } = await db.rpc('cos_sd_followups_v1', { p_day: data.day });
    if (error || !f || typeof f !== 'object') return { ...data, followups: false };
    const nights = f.nights && typeof f.nights === 'object' ? f.nights : {};
    // v31 (30 Dec 2026): what COS did about each camera this morning. Best effort: no fixes read = no fix marks.
    let fixes: Record<string, unknown> = {};
    try { const r = await db.rpc('cos_sd_autofix_read_v1', { p_day: data.day }); if (!r.error && r.data && typeof r.data === 'object') fixes = r.data; } catch { /* none */ }
    return { ...data, followups: true,
      cameras: (data.cameras ?? []).map((x: any) => ({ ...x, nights: Number.isInteger(nights[String(x.id)]) ? nights[String(x.id)] : null,
        fix: fixes[String(x.id)] && typeof fixes[String(x.id)] === 'object' ? fixes[String(x.id)] : null })),
      scheduled: Array.isArray(f.scheduled) ? f.scheduled : [] };
  } catch { return { ...data, followups: false }; }
}

/** 30 Dec 2026 (two weeks of video): when COS last lowered each device's data (cos_sd_lowered_v1, from
 *  app_private.rec_encode_changes). Best effort: a failed read leaves every device "not lowered". */
async function withLowered(db: any, data: any) {
  try {
    const { data: l, error } = await db.rpc('cos_sd_lowered_v1');
    if (error || !l || typeof l !== 'object') return data;
    return { ...data, cameras: (data.cameras ?? []).map((x: any) => {
      const at = l[String(x.id)]; return { ...x, loweredAt: typeof at === 'string' && Number.isFinite(Date.parse(at)) ? at : null }; }) };
  } catch { return data; }
}

const centralHour = (ms: number) => Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(new Date(ms)));

/** v31: is it recording? Every camera on the device (every recorder channel) must list video between b and e (epoch s).
 *  The same sign-in and serial checks as the nightly read; read only. */
async function lookNow(t: Target, user: string, passes: string[], recPass: string, b: number, e: number): Promise<Look> {
  const rec = t.kind === 'recorder';
  try {
    if (!allowed(t)) return { reached: false, error: 'Invalid connection' };
    const s = rec ? await login(guarded(t.host), t.host, t.port, user, recPass) : await camReady(t, user, passes, b);
    if (rec) assertIdentity(await get(s, INFO), t.serial);
    const read = (path: string, q?: string) => get(s, path, q);
    const chans = rec ? channels(await read(REC_CHANNELS)) : [0];
    let live = 0;
    for (const n of chans) if (listed(await segments(read, rec ? recSearch(n) : SEARCH, rec, b, e), b, e)) live++;
    return { reached: true, recording: chans.length > 0 && live === chans.length, live, total: chans.length };
  } catch (err) {
    const error = safeFailure(err);
    return { reached: false, refused: /login refused/i.test(error), error };
  }
}

// v16. Never contact a held, invalid or private endpoint.
function allowed(t: Target) {
  if (t.hold || !t.product || !t.serial || !t.host || !/^\d{1,3}(\.\d{1,3}){3}$/.test(t.host)) return false;
  const ip=t.host.split('.').map(Number), [a,b]=ip;
  return ip.join('.')===t.host && ip.every(v=>v<=255) && a>0 && a<224 && ![10,127].includes(a)
    && !(a===169&&b===254 || a===172&&b>=16&&b<=31 || a===192&&b===168 || a===100&&b>=64&&b<=127)
    && (t.kind==='recorder'?t.port===81:[80,1400,1500,1600,1700].includes(t.port));
}

async function roster(db:any, day:string): Promise<Target[]> {
  const {data,error}=await db.rpc('cos_sd_roster_v3',{p_day:day});
  if (error || !Array.isArray(data) || !data.length || data.length>=1000 || new Set(data.map(t=>t.camera_device_id)).size!==data.length)
    throw new Error('SD roster unavailable');
  return data;
}
async function report(db:any, day:string) {
  const [targets,raw]=await Promise.all([roster(db,day),db.rpc('cos_sd_report_v1',{p_day:day})]);
  if (raw.error || raw.data?.day!==day || !Array.isArray(raw.data.cameras)) throw new Error('SD report unavailable');
  return reportFor(raw.data,targets);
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
    assertIdentity(await get(s,INFO),t.serial);
    const probe = await get(s, SEARCH, `Begin=${b}&End=${b + 60}`);
    if (probe.http !== 401) return s;
    last = new Error('Record search HTTP 401'); from = i + 1;
  }
  throw last ?? new Error('no stored camera login');
}


async function check(t: Target, day:string, user:string, passes:string[], recPass:string, until:number, preview=false) {
  const rec=t.kind==='recorder';
  const base={camera_device_id:t.camera_device_id,unit_key:t.unit_key,camera:t.camera,placement:t.placement,customer:t.customer};
  const audit={serial:t.serial,product:t.product};
  try {
    if (!allowed(t)) throw new Error('Invalid connection');
    const s=rec ? await login(guarded(t.host),t.host,t.port,user,recPass) : await camReady(t,user,passes,dayWindow(day)[0]);
    if (rec) assertIdentity(await get(s,INFO),t.serial);
    const read=(path:string,q?:string)=>{
      if (Date.now()>=until) throw new Error('Time limit reached');
      return get(s,path,q);
    };
    const {channels,unknown,...row}=await inspect(read,PATHS,day,rec,t.placement,!preview);
    const planData=rec || preview || Date.now()>=until ? null : await get(s,PLAN).then(r=>r.json?.Data).catch(()=>null);
    return {...base,...row,audit:{...audit,channels,unknown},plan:Array.isArray(planData?.Day)?planData:null};
  } catch (e) {
    const error=safeFailure(e);
    return {...base,audit,reached:false,error,recorded_s:null,verdict:t.placement==='SHOP'?'grey':'amber',
      reason:'Could not verify storage or recordings · '+error,plan:null};
  }
}

// Backfill uses exactly the same serial checks, interval validation and union as a normal run.
async function gapsFor(t: Target, day: string, user: string, passes: string[], recPass: string) {
  try {
    if (!allowed(t)) return null;
    const rec=t.kind==='recorder';
    const s=rec ? await login(guarded(t.host),t.host,t.port,user,recPass) : await camReady(t,user,passes,dayWindow(day)[0]);
    if (rec) assertIdentity(await get(s,INFO),t.serial);
    const {gaps}=await recordingDay((path,q)=>get(s,path,q),PATHS,day,rec,true);
    return {camera_device_id:t.camera_device_id,gaps};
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
    if (action === 'run' || action === 'verify' || action === 'followup') {
      const followup=action==='followup';
      const preview=action==='verify';
      if (day >= centralDay(Date.now()) || isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day)
        return reply({error:'Use a completed recording day.'},400);
      let all:Target[];
      try { all=await roster(db,day); } catch { return reply({ok:false,error:'targets_failed'},502); }
      // A cron-authenticated diagnostic reads one existing device. It never saves,
      // sends, performs a login retry on a recorder, or accepts a caller-supplied host.
      let list=all.filter(t=>allowed(t) && (preview
        ? t.camera_device_id===body.id && (t.kind!=='recorder'||t.audit?.channels?.length || !t.attempts)
        : t.retry)).slice(0,preview?1:BATCH);
      if (preview && !list.length) return reply({ok:false,error:'target_unavailable'},409);
      if (!followup && !list.length) return reply({ok:true,day,checked:0,left:0,holds:all.filter(t=>t.placement==='FIELD'&&!allowed(t)).length});
      const { data: cred } = await db.rpc('get_camera_playback_secrets');
      const c0 = Array.isArray(cred) ? cred[0] : cred;
      if (!c0?.username) return reply({ ok: false, error: 'no stored camera login' }, 503);
      const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
      // recorders: the one saved password each is known to take (index only; passwords stay in the vault)
      const { data: hintRows } = await db.from('camera_login_hints').select('camera_device_id, password_index');
      const hints = new Map(((hintRows ?? []) as any[]).map(h => [Number(h.camera_device_id), Number(h.password_index)]));
      const recPass = (id: number) => { const k = hints.get(id) ?? 0; return k === 0 ? c0.password : ((c0.alt_passwords ?? [])[k - 1] ?? c0.password); };
      const started = Date.now(), rows: any[] = [];
      if (!passes.length || !Array.isArray(hintRows)) return reply({ok:false,error:'credentials_unavailable'},503);
      // Up to eight separate routers, but only one read in flight per cellular link.
      if (followup) {
        const {data,error}=await db.rpc('cos_sd_followup_claim_v1',{p_day:day,p_limit:6});
        if (error || !Array.isArray(data)) return reply({ok:false,error:'claim_failed'},502);
        list=data.filter((t:Target)=>allowed(t));
      }
      const busy=new Set<string>(), pending=[...list];
      const worker=async()=>{
        while (Date.now()-started < BUDGET_MS) {
          const i=pending.findIndex(t=>!busy.has(t.host));
          if (i<0) return;
          const [t]=pending.splice(i,1);
          busy.add(t.host);
          try {
            const row=await check(t,day,c0.username,passes,recPass(t.camera_device_id),started+BUDGET_MS+12000,preview);
            if (followup) {
              const {plan:_plan,...result}=row;
              const {data,error}=await db.rpc('cos_sd_followup_save_v1',{p_id:t.followup_id,p_row:result});
              rows.push({...row,followup: error ? 'save_failed' : data});
            } else rows.push(row);
          }
          finally { busy.delete(t.host); }
        }
      };
      await Promise.all(Array.from({length:followup?3:WORKERS},worker));
      if (followup) {
        const outcomes:Record<string,number>={};
        for (const row of rows) outcomes[row.followup]=(outcomes[row.followup]??0)+1;
        return reply({ok:!outcomes.save_failed,day,checked:rows.length,outcomes,remaining:pending.length},outcomes.save_failed?502:200);
      }
      if (preview) {
        const r=rows[0];
        return reply({ok:true,day,id:r.camera_device_id,reached:r.reached,reason:r.reason,status:r.sd_status,
          totalMb:r.total_mb,recordedS:r.recorded_s,channels:r.audit.channels,unknown:r.audit.unknown,saved:false});
      }
      const { error: saveError } = await db.rpc('cos_sd_save_v1', { p_day: day, p_rows: rows.map(({ plan: _p, ...r }: any) => r) });
      if (saveError) return reply({ ok: false, error: 'save_failed', detail: saveError.message }, 502);
      const plans = rows.filter(r => r.plan).map(r => ({ camera_device_id: r.camera_device_id, unit_key: r.unit_key, camera: r.camera, plan: r.plan }));
      const { data: planned } = plans.length ? await db.rpc('cos_sched_plan_save_v1', { p_rows: plans }) : { data: 0 };
      return reply({ ok: true, day, checked: rows.length, reached: rows.filter(r => r.reached).length, recorders: rows.filter(r => r.audit.channels).length, remaining:pending.length, plans: planned ?? 0, ms: Date.now() - started });
    }
    if (action === 'autofix') {
      // v31 (30 Dec 2026, James: "you trigger it to fix all that stuff"): COS works on last night's card and recording
      // problems by itself, 5:00 to 10:59 AM Central. One look at 5:00 (restarts nothing), restart once through
      // cos-camera-restart (from 7:00), read again; then fixed, or "Somebody needs to physically look at this unit" with why.
      const hour = centralHour(Date.now());
      if (body.force !== true && (hour < FIRST_HOUR || hour > LAST_HOUR)) return reply({ ok: true, idle: true, hour });
      let rep: any;
      try { rep = await report(db, day).then(r => withFollowups(db, r)); } catch { return reply({ ok: false, error: 'report_failed' }, 502); }
      if (!rep.followups) return reply({ ok: false, error: 'followups_unavailable' }, 503);
      const seeds = seedRows(rep.cameras ?? [], rep.scheduled);
      const seeded = seeds.length ? await db.rpc('cos_sd_autofix_seed_v1', { p_day: day, p_rows: seeds }) : { data: 0, error: null };
      if (seeded.error) return reply({ ok: false, error: 'seed_failed' }, 502);
      const open = await db.rpc('cos_sd_autofix_open_v1', { p_day: day, p_limit: 30 });
      if (open.error || !Array.isArray(open.data)) return reply({ ok: false, error: 'open_failed' }, 502);
      const due = (open.data as FixRow[]).filter(f => dueNow(f, hour));
      if (!due.length) return reply({ ok: true, day, seeded: seeded.data ?? 0, worked: 0, waiting: open.data.length });
      let all: Target[];
      try { all = await roster(db, day); } catch { return reply({ ok: false, error: 'targets_failed' }, 502); }
      const byId = new Map(all.map(t => [t.camera_device_id, t]));
      const { data: cred } = await db.rpc('get_camera_playback_secrets');
      const c0 = Array.isArray(cred) ? cred[0] : cred;
      if (!c0?.username) return reply({ ok: false, error: 'no stored camera login' }, 503);
      const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
      const { data: hintRows } = await db.from('camera_login_hints').select('camera_device_id, password_index');
      const hints = new Map(((hintRows ?? []) as any[]).map(h => [Number(h.camera_device_id), Number(h.password_index)]));
      const recPass = (id: number) => { const k = hints.get(id) ?? 0; return k === 0 ? c0.password : ((c0.alt_passwords ?? [])[k - 1] ?? c0.password); };
      const started = Date.now(), done: Record<string, number> = {}, busy = new Set<string>();
      const pending = [...due];
      const set = async (f: FixRow, st: { state: string; note?: string; why?: string }, restarted = false, answer: string | null = null) => {
        await db.rpc('cos_sd_autofix_set_v1', { p_id: f.id, p_state: st.state, p_note: st.note ?? null, p_why: st.why ?? null, p_restarted: restarted, p_answer: answer });
        done[st.state] = (done[st.state] ?? 0) + 1;
      };
      const work = async (f: FixRow) => {
        const t = byId.get(f.camera_device_id);
        if (!t || t.placement !== 'FIELD') return set(f, { state: 'skipped', note: 'No longer in the field.' });
        const now = Date.now(), nowS = Math.floor(now / 1000);
        const since = f.state === 'restarting' && f.restarted_at ? Math.floor(Date.parse(f.restarted_at) / 1000) + 60 : nowS - 1800;
        const look = await lookNow(t, c0.username, passes, recPass(t.camera_device_id), since, nowS);
        const step = decide(f, look, now, centralHour(now));
        if (!step.restart) return set(f, step);
        await set(f, { state: 'restart_due' });
        let status = 0, answer: any = null;
        try {
          const r = await fetch(URL_ + '/functions/v1/cos-camera-restart?forceFunctionRegion=us-east-1', { method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-camera-cron-secret': secret as string, Authorization: 'Bearer ' + SERVICE },
            body: JSON.stringify({ action: 'restart', auto: true, camera_id: f.camera_device_id, unit: t.unit_key }), signal: AbortSignal.timeout(60000) });
          status = r.status; answer = await r.json().catch(() => null);
        } catch { status = 0; answer = null; }
        const next = afterRestart(f, status, answer);
        return set(f, next, next.state === 'restarting', String(answer?.state ?? answer?.code ?? status));
      };
      const worker = async () => {
        while (Date.now() - started < BUDGET_MS) {
          const i = pending.findIndex(f => !busy.has(byId.get(f.camera_device_id)?.host ?? 'none:' + f.id));
          if (i < 0) return;
          const [f] = pending.splice(i, 1), host = byId.get(f.camera_device_id)?.host ?? 'none:' + f.id;
          busy.add(host);
          try { await work(f); } catch { done.error = (done.error ?? 0) + 1; } finally { busy.delete(host); }
        }
      };
      await Promise.all(Array.from({ length: 3 }, worker));
      return reply({ ok: true, day, seeded: seeded.data ?? 0, worked: Object.values(done).reduce((a, b) => a + b, 0), states: done, left: pending.length, ms: Date.now() - started });
    }
    if (action === 'gaps') {
      const { data: targets, error } = await db.rpc('cos_sd_gap_targets_v1', { p_day: day, p_limit: BATCH });
      if (error) return reply({ ok: false, error: 'targets_failed' }, 502);
      const ids=new Set((targets??[]).map((t:any)=>t.camera_device_id));
      const list=(await roster(db,day)).filter(t=>ids.has(t.camera_device_id)&&allowed(t)&&t.audit?.serial===t.serial&&t.audit?.product===t.product);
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
      const worker = async () => { while (i < list.length && Date.now() - started < BUDGET_MS) { const t = list[i++]; const g = await gapsFor(t, day, c0.username, passes, recPass(t.camera_device_id)); if (g) rows.push(g); } };
      await Promise.all(Array.from({ length: WORKERS }, worker));
      const { data: saved, error: e2 } = await db.rpc('cos_sd_gaps_save_v1', { p_day: day, p_rows: rows });
      if (e2) return reply({ ok: false, error: 'save_failed', detail: e2.message }, 502);
      return reply({ ok: true, day, read: rows.filter(r => r.gaps).length, failed: i-rows.length, saved, ms: Date.now() - started });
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
      const daily=await report(db,day).then(r=>withFollowups(db,r)).then(r=>withLowered(db,r)).catch(()=>null);
      if (!daily) return reply({ ok: false, error: 'report_failed' }, 502);
      if (daily.mailed && body.force !== true) return reply({ ok: true, day, already: true });
      if (!(daily.cameras ?? []).length) return reply({ ok: false, day, error: 'nothing_checked' }, 409);
      const { data: sched } = await db.rpc('cos_sched_report_v1');
      const mail = mailFor(daily, TO, (sched as any) ?? null);
      const id = await sendGmail(mail, 'sd-' + day);
      await db.rpc('cos_sd_mail_mark_v1', { p_day: day, p_gmail: id, p_counts: daily.counts });
      return reply({ ok: true, day, gmail: id, counts: daily.counts });
    }
    return reply({ error: 'Invalid request' }, 400);
  }

  if (action !== 'read' && action !== 'schedule') return reply({ error: 'The request could not be read.' }, 400);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
  let who: {id: string; name: string} | null = null;
  try { who = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  if (!who) return reply({ error: 'The SD card report is for COS Owner and IT accounts.' }, 403);
  if (action === 'schedule') {
    // "Tech scheduled" (29 Dec 2026): Owner or IT marks a unit until a date, or clears it. Nothing at the camera.
    const unit = typeof body.unit === 'string' ? body.unit.trim().slice(0, 80) : '';
    const until = body.until === null ? null : typeof body.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.until) ? body.until : undefined;
    if (!unit || until === undefined) return reply({ error: 'Pick a unit and a date.' }, 400);
    const note = typeof body.note === 'string' ? body.note.slice(0, 300) : null;
    const { data: saved, error } = await db.rpc('cos_sd_schedule_set_v1', { p_unit: unit, p_until: until, p_note: note, p_by: who.id, p_name: who.name });
    if (error) return reply({ error: /60 days|today/.test(error.message) ? 'Pick a date from today to 60 days out.' : 'It could not be saved. Try again.' }, 400);
    return reply(saved);
  }
  if (body.day !== undefined && (!askedDay || !Number.isFinite(Date.parse(askedDay)) ||
      new Date(Date.parse(askedDay)).toISOString().slice(0,10)!==askedDay || askedDay>=centralDay(Date.now())))
    return reply({error:'Use a completed Central recording day.'},400);
  const data=await report(db,askedDay??centralDay(Date.now(),-1)).then(r=>withFollowups(db,r)).then(r=>withLowered(db,r)).catch(()=>null);
  if (!data) return reply({ error: 'The SD card report is unavailable right now.' }, 503);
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

