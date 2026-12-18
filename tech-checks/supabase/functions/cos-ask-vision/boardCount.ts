// deno-lint-ignore-file
// @ts-nocheck
// The COS Board's own count, for Ask Vision. James, 18 Dec 2026: Vision said more units were down than the
// Fleet board showed. Vision counted the camera feed's placement; the Board counts mHelp's (the official count).
// The matching helpers between the BEGIN and END marks are copied word for word from
// tech-checks/operations/src/cosBoard/boardApp.ts, and a test fails if the two ever differ.
// BEGIN boardApp copy
function nameOf(k,s){
  if(s==="r"){ const m=k.match(/^RII[- ]?0*(\d+)/i); return m ? "RII-"+m[1].padStart(3,"0") : k; }
  const pairs=[[/^SOLAR ?SPOTTER\s*/i,"Solar Spotter "],[/^SS HYBRID\s*/i,"SS Hybrid "],[/^SPOTTER NVR\s*/i,"Spotter NVR "],[/^SPOTTER\s*/i,"Spotter "],
    [/^RANGER\s*/i,"Ranger "],[/^HELIOS\s*/i,"Helios "],[/^SNIPER ALIBI\s*/i,"Sniper Alibi "],[/^SNIPER\s*/i,"Sniper "],[/^CAM ?V\s*/i,"CAM V "]];
  for(const [re,rep] of pairs) if(re.test(k)) return k.replace(re,rep).trim();
  return k; }
function famOfCat(c){ if(/^Spotter/.test(c)) return "SP"; if(c==="Solar Spotter") return "SS"; if(c==="Sniper 4") return "S4"; if(/^Thermal/.test(c)) return "TH"; if(/^Radar/.test(c)) return "RD";
  if(/^Sniper/.test(c)) return "SN"; if(c==="CAM-V") return "CV"; if(c==="Recon II") return "RC"; if(/^RANGER/i.test(c)) return "RG"; if(/^Helios/.test(c)) return "HE"; return c; }
function numFirst(t){ const m=String(t).replace(/\(.*?\)/g," ").match(/(\d+(?:\.\d+)?)/); return m ? String(parseFloat(m[1])) : ""; }
function numLast(t){ const m=String(t).match(/\d+/g); return m ? String(parseInt(m[m.length-1],10)) : ""; }
const LASTNUM = { SN:1, S4:1, SA:1, TH:1, RD:1 };
function mhKey(r){ const fam=famOfCat(r.cat); const lab=r.label.replace(/-?\s*DO NOT USE/i,"").replace(/\bES\b/i,""); return [fam, LASTNUM[fam] ? numLast(lab) : numFirst(lab)]; }
function bdKey(v){ const N=v.name.toUpperCase(); let fam=null;
  if(v.u.s==="r") fam = /^RII/.test(N) ? "RC" : null;
  else if(/^RII|^RECON II/.test(N)) fam="RC";
  else if(/^SOLAR ?SPOTTER/.test(N) || /^SS ?\d/.test(N)) fam="SS";
  else if(/^SS ?HYBRID/.test(N)) fam="SH";
  else if(/^SPOTTER/.test(N)) fam="SP";
  else if(/^RANGER/.test(N)) fam="RG";
  else if(/^HELIOS/.test(N)) fam="HE";
  else if(/^SNIPER ALIBI/.test(N)) fam="SA";
  else if(/^SNIPER 4[ -]\d/.test(N)) fam="S4";
  else if(/^SNIPER/.test(N)) fam="SN";
  else if(/^CAM ?V/.test(N)) fam="CV";
  if(!fam) return [null,""];
  return [fam, LASTNUM[fam] ? numLast(N) : numFirst(N.replace(/^SS ?HYBRID|^SOLAR ?SPOTTER|^SPOTTER( NVR)?|^SS|^RECON II|^CAM ?V/,""))]; }
const GROUP = { SP:1, SS:1, SH:1, SN:2, SA:2, TH:2, RD:2 };
// END boardApp copy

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

/** mHelp records as the Board holds them (boardData.ts boardMhelp): shop stands left out, field stands set apart. */
export function mhelpRecords(upload){
  if(!upload || !Array.isArray(upload.records)) return null;
  const recs=[];
  for(const item of upload.records){
    if(!item || typeof item.productId!=='string') continue;
    const place = item.placement==='FIELD' ? 'field' : 'shop', cat = text(item.category);
    if(STANDS.has(cat)) continue;
    recs.push({ id:item.productId, label:text(item.unitNumber), cat, place, cust: place==='field' ? text(item.customer) : '' });
  }
  recs.sort((a,b)=>a.cat.localeCompare(b.cat) || a.label.localeCompare(b.label,undefined,{numeric:true}));
  return { recs };
}

/** One feed unit as the Board's view() sees it. A placement set by hand in COS is already in the feed's placement. */
function feedView(u, now, routersByUnit){
  const s = SOURCE[u.source] || 'v', k = String(u.unit||'');
  const hand = {}; if(u.handEdits && u.handEdits.placement) hand.place = 1;
  const place = u.placement==='SHOP' ? 'shop' : 'field';
  const {fs, witness} = boardVerdict(u, now, routersByUnit);
  return { id:k, k, u:{ s, pid: text(u.productId) }, hand, name: text(u.displayName) || nameOf(k,s), place, fs, witness, feed:u };
}

/** Line feed units up against mHelp the way the Board's reconcile() does: Product ID, then family and number, then same number in the family group. */
function matchAll(vs, mh){
  const match={}, used=new Set(), byKey={}, keys=mh.recs.map(mhKey), byId={};
  mh.recs.forEach((r,i)=>{ const k=keys[i].join("|"); (byKey[k]=byKey[k]||[]).push(i); byId[r.id]=i; });
  const sorted=vs.slice().sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})), bk=new Map(), left=[];
  for(const v of sorted){ const i = v.u.pid ? byId[v.u.pid] : undefined; if(i!=null && !used.has(i)){ used.add(i); match[v.id]={ rec:mh.recs[i], fuzzy:false }; } }
  for(const v of sorted){ const k=bdKey(v); bk.set(v.id,k); if(match[v.id]) continue; let hit=-1;
    if(k[0] && k[1]!=="") for(const i of (byKey[k.join("|")]||[])) if(!used.has(i)){ hit=i; break; }
    if(hit>=0){ used.add(hit); match[v.id]={ rec:mh.recs[hit], fuzzy:false }; } else left.push(v); }
  for(const v of left){ const k=bk.get(v.id), g=GROUP[k[0]]; let best=-1;
    if(g && k[1]!==""){ const n=Math.floor(parseFloat(k[1]));
      mh.recs.forEach((r,i)=>{ if(used.has(i) || GROUP[keys[i][0]]!==g || keys[i][1]==="" || Math.floor(parseFloat(keys[i][1]))!==n) return;
        if(best<0 || (r.place===v.place && mh.recs[best].place!==v.place)) best=i; }); }
    if(best>=0){ used.add(best); match[v.id]={ rec:mh.recs[best], fuzzy:true }; } }
  const mhOnly = mh.recs.filter((r,i)=>!used.has(i));
  return { match, mhOnly };
}

/**
 * Every unit with the Board's status: down, issues, up, unknown, shop, shopOnline, notin (not in mHelp) or nm (not monitored).
 * mHelp decides Field or Shop unless a person set the place by hand. A unit counts only if mHelp has it.
 * A Field unit in mHelp with no camera record is Unknown, as on the Board.
 */
export function boardViews(feed, mh, now = Date.now(), routersByUnit = null){
  const vs = (feed||[]).map(u => feedView(u, now, routersByUnit));
  if(!mh) return vs.map(v => ({...v, status: v.place==='shop' ? ((v.fs==='up'||v.fs==='issues') ? 'shopOnline' : 'shop') : v.fs, counted:true}));
  const {match, mhOnly} = matchAll(vs, mh);
  for(const v of vs){ const m=match[v.id];
    if(m){ v.counted=true; v.rec=m.rec; v.mhelpPlace=m.rec.place;
      if(!v.hand.place && v.place!==m.rec.place){ v.placeDiffers=true; v.place=m.rec.place; }
      v.status = v.place==='shop' ? ((v.fs==='up'||v.fs==='issues') ? 'shopOnline' : 'shop') : v.fs;
    } else { v.counted=false; v.status='notin'; }
  }
  for(const r of mhOnly){
    const f=famOfCat(r.cat), nm = r.place==='field' && notMonitored(r);
    const fam = ({SP:1,SS:1,RG:1,HE:1}[f]) ? "Alibi" : ({SN:1,S4:1,CV:1,TH:1,RD:1,RSU:1}[f]) ? "Avigilon" : (f==="RC"||f==="Recon") ? "Recon II" : "Other";
    vs.push({ id:'mh~'+r.id, k:r.label, name:r.label.replace(/\s*-?\s*DO NOT USE/i,'').trim(), place:r.place, fam, nm, mhOnly:true, counted:true, rec:r,
      status: nm ? 'nm' : r.place==='field' ? 'unknown' : 'shop', u:{s:'m',pid:r.id}, hand:{} });
  }
  return vs;
}

/** The Board's countable() rule: an Unknown counts only when it is a Field unit COS is meant to check. */
export const countable = v => v.status!=='unknown' || (v.place==='field' && (!v.mhOnly || (v.fam!=='Other' && !v.nm)));
export function boardCounts(vs){
  const c={up:0,down:0,camera_issues:0,unknown:0};
  for(const v of vs){ if(!countable(v)) continue; if(v.status==='up') c.up++; else if(v.status==='down') c.down++; else if(v.status==='issues') c.camera_issues++; else if(v.status==='unknown') c.unknown++; }
  return c;
}
