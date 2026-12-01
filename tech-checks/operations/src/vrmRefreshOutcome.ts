type Row = {installationId:number;name:string;errorCode:string|null;measurements: readonly {metric:string;source:string;instance:number;observedAt:string}[]};
type Snapshot = {rows:readonly Row[];invalid:boolean};
type Sync = {state:string;error:string|null};
export function vrmRefreshOutcome(previous:Snapshot,next:Snapshot,sync:Sync):string {
 if (next.invalid) return 'The power readings could not be verified.';
 if (sync.state==='syncing') return 'A Victron sync is already running. Showing the latest saved readings.';
 if (sync.error || sync.state==='error') return 'Victron sync did not complete. Showing the latest saved readings.';
 const seen = new Map<string,number>();
 const key=(r:Row,m:Row['measurements'][number])=>JSON.stringify([r.installationId,r.name,m.metric,m.source,m.instance]);
 for(const r of previous.rows) for(const m of r.measurements){
   const time=Date.parse(m.observedAt), id=key(r,m);
   if(Number.isFinite(time))seen.set(id,Math.max(seen.get(id)??-Infinity,time));
 }
 const usable=next.rows.filter(r=>!r.errorCode);
 const fresh=usable.filter(r=>r.measurements.some(m=>{
   const time=Date.parse(m.observedAt);
   return Number.isFinite(time)&&time>(seen.get(key(r,m))??-Infinity);
 }));
 if(!usable.some(r=>r.measurements.length))return 'No verified power readings were returned.';
 const missing=next.rows.some(r=>r.errorCode);
 if(fresh.length)return 'Newer power readings received for '+fresh.length+(fresh.length===1?' installation.':' installations.')+(missing?' Some installs could not be read.':'');
 return 'No newer power readings. Showing the latest saved readings.'+(missing?' Some installs could not be read.':'');
}
