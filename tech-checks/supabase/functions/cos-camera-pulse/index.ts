// COS Fleet. Isolated observations only. Auth and read-only Star query follow cos-camera-recheck.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { crypto } from 'jsr:@std/crypto@1';
import { publicHost, starBySerial, starQuery, unitKey } from '../cos-camera-recheck/recheck.ts';
import { frameClaimSeconds, noAnswer } from './renewal.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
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
const reply = (request: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });

/** Owner and IT only, active, not archived. */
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

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
const md5 = async (s: string) => hex(await crypto.subtle.digest('MD5', new TextEncoder().encode(s)));
async function post(url: string, data: unknown, token?: string) {
  const h: Record<string, string> = { 'content-type': 'application/json;charset=UTF-8', accept: 'application/json' };
  if (token) h.authorization = token;
  const r = await fetch(url, { method: 'POST', headers: h, body: JSON.stringify(data), signal: AbortSignal.timeout(6500) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Star4Live HTTP ' + r.status);
  if (j?.code !== undefined && j?.code !== null && ![0, 200, '0', '200'].includes(j.code)) throw new Error('Star4Live code ' + j.code);
  return j;
}

async function starLogin(): Promise<{ base: string; token: string }> {
  const username = Deno.env.get('vigilant_username') || Deno.env.get('VIGILANT_USERNAME');
  const password = Deno.env.get('vigilant_password') || Deno.env.get('VIGILANT_PASSWORD');
  if (!username || !password) throw new Error('Star4Live sign-in is not set up');
  const found = await post('https://www.star4live.com/openapi/user/account/server/getbyloginname', { loginName: username });
  const host = found?.data?.serverHost || found?.data?.server || found?.data?.host || 'os.star4live.com';
  const base = String(host).startsWith('http') ? String(host) : `https://${host}`;
  const h = await md5(password), pwd = await md5(h + h.slice(0, 8));
  const hardId = (await md5(navigator.userAgent)) + navigator.userAgent;
  const tok = await post(`${base}/openapi/user/account/token/get`, { clientId: '', clientName: 'ucs-bs', hardId, password: pwd, passwordVersion: 1, platform: navigator.platform || 'Supabase Edge', username });
  const token = tok?.data?.token || tok?.data?.accessToken || tok?.data?.authorization;
  if (!token) throw new Error('Star4Live gave no sign-in');
  return { base, token };
}

/** Star4Live's resource list: one unit's (query) or the whole account's (no query). Read only. */
async function starList(login: { base: string; token: string }, query: string | null, maxPages: number): Promise<{ resources: any[]; complete: boolean }> {
  const out: any[] = [], serials = new Set<string>();
  for (let pageStart = 0; pageStart < maxPages; pageStart++) {
    const res = await post(`${login.base}/openapi/user/organization/sub/resource/list`, { organizationId: '283838', ...(query ? { deviceName: query } : {}), pageSize: 100, pageStart, agentStr: 0, userMode: 0 }, login.token);
    const list = res?.data?.resourceList;
    if (!Array.isArray(list)) throw new Error('Star4Live gave no list');
    let added = 0;
    for (const v of list) { const k = String(v?.deviceSerial || v?.deviceName || ''); if (k) { out.push(v); if (!serials.has(k)) { serials.add(k); added++; } } }
    if (list.length < 100) { const total = Number(res?.data?.total); return { resources: out, complete: !Number.isFinite(total) || total === out.length }; }
    if (!added) return { resources: out, complete: false };
  }
  return { resources: out, complete: false };
}

type Target = {id:number,unit:string,pid:string,port:number,socket:number,ip:string,serial:string,binding:string,prior:string|null};
type Row = {id:number,binding:string,at:string,star:string,direct:boolean|null,captured:boolean};
const db = createClient(URL_, SERVICE, {auth:{persistSession:false,autoRefreshToken:false}});
async function rpc(name:string, args:Record<string,unknown>) {
  const {data,error}=await db.rpc(name,args);
  if(error) throw Error('Unavailable');
  return data;
}
// The read is normally under a second, but about once an hour it waits on the database until the 8 s limit (30 Dec 2026).
// One more try after a short pause keeps that minute's reading instead of failing it.
async function readPulse(pid:string|null) {
  try { return await rpc('cos_pulse_read_v1',{p_pid:pid}); }
  catch { await new Promise(done=>setTimeout(done,1500)); return await rpc('cos_pulse_read_v1',{p_pid:pid}); }
}
const claim=(scope:string,seconds:number)=>rpc('cos_pulse_claim_v1',{p_scope:scope,p_seconds:seconds});

// One bare connection to an inventory-defined camera socket. No login or video.
async function direct(t:Target):Promise<boolean|null> {
  if(!publicHost(t.ip)||![80,81,1400,1500,1600,1700,1900].includes(t.socket)) return null;
  const ac=new AbortController();
  let timer:number|undefined;
  try {
    const connect=Deno.connect({hostname:t.ip,port:t.socket,signal:ac.signal}).then(c=>{c.close();return true;});
    return await Promise.race([connect,new Promise<boolean>(done=>{
      timer=setTimeout(()=>{done(false);ac.abort()},4000);
    })]);
  } catch(e) {
    // Never turn an internal execution or routing failure into evidence of an outage.
    if(ac.signal.aborted || noAnswer(e)) return false;
    console.warn('pulse check not classified',t.id,String((e as Error)?.name||'Error').slice(0,40));
    return null;
  } finally { clearTimeout(timer); }
}
// James, 18 Dec 2026 ("Fix it all"): signing in to Star4Live every minute came back with no complete list on about
// half the runs, and every camera then had no cloud vote. The scheduled run now uses the Star4Live status COS already
// saves for each camera (camera-provider-reconcile reads the whole account every 15 minutes and stamps syncedAt), and
// only when that save is under 20 minutes old. A Refresh for one unit still asks Star4Live live, then falls back to it.
const SAVED_MAX_MS=20*60_000;
async function saved(targets:Target[]){
  const out=new Map<string,'online'|'offline'|'unknown'>();
  const ids=[...new Set(targets.map(t=>t.id))];
  if(!ids.length) return out;
  const {data,error}=await db.from('camera_devices').select('id,device_serial,source,source_status,source_metadata').in('id',ids);
  if(error||!Array.isArray(data)) return out;
  const now=Date.now();
  for(const d of data){
    if(d?.source!=='vigilant_control_center') continue;
    const synced=Date.parse(String(d?.source_metadata?.syncedAt||''));
    if(!Number.isFinite(synced)||synced>now+60_000||now-synced>SAVED_MAX_MS) continue;
    const status=String(d?.source_status||'').toLowerCase();
    const serial=String(d?.device_serial||'').trim().toLowerCase();
    if(serial&&(status==='online'||status==='offline')) out.set(serial,status);
  }
  // Only serials the targets carry, the same key the live answer uses.
  const want=new Set(targets.map(t=>t.serial.trim().toLowerCase()));
  for(const k of [...out.keys()]) if(!want.has(k)) out.delete(k);
  return out;
}
async function provider(targets:Target[], unit:string|null){
  if(!unit) return saved(targets);
  const q=starQuery(unit);
  if(!q) return saved(targets);
  try {
    const r=await starList(await starLogin(),q,5);
    if(r.complete) return starBySerial(r.resources,targets.map(t=>t.serial));
  }catch{ /* fall back to the saved status below */ }
  return saved(targets);
}
async function capture(id:number,secret:string|null,token:string){
  // Reuse the authenticated wall capture. Only the timestamp stored by the wall counts.
  const r=await fetch(URL_+'/functions/v1/cos-camera-wall?forceFunctionRegion=us-east-1',{
    method:'POST',headers:{'Content-Type':'application/json','x-region':'us-east-1',
      ...(secret?{'x-camera-cron-secret':secret}:{Authorization:'Bearer '+token})},
    body:JSON.stringify({action:secret?'probe':'snap',camera_id:id}),signal:AbortSignal.timeout(16000)});
  await r.body?.cancel();
}
async function measure(targets:Target[],unit:string|null,secret:string|null,token:string){
  const at=new Date().toISOString(), started=Date.now();
  const cloud=provider(targets,unit);
  const replies=new Map<number,boolean|null>();
  const jobs=targets.slice();
  await Promise.all(Array.from({length:Math.min(24,jobs.length)},async()=>{
    while(jobs.length && Date.now()-started<25000){
      const t=jobs.shift()!;
      replies.set(t.id,await direct(t));
    }
  }));
  const answers=await cloud;
  const rows:Row[]=targets.filter(t=>replies.has(t.id)).map(t=>({
    id:t.id,binding:t.binding,at,direct:replies.get(t.id)??null,
    star:answers.get(t.serial.trim().toLowerCase())??'unknown',captured:false
  }));
  // A system-wide problem must not create hundreds of picture requests.
  const needed=rows.filter(r=>r.direct===true && r.star==='offline' ||
    !!unit && (r.direct===true && r.star==='unknown' || r.star==='online' && r.direct!==true));
  let attempts=0;
  for(const r of needed){
    const t=targets.find(t=>t.id===r.id)!;
    const wait=frameClaimSeconds(t.prior,!!unit,Date.now());
    if(wait===null || Date.now()-started>30000 || attempts>=(unit?4:2)) continue;
    if(!await claim('frame-'+r.id,wait)) continue;
    r.captured=true; attempts++;
    try { await capture(t.id,secret,token); }catch{ /* Only verified saved frames count. */ }
  }
  const saved=await rpc('cos_pulse_save_v1',{p_rows:rows});
  return {saved,attempts,probed:rows.length,unknown:rows.filter(r=>r.star==='unknown').length,
    direct:rows.filter(r=>r.direct).length,ms:Date.now()-started};
}
Deno.serve(async request=>{
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers:headers(request)});
  if(request.method!=='POST') return reply(request,{error:'Use POST.'},405);
  try{
    const body=await request.json().catch(()=>null);
    const action=body?.action;
    const secret=request.headers.get('x-camera-cron-secret');
    const token=(request.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'').trim();
    if(secret){
      if(!['run','check'].includes(action) || await rpc('verify_camera_health_cron_secret',{candidate:secret})!==true)
        return reply(request,{error:'Forbidden'},403);
    }else{
      if(!token || token.length>8192) return reply(request,{error:'Sign in to COS.'},401);
      if(!['check','read'].includes(action) || !await ownerOrIt(token)) return reply(request,{error:'Owner or IT only.'},403);
    }
    if(action==='read') return reply(request,{ok:true,rows:await readPulse(null)});
    const unit=action==='check'?unitKey(body.unit):null;
    const pid=action==='check'?String(body.pid||''):null;
    if(action==='check' && (!unit || !pid || !/^\d{1,16}$/.test(pid))) return reply(request,{error:'Choose a verified unit.'},400);
    const targets=await rpc('cos_pulse_targets_v1',{p_pid:pid,p_unit:unit}) as Target[];
    if(!targets.length) return reply(request,{error:'No verified direct camera link for this A#.'},409);
    if(!await claim(pid?'unit-'+pid:'scheduled',pid?6:45))
      return reply(request,{error:'A check just started. Try again in a few seconds.'},429);
    const result=await measure(targets,unit,secret,token);
    if(!unit) return reply(request,{ok:true,targets:targets.length,...result});
    let rows=await readPulse(pid);
    if(rows.some((r:any)=>r.misses===1)){
      await new Promise(done=>setTimeout(done,5100));
      const retry=await rpc('cos_pulse_targets_v1',{p_pid:pid,p_unit:unit}) as Target[];
      if(retry.length) await measure(retry,unit,secret,token);
      rows=await readPulse(pid);
    }
    return reply(request,{ok:true,rows,...result});
  }catch{return reply(request,{error:'Could not verify this reading. Try again.'},503)}
});
