// cos-camera-desk: the unit card's Camera Desk (James, 11 Dec 2026: "make a tool that will help you get into the camera,
// read info on the interface that i ask for, and pull video clips if requested" -> "a", incident pulls first).
// COS Owner and IT only, checked on their own sign-in (verify_jwt off, as cos-helios-speaker-check).
// Alibi cameras only (VCC records, model ALI-*). READ-ONLY at the camera: LAPI login PUT, GET DeviceInfo, GET record
// search, and RTSP DESCRIBE/SETUP/PLAY/TEARDOWN on the replay stream. No camera setting is ever written.
// The camera login comes from get_camera_playback_secrets on the server and is never sent to the app.
// Actions:
//   cameras {unit}                      -> the unit's Alibi cameras (id, name, model, port)
//   info    {camera_id}                 -> model, firmware, serial, and whether the serial matches COS
//   search  {camera_id, begin, end}     -> recorded segments (continuous / motion) on the camera's SD card, max 24 h
//   clip    {camera_id, begin, seconds} -> MP4 of the recording, max 55 s, saved privately, link for 7 days
//                                          (fast replay first, normal speed if the camera refuses it; real picture size)
//   clips   {unit}                      -> clips already pulled for this unit (last 30 days), fresh 2-hour links
//   requests {}                         -> footage requests (clips pulled under a request name, last 60 days), 7-day links
//   clip also takes {case}: the footage request the clip belongs to (James, 12 Dec 2026: "an area where I can
//   investigate"); saved as case_label 'req:<name>'. Without it the clip is a plain Camera Desk pull, as before.
//   clip also takes {to}: 'phone' sends the MP4 straight back and keeps nothing (James, 13 Dec 2026: "use the person's
//   phone to offload things and not the program itself. I don't want to keep anything unless we have to and then we use
//   Drive"); 'drive' saves it in his Google Drive, folder "COS Footage" / <request name>, and lists it under the request.
//   Without {to} the old behaviour (private storage, 7-day link) stays for phones still on the old screen.
//   look    {want, frames:[{key,jpeg}]} -> scores 0-100 per still against what the person is looking for (13 Dec 2026, James:
//                                          "guy stealing a box. Cos would look for that in the footage"). Up to 8 stills,
//                                          made on the phone; nothing is kept. Claude if ANTHROPIC_API_KEY is set, else OpenAI.
//   alarms  {site, also?:[...], hours?}  -> the site's Watchful alarms and what was done about each (police called, guard,
//                                          talk-down, keyholder), newest first, up to 72 h (13 Dec 2026, James: "Mario trying to
//                                          figure out if we dispatched on them ... I need to be able to get it"). READ ONLY in
//                                          Watchful (GET), nothing kept. Answers {site, alarms} or {maybe:[sites]} to choose.
// The camera allows one playback session at a time, so one clip per request.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { CAM_PORTS, get, guarded, INFO, login, REC_CHANNELS, recSearch, SEARCH } from './camera.ts';
import { pullClip, toMp4 } from './clip.ts';
import { avcSize, hevcSize } from './sps.ts';
import { cleanFrames, cleanWant, lookFor, lookForClaude } from './look.ts';
import { alarmWindow, pickSite, siteAlarms, watchfulSites } from './alarms.ts';
import { cameraFailure } from './errors.ts';
import { issue, readReceipt, checkedFile, fitsCase, attachmentName, attachmentInfo, digest } from './receipt.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const BUCKET = 'incident-review';
const MAX_CLIP_S = 55, MAX_SEARCH_S = 24 * 3600;
/** A footage request's name: letters, digits and simple punctuation, at most 80 characters. */
const caseName = (v: unknown) => String(v ?? '').replace(/[^\p{L}\p{N} .,#&()/:'-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const norm = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function headers(request: Request): Headers {
  const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const origin = request.headers.get('Origin');
  if (origin && ORIGINS.has(origin)) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Access-Control-Allow-Headers', 'authorization, content-type, x-cos-receipt, x-cos-label, x-cos-case');
    h.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    h.set('Access-Control-Expose-Headers', 'x-clip');
    h.set('Vary', 'Origin');
  }
  return h;
}

type Who = { id: string; email: string; role: "owner" | "it" | "check" };
/** Owner and IT only, active, not archived. */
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
  return ok ? { id: u.id, email: typeof u.email === 'string' ? u.email.slice(0, 200) : '', role: p.role } : null;
}

type Cam = { id: number; unit_key: string; device_name: string; device_model: string | null; device_serial: string | null; public_ip: string | null; source_metadata: any; activation_state: string | null };
const COLS = 'id, unit_key, device_name, device_model, device_serial, public_ip, source_metadata, activation_state';
const alibi = (c: Cam) => /^ALI-/i.test(String(c.device_model ?? '')) && c.activation_state !== 'deactivated';
/** 12 Dec 2026 (James: Ranger 001 "won't let me pull clips"): the web port COS knows for this camera, the same one the
 *  video wall uses (app_private.cos_camera_port_v1 via cos_wall_targets_v1): 80 on Rangers, 81 on recorders, else
 *  the .14-.17 rule. The old guess sent Ranger 001 to 1400. */
async function knownPort(db: any, id: number): Promise<number | null> {
  const { data } = await db.rpc('cos_wall_targets_v1', { p_limit: 1, p_camera: id });
  const p = Number((data ?? [])[0]?.port);
  return CAM_PORTS.includes(p) ? p : null;
}
/** Video port: 554 behind a low web port (80 / 81), else the web port + 54 (1454 ...). */
const rtspPort = (web: number) => web < 1000 ? 554 : web + 54;
/* Recorders (ALI-NR*, web port 81; James 12 Dec 2026: "Fix all rangers and all nvr"). The Spotters whose cameras record
   to a recorder get one Desk entry per recorder channel. Its id is 1,000,000 + recorder id x 100 + channel, so the app
   needs no change; the clip is saved under the recorder. Replay: /c<ch>/b<begin>/e<end>/replay/ on 554 (tested on
   Solarspotter 285's recorder: 1080p H.264). Record search: /LAPI/V1.0/Channels/<ch>/... as the SD check reads it. */
const isRecorder = (c: Cam) => /^ALI-NR/i.test(String(c.device_model ?? ''));
const chanId = (rec: number, ch: number) => 1_000_000 + rec * 100 + ch;
const fromChanId = (id: number) => id >= 1_000_000 ? { rec: Math.floor((id - 1_000_000) / 100), ch: (id - 1_000_000) % 100 } : { rec: id, ch: 0 };
function address(c: Cam, known: number | null = null) {
  const host = String(c.source_metadata?.publicIp || c.public_ip || '').replace('/32', '');
  const port = known ?? Number(String(c.source_metadata?.localIp ?? '').split('.').pop()) * 100;
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) throw new Error('COS has no IP address for this camera.');
  if (!CAM_PORTS.includes(port)) throw new Error('COS has no port for this camera.');
  return { host, port };
}

/** Sign in to a recorder: the saved password it is known to take (camera_login_hints) if any, else the stored one and
 *  then its spares, one try each and only after a refusal. */
async function recSignIn(db: any, id: number, host: string, port: number) {
  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) throw new Error('no stored camera login');
  const all = [c0.password, ...((c0.alt_passwords ?? []) as string[])];
  const { data: hint } = await db.from('camera_login_hints').select('password_index').eq('camera_device_id', id).maybeSingle();
  const list = (hint ? [all[Number(hint.password_index)]] : all).filter((x, i, a) => !!x && a.indexOf(x) === i);
  let last: unknown = null;
  for (const pw of list) {
    try { return await login(guarded(host), host, port, c0.username, pw); }
    catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
  }
  throw last ?? new Error('login refused');
}

/* Google Drive, on the Operations Manager's own Google account (the same sign-in the Tech Check handoff archive uses).
   Only folders and files this app made are used: "COS Footage" (appProperties cos=footage-root), one folder per request. */
async function driveToken(): Promise<string> {
  const c = ['TECHCHECK_GOOGLE_CLIENT_ID', 'TECHCHECK_GOOGLE_CLIENT_SECRET', 'TECHCHECK_GOOGLE_REFRESH_TOKEN'].map(n => String(Deno.env.get(n) || ''));
  if (c.some(v => !v)) throw new Error('drive: Google is not connected in COS.');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c[0], client_secret: c[1], refresh_token: c[2], grant_type: 'refresh_token' }), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error('drive: the Google connection needs reconnecting.');
  return j.access_token;
}
async function driveApi(tok: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: 'Bearer ' + tok, ...(init.headers || {}) }, signal: AbortSignal.timeout(60000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('drive: Google Drive answered ' + r.status + '.');
  return j;
}
async function driveFolder(tok: string, name: string, parent: string | null, prop: Record<string, string>) {
  const q = [`mimeType='application/vnd.google-apps.folder'`, `trashed=false`, ...Object.entries(prop).map(([k, v]) => `appProperties has { key='${k}' and value='${v.replace(/'/g, "\\'")}' }`)];
  if (parent) q.push(`'${parent}' in parents`);
  const found = await driveApi(tok, 'https://www.googleapis.com/drive/v3/files?fields=files(id)&pageSize=1&q=' + encodeURIComponent(q.join(' and ')));
  if (found.files?.[0]?.id) return found.files[0].id as string;
  const made = await driveApi(tok, 'https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', appProperties: prop, ...(parent ? { parents: [parent] } : {}) }) });
  return made.id as string;
}
async function driveSave(mp4: Blob, fileName: string, request: string, exactKey?: string) {
  const tok = await driveToken();
  const root = await driveFolder(tok, 'COS Footage', null, { cos: 'footage-root' });
  const sub = await driveFolder(tok, request, root, { cos: 'footage-request', req: request.slice(0, 100) });
  if(exactKey) {
    const found=await driveApi(tok,'https://www.googleapis.com/drive/v3/files?fields=files(id,webViewLink,size,sha256Checksum)&pageSize=1&q='+encodeURIComponent(`'${sub}' in parents and trashed=false and appProperties has { key='cosExact' and value='${exactKey}' }`));
    if(found.files?.[0]?.id){
      const saved=found.files[0];
      if(Number(saved.size)!==mp4.size||saved.sha256Checksum!==exactKey.split('-')[0])throw new Error('drive: saved bytes no longer match.');
      return {id:String(saved.id),link:saved.webViewLink || 'https://drive.google.com/file/d/'+saved.id+'/view'};
    }
  }
  const b = 'cos_' + crypto.randomUUID();
  const meta = JSON.stringify({ name: fileName, parents: [sub], mimeType: 'video/mp4', ...(exactKey ? {appProperties:{cosExact:exactKey}} : {}) });
  const body = new Blob(['--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + b + '\r\nContent-Type: video/mp4\r\n\r\n', mp4, '\r\n--' + b + '--']);
  const f = await driveApi(tok, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink,size,sha256Checksum', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body });
  if(exactKey && (Number(f.size)!==mp4.size||f.sha256Checksum!==exactKey.split('-')[0]))throw new Error('drive: saved bytes not yet confirmed.');
  return { id: f.id as string, link: (f.webViewLink as string) || 'https://drive.google.com/file/d/' + f.id + '/view' };
}

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'The Camera Desk is unavailable.' }, 503);
  let body: Record<string, unknown> = {};
  const rawAction=new URL(request.url).searchParams.get('deskFile');
  if (rawAction==='keep' || rawAction==='attach') body={action:rawAction+'-file'};
  else try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const action = String(body.action ?? '');
  const reference = crypto.randomUUID();
  const diagnostic = (code: string, status: number, cameraId?: number) => {
    const time = (key: string) => Number.isFinite(Number(body[key])) ? Math.floor(Number(body[key])) : undefined;
    console.warn(JSON.stringify({event: 'COS_CAMERA_DESK_FAILURE', reference, action: ['alarms','requests','cameras','clips','search','clip','info','look'].includes(action) ? action : 'unknown',
      cameraId, begin: time('begin'), end: time('end'), seconds: time('seconds'), code, status}));
  };
  const failed = (code: string, error: string, status = 502, cameraId?: number) => { diagnostic(code, status, cameraId); return reply({error, code, reference}, status); };
  const failedCamera = (e: unknown, id: number) => { const f = cameraFailure(e); return failed(f.code, f.message, 502, id); };
  // the server-held check key may call 'look' and 'alarms' only (for checks; neither reaches a camera)
  const cronKey = request.headers.get('x-camera-cron-secret');
  let who: Who | null = null;
  if (cronKey && (action === 'look' || action === 'alarms')) {
    const { data: ok } = await db.rpc('verify_camera_health_cron_secret', { candidate: cronKey });
    if (ok !== true) return reply({ error: 'Forbidden' }, 403);
    who = { id: 'check', email: 'check', role: 'check' };
  } else {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
    try { who = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
    if (!who) return reply({ error: 'The Camera Desk is for COS Owner and IT accounts.' }, 403);
  }

  // Exact-file uploads and case attachments use the existing authenticated actor.
  // No camera login, camera request, new sharing permission or public URL.
  const uuid=(v:unknown):v is string=>typeof v==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
  const actor=who;
  const caseOwner=async()=>{
    if(actor.role!=="owner")return false;
    const {data,error}=await db.from('cos_investigator_owner').select('user_id').eq('user_id',actor.id).maybeSingle();
    return !error && data?.user_id===actor.id;
  };
  const caseRow=async (id:string)=>{
    const {data,error}=await db.from('cos_investigations').select('id,title,work,status').eq('id',id).eq('owner_id',actor.id).maybeSingle();
    return error?null:data;
  };
  if(action==='file-cases' || action==='case-attachments' || action==='attach-file' || action==='keep-file'){
    if(action!=='keep-file' && !await caseOwner()) return reply({error:'Private owner access required.'},403);
    if(action==='case-attachments'){
      if(!uuid(body.id) || !await caseRow(body.id)) return reply({error:'Case unavailable.'},404);
      const prefix=body.id+'/desk-attachments';
      const bucket=db.storage.from('cos-investigations');
      const {data,error}=await bucket.list(prefix,{limit:500,sortBy:{column:'name',order:'asc'}});
      if(error || (data||[]).length>=500) return reply({error:'Attachment list could not be fully read.'},503);
      const rows=(data||[]).flatMap(x=>{const meta=attachmentInfo(x.name);return meta?[{...meta,path:prefix+'/'+x.name}]:[];});
      const {data:signed,error:err}=rows.length?await bucket.createSignedUrls(rows.map(x=>x.path),900):{data:[],error:null};
      if(err || (signed||[]).filter(x=>x.signedUrl).length!==rows.length) return reply({error:'Attachments could not all be opened. Refresh and try again.'},503);
      const urls=new Map((signed||[]).map(x=>[x.path,x.signedUrl]));
      return reply({attachments:rows.map(({path,...r})=>({...r,url:urls.get(path)}))});
    }
    const receipt=await readReceipt(SERVICE,String(action==='file-cases'?body.receipt:request.headers.get('x-cos-receipt')||''),who.id);
    if(!receipt) return reply({error:'This video receipt is expired or does not match your COS sign-in. Save the downloaded file to your device.'},400);
    if(action==='file-cases'){
      const {data,error}=await db.from('cos_investigations').select('id,title,work,status').eq('owner_id',actor.id).order('updated_at',{ascending:false}).limit(500);
      if(error || (data||[]).length>=500) return reply({error:'Case list could not be fully read.'},503);
      return reply({cases:(data||[]).filter(x=>x.status!=='cancelled'&&fitsCase(x.work,receipt)).map(x=>({id:x.id,title:x.title}))});
    }
    const caseId=request.headers.get('x-cos-case');
    if(action==='attach-file'){
      if(!uuid(caseId)) return reply({error:'Choose an investigation.'},400);
      const job=await caseRow(caseId);
      if(!job || job.status==='cancelled' || !fitsCase(job.work,receipt)) return reply({error:'This camera or recording time is outside the verified case.'},409);
    }
    const file=await checkedFile(request,receipt);
    if(!file) return reply({error:'The uploaded video did not match the retrieved camera file.'},400);
    if(action==='attach-file'){
      const path=caseId+'/desk-attachments/'+attachmentName(receipt);
      const bucket=db.storage.from('cos-investigations');
      const put=await bucket.upload(path,file,{contentType:'video/mp4',upsert:false});
      if(put.error){
        // An earlier successful upload can have lost its reply. Only accept the
        // exact deterministic path after confirming the existing bytes.
        const existing=await bucket.download(path);
        if(existing.error||!existing.data||existing.data.size!==file.size||
          await digest(await existing.data.arrayBuffer())!==receipt.sha)
          return reply({error:'Could not attach this video. Try again.'},503);
      }
      return reply({attached:true,caseId,sha:receipt.sha});
    }
    let label=''; try { label=caseName(decodeURIComponent(request.headers.get('x-cos-label')||'')); } catch { return reply({error:'Invalid request name.'},400); }
    const req=label || caseName(receipt.unit+' '+new Date(receipt.begin*1000).toISOString().slice(0,10));
    const safe=(v:string)=>v.replace(/[^A-Za-z0-9_.-]+/g,'_');
    const exactKey=receipt.sha+'-'+receipt.cameraId+'-'+receipt.begin;
    try {
      const saved=await driveSave(file,safe(receipt.camera)+'_'+receipt.begin+'.mp4',req,exactKey);
      const path='drive:'+saved.id+'/'+safe(receipt.unit);
      const {data:known,error:lookup}=await db.from('incident_review_clips').select('id').eq('path',path).limit(1);
      if(lookup || !known?.length){
        const {error}=await db.from('incident_review_clips').insert({camera_device_id:receipt.sourceId,camera:receipt.camera,
          begin_unix:receipt.begin,seconds:receipt.seconds,path,bytes:receipt.bytes,signed_url:saved.link,
          case_label:'req:'+req,requested_by:who.id,requested_by_email:who.email});
        if(error) return reply({error:'Drive saved the file but COS could not record it in history. Retry to record the same file.'},503);
      }
      return reply({cameraId:receipt.cameraId,camera:receipt.camera,begin:receipt.begin,seconds:receipt.seconds,
        bytes:receipt.bytes,case:req,url:saved.link,drive:true,sha:receipt.sha});
    } catch {return reply({error:'Could not confirm the Drive save. Try again with the same file.'},502);}
  }

  // ---- Watchful alarms for a site (13 Dec 2026) ----
  if (action === 'alarms') {
    const asked = [body.site, ...(Array.isArray(body.also) ? body.also : [])].map((v) => String(v ?? '').slice(0, 160)).filter((v) => v.trim()).slice(0, 6);
    const pickedId = typeof body.site_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.site_id) ? body.site_id : '';
    const range = alarmWindow(body);
    if (!range) return reply({error: 'Pick a Watchful time window in the past, no longer than 72 hours.'}, 400);
    const hours = (range.end - range.begin) / 3600;
    if (!asked.length && !pickedId) return reply({ error: 'Pick a customer or unit first.' }, 400);
    try {
      const sites = await watchfulSites();
      const found = pickedId ? { site: sites.find((x) => x.id === pickedId) ?? null, maybe: [] } : pickSite(sites, asked);
      if (!found.site) return reply({ site: null, maybe: found.maybe, alarms: [], range, complete: false, truncated: false, hours });
      const read = await siteAlarms(found.site, range);
      return reply({ site: found.site, hours, ...read, source: 'watchful_incident_records', eventsIncluded: false, clipsIncluded: false, readAt: new Date().toISOString() });
    } catch (e) {
      return failed('WATCHFUL_READ_FAILED', 'Watchful could not be read. Its incident records and dispatch status have not been verified.');
    }
  }

  // ---- look for it (13 Dec 2026) ----
  if (action === 'look') {
    const want = cleanWant(body.want);
    if (want.length < 3) return reply({ error: 'Say what you are looking for, like "man carrying a box".' }, 400);
    const frames = cleanFrames(body.frames);
    if (typeof frames === 'string') return reply({ error: frames }, 400);
    const claudeKey = Deno.env.get('ANTHROPIC_API_KEY') ?? '', openaiKey = Deno.env.get('OPENAI_API_KEY') ?? '';
    if (!claudeKey && !openaiKey) return reply({ error: 'Look for it needs an AI key on COS. The Owner can add one (ANTHROPIC_API_KEY or OPENAI_API_KEY) in Tech Check, Edge Functions, Secrets.' }, 503);
    try {
      const results = claudeKey
        ? await lookForClaude(want, frames, claudeKey, Deno.env.get('FOOTAGE_LOOK_CLAUDE_MODEL') || 'claude-sonnet-5-5')
        : await lookFor(want, frames, openaiKey, Deno.env.get('FOOTAGE_LOOK_MODEL') || Deno.env.get('ONSITE_VISION_MODEL') || 'gpt-5.6-sol');
      return reply({ results });
    }
    catch (e) { console.error('look failed', String((e as Error)?.message || e).slice(0, 400)); return reply({ error: 'COS could not look at these pictures right now. Try again in a minute.' }, 502); }
  }

  // ---- footage requests (12 Dec 2026) ----
  if (action === 'requests') {
    const since = new Date(Date.now() - 60 * 86400_000).toISOString();
    const { data: rows, error } = await db.from('incident_review_clips').select('id, created_at, camera_device_id, camera, begin_unix, seconds, path, bytes, requested_by_email, case_label, signed_url')
      .like('case_label', 'req:%').gte('created_at', since).order('created_at', { ascending: false }).limit(400);
    if (error) return reply({ error: 'Footage requests unavailable right now.' }, 503);
    const list = rows ?? [];
    const stored = list.filter(r => !String(r.path).startsWith('drive:'));
    const { data: signed } = stored.length ? await db.storage.from(BUCKET).createSignedUrls(stored.map(r => r.path), 7 * 86400) : { data: [] };
    const urlOf = new Map((signed ?? []).filter((x: any) => x?.signedUrl).map((x: any) => [x.path, x.signedUrl]));
    const clips = [];
    for (const r of list) {
      // a clip kept in Drive: its Drive link (path drive:<file id>/<unit>)
      const drive = String(r.path).startsWith('drive:');
      const url = drive ? (r as any).signed_url : urlOf.get(r.path);
      const unit = (drive ? String(r.path).split('/')[1] : String(r.path).split('/')[1])?.replace(/_/g, ' ') ?? '';
      if (url) clips.push({ id: r.id, at: r.created_at, cameraId: r.camera_device_id, camera: r.camera, begin: r.begin_unix, seconds: r.seconds, bytes: r.bytes,
        by: r.requested_by_email || null, url, case: String(r.case_label).slice(4), unit, drive });
    }
    return reply({ clips });
  }

  // ---- by unit ----
  if (action === 'cameras' || action === 'clips') {
    const unit = norm(body.unit);
    if (!unit || unit.length > 80) return reply({ error: 'Which unit?' }, 400);
    const { data, error } = await db.from('camera_devices').select(COLS).not('unit_key', 'is', null).limit(5000);
    if (error) return reply({ error: 'Camera list unavailable right now.' }, 503);
    const cams = ((data ?? []) as Cam[]).filter(c => norm(c.unit_key) === unit && alibi(c))
      .sort((a, b) => String(a.source_metadata?.localIp ?? '').localeCompare(String(b.source_metadata?.localIp ?? '')));
    if (action === 'cameras') {
      const ports = await Promise.all(cams.map(c => knownPort(db, c.id).catch(() => null)));
      const out: { id: number; name: string; model: string | null; port: number | null; discoveryWarning?: string }[] = [];
      for (let i = 0; i < cams.length; i++) {
        const c = cams[i], port = ports[i] ?? (Number(String(c.source_metadata?.localIp ?? '').split('.').pop()) * 100 || null);
        if (!isRecorder(c)) { out.push({ id: c.id, name: c.device_name, model: c.device_model, port }); continue; }
        // a recorder: one entry per channel that has a camera (one sign-in, read only); channel 1 alone if it cannot be read
        let chans: number[] = [], discoveryWarning = '';
        try {
          const { host } = address(c, port);
          const s = await recSignIn(db, c.id, host, port ?? 81);
          chans = (((await get(s, REC_CHANNELS)).json?.Data?.DeviceInfos ?? []) as any[])
            .filter(x => String(x?.SerialNumber ?? '').trim()).map(x => Number(x.ID)).filter(n => n >= 1 && n <= 32);
        } catch (e) { diagnostic(cameraFailure(e).code, 200, c.id); discoveryWarning = 'The recorder channel list could not be read. Only channel 1 is available to try; the other channels have not been searched.'; }
        if (!chans.length && !discoveryWarning) discoveryWarning = 'The recorder did not identify its connected channels. Only channel 1 is available to try; the other channels have not been searched.';
        for (const n of chans.length ? chans : [1]) out.push({ id: chanId(c.id, n), name: c.device_name + ' · Cam ' + n, model: c.device_model, port, ...(discoveryWarning ? {discoveryWarning} : {}) });
      }
      return reply({ cameras: out });
    }
    if (!cams.length) return reply({ clips: [] });
    const since = new Date(Date.now() - 30 * 86400_000).toISOString();
    const { data: rows, error: e2 } = await db.from('incident_review_clips').select('id, created_at, camera_device_id, camera, begin_unix, seconds, path, bytes, requested_by_email, case_label')
      .in('camera_device_id', cams.map(c => c.id)).gte('created_at', since).order('created_at', { ascending: false }).limit(40);
    if (e2) return reply({ error: 'Saved clips unavailable right now.' }, 503);
    // one signing call for every clip (was one call per clip, up to 40 in a row)
    const list = rows ?? [];
    const { data: signed } = list.length ? await db.storage.from(BUCKET).createSignedUrls(list.map(r => r.path), 7200) : { data: [] };
    const urlOf = new Map((signed ?? []).filter((x: any) => x?.signedUrl).map((x: any) => [x.path, x.signedUrl]));
    const clips = [];
    for (const r of list) {
      const url = urlOf.get(r.path);
      if (url) clips.push({ id: r.id, at: r.created_at, cameraId: r.camera_device_id, camera: r.camera, begin: r.begin_unix, seconds: r.seconds, bytes: r.bytes, by: r.requested_by_email || null, url, case: /^req:/.test(String(r.case_label ?? '')) ? String(r.case_label).slice(4) : null });
    }
    return reply({ clips });
  }

  // ---- by camera ----
  const asked = Number(body.camera_id);
  if (!(asked > 0)) return reply({ error: 'Which camera?' }, 400);
  const { rec: id, ch: askedCh } = fromChanId(asked);
  const { data: c } = await db.from('camera_devices').select(COLS).eq('id', id).maybeSingle();
  if (!c || !alibi(c as Cam)) return reply({ error: 'The Camera Desk works on Alibi cameras in COS only.' }, 404);
  const cam = c as Cam;
  const recorder = isRecorder(cam), ch = recorder ? (askedCh || 1) : 0;
  const camName = recorder ? cam.device_name + ' · Cam ' + ch : cam.device_name;
  let addr: { host: string; port: number };
  try { addr = address(cam, await knownPort(db, id).catch(() => null)); } catch (e) { return reply({ error: (e as Error).message }, 409); }
  const { data: cred } = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if (!c0?.username) return reply({ error: 'COS has no stored camera login.' }, 503);
  // The stored password, then its spares (Rangers refuse the first one), one try each and only after a refusal,
  // as the video wall does, so a camera never sees more than three wrong passwords from one request.
  const passwords = [c0.password, ...((c0.alt_passwords ?? []) as string[])].filter((x, i, a) => !!x && a.indexOf(x) === i);
  const refused = (m: string) => /login refused|-> 401|auth failed/i.test(m);
  async function signIn() {
    if (recorder) return await recSignIn(db, id, addr.host, addr.port);
    let last: unknown = null;
    for (const pw of passwords) {
      try { return await login(guarded(addr.host), addr.host, addr.port, c0.username, pw); }
      catch (e) { last = e; if (!refused(String((e as Error)?.message || e))) break; }
    }
    throw last ?? new Error('login refused');
  }

  if (action === 'info') {
    try {
      const s = await signIn();
      const d = (await get(s, INFO)).json?.Data ?? {};
      const serial = String(d.SerialNumber ?? '').trim();
      return reply({ camera: camName, address: addr.host + ':' + addr.port,
        model: d.DeviceModel ?? null, firmware: d.FirmwareVersion ?? null, hardware: d.HardwareVersion ?? null,
        serial: serial || null, serialMatches: !!serial && serial === String(cam.device_serial ?? '').trim(),
        manufacturer: d.Manufacturer ?? null, mac: d.MAC ?? d.Mac ?? null });
    } catch (e) { return failedCamera(e, asked); }
  }

  if (action === 'search') {
    const begin = Math.floor(Number(body.begin)), end = Math.floor(Number(body.end));
    if (!(begin > 1.7e9) || !(end > begin) || end - begin > MAX_SEARCH_S) return reply({ error: 'Pick a time window of 24 hours or less.' }, 400);
    try {
      const s = await signIn();
      const segs: { begin: number; end: number; motion: boolean }[] = [];
      let total = 0, complete = true;
      for (let b = begin; b < end; b += 6 * 3600) {           // six-hour asks keep each answer small
        const e = Math.min(end, b + 6 * 3600);
        const r = await get(s, recorder ? recSearch(ch) : SEARCH, `Begin=${b}&End=${e}`);
        if (r.http !== 200 || !r.json?.Data || (r.json.ResponseCode !== undefined && r.json.ResponseCode !== 0)) throw new Error('The camera would not list its recordings (HTTP ' + r.http + ').');
        const d = r.json.Data;
        if (!Array.isArray(d.RecordInfos) && d.Nums !== 0 && d.Total !== 0) throw new Error('The camera would not list its recordings (unreadable result).');
        if (Number(d.Total ?? d.Nums ?? 0) > (d.RecordInfos ?? []).length) complete = false;
        total += Number(d.Total ?? d.Nums ?? 0);
        // camera: RecordType 1 = all-day recording; recorder: 128 = normal, bit 4 (132) = motion
        for (const x of Array.isArray(d.RecordInfos) ? d.RecordInfos : []) {
          const xb = Number(x.Begin), xe = Number(x.End), rt = Number(x.RecordType);
          if (Number.isFinite(xb) && Number.isFinite(xe) && xb > 0 && xe > xb) segs.push({ begin: xb, end: xe, motion: recorder ? (rt & 4) !== 0 : rt !== 1 });
          else complete = false;
        }
      }
      segs.sort((a, b) => a.begin - b.begin);
      return reply({ camera: camName, begin, end, segments: segs, listed: segs.length, total, complete,
        warnings: complete ? [] : ['The camera returned only part of its recording list. Narrow the time window; missing entries have not been checked.'] });
    } catch (e) { return failedCamera(e, asked); }
  }

  if (action === 'clip') {
    const t = Math.floor(Number(body.begin));
    const seconds = Math.min(MAX_CLIP_S, Math.max(5, Math.floor(Number(body.seconds ?? 30))));
    if (!(t > 1.7e9) || t > Date.now() / 1000) return reply({ error: 'Pick a start time in the past.' }, 400);
    try {
      // Only the new Desk requests a signed exact-file receipt. Other legacy video
      // consumers keep their existing read path. A positive serial mismatch blocks
      // the retrieval; unavailable identity permits device-local playback only.
      let verifiedIdentity=false;
      if(body.to==='phone' && body.proof===true && cam.device_serial?.trim()){
        try {
          const s=await signIn();
          const d=(await get(s,INFO)).json?.Data ?? {};
          const serial=String(d.SerialNumber??'').trim();
          if(serial && serial!==cam.device_serial.trim())return failed('CAMERA_IDENTITY_MISMATCH','The camera identity does not match COS. Ask IT to verify the target.',409,asked);
          verifiedIdentity=!!serial;
          if(recorder && verifiedIdentity){
            const list=(await get(s,REC_CHANNELS)).json?.Data?.DeviceInfos;
            verifiedIdentity=Array.isArray(list)&&list.some(x=>Number(x.ID)===ch&&String(x.SerialNumber??'').trim());
          }
        } catch { verifiedIdentity=false; }
      }
      // 12 Dec 2026 (James: "It's slow"): ask for the recording as fast as the camera can send it (ONVIF replay, no rate
      // control). Solar Spotter 013 Cam 1: 15 s came back in 2.4 s instead of 15.6 s, same 121 frames. A camera that
      // refuses it, or sends nothing that way, is asked again at normal speed.
      const rp = rtspPort(addr.port);
      let r: Awaited<ReturnType<typeof pullClip>> | null = null;
      if (recorder) {
        const { data: hint } = await db.from('camera_login_hints').select('password_index').eq('camera_device_id', id).maybeSingle();
        const all = [c0.password, ...((c0.alt_passwords ?? []) as string[])];
        const list = (hint ? [all[Number(hint.password_index)]] : passwords).filter(Boolean);
        for (const pw of list) {
          // fast first (Solarspotter 285's recorder: 15 s in about 2 s of transfer), normal speed if that sends nothing
          r = await pullClip(addr.host, rp, `/c${ch}/b${t}/e${t + seconds}/replay/`, t, seconds, c0.username, pw, true, 30_000, true);
          if (!r.aus.length && !refused(r.stopReason)) r = await pullClip(addr.host, rp, `/c${ch}/b${t}/e${t + seconds}/replay/`, t, seconds, c0.username, pw, false, 70_000, true);
          if (!refused(r.stopReason)) break;
        }
      } else for (const pw of passwords) {
        r = await pullClip(addr.host, rp, '/media/record1', t, seconds, c0.username, pw, true, 25_000);
        if (!r.aus.length && !refused(r.stopReason)) r = await pullClip(addr.host, rp, '/media/record1', t, seconds, c0.username, pw, false, 40_000);
        if (!refused(r.stopReason)) break;
      }
      if (!r) throw new Error('login refused');
      if (refused(r.stopReason)) return failedCamera(r.stopReason, asked);
      if (!r.aus.length && /refused|timed? ?out|unreachable|connect/i.test(r.stopReason)) return failedCamera(r.stopReason, asked);
      /* 13 Dec 2026 (James, Helios 020: "This doesn't work"): the camera said yes to the replay and then sent nothing; the Wall
         gets no live picture from that unit either. That is the unit's router not passing video, not a missing recording. */
      if (!r.aus.length && /stopped sending/i.test(r.stopReason) && /200 OK/.test(r.playHead))
        return failed('CAMERA_VIDEO_TRANSFER_FAILED', 'The camera accepted playback but sent no usable video. The video connection or requested recording needs checking; this does not prove the recording is absent.', 502, asked);
      if (!r.aus.length || !r.sps || !r.pps || (r.hevc && !r.vps)) return failed('CAMERA_VIDEO_EMPTY', 'No usable recorded video was returned for that time. COS could not verify whether the issue is recording availability, stream format or transfer. Try a nearby recorded time or review the source player.', 502, asked);
      // 12 Dec 2026 (James: picture in a corner of a green box): the size comes from the stream's own header.
      // The replay's SDP has none, and the old 1920x1080 guess drew a 720x576 recording in the top-left corner.
      const [w, h] = (r.hevc ? hevcSize(r.sps) : avcSize(r.sps)) ?? [r.width, r.height];
      const mp4 = toMp4(r.aus, r.sps, r.pps, w, h, r.hevc ? r.vps : null, r.avcExtensions);
      // after toMp4, whose timing is smoothed (a recorder's frame clock jumps)
      const videoSeconds = Math.round(((r.aus[r.aus.length - 1].ts - r.aus[0].ts) / 90000) * 10) / 10;
      r.aus.length = 0;
      const safe = (v: string) => v.replace(/[^A-Za-z0-9_.-]+/g, '_');
      const meta = { cameraId: asked, camera: camName, unit:cam.unit_key, begin: t, seconds: videoSeconds, requestedSeconds: seconds, codec: r.hevc ? 'H.265' : 'H.264', size: `${w}x${h}`, bytes: mp4.size, case: caseName(body.case) || null };
      const to = String(body.to ?? '');
      if (to === 'phone') {
        // straight to the phone; nothing is kept
        const receipt=verifiedIdentity?await issue(SERVICE,{user:who.id,cameraId:asked,sourceId:id,camera:camName,unit:cam.unit_key,begin:t,seconds:videoSeconds,requestedSeconds:seconds,bytes:mp4.size},mp4):null;
        const hd = headers(request); hd.set('Content-Type', 'video/mp4'); hd.set('x-clip', encodeURIComponent(JSON.stringify({...meta,receipt})));
        return new Response(mp4, { status: 200, headers: hd });
      }
      if (to === 'drive') {
        const req = caseName(body.case) || (cam.unit_key + ' ' + new Date(t * 1000).toISOString().slice(0, 10));
        const local = new Date(t * 1000).toLocaleString('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).replace(/[\/, :]+/g, '-');
        let saved;
        try { saved = await driveSave(mp4, safe(camName) + '_' + local + '.mp4', req); }
        catch (e) { return reply({ error: String((e as Error).message).replace(/^drive: /, 'Could not save to Drive: ') }, 502); }
        await db.from('incident_review_clips').insert({ camera_device_id: id, camera: camName, begin_unix: t, seconds: videoSeconds, path: 'drive:' + saved.id + '/' + safe(cam.unit_key), bytes: mp4.size,
          signed_url: saved.link, case_label: 'req:' + req, requested_by: who.id, requested_by_email: who.email }).then(() => {}, () => {});
        return reply({ ...meta, case: req, url: saved.link, drive: true });
      }
      const path = `desk/${safe(cam.unit_key)}/${safe(camName)}/clip_${t}_${seconds}s.mp4`;
      const { error } = await db.storage.from(BUCKET).upload(path, mp4, { contentType: 'video/mp4', upsert: true });
      if (error) return reply({ error: 'The clip could not be saved.' }, 502);
      const { data: s } = await db.storage.from(BUCKET).createSignedUrl(path, 7 * 86400);
      await db.from('incident_review_clips').insert({ camera_device_id: id, camera: camName, begin_unix: t, seconds: videoSeconds, path, bytes: mp4.size,
        signed_url: s?.signedUrl, case_label: caseName(body.case) ? 'req:' + caseName(body.case) : 'camera-desk', requested_by: who.id, requested_by_email: who.email }).then(() => {}, () => {});
      return reply({ ...meta, url: s?.signedUrl ?? null });
    } catch (e) { return failedCamera(e, asked); }
  }

  return reply({ error: 'The request could not be read.' }, 400);
});
