import {useEffect,useMemo,useState} from 'react';
import type {HolidaySite} from './holidayCalModel';
import {approvalBlock,approveFor,localTime,previewFor,runStatus,scopeFor,sameWindow,sameIds,type Phase,type Receipt,type Scope,type Week} from './holidayNative';

const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
function weekText(w:Week){return DAYS.map((d,i)=>d+': '+(w[String(i)].length?w[String(i)].join(', '):'not armed')).join(' · ')}
const time=(s:string,zone='America/Chicago')=>localTime(Date.parse(s),zone);
export default function HolidayNativeApproval({sites}:{sites:HolidaySite[]}){
 const units=useMemo(()=>[...new Set(sites.flatMap(s=>s.units))].sort(),[sites]);
 const [unit,setUnit]=useState(''),[phase,setPhase]=useState<Phase>('apply_christmas');
 const [scope,setScope]=useState<Scope|null>(null),[receipts,setReceipts]=useState<Receipt[]>([]);
 const [held,setHeld]=useState<Record<number,string>>({}),[busy,setBusy]=useState(''),[confirm,setConfirm]=useState(false);
 const [error,setError]=useState(''),[message,setMessage]=useState(''),[unknownApproval,setUnknownApproval]=useState(false);
 const [now,setNow]=useState(Date.now()),[statusStale,setStatusStale]=useState(false);
 useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(id)},[]);
 const clear=()=>{setScope(null);setReceipts([]);setHeld({});setConfirm(false);setError('');setMessage('');setUnknownApproval(false);setStatusStale(false)};
 const changeUnit=(v:string)=>{setUnit(v);clear()};
 const reload=async()=>{if(!unit)return;setScope(null);setReceipts([]);setHeld({});setConfirm(false);setError('');setStatusStale(false);setBusy('status');
   const r=await scopeFor(unit);if(r.ok){setScope(r.data);setNow(Date.now());setUnknownApproval(false);}else setError(r.error);setBusy('');
 };
 const ongoing=!!scope?.runs.some(r=>['ready','applying','active','restoring','needs_attention'].includes(r.phase));
 useEffect(()=>{
  if(!unit||!ongoing||busy)return;
  let live=true,checking=false;
  const id=setInterval(async()=>{if(checking)return;checking=true;const r=await scopeFor(unit);checking=false;if(!live)return;
   if(r.ok){setScope(r.data);setStatusStale(false)}else{setStatusStale(true);setError('Automatic status read failed. Showing last saved evidence only. '+r.error);}
  },20000);
  return()=>{live=false;clearInterval(id)};
 },[unit,ongoing,busy]);
 const scopeReady=!!scope&&!statusStale&&!scope.hold_reason&&!!scope.product&&!!scope.site&&scope.cameras.length>0&&scope.cameras.length<=16&&scope.cameras.every(c=>c.eligible)&&!scope.runs.some(r=>['ready','active','applying','restoring','needs_attention'].includes(r.phase));
 const preview=async()=>{if(!scope||!scopeReady)return;
   setReceipts([]);setHeld({});setError('');setMessage('');setConfirm(false);
   const good:Receipt[]=[];
   for(const c of scope.cameras){setBusy('Reading camera '+c.camera);const r=await previewFor(scope,c.camera,phase);
    if(r.ok){good.push(r.data);setReceipts([...good])}else setHeld(old=>({...old,[c.camera]:r.error}));
   }
   setNow(Date.now());setBusy('');
 };
 const block=statusStale?'Server status is stale. Read again.':approvalBlock(scope,receipts,now);
 const approve=async()=>{if(!scope||block||!confirm||busy||unknownApproval)return;setBusy('Confirming queue with server');setConfirm(false);setError('');setMessage('');
   const a=await approveFor(scope,receipts);setReceipts([]);setHeld({});
   if(a.ok)setMessage('Server accepted the complete unit queue. Checking persisted status; no camera change is proven by this receipt.');
   else {setError(a.error);setUnknownApproval(true);setMessage('Approval was not confirmed. Do not send it again; read the server status first.')}
   setScope(null);
   const read=await scopeFor(unit);
   if(read.ok){setScope(read.data);setUnknownApproval(!a.ok);
    if(a.ok){const found=read.data.runs.filter(r=>a.data.run_ids.includes(r.run_id)&&r.product===a.data.product&&sameWindow(r.window,a.data.window));if(found.length!==a.data.run_ids.length||!sameIds(found.map(r=>r.camera),a.data.camera_ids)){setMessage('Queue response received, but complete persisted run readback is missing. Needs attention.');setUnknownApproval(true)}
      else setMessage('Complete unit queue recorded. Camera status below comes from the saved worker ledger.');}
   }else{setError((a.ok?'Queue response received; persisted state not confirmed. ':'')+read.error);setUnknownApproval(true)}
   setBusy('');
 };
 const first=receipts[0];
 return <section className="hcal-native" aria-label="Verified holiday camera approval">
  <div className="hcal-cams-head"><div><h4>Verified camera approval</h4><p>Check the exact unit, review every camera, then approve its saved window. This is separate from existing holiday jobs.</p></div><span className="hcal-chip gold">Native workflow</span></div>
  <div className="hcal-native-picks">
   <label>Unit<select aria-label="Verified holiday unit" value={unit} disabled={!!busy} onChange={e=>changeUnit(e.target.value)}><option value="">Choose a unit</option>{units.map(u=><option key={u} value={u}>{u}</option>)}</select></label>
   <label>Holiday window<select aria-label="Verified holiday window" value={phase} disabled={!!busy} onChange={e=>{setPhase(e.target.value as Phase);setReceipts([]);setHeld({});setConfirm(false);setMessage('');setError('')}}><option value="apply_christmas">Christmas / whole break</option><option value="apply_newyear">New Year</option></select></label>
  </div>
  <div className="hcal-actions"><button type="button" disabled={!unit||!!busy} onClick={()=>void reload()}>{busy==='status'?'Reading status…':'Read exact unit & status'}</button></div>
  {busy&&<p className="hcal-quiet" role="status">{busy}…</p>}
  {error&&<p role="alert" className="hcal-note bad">{error}</p>}
  {message&&<p role="status" className="hcal-note">{message}</p>}
  {scope&&<>
   <p><b>{scope.unit}</b> · Product {scope.product??'unverified'} · {scope.site??'site unverified'}</p>
   <p className="hcal-quiet">{scope.cameras.length} current monitoring camera{scope.cameras.length===1?'':'s'} · server read {time(scope.observed_at)}{statusStale?' · stale':''}</p>
   <p className={'hcal-native-gate '+(scope.release_enabled&&scope.restore_ready?'ready':'held')}>{!scope.release_enabled?'Native release disabled — preview only.':!scope.restore_ready?'Independent restoration not ready — approval blocked.':'Independent restoration readiness confirmed at the last server read.'}</p>
   {scope.hold_reason&&<p role="alert" className="hcal-note bad">{scope.hold_reason}</p>}
   <div className="hcal-actions"><button type="button" disabled={!scopeReady||!!busy||unknownApproval} onClick={()=>void preview()}>Preview all monitoring cameras</button></div>
   {first&&<div className="hcal-native-watchful"><strong>Watchful · verified existing Armed event</strong><p>{first.site} · Auto mode</p><p>{localTime(first.window.start,first.window.zone)} – {localTime(first.window.end,first.window.zone)}</p><p className="hcal-quiet">Site time zone: {first.window.zone} · Event {first.window.eventId}. Preview does not change this event or monitoring mode.</p></div>}
   <div className="hcal-native-rows">{scope.cameras.map(c=>{
    const r=receipts.find(x=>x.camera===c.camera);
    return <div key={c.camera} className="hcal-native-row"><div className="hcal-native-title"><strong>{c.name||'Camera'} · ID {c.camera}</strong><span className={'hcal-chip '+(!c.eligible||held[c.camera]?'red':r?'blue':'grey')}>{!c.eligible||held[c.camera]?'Held':r?'Preview saved':'Not previewed'}</span></div>
     <p className="hcal-quiet">{c.model??'Model unverified'}</p>
     {held[c.camera]&&<p role="alert">{held[c.camera]}</p>}
     {!c.eligible&&<p>Exact Field camera binding unavailable.</p>}
     {r&&<><p><b>Holiday:</b> {localTime(r.window.start,r.window.zone)} – {localTime(r.window.end,r.window.zone)}</p><p><b>Warnings during armed hours:</b> {r.warnings.length?r.warnings.join(' and ')+' scheduled':'no supported outputs to change'}</p>
      <details><summary>Normal / holiday schedules</summary><p><b>Normal and restore:</b> {weekText(r.normal)}</p><p><b>Holiday:</b> {weekText(r.holiday)}</p></details>
      <p className="hcal-quiet">Exact original pages saved privately. Restore due {localTime(r.window.end,r.window.zone)}. Receipt expires {time(r.expires_at,r.window.zone)}.</p></>}
    </div>
   })}</div>
   <p className="hcal-quiet">{receipts.length}/{scope.cameras.length} exact preview receipts. {block??'Ready for your explicit approval; no changes have been made.'}</p>
   {!block&&!unknownApproval&&<label className="hcal-native-confirm"><input type="checkbox" checked={confirm} disabled={!!busy} onChange={e=>setConfirm(e.target.checked)}/>I approve the exact product, all listed cameras, displayed local window, warning schedules and saved restoration baseline.</label>}
   <div className="hcal-actions"><button type="button" className="hcal-gold" disabled={!!busy||!!block||!confirm||unknownApproval} onClick={()=>void approve()}>Approve exact unit & queue</button></div>
   <h4>Persisted camera runs</h4>
   {!scope.runs.length?<p className="hcal-quiet">No native runs recorded for this unit.</p>:<div className="hcal-native-rows">{scope.runs.map(r=>{const st=!['restored','held'].includes(r.phase)&&(!r.current_binding||r.product!==scope.product||!scope.cameras.some(c=>c.camera===r.camera&&c.eligible))?{label:'Needs attention · current identity differs',tone:'red'}:runStatus(r,Date.parse(scope.observed_at));return <div className="hcal-native-row" key={r.run_id}>
    <div className="hcal-native-title"><strong>Camera ID {r.camera} · Product {r.product}</strong><span className={'hcal-chip '+(statusStale?'grey':st.tone)}>{statusStale?'Last read · ':''}{st.label}</span></div>
    <p>{r.site} · {localTime(r.window.start,r.window.zone)} – {localTime(r.window.end,r.window.zone)}</p>
    <p className="hcal-quiet">Last ledger update {time(r.updated_at,r.window.zone)}{r.checked_at?' · Verified readback '+time(r.checked_at,r.window.zone):' · No verified readback recorded'}</p>
    <p className="hcal-quiet">Pages attempted {r.attempted.length} · applied {r.applied.length} · restored {r.restored.length}{r.apply_error?' · Apply error recorded':''}{r.restore_error_count?' · '+r.restore_error_count+' restore error(s)':''}</p>
   </div>})}</div>}
   <p className="hcal-quiet">Statuses are saved configuration evidence as of the server read. Physical detection, clips, light/speaker activation and dispatch are not proved by these receipts. Active and queued runs refresh automatically; use Read exact unit & status to refresh on demand.</p>
  </>}
 </section>
}
