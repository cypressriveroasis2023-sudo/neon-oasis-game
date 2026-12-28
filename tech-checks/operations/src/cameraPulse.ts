import type {BoardUnit,BoardCamera} from './cosBoard/boardData';
import {readParentAccessToken} from './cosPowerAlarms';

const ROOT='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-pulse?forceFunctionRegion=us-east-1';
export const PULSE_TTL=150000, FRAME_TTL=300000;
export type Pulse={id:number,name?:string,socket?:number,unit:string,pid:string,ip:string,port:number,at:string,direct:boolean|null,
  star:'online'|'offline'|'unknown',frameAt:string|null,misses:number};
type Answer=Pulse & {votes:number,st:0|1|null};
type Camera=BoardCamera & {pulse?:Answer};
export type PulseMap=Map<number,Pulse>;
/** Cross-unit socket collisions are a swap/identity hold, not a video reading.
 * Include shop rows: the replacement often still belongs to the shop until mHelp catches up.
 * A shared IP alone does not imply a collision if the camera ports are distinct.
 */
export function pulseEndpointConflicts(units:readonly BoardUnit[],lists:Record<string,readonly BoardCamera[]>){
  const owners=new Map<string,Set<string>>(), held=new Set<string>();
  for(const u of units){
    if(u.s!=='v'||u.x||!u.pid||!u.ip) continue;
    for(const c of lists[u.k]||[]){
      if((c.type && c.type!=='In the shop, not at the site')||!c.p) continue;
      const key=u.ip+'|'+c.p;
      const set=owners.get(key)||new Set<string>();
      set.add(u.k);
      owners.set(key,set);
    }
  }
  for(const set of owners.values()) if(set.size>1) for(const unit of set) held.add(unit);
  return held;
}

const ms=(s?:string|null)=>Date.parse(s||'')||0;
const current=(s:string|null,now:number,ttl:number)=>ms(s)>0 && ms(s)<=now+5000 && now-ms(s)<ttl;

export async function readPulse(unit?:string,pid?:string,fetcher:typeof fetch=fetch,token?:string|null) {
  const access=token===undefined ? await readParentAccessToken():token;
  if(!access) throw Error('Sign in to COS to refresh.');
  const r=await fetcher(ROOT,{method:'POST',cache:'no-store',signal:AbortSignal.timeout(unit?55000:14000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+access},
    body:JSON.stringify(unit?{action:'check',unit,pid}:{action:'read'})});
  const j=await r.json().catch(()=>null);
  if(r.status===409 && unit) return null;
  if(!r.ok || j?.ok!==true || !Array.isArray(j?.rows)) throw Error(r.status===429?
    'A check just started. Try again in a few seconds.':'Could not refresh camera readings. Showing saved results.');
  return j.rows as Pulse[];
}

// Reject duplicate or mixed identities and never allow a late network response
// to replace a newer observation. Empty or late polls do not extend its life.
export function mergePulses(old:PulseMap,rows:Pulse[],now:number) {
  const out:PulseMap=new Map();
  for(const [k,r] of old) if(current(r.at,now,PULSE_TTL)) out.set(k,r);
  const ids=new Set<number>(), ports=new Set<string>();
  for(const r of rows) {
    if(!r || !Number.isSafeInteger(r.id) || r.id<=0 || ![80,81,1400,1500,1600,1700,1900].includes(r.port) ||
      typeof r.unit!=='string' || !r.unit || typeof r.pid!=='string' || !/^\d+$/.test(r.pid) || !r.ip ||
      !['online','offline','unknown'].includes(r.star) || !(r.direct===null || typeof r.direct==='boolean') ||
      ![0,1,2].includes(r.misses) || !current(r.at,now,PULSE_TTL)) continue;
    const key=r.unit+'|'+r.port;
    if(ids.has(r.id)||ports.has(key)) return old;
    ports.add(key); ids.add(r.id);
    const before=out.get(r.id);
    if(!before || ms(before.at)<ms(r.at) ||
      (ms(before.at)===ms(r.at) && before.pid===r.pid && before.unit===r.unit && before.ip===r.ip &&
        before.port===r.port && ms(r.frameAt)>ms(before.frameAt))) out.set(r.id,r);
  }
  return out;
}

export function pulseAnswer(r:Pulse,now:number,liveFrame?:string|null):Answer|null {
  if(!current(r.at,now,PULSE_TTL)) return null;
  // Only a newly captured frame from the exact camera can supplement this
  // round. Continuity for earlier frames is verified by the server.
  const frameAt=liveFrame && ms(liveFrame)>=ms(r.at) && current(liveFrame,now,FRAME_TTL)
    ? liveFrame : current(r.frameAt,now,FRAME_TTL) && (ms(r.frameAt)>=ms(r.at)||r.direct===true) ? r.frameAt : null;
  const votes=Number(r.direct===true)+Number(r.star==='online')+Number(!!frameAt);
  const st=votes>=2?1:!votes && r.misses===2 && r.direct===false && r.star==='offline'?0:null;
  return {...r,frameAt,votes,st};
}

/** James, 19 Dec 2026 ("A"): Solar Spotter 004 and 040 read Unknown for 3 minutes when COS's direct check missed while
 * Star4Live still said online. A camera this board last saw Up keeps Up through such a gap for at most HOLD_UP_MS,
 * measured from its last two-vote Up reading. A Star4Live 'offline' or a confirmed outage ends the hold at once. */
export const HOLD_UP_MS=180000;
export function pulseUnit(u:BoardUnit,list:Camera[],pulses:PulseMap,now:number,frames?:Map<number,string>,lastUp?:Map<number,number>){
  if(u.s!=='v'||u.x||u.pl!=='field'||!u.pid||!u.ip||!list.length) return null;
  const used=list.filter(c=>!c.type);
  if(!used.length || used.length!==u.n) return null;
  // A few single-camera Rangers and recorders have a verified web endpoint
  // but no slot in the provider payload. Require an unambiguous binding.
  const single=used.length===1 && !used[0].p
    ? [...pulses.values()].filter(r=>r.unit===u.k && r.pid===u.pid && r.ip===u.ip && [80,81].includes(r.port) && r.port===r.socket)
    : [];
  const label=(s:string)=>s.trim().replace(/\s+/g,' ').toUpperCase();
  const cameras:Camera[]=list.map(c=>{
    if(!c.type && single.length===1 && !c.p &&
      (c.deviceId ? single[0].id===c.deviceId : !!c.name && label(single[0].name||'')===label(c.name)))
      c={...c,p:single[0].port,deviceId:single[0].id};
    if(c.type||!c.p||!c.deviceId||(single.length!==1 && list.filter(x=>x.deviceId===c.deviceId||x.p===c.p).length!==1)) return c;
    const r=pulses.get(c.deviceId);
    if(!r||r.unit!==u.k||r.pid!==u.pid||r.ip!==u.ip||r.port!==c.p||r.id!==c.deviceId) return c;
    // Supersede an older provider-only verdict. A newer contradictory reading
    // invalidates the cloud vote, while two direct proofs stand on their own.
    const newer=u.t*1000>ms(r.at)+1000;
    // James, 18 Dec 2026 7:20 PM: 166 Unknown with every camera answering. The minute check signs in to Star4Live
    // on its own and got no list on about 7 runs in 10, so its cloud vote read 'unknown' and a camera with a good
    // direct answer had one vote, not two. When it has no Star4Live answer, the board's own Star4Live reading
    // (the 15-minute account read, shown as "Star4Live read …") is the cloud vote instead.
    const star=(newer || r.star==='unknown') && c.st!==null ? c.st===1?'online' as const:'offline' as const : r.star;
    const pulse=pulseAnswer({...r,star},now,frames?.get(c.deviceId));
    // Same evening: with no Star4Live answer of its own the pulse never counts a miss (misses need its own 'offline'),
    // so a unit that is truly off (Ranger 007: no direct answer, Star4Live offline) read Unknown instead of Down.
    // A failed direct connection plus the board's Star4Live 'offline' is the same outage the board showed before #912.
    let st=pulse?.st ?? (pulse && r.star==='unknown' && r.direct===false && star==='offline' ? 0 : null);
    if(lastUp && pulse){
      const seen=lastUp.get(c.deviceId);
      if(st===1) lastUp.set(c.deviceId,Math.max(seen||0,ms(pulse.at)));
      else if(st===null && star==='online' && seen && ms(pulse.at)-seen<=HOLD_UP_MS && now-seen<=HOLD_UP_MS+PULSE_TTL) st=1;
      else if(st===0 || star==='offline') lastUp.delete(c.deviceId);
    }
    return pulse?{...c,st,pulse:{...pulse,st},lo:st===1?0:c.lo}:c;
  });
  const monitored=cameras.filter(c=>!c.type), checked=monitored.filter(c=>c.pulse);
  if(!checked.length) return null;
  const on=monitored.filter(c=>c.st===1).length,off=monitored.filter(c=>c.st===0).length;
  const complete=checked.length===monitored.length;
  const vd=on===monitored.length?'up':on?'issues':complete && off===monitored.length?'down':'unknown';
  const at=Math.min(...checked.map(c=>ms(c.pulse!.at)))/1000;
  const unit:BoardUnit & {pulseAt:number}={...u,on,off,vd,pulseAt:at,
    bad:monitored.filter(c=>c.st!==1).map(c=>c.name.replace(/;/g,',')).join(';'),
    lr:vd==='down'?at:0,...(complete?{t:Math.max(u.t,at)}:{})};
  return {unit,cameras};
}
