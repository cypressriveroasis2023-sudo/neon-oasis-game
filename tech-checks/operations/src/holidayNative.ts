// Owner-only candidate API. No camera-settings or Watchful write endpoint is called by this client.
import {readParentAccessToken} from './cosPowerAlarms';

export type Phase = 'apply_christmas' | 'apply_newyear';
export type Window = {start:number; end:number; zone:string; eventId:string; project:string};
export type Week = Record<string,string[]>;
export type Camera = {camera:number; name:string|null; model:string|null; eligible:boolean};
export type Receipt = {preview_id:string; digest:string; unit:string; product:string; camera:number; site:string; expires_at:string; window:Window; normal:Week; holiday:Week; warnings:('sound'|'light')[]; status:'preview_only'; watchfulMode:'Auto'};
export type Run = {run_id:string; camera:number; product:string; site:string; phase:string; window:Window; approved_at:string; checked_at:string|null; updated_at:string; current_binding:boolean; attempted:string[]; applied:string[]; restored:string[]; apply_error:boolean; restore_error_count:number; last_result:string|null};
export type Scope = {unit:string; product:string|null; site:string|null; hold_reason:string|null; cameras:Camera[]; runs:Run[]; restore_ready:boolean; release_enabled:boolean; observed_at:string};
export type Queued = {status:'queued_not_applied'; unit:string; product:string; camera_ids:number[]; run_ids:string[]; window:Window; approved_at:string};
type Answer<T> = {ok:true;data:T}|{ok:false;error:string;uncertain:boolean};
const URL_='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/holiday-native-preflight';
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const str=(x:unknown):x is string=>typeof x==='string'&&x.length>0;
const iso=(x:unknown):x is string=>str(x)&&Number.isFinite(Date.parse(x));
const number=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0;
const product=(x:unknown):x is string=>str(x)&&/^\d+$/.test(x);
const uuid=(x:unknown):x is string=>str(x)&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const strings=(x:unknown):x is string[]=>Array.isArray(x)&&x.every(s=>typeof s==='string');
const validZone=(x:unknown)=>{try{return str(x)&&!!new Intl.DateTimeFormat('en',{timeZone:x}).format(0)}catch{return false}};
const windowOk=(x:unknown):x is Window=>obj(x)&&number(x.start)&&number(x.end)&&x.start<x.end&&validZone(x.zone)&&str(x.eventId)&&uuid(x.project);
const weekOk=(x:unknown):x is Week=>obj(x)&&Object.keys(x).length===7&&Array.from({length:7},(_,i)=>x[String(i)]).every(strings);
const cameraOk=(x:unknown):x is Camera=>obj(x)&&number(x.camera)&&(x.name===null||typeof x.name==='string')&&(x.model===null||typeof x.model==='string')&&typeof x.eligible==='boolean';
const runOk=(x:unknown):x is Run=>obj(x)&&uuid(x.run_id)&&number(x.camera)&&product(x.product)&&str(x.site)&&str(x.phase)&&windowOk(x.window)&&iso(x.approved_at)&&(x.checked_at===null||iso(x.checked_at))&&iso(x.updated_at)&&typeof x.current_binding==='boolean'&&strings(x.attempted)&&strings(x.applied)&&strings(x.restored)&&typeof x.apply_error==='boolean'&&typeof x.restore_error_count==='number'&&Number.isInteger(x.restore_error_count)&&x.restore_error_count>=0;
const scopeOk=(x:unknown):x is Scope=>obj(x)&&str(x.unit)&&(x.product===null||product(x.product))&&(x.site===null||str(x.site))&&(x.hold_reason===null||str(x.hold_reason))&&Array.isArray(x.cameras)&&x.cameras.every(cameraOk)&&new Set(x.cameras.map(c=>c.camera)).size===x.cameras.length&&Array.isArray(x.runs)&&x.runs.every(runOk)&&new Set(x.runs.map(r=>r.run_id)).size===x.runs.length&&typeof x.restore_ready==='boolean'&&typeof x.release_enabled==='boolean'&&iso(x.observed_at);
const receiptOk=(x:unknown):x is Receipt=>obj(x)&&uuid(x.preview_id)&&str(x.digest)&&/^[a-f0-9]{64}$/.test(x.digest)&&str(x.unit)&&product(x.product)&&number(x.camera)&&str(x.site)&&iso(x.expires_at)&&windowOk(x.window)&&weekOk(x.normal)&&weekOk(x.holiday)&&Array.isArray(x.warnings)&&x.warnings.every(w=>w==='sound'||w==='light')&&new Set(x.warnings).size===x.warnings.length&&x.status==='preview_only'&&x.watchfulMode==='Auto';
const queuedOk=(x:unknown):x is Queued=>obj(x)&&x.status==='queued_not_applied'&&str(x.unit)&&product(x.product)&&Array.isArray(x.camera_ids)&&x.camera_ids.every(number)&&Array.isArray(x.run_ids)&&x.run_ids.every(uuid)&&x.camera_ids.length===x.run_ids.length&&new Set(x.run_ids).size===x.run_ids.length&&windowOk(x.window)&&iso(x.approved_at);

async function request<T>(body:Record<string,unknown>,valid:(x:unknown)=>x is T,fetcher=fetch,token?:string|null):Promise<Answer<T>>{
 try{
  const access=token===undefined?await readParentAccessToken():token;
  if(!access)return {ok:false,error:'Owner sign-in required.',uncertain:false};
  const r=await fetcher(URL_,{method:'POST',headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  const j=await r.json().catch(()=>null);
  if(!r.ok)return {ok:false,error:typeof j?.why==='string'?j.why.slice(0,240):typeof j?.error==='string'?j.error.slice(0,240):'Native verification service unavailable ('+r.status+').',uncertain:r.status>=500};
  if(!valid(j))return {ok:false,error:'Incomplete or unrecognized server receipt.',uncertain:true};
  return {ok:true,data:j};
 }catch{return {ok:false,error:'No confirmed response from the native verification service.',uncertain:true}}
}
export const sameWindow=(a:Window,b:Window)=>a.start===b.start&&a.end===b.end&&a.zone===b.zone&&a.project===b.project&&a.eventId===b.eventId;
export const sameIds=(a:number[],b:number[])=>new Set(a).size===a.length&&new Set(b).size===b.length&&a.length===b.length&&a.every(n=>b.includes(n));
export const scopeFor=(unit:string,f?:typeof fetch,t?:string|null)=>request({action:'scope',unit},(x):x is Scope=>scopeOk(x)&&x.unit===unit,f,t);
export const previewFor=(scope:Scope,camera:number,phase:Phase,f?:typeof fetch,t?:string|null)=>request({action:'preview',unit:scope.unit,product:scope.product,camera,phase},(x):x is Receipt=>receiptOk(x)&&x.unit===scope.unit&&x.product===scope.product&&x.site===scope.site&&x.camera===camera,f,t);
export const approveFor=(scope:Scope,receipts:Receipt[],f?:typeof fetch,t?:string|null)=>request({action:'approve',confirm:true,receipts:receipts.map(({preview_id,digest})=>({preview_id,digest}))},(x):x is Queued=>queuedOk(x)&&x.unit===scope.unit&&x.product===scope.product&&sameIds(x.camera_ids,scope.cameras.map(c=>c.camera))&&!!receipts[0]&&sameWindow(x.window,receipts[0].window),f,t);

/** Exact full receipt list, one window and no unresolved reservations. Server independently checks all of these. */
export function approvalBlock(scope:Scope|null,receipts:Receipt[],now:number):string|null{
 if(!scope)return 'Read the server’s current unit first.';
 if(scope.hold_reason||!scope.product||!scope.site||!scope.cameras.length||scope.cameras.length>16||scope.cameras.some(c=>!c.eligible))return scope.hold_reason||'Exact whole-unit identity not verified.';
 if(scope.runs.some(r=>['ready','applying','active','restoring','needs_attention'].includes(r.phase)))return 'A previous or current camera reservation is unresolved. Read its status first.';
 if(!scope.release_enabled)return 'Native release is disabled.';
 if(!scope.restore_ready)return 'Independent restoration is not confirmed ready.';
 if(!sameIds(receipts.map(r=>r.camera),scope.cameras.map(c=>c.camera)))return 'Every monitoring camera needs its own successful preview.';
 const first=receipts[0];
 if(!first||new Set(receipts.map(r=>r.preview_id)).size!==receipts.length||receipts.some(r=>r.unit!==scope.unit||r.product!==scope.product||r.site!==scope.site||!sameWindow(r.window,first.window)||Date.parse(r.expires_at)<=now||r.window.start<=now))return 'Receipts expired, changed or do not share the exact same window. Preview again.';
 return null;
}
const pages=(x:string[])=>x.length===2&&x.includes('intrusionPlan')&&x.includes('intrusionLink');
export function runStatus(r:Run,observedAt:number):{label:string;tone:'green'|'gold'|'red'|'blue'|'grey'}{
 const checked=r.checked_at?Date.parse(r.checked_at):NaN;
 const freshProof=Number.isFinite(checked)&&checked>=r.window.start&&checked<=observedAt;
 if(r.phase==='restored'&&freshProof&&(r.apply_error||checked>=r.window.end)&&pages(r.restored)&&!r.restore_error_count)return r.apply_error?{label:'Restored · apply failed',tone:'gold'}:{label:'Restored · readback verified',tone:'green'};
 if(r.phase==='active'&&freshProof&&checked<r.window.end&&pages(r.applied)&&!r.apply_error&&!r.restore_error_count&&observedAt<r.window.end)return {label:'Active · readback verified',tone:'green'};
 if(r.phase==='held'&&!r.attempted.length&&!r.applied.length&&!r.restore_error_count)return {label:'Held · no writes attempted',tone:'gold'};
 if(r.phase==='ready'&&observedAt<r.window.end&&!r.attempted.length&&!r.apply_error&&!r.restore_error_count)return {label:'Queued · not applied',tone:'blue'};
 if(r.phase==='applying'&&observedAt<r.window.end&&!r.apply_error&&!r.restore_error_count)return {label:'Applying · not yet verified',tone:'blue'};
 if(r.phase==='restoring'&&!r.restore_error_count)return {label:'Restoring · not yet verified',tone:'gold'};
 return {label:'Needs attention · outcome not confirmed',tone:'red'};
}
export function localTime(ms:number,zone:string){return new Intl.DateTimeFormat('en-US',{timeZone:zone,weekday:'short',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(ms)}
