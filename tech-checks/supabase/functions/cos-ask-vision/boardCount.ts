// deno-lint-ignore-file
// @ts-nocheck
// The COS Board's own count, for Ask Vision. James, 18 Dec 2026: Vision said more units were down than the
// Fleet board showed. Vision counted the camera feed's placement; the Board counts mHelp's (the official count).
// The helpers between the BEGIN and END marks are copied word for word from
// tech-checks/operations/src/cosBoard/boardApp.ts, and a test fails if the two ever differ.
// Since 18 Dec 2026 (#909) the Board links a unit to mHelp by its A# (Product ID) only, never by name.
// BEGIN boardApp copy
function nameOf(k,s){
  if(s==="r"){ const m=k.match(/^RII[- ]?0*(\d+)/i); return m ? "RII-"+m[1].padStart(3,"0") : k; }
  const pairs=[[/^SOLAR ?SPOTTER\s*/i,"Solar Spotter "],[/^SS HYBRID\s*/i,"SS Hybrid "],[/^SPOTTER NVR\s*/i,"Spotter NVR "],[/^SPOTTER\s*/i,"Spotter "],
    [/^RANGER\s*/i,"Ranger "],[/^HELIOS\s*/i,"Helios "],[/^SNIPER ALIBI\s*/i,"Sniper Alibi "],[/^SNIPER\s*/i,"Sniper "],[/^CAM ?V\s*/i,"CAM V "]];
  for(const [re,rep] of pairs) if(re.test(k)) return k.replace(re,rep).trim();
  return k; }
function famOfCat(c){ if(/^Spotter/.test(c)) return "SP"; if(c==="Solar Spotter") return "SS"; if(c==="Sniper 4") return "S4"; if(/^Thermal/.test(c)) return "TH"; if(/^Radar/.test(c)) return "RD";
  if(/^Sniper/.test(c)) return "SN"; if(c==="CAM-V") return "CV"; if(c==="Recon II") return "RC"; if(/^RANGER/i.test(c)) return "RG"; if(/^Helios/.test(c)) return "HE"; return c; }
/* Product IDs are the only identity link. A shared name or number is never proof, even
   within a camera family. Hold an ID if either source claims it more than once. */
const productId = (id: unknown) => typeof id==="string" && /^[1-9][0-9]{0,14}$/.test(id) ? id : "";
// END boardApp copy

// The Board's minute-by-minute camera readings, copied word for word from operations/src/cameraPulse.ts.
// BEGIN cameraPulse copy
export const PULSE_TTL=150000, FRAME_TTL=300000;
export type Pulse={id:number,name?:string,socket?:number,unit:string,pid:string,ip:string,port:number,at:string,direct:boolean|null,
  star:'online'|'offline'|'unknown',frameAt:string|null,misses:number};
type Answer=Pulse & {votes:number,st:0|1|null};
type Camera=BoardCamera & {pulse?:Answer};
export type PulseMap=Map<number,Pulse>;
const ms=(s?:string|null)=>Date.parse(s||'')||0;
const current=(s:string|null,now:number,ttl:number)=>ms(s)>0 && ms(s)<=now+5000 && now-ms(s)<ttl;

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
// END cameraPulse copy

/** The Board's live reading for one Star4Live field unit, or null when there is none. */
function pulsed(v, pulses, now){
  const feed=v.feed, list=feed.cameraList||[], ids=(feed.deviceIds||[]).map(Number);
  if(v.u.s!=='v' || !list.length || ids.length!==list.length || new Set(ids).size!==ids.length) return null;
  const fresh=CAMERA_FRESH_MS;
  const cams=list.map((c,i)=>{ const s=c.removed?'unknown':presented(c.status, feed.observedAt, now, fresh);
    return {deviceId:ids[i], name:c.name, type:c.removed?'removed':c.atSite===false?'shop':'', st:s==='online'?1:s==='offline'?0:null,
      ...([1400,1500,1600,1700,1900].includes(c.port)?{p:c.port}:{})}; });
  const unit={s:'v', x:false, pl:'field', k:v.k, pid:v.u.pid, ip:lineOf(feed.publicIp), n:cams.filter(c=>!c.type).length,
    t:Math.floor((Date.parse(feed.observedAt)||0)/1000)};
  return pulseUnit(unit, cams, pulses, now);
}

const WITNESS_PIDS = { "1713914":"Spotter 052", "2036036":"Spotter 088" };
const notMonitored = r => r.cat==="Wall-E" || Object.prototype.hasOwnProperty.call(WITNESS_PIDS, String(r.id));
const STANDS = new Set(['Stand', 'Solar Stand 72', 'Solar Pole 72', 'Solar Skid 144']);
const FEED_STATE = { GREEN:'up', RED:'down', YELLOW:'issues', UNKNOWN:'unknown' };

// ---- The Board's own verdict for one feed unit (boardData.ts call() and routerWitness()). ----
// Values copied from operations/src/cameraEvidence.ts and cosBoard/boardData.ts; the drift test checks them.
export const CAMERA_FRESH_MS = 20 * 60 * 1000;
export const RECON_FRESH_MS = 6 * 60 * 60 * 1000;
export const ROUTER_WITNESS_SOURCE = 'InHand live pull';
export const ROUTER_WITNESS_FRESH_MS = 45 * 60 * 1000;
export const ROUTER_WITNESS_MAX_GAP_MS = 6 * 60 * 60 * 1000;
const STAMP = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}(?::?\d{2})?)$/;
/** cameraTimestamp(): a well-formed stamp no later than now, in ms, or NaN. */
function stampMs(value, now){
  if(typeof value!=='string') return NaN;
  const p=STAMP.exec(value); if(!p) return NaN;
  const d=new Date(Date.UTC(+p[1],+p[2]-1,+p[3]));
  if(d.getUTCFullYear()!==+p[1]||d.getUTCMonth()!==+p[2]-1||d.getUTCDate()!==+p[3]||+p[4]>=24||+p[5]>=60||+p[6]>=60) return NaN;
  const at=Date.parse(value.replace(/([+-]\d{2})$/,'$1:00'));
  return Number.isFinite(at)&&at>0&&at<=now ? at : NaN;
}
/** presentedCameraState(): a reading older than the window is Unknown, never Offline. */
function presented(status, observedAt, now, freshMs){
  const at=stampMs(observedAt, now);
  if(!Number.isFinite(at) || now-at>freshMs) return 'unknown';
  return status==='online' ? 'online' : status==='offline' ? 'offline' : 'unknown';
}
/** unitVerdict() */
function verdictOf(online, offline, unknown){
  if(offline<=0) return online>0 && unknown<=0 ? 'up' : 'unknown';
  if(online<=0 && unknown<=0) return 'down';
  return 'issues';
}
const lineOf = v => typeof v==='string' ? v.trim() : '';
export const exactUnitName = v => lineOf(v).replace(/\s+/g,' ').toLowerCase();
/** routerWitness(): the unit's one InHand router may uphold what COS's own check last found, once that check has gone quiet. */
export function routerWitness(feed, routers, now){
  const check = feed.directCheck;
  if(feed.source!=='ip_check' || !lineOf(feed.publicIp) || !check || !routers || routers.length!==1) return null;
  const checked=Date.parse(check.at), router=routers[0], reported=router.reportedAt ? Date.parse(router.reportedAt) : NaN;
  if(!Number.isFinite(checked) || checked>now || now-checked>ROUTER_WITNESS_MAX_GAP_MS) return null;
  if(router.reportedSource!==ROUTER_WITNESS_SOURCE || !Number.isFinite(reported) || reported>now || now-reported>ROUTER_WITNESS_FRESH_MS || reported<=checked) return null;
  const says=lineOf(router.reportedStatus).toLowerCase();
  if(check.status==='online' && says==='online') return { state:'online', at:router.reportedAt, checkAt:check.at };
  if(check.status==='offline' && check.confirmed===true && says==='offline') return { state:'offline', at:router.reportedAt, checkAt:check.at };
  return null;
}
/**
 * The Board's verdict for one feed unit (boardData.ts call(), with the router witness on top).
 * A Shop unit keeps the feed's own state. A Field unit is judged on fresh readings only:
 * 20 minutes for polled units, 6 hours for Reconeyez. A unit with no placement is Unknown.
 * Not copied: the Board's recorder links and the field-map shop check, which can only turn
 * a stale Avigilon unit into a reading or a Field unit into Shop.
 */
export function boardVerdict(feed, now, routersByUnit){
  if(feed.placement==='SHOP') return { fs: FEED_STATE[feed.state]||'unknown', witness:null };
  if(feed.placement!=='FIELD') return { fs:'unknown', witness:null };
  const fresh = feed.source==='reconeyez' ? RECON_FRESH_MS : CAMERA_FRESH_MS;
  const listed=(feed.cameraList||[]).filter(c=>c && !c.removed && c.atSite!==false);
  const statuses = listed.length ? listed.map(c=>c.status)
    : [...Array(feed.online||0).fill('online'), ...Array(feed.offline||0).fill('offline'), ...Array(feed.unknown||0).fill('unknown')];
  const states=statuses.map(s=>presented(s, feed.observedAt, now, fresh));
  const on=states.filter(s=>s==='online').length, off=states.filter(s=>s==='offline').length;
  const fs=verdictOf(on, off, states.length-on-off);
  if(fs!=='unknown' || !routersByUnit) return { fs, witness:null };
  const witness=routerWitness(feed, routersByUnit.get(exactUnitName(feed.unit))||[], now);
  return witness ? { fs: witness.state==='online' ? 'up' : 'down', witness } : { fs, witness:null };
}
/** Group the router list by exact unit name, as boardData() does. */
export function routersByUnitName(routers){
  if(!Array.isArray(routers)) return null;
  const m=new Map();
  for(const r of routers){ if(!r) continue; const k=exactUnitName(r.unitKey); m.set(k,[...(m.get(k)||[]), r]); }
  return m;
}
const SOURCE = { ip_check:'a', reconeyez:'r' };
const text = v => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';

/** inventoryCheck.ts inventoryReview(): an mHelp row COS is still reviewing reads Unknown on the Board. */
function inventoryReview(row){
  const b = row.binding;
  if (b?.placementHeld) return 'Check placement';
  if (b?.state === 'held') return b.reason === 'identity_conflict' ? 'Conflicting unit records' : 'Check possible duplicate';
  if (b?.state !== 'unlinked' || !b.reason || b.reason === 'no_reviewed_inventory_binding') return '';
  if (/type.changed/i.test(b.reason)) return 'Check equipment type';
  if (/label/i.test(b.reason)) return 'Check unit name';
  if (/installation/i.test(b.reason)) return 'Check installation';
  return 'Check identity and site';
}
/** mHelp records as the Board holds them (boardData.ts boardMhelp): stands set apart by place, review and flag kept. */
export function mhelpRecords(upload){
  if(!upload || !Array.isArray(upload.records)) return null;
  const recs=[], fieldSupport=[], shopSupport=[];
  for(const item of upload.records){
    if(!item || typeof item.productId!=='string') continue;
    const place = item.placement==='FIELD' ? 'field' : 'shop', cat = text(item.category);
    const review = inventoryReview(item);
    const r = { ...(review ? {review} : {}), id:item.productId, label:text(item.unitNumber), cat,
      flag: item.uploadLifecycle==='DO_NOT_USE' ? 'D' : item.uploadLifecycle==='MISSING' ? 'M' : '',
      place, cust: place==='field' ? text(item.customer) : '' };
    (STANDS.has(cat) ? (place==='field' ? fieldSupport : shopSupport) : recs).push(r);
  }
  recs.sort((a,b)=>a.cat.localeCompare(b.cat) || a.label.localeCompare(b.label,undefined,{numeric:true}));
  return { recs, fieldSupport, shopSupport };
}

/** One feed unit as the Board's view() sees it. A placement set by hand in COS is already in the feed's placement. */
function feedView(u, now, routersByUnit){
  const s = SOURCE[u.source] || 'v', k = String(u.unit||'');
  const hand = {}; if(u.handEdits && u.handEdits.placement) hand.place = 1;
  const place = u.placement==='SHOP' ? 'shop' : 'field';
  const {fs, witness} = boardVerdict(u, now, routersByUnit);
  return { id:k, k, u:{ s, pid: text(u.productId) }, hand, name: text(u.displayName) || nameOf(k,s), place, fs, witness, feed:u };
}

/** The Board's reconcile(): a feed unit matches only the one mHelp record with its A#, and only if no other record or unit claims it. */
function matchAll(vs, mh){
  const match={}, claims=new Map(), duplicateIds=new Set(), byId=new Map(), holds={};
  for(const v of vs){ const pid=productId(v.u.pid); if(pid) claims.set(pid,(claims.get(pid)||0)+1); }
  const supportIds=new Set();
  for(const r of [...(mh.fieldSupport||[]), ...(mh.shopSupport||[])]){ const pid=productId(r.id); if(!pid) continue; if(supportIds.has(pid)) duplicateIds.add(pid); supportIds.add(pid); }
  for(const r of mh.recs){ const pid=productId(r.id); if(!pid) continue; const records=byId.get(pid)||[]; records.push(r); byId.set(pid,records); if(records.length>1 || supportIds.has(pid)) duplicateIds.add(pid); }
  const used=new Set();
  for(const v of vs){
    const pid=productId(v.u.pid), records=byId.get(pid)||[];
    const r=records.length===1 && !duplicateIds.has(pid) && claims.get(pid)===1 ? records[0] : null;
    if(r){ used.add(r); match[v.id]={rec:r}; }
    else holds[v.id] = !pid ? 'No A# linked in COS.' : records.length || claims.get(pid)>1 ? 'A# '+pid+' is claimed by more than one record.' : 'A# '+pid+' is not in the current mHelp equipment list.';
  }
  const mhOnly = mh.recs.filter(r => productId(r.id) && !used.has(r) && !duplicateIds.has(r.id));
  return { match, mhOnly, holds, duplicateIds };
}

/**
 * Every unit with the Board's status: down, issues, up, unknown, shop, shopOnline, notin (identity held) or nm (not monitored).
 * mHelp decides Field or Shop unless a person set the place by hand. A unit counts only if its A# links it to one mHelp record.
 * A Field unit in mHelp with no camera record is Unknown, as on the Board.
 */
export function boardViews(feed, mh, now = Date.now(), routersByUnit = null, pulseRows = null){
  const pulses = pulseRows ? mergePulses(new Map(), pulseRows, now) : null;
  const vs = (feed||[]).map(u => feedView(u, now, routersByUnit));
  if(!mh) return vs.map(v => ({...v, status: v.place==='shop' ? ((v.fs==='up'||v.fs==='issues') ? 'shopOnline' : 'shop') : v.fs, counted:true}));
  const {match, mhOnly, holds, duplicateIds} = matchAll(vs, mh);
  for(const v of vs){ const m=match[v.id];
    if(m){ v.counted=true; v.rec=m.rec; v.mhelpPlace=m.rec.place;
      if(!v.hand.place && v.place!==m.rec.place){ v.placeDiffers=true; v.place=m.rec.place; }
      if(pulses && pulses.size && m.rec.place==='field' && !m.rec.review && !m.rec.flag && !notMonitored(m.rec)){
        const next=pulsed(v, pulses, now);
        if(next){ v.fs=next.unit.vd; v.witness=null; }
      }
      // Missing or do not use reads Unknown. A row only "to review" still counts when the same A# matches, as on the Board.
      if(m.rec.flag){ v.fs='unknown'; v.witness=null; v.held=m.rec.flag==='M' ? 'Marked missing in mHelp.' : 'Marked do not use in mHelp.'; }
      v.status = v.place==='shop' ? ((v.fs==='up'||v.fs==='issues') ? 'shopOnline' : 'shop') : v.fs;
    } else { v.counted=false; v.status='notin'; v.identityHold=holds[v.id]; }
  }
  for(const r of mhOnly){
    const f=famOfCat(r.cat), nm = r.place==='field' && notMonitored(r);
    const fam = ({SP:1,SS:1,RG:1,HE:1}[f]) ? "Alibi" : ({SN:1,S4:1,CV:1,TH:1,RD:1,RSU:1}[f]) ? "Avigilon" : (f==="RC"||f==="Recon") ? "Recon II" : "Other";
    vs.push({ id:'mh~'+r.id, k:r.label, name:r.label.replace(/\s*-?\s*DO NOT USE/i,'').trim(), place:r.place, fam, nm, mhOnly:true, counted:true, rec:r,
      status: nm ? 'nm' : r.place==='field' ? 'unknown' : 'shop', u:{s:'m',pid:r.id}, hand:{} });
  }
  // Shop stands are listed in the shop, as on the Board; they never reach the up, down or unknown counts.
  for(const r of mh.shopSupport||[]) if(!duplicateIds.has(r.id)) vs.push({ id:'mh~'+r.id, k:r.label, name:r.label, place:'shop', fam:'Other', nm:false, support:true, mhOnly:true, counted:true, rec:r, status:'shop', u:{s:'m',pid:r.id}, hand:{} });
  return vs;
}

/** The Board's countable() rule: an Unknown counts only when it is a Field unit COS is meant to check. */
export const countable = v => v.status!=='unknown' || (v.place==='field' && (!v.mhOnly || (v.fam!=='Other' && !v.nm)));
export function boardCounts(vs){
  const c={up:0,down:0,camera_issues:0,unknown:0};
  for(const v of vs){ if(!countable(v)) continue; if(v.status==='up') c.up++; else if(v.status==='down') c.down++; else if(v.status==='issues') c.camera_issues++; else if(v.status==='unknown') c.unknown++; }
  return c;
}
