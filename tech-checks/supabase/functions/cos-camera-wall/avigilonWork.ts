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
