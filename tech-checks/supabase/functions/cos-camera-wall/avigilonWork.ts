/** Plan only due, oldest-attempted Avigilon still requests. No device or credential access here. */
export const AV_PORTS = [1400, 1500, 1600, 1700, 1800, 1900];
type Seen = {at?:number; skip?:string; until?:number};
export function planAvigilonSnapshotWork<T extends {id:number}>(units: readonly T[], state: Record<string,Seen>, now:number) {
  const seenIds=new Set<number>();
  const age=(id:number,port:number) => {
    const at=state[`${id}-${port}`]?.at;
    return typeof at==='number' && Number.isFinite(at) && at<=now ? at : 0;
  };
  const work:{unit:T;ports:number[];oldest:number}[]=[];
  for(const unit of units) {
    if(!Number.isSafeInteger(unit.id) || unit.id<=0 || seenIds.has(unit.id)) continue;
    seenIds.add(unit.id);
    const ports=AV_PORTS.filter(port=>{
      const saved=state[`${unit.id}-${port}`];
      return !(saved?.skip && typeof saved.until==='number' && saved.until>now);
    }).sort((a,b)=>age(unit.id,a)-age(unit.id,b)||a-b);
    if(ports.length) work.push({unit,ports,oldest:age(unit.id,ports[0])});
  }
  return work.sort((a,b)=>a.oldest-b.oldest||a.unit.id-b.unit.id);
}

/** A probe candidate is not an enumerated recorder channel. This is saved JPEG/attempt evidence only. */
export type AvAttempt={at?:number;skip?:string;until?:number};
type SavedStill={device:number;port:number;at:string};
type CandidateStatus='never attempted'|'saved still'|'closed'|'no answer'|'refused the login'|'unsupported response'|'temporary response'|'save failed'|'attempted without saved still'|'unknown response';
const MS30=30*60*1000;
const timeOrNull=(n:unknown,now:number):number|null=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=now?n:null;
const iso=(n:number|null)=>n===null?null:new Date(n).toISOString();
export function savedStillCoverage<T extends {id:number;unit_key:string}>(units:readonly T[], state:Record<string,AvAttempt>, files:readonly SavedStill[], now:number) {
  const saved=new Map<string,number>();
  for(const file of files){
    if(!AV_PORTS.includes(file.port))continue;
    const at=timeOrNull(Date.parse(file.at),now);
    if(at===null)continue;
    const k=`${file.device}-${file.port}`;
    saved.set(k,Math.max(saved.get(k)||0,at));
  }
  const seen=new Set<number>();
  const rows=[];
  for(const unit of units){
    if(!Number.isSafeInteger(unit.id)||unit.id<=0||seen.has(unit.id)||typeof unit.unit_key!=='string'||!unit.unit_key)continue;
    seen.add(unit.id);
    const candidates=AV_PORTS.map(port=>{
      const k=`${unit.id}-${port}`, attempt=state[k], lastTry=timeOrNull(attempt?.at,now), lastSaved=timeOrNull(saved.get(k),now);
      const cooldown=typeof attempt?.until==='number'&&Number.isFinite(attempt.until)&&attempt.until>now&&attempt.until<=8.64e15?new Date(attempt.until).toISOString():null;
      let status:CandidateStatus;
      if(lastTry===null)status=lastSaved!==null?'saved still':'never attempted';
      else if(attempt.skip==='not a camera')status='unsupported response';
      else if(attempt.skip==='closed'||attempt.skip==='no answer'||attempt.skip==='refused the login'||attempt.skip==='temporary response'||attempt.skip==='save failed')status=attempt.skip;
      else if(attempt.skip)status='unknown response';
      else status=lastSaved!==null&&lastSaved>=lastTry?'saved still':'attempted without saved still';
      return {port,status,lastAttemptAt:iso(lastTry),lastSavedAt:iso(lastSaved),cooldownUntil:cooldown,
        savedStillWithin30Minutes:lastSaved!==null&&now-lastSaved<=MS30};
    });
    rows.push({device:unit.id,unit:unit.unit_key,candidates,
      savedStillWithin30Minutes:candidates.some(c=>c.savedStillWithin30Minutes),
      everSavedStill:candidates.some(c=>c.lastSavedAt!==null)});
  }
  return {eligibleEndpointUnits:rows.length,unitsWithRecentSavedStill:rows.filter(r=>r.savedStillWithin30Minutes).length,
    unitsWithoutAnySavedStill:rows.filter(r=>!r.everSavedStill).length,units:rows};
}
