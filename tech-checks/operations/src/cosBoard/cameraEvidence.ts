import {unitVerdict} from '../../shared/starUnitStatus';
import type {BoardCamera, BoardUnit} from './boardData';
import type {WallCamera} from '../cameraWall';
import {PORT_FRESH_MS, portKey, type LiveCheck, type PortCheck} from './boardRecheck';

const key = (s:string) => s.trim().replace(/\s+/g,' ').toUpperCase();
const time = (s?:string|null) => Date.parse(s || '') || 0;
export const RECHECK_MS = 10 * 60_000;
function current(at:number, now:number, life:number) {
  return at > 0 && at <= now + 5000 && now - at < life;
}

// Duplicate ports must never select a camera by array order, even for a saved check.
export function portIndex(rows:PortCheck[]) {
  const out = new Map<string,PortCheck|null>();
  const ids = new Map<number,number>();
  for(const row of rows) ids.set(row.id, (ids.get(row.id)||0)+1);
  for (const r of rows) {
    const k=portKey(r.unit,r.port);
    out.set(k, out.has(k) || ids.get(r.id)!==1 || r.id<=0 ? null : r);
  }
  return out;
}

// Some live status feeds omit the parallel device ID array. The signed-in port
// reader supplies the ID, only for a unique matching unit, web port and camera label.
export function withPortIds(unit:string, list:BoardCamera[], ports?:Map<string,PortCheck|null>){
  if(!ports || !list.length || list.some(c=>c.deviceId!==undefined)) return list;
  const bound=list.map(c=>{
    if(c.type || !c.p || list.filter(x=>x.p===c.p).length!==1) return c;
    const row=ports.get(portKey(unit,c.p));
    return row && key(c.name) && key(row.name)===key(c.name) ? {...c,deviceId:row.id} : c;
  });
  return bound.some((c,i)=>c!==list[i]) ? bound : list;
}

export function matchingCheck(unit:string, list:BoardCamera[], result:LiveCheck, observed:number, now:number) {
  const at=time(result.checkedAt);
  if (key(result.unit)!==key(unit) || !current(at,now,RECHECK_MS) || at < observed*1000 || !result.cameras.length) return false;
  const unique=new Set<number>(), ports=new Set<number>();
  for(const r of result.cameras) {
    const candidates=list.filter(c=>c.p===r.port);
    if (unique.has(r.id) || ports.has(r.port) || candidates.length!==1) return false;
    const c=candidates[0];
    if(c.deviceId ? c.deviceId!==r.id : key(c.name)!==key(r.name)) return false;
    unique.add(r.id); ports.add(r.port);
  }
  return true;
}

// Work from the original provider reading on every render. Direct video or
// an open port can explain a warning, but only a new Star answer changes counts.
export function checkedUnit(u:BoardUnit,list:BoardCamera[],result:LiveCheck,now:number) {
  if (u.s!=='v' || u.pl!=='field' || u.x || !u.pid || !result.starRead ||
      !matchingCheck(u.k,list,result,u.t,now)) return null;
  const counted=list.filter(c=>!c.type);
  if (counted.length!==u.n || !counted.length ||
      counted.filter(c=>c.st===1).length!==u.on || counted.filter(c=>c.st===0).length!==u.off) return null;
  const next=list.map(c=>{
    if(c.type || !c.deviceId || !c.p) return c;
    const hit=result.cameras.find(r=>r.id===c.deviceId && r.port===c.p);
    if(!hit?.starLive || hit.star==='unknown' ||
       (hit.star==='online')!==(hit.verdict==='online')) return c;
    return {...c,st:hit.star==='online' ? 1 as const : 0 as const,lo:hit.star==='online' ? 0 : time(hit.starOnlineAt)/1000};
  });
  if(next.every((c,i)=>c===list[i])) return null;
  const used=next.filter(c=>!c.type);
  const on=used.filter(c=>c.st===1).length, off=used.filter(c=>c.st===0).length;
  const verdict=unitVerdict(on,off,used.length-on-off);
  const vd=({GREEN:'up',RED:'down',YELLOW:'issues',UNKNOWN:'unknown'} as const)[verdict];
  const stamp=time(result.checkedAt)/1000;
  // A partial answer must not refresh the age of untouched cameras.
  const complete=used.every(c=>!list.includes(c));
  return {unit:{...u,on,off,vd,bad:used.filter(c=>c.st!==1).map(c=>c.name.replace(/;/g,',')).join(';'),
    ...(complete ? {t:stamp} : {}), ...(vd==='up' ? {lr:0} : {})}, cameras:next};
}

export function cameraEvidence(unit:string, camera:BoardCamera, list:BoardCamera[], wall:WallCamera[]|null,
  ports:Map<string,PortCheck|null>|undefined, result:LiveCheck|null, observed:number, now:number) {
  if(camera.type || !camera.p || list.filter(x=>x.p===camera.p).length!==1) return null;
  const r=result && matchingCheck(unit,list,result,observed,now) ? result : null;
  const hit=r?.cameras.find(v=>v.port===camera.p);
  const port=ports?.get(portKey(unit,camera.p));
  const saved=port && (camera.deviceId ? camera.deviceId===port.id : key(camera.name)===key(port.name)) ? port : null;
  const pics=camera.deviceId ? (wall || []).filter(x=>x.id===camera.deviceId) : [];
  const pic=pics.length===1 && pics[0].ok && key(pics[0].unit)===key(unit) && pics[0].placement!=='SHOP' ? pics[0] : null;
  const picture=time(pic?.takenAt);
  const pictureAt=current(picture,now,PORT_FRESH_MS) ? picture/1000 : 0;
  const checked=time(r?.checkedAt);
  const portAt=hit && checked>=time(saved?.at) ? (hit.open && hit.web!==null ? checked/1000 : 0)
    : saved?.open && current(time(saved.at),now,PORT_FRESH_MS) ? time(saved.at)/1000 : 0;
  const starAt=r?.starRead && hit?.starLive && hit.star!=='unknown' ? checked/1000 : observed;
  return {pictureAt,portAt,starAt,hit,saved,failedAt:hit && !hit.open ? checked/1000 : 0};
}
