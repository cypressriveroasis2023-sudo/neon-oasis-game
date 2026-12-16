// Owner/IT can check, enqueue confirmed offers, and read firmware activity.
// The scheduler can process existing jobs, run lab checks and fill missing
// inventory from server-selected identities. It cannot request an upgrade.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crypto } from 'jsr:@std/crypto@1';
import { CAM_PORTS, get, login, LOGIN } from './camera.ts';
import { step, type Step } from './firmware.ts';
import { advance, assess, bound, compatible, confirmPreviousInstall, historyView, lastResult, matches, recorderInventory, view, type Camera, type Job, type Reading, type Evidence } from './worker.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const LIVE = (Deno.env.get('FIRMWARE_OFF') ?? '') !== 'yes';
const LAB = new Set(['HELIOS 012']);
// Units where Owner and IT may start an update from the card (James, 14 Dec 2026: "add it to SS029 1-2-3-4 cameras now").
const ON = new Set([...LAB, 'SOLARSPOTTER 029']);
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
const L = '/LAPI/V1.0/System/';
const INFO = L + 'DeviceInfo', OFFER = L + 'UpgradeInfo', STATUS = L + 'UpdateStatus', UPGRADE = L + 'Upgrade';
const CHANNELS = '/LAPI/V1.0/Channels/System/DeviceInfos';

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

type Who = { id: string | null; email: string; lab: boolean; owner?:boolean };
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
  return ok ? { id: u.id, email: typeof u.email === 'string' ? u.email.slice(0, 200) : '', lab: false, owner:p.role==='owner' } : null;
}

/** One resolved address and port. Recorders can only read identity and channel inventory. */
function fence(host: string, port: number, upgrade: boolean, deadline: AbortSignal, recorder: boolean): typeof fetch {
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    if (u.protocol !== 'http:' || u.hostname !== host || Number(u.port || 80) !== port) return Promise.reject(new Error('blocked host'));
    const okPut = m === 'PUT' && (u.pathname === LOGIN || (!recorder && upgrade && u.pathname === UPGRADE));
    const okGet = m === 'GET' && (u.pathname === INFO || (recorder ? u.pathname === CHANNELS : u.pathname === OFFER || u.pathname === STATUS));
    if (!okPut && !okGet) return Promise.reject(new Error('blocked ' + m + ' ' + u.pathname));
    return fetch(input, { ...init, redirect: 'error', signal: init?.signal ? AbortSignal.any([deadline, init.signal]) : deadline });
  }) as typeof fetch;
}

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
const md5 = async (s: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(s)));
async function put(s: any, path: string, body: unknown) {
  const uri = s.key ? `${path}?randomKey=${encodeURIComponent(s.key)}` : path;
  s.nc++; const g = (k: string) => (s.ch.match(new RegExp(`${k}="?([^",]+)"?`, 'i')) || [])[1] || '';
  const realm = g('realm'), nonce = g('nonce'), qop = g('qop').split(',')[0], opaque = g('opaque');
  const nc = s.nc.toString(16).padStart(8, '0'), cn = hex(globalThis.crypto.getRandomValues(new Uint8Array(8)).buffer);
  const ha1 = await md5(`${s.u}:${realm}:${s.p}`), ha2 = await md5(`PUT:${uri}`);
  const r = qop ? await md5(`${ha1}:${nonce}:${nc}:${cn}:${qop}:${ha2}`) : await md5(`${ha1}:${nonce}:${ha2}`);
  let h = `Digest username="${s.u}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${r}"`;
  if (qop) h += `, qop=${qop}, nc=${nc}, cnonce="${cn}"`; if (opaque) h += `, opaque="${opaque}"`;
  const res = await s.f(s.base + uri, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: h }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const t = await res.text().catch(() => ''); let j: any = null; try { j = JSON.parse(t); } catch { /* */ }
  const resp = j?.Response ?? j;
  return { http: res.status, code: resp?.ResponseCode, text: String(resp?.ResponseString ?? t.slice(0, 120)) };
}

const columns = 'id,unit_key,device_name,device_serial,device_model,device_type,activation_state,do_not_use,source_metadata';
const field = (v: unknown) => typeof v === 'string' && v.trim() && v.length <= 80 ? v.trim() : null;
const mayRun = (unit: string) => LIVE || ON.has(unit);
const unauthorizedStart = 'Refresh COS and check firmware again. Updates require a confirmed model, serial number and build.';

Deno.serve(async request => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply({ error: 'Firmware updates are unavailable.' }, 503);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  let who: Who | null = null;
  const cron = request.headers.get('x-camera-cron-secret') ?? '';
  if (cron) {
    const { data: ok } = await db.rpc('verify_camera_health_cron_secret', { candidate: cron });
    if (ok === true) who = { id: null, email: 'lab test (Firmware)', lab: true };
  } else {
    const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    if (!token || token.length > 8192) return reply({ error: 'Sign in to COS to continue.' }, 401);
    try { who = await ownerOrIt(token); } catch { return reply({ error: 'Your sign-in could not be checked.' }, 503); }
  }
  if (!who) return reply({ error: 'Firmware updates are for COS Owner and IT accounts.' }, 403);

  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* */ }
  const action = String(body.action ?? '');
  const unit = typeof body.unit === 'string' ? body.unit.trim().toUpperCase() : '';
  const internal = action === 'tick' || action === 'inventory';
  if (who.lab && !(internal || (action === 'check' && ON.has(unit))))
    return reply({error:'Only scheduled checks or a lab read are allowed.'},403);
  if (internal && !who.lab) return reply({error:'Internal worker only.'},403);
  if (action === 'start' || action === 'status') return reply({error:unauthorizedStart},409);
  if (!internal && !['jobs','history','enqueue','check','cancel'].includes(action)) return reply({error:'Unknown action.'},400);
  if ((action === 'check' || action === 'enqueue' || action==='cancel') && (!unit || unit.length>60))
    return reply({error:'Pick a unit.'},400);

  async function rpc(name: string, args: Record<string,unknown> = {}) {
    const {data,error} = await db.rpc(name,args);
    if (error) throw new Error(name);
    return data;
  }
  async function evidence(id:number, key:string, model:string|null, serial:string|null, from:string|null, to:unknown, job:string|null=null):Promise<Evidence|null> {
    if (!model || !serial || !from || typeof to!=='string' || !compatible(from,to)) return null;
    const g=await rpc('cos_fw_offer_v1',{p_camera:id,p_unit:key,p_model:model,p_serial:serial,
      p_version:from,p_target:to,p_job:job});
    if (g?.decision==='clear') return {decision:'clear'};
    if (g?.decision==='hold') return {decision:'hold',note:typeof g.note==='string'?g.note:undefined};
    if (g?.decision==='review' && Number.isSafeInteger(g.reviewKey) && g.reviewKey>0 && typeof g.note==='string' && g.note.trim())
      return {decision:'review',reviewKey:g.reviewKey,note:g.note};
    return null;
  }
  if (action === 'jobs') {
    try { return reply({ok:true,jobs:(await rpc('cos_fw_list_v1')).map((j:Job)=>({...view(j),can_cancel:j.state==='queued' && !j.started_at && !j.lease && (who.owner===true || j.by_user===who.id)}))}); }
    catch { return reply({error:'Could not read firmware activity. Try again.'},503); }
  }
  if (action === 'cancel') {
    const {id,camera_id}=body;
    if(!who.id || typeof id!=='string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
       typeof camera_id!=='number' || !Number.isSafeInteger(camera_id) || camera_id<1)
      return reply({error:'Refresh and select the exact queued request again.'},400);
    try {
      const changed=await rpc('cos_fw_cancel_queued_v1',{p_id:id,p_unit:unit,p_camera:camera_id,p_actor:who.id});
      if(!changed) return reply({error:'This request is no longer cancellable. Refresh Firmware activity. Do not interrupt a camera update.'},409);
      return reply({ok:true,jobs:[view(changed as Job)]});
    } catch { return reply({error:'Cancellation could not be confirmed. Refresh Firmware activity before trying again.'},503); }
  }
  if (action === 'history') {
    const {before=null,key=null}=body;
    if ((before!==null || key!==null) && (typeof before!=='string' || before.length>40 || !Number.isFinite(Date.parse(before)) ||
      typeof key!=='string' || !/^(job:[a-f0-9-]{36}|log:[0-9]{1,20})$/.test(key)))
      return reply({error:'Refresh firmware history and try again.'},400);
    try {
      const rows=await rpc('cos_fw_history_v1',{p_before:before,p_key:key});
      return reply({ok:true,records:rows.slice(0,50).map(historyView),more:rows.length>50});
    } catch { return reply({error:'Could not read firmware history. Try again.'},503); }
  }
  if (action === 'enqueue') {
    if (!mayRun(unit)) return reply({error:'Firmware updates are switched off for this unit.'},409);
    const items = body.cameras;
    if (!Array.isArray(items) || items.length<1 || items.length>8 || new Set(items.map(c=>c?.id)).size !== items.length ||
        items.some(c => !c || !Number.isSafeInteger(c.id) || c.id<1 ||
          ![c.model,c.serial,c.version,c.latest].every(x => typeof x==='string' && field(x)===x) ||
          !compatible(c.version,c.latest))) return reply({error:unauthorizedStart},400);
    try {
      // The database repeats this test under the target lock at enqueue and launch.
      const changed='The firmware check changed. Check again and review the camera before continuing.';
      for (const c of items) {
        const gate=await evidence(c.id,unit,c.model,c.serial,c.version,c.latest);
        if (!gate || gate.decision==='hold' || (gate.decision==='review'
          ? items.length!==1 || gate.reviewKey!==c.reviewKey : 'reviewKey' in c))
          return reply({error:gate?.decision==='hold' && gate.note || changed},409);
      }
      const {data,error} = await db.rpc('cos_fw_enqueue_v1',{p_unit:unit,p_cameras:items,p_user:who.id,p_email:who.email});
      if (error?.message==='firmware review changed' || (error?.code==='23505' && error.message?.includes('fw_review_target')))
        return reply({error:changed},409);
      if (error?.message === 'unit busy' || error?.code === '23505')
        return reply({error:'An update is pending on this unit. Open Firmware activity.'},409);
      if (error?.message?.includes('identity')) return reply({error:'Camera identity changed. Check firmware again.'},409);
      if (error || !Array.isArray(data)) throw new Error('Queue');
      return reply({ok:true,jobs:data.map(view)});
    } catch { return reply({error:'Request unconfirmed. Check Firmware activity before trying again.'},503); }
  }

  // Only the scheduler can claim jobs. It cannot supply job IDs or targets.
  let work: Job[] = [];
  if (action === 'tick') {
    try { work = await rpc('cos_fw_claim_v1'); }
    catch { return reply({error:'Queue unavailable.'},503); }
    if (!Array.isArray(work) || work.length>1)
      return reply({error:'Expected one firmware camera at a time.'},503);
    if (!work.length) return reply({ok:true,processed:0});
  }
  const {data:cred} = await db.rpc('get_camera_playback_secrets');
  const c0 = Array.isArray(cred) ? cred[0] : cred;
  if ((action === 'check' || action === 'inventory') && !c0?.username) return reply({error:'Camera login unavailable.'},503);
  const all = [c0?.password,...((c0?.alt_passwords ?? []) as string[])];

  async function open(cam: Camera, write: boolean) {
    // A missing login must still let the worker record a hold or reach its deadline.
    if (!c0?.username) throw new Error('Camera login unavailable');
    const recorder=cam.device_type==='NVR' && /^ALI-NR/.test(cam.device_model ?? '');
    if (write && !bound(cam)) throw new Error('Unverified camera');
    const [tg] = await rpc('cos_wall_targets_v1',{p_limit:1,p_camera:cam.id});
    if (!tg?.host || tg.camera_device_id !== cam.id || tg.unit_key !== cam.unit_key ||
        !CAM_PORTS.includes(tg.port) || (tg.port===81 && !recorder)) throw new Error('No camera endpoint');
    const f = fence(tg.host,tg.port,write,AbortSignal.timeout(write ? 75_000 : 55_000),recorder);
    const {data:hint} = await db.from('camera_login_hints').select('password_index').eq('camera_device_id',cam.id).maybeSingle();
    const passwords=(hint && all[hint.password_index] ? [all[hint.password_index]] : all).filter((x,i,a)=>!!x && a.indexOf(x)===i);
    for (const pw of passwords) {
      try { return await login(f,tg.host,tg.port,c0.username,pw); }
      catch (e) { if (!/login refused/i.test(String(e))) throw e; }
    }
    throw new Error('login refused');
  }
  type Session = Awaited<ReturnType<typeof open>>;
  async function identity(s: Session): Promise<Reading> {
    const i = await get(s,INFO);
    const info = i.http===200 && i.json?.ResponseCode===0 ? i.json.Data : null;
    return {model:field(info?.DeviceModel), serial:field(info?.SerialNumber), version:field(info?.FirmwareVersion),progress:null};
  }
  async function record(cam: Camera, r: Reading, at: string) {
    if (!r.version || !matches(cam,r)) return false;
    return await rpc('cos_fw_observe_v1',{p_camera:cam.id,p_unit:cam.unit_key,p_model:r.model,
      p_serial:r.serial,p_version:r.version,p_read_at:at}) === true;
  }
  async function read(s: Session, cam: Camera, before: boolean): Promise<Reading> {
    const r = await identity(s);
    if (!matches(cam,r) || !r.version) return r;
    const st = await get(s,STATUS).catch(()=>null);
    if (st?.http===200 && st.json?.ResponseCode===0) r.progress=step(st.json.Data?.UpdateStatus);
    // The maker's idle response is "Common Error". Network, auth, and other errors are not idle.
    else if (st?.http===200 && /^common error$/i.test(st.json?.ResponseString ?? ''))
      r.progress={phase:'idle',percent:null,text:'Idle'} satisfies Step;
    if (before) {
      const o = await get(s,OFFER).catch(()=>null);
      r.offer = o?.http===200 && o.json?.ResponseCode===0 ? o.json.Data : null;
    }
    return r;
  }

  if (action === 'inventory') {
    // No call-supplied IDs, targets, or camera writes. Read DeviceInfo only.
    let batch;
    try { batch=await rpc('cos_fw_inventory_batch_v1'); }
    catch { return reply({error:'Inventory unavailable.'},503); }
    if (!Array.isArray(batch) || batch.length>3) return reply({error:'Invalid inventory batch.'},503);
    const results=await Promise.allSettled(batch.map(async item=>{
      const {data:c,error}=await db.from('camera_devices').select(columns).eq('id',item.id).maybeSingle();
      if (error || !c || !bound(c) || c.unit_key!==item.unit || c.device_serial!==item.serial || c.device_model!==item.model)
        return false;
      const at=new Date().toISOString();
      return record(c,await identity(await open(c,false)),at);
    }));
    return reply({ok:true,checked:batch.length,recorded:results.filter(r=>r.status==='fulfilled' && r.value).length});
  }

  if (action === 'tick') {
    const [j]=work;
    try {
      let session: Session | undefined;
      const ok=await advance(j,{
        enabled: mayRun(j.unit), evidence:()=>evidence(j.camera_id,j.unit,j.model,j.serial,j.version,j.latest,j.id),
        registry: async () => {
          const {data,error} = await db.from('camera_devices').select(columns).eq('id',j.camera_id).maybeSingle();
          if (error) throw new Error('Registry');
          return data as Camera | null;
        },
        read: async (cam,before) => {
          session=await open(cam,before);
          return read(session,cam,before);
        },
        save: async (state,note,observed=null,percent=null) =>
          (await rpc('cos_fw_progress_v1',{p_id:j.id,p_lease:j.lease,p_state:state,p_note:note,p_observed:observed,p_percent:percent})) === true,
        upgrade: async () => {
          if (!session) throw new Error('Missing camera session');
          const w=await put(session,UPGRADE,{UpgradeType:1,FilePath:''});
          return w.http===200 && w.code===0 ? 'accepted' : w.http===200 && typeof w.code==='number' ? 'rejected' : 'uncertain';
        },
      });
      return reply({ok,processed:ok?1:0},ok?200:503);
    } catch { return reply({ok:false,processed:0},503); }
  }

  const {data,error} = await db.from('camera_devices').select(columns).eq('unit_key',unit)
    .eq('activation_state','active').order('device_name');
  if (error) return reply({error:'Camera records unavailable. Check again.'},503);
  const cams = ((data ?? []) as Camera[]).filter(c=>c.device_type!=='NVR' && !/^ALI-(NR|HR)/i.test(c.device_model ?? ''));
  const history = who.lab || !cams.some(bound) ? [] : await rpc('cos_fw_last_v1',{p_unit:unit}).catch(()=>[]);
  async function check(c: Camera) {
    const row = {id:c.id,camera:c.device_name,model:c.device_model,serial:c.device_serial,verified:false,
      version:null,latest:null,state:'unknown',note:null,progress:null,last:null};
    // Tracker serials identify a unit, not a physical camera.
    if (c.device_type!=='IPC') {
      const detector = c.device_type==='Reconeyez detector';
      return {...row,model:detector?row.model:null,serial:null,state:'unsupported',
        note:detector?'Only a Reconeyez provider ID is available. No manufacturer serial or Alibi cloud update.':'This unit record has no individual camera identity. Alibi cloud updates are unavailable.'};
    }
    if (!bound(c)) return {...row,state:'blocked',note:'The camera model or serial could not be verified against inventory.'};
    const last = lastResult(c,Array.isArray(history) ? history : []);
    try {
      const at = new Date().toISOString();
      const r = await read(await open(c,false),c,true);
      if (!matches(c,r)) return {...row,actualModel:r.model,actualSerial:r.serial,state:'blocked',
        note:'The live model and serial number must both match the camera record.'};
      const gate = await evidence(c.id,c.unit_key,r.model,r.serial,r.version,r.offer?.NewFirmwareVersion).catch(()=>null);
      const repeat = confirmPreviousInstall(r,gate);
      const second = repeat ? await open(c,false).then(s=>read(s,c,true)).catch(()=>null) : null;
      if (repeat && (!second || !matches(c,second) || second.version!==r.version))
        return {...row,last,state:'blocked',note:'The second camera check did not confirm the same model, serial and firmware. Check again.'};
      const result = assess(r,gate,second);
      if (r.version && result.state!=='updating' && !await record(c,r,at).catch(()=>false)) {
        return {...row,last,verified:true,version:r.version,progress:r.progress,state:'blocked',
          note:'The camera answered, but COS could not confirm this reading in inventory. Check Firmware activity and try again.'};
      }
      return {...row,last,verified:true,version:r.version,progress:r.progress,checked_at:at,...result};
    } catch (e) {
      return {...row,last,state:'offline',note:/login refused/i.test(String(e))?'The camera refused the stored login.':'Could not reach this camera. Check the connection and try again.'};
    }
  }
  // Read-only recorder inventory. Channel IDs are display keys, never update targets.
  async function channels(d: Camera) {
    try {
      if (d.do_not_use || d.device_type!=='NVR' || !d.device_serial || !d.device_model?.startsWith('ALI-NR')) throw new Error();
      const s=await open(d,false);
      const i=await get(s,INFO);
      if (i.http!==200 || i.json?.ResponseCode!==0 || i.json.Data?.SerialNumber!==d.device_serial ||
          i.json.Data?.DeviceModel!==d.device_model) throw new Error();
      const result=await get(s,CHANNELS);
      if (result.http!==200 || result.json?.ResponseCode!==0) throw new Error();
      const inventory=recorderInventory(d,result.json.Data?.DeviceInfos);
      if (inventory.length) return inventory;
    } catch { /* show the missing inventory instead of inventing channel 1 */ }
    return [{id:d.id,camera:d.device_name,model:null,serial:null,verified:false,state:'unsupported',
      note:'The recorder could not confirm its camera list. Check the individual camera records. Recorders cannot be updated here.'}];
  }
  const cameras=await Promise.all(cams.map(check));
  if (!cams.some(c=>c.device_type==='IPC')) {
    const recorders=(data as Camera[]).filter(c=>c.device_type==='NVR' || /^ALI-(NR|HR)/i.test(c.device_model ?? ''));
    const lists=await Promise.all(recorders.map(channels));
    return reply({ok:true,unit,live:false,cameras:[...cameras,...lists.flat()]});
  }
  return reply({ok:true,unit,live:mayRun(unit),cameras});
});
