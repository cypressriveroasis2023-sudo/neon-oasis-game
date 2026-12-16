import {readParentAccessToken} from './cosPowerAlarms';

export const FOLLOWUP_STATUSES = ['Needs action','Contacted','Waiting on customer','Waiting on IT','Scheduled','Pickup pending'] as const;
export type FollowupStatus = typeof FOLLOWUP_STATUSES[number];
export type Followup = {id:string; product_id:string; unit_key:string; scope:'unit'|'camera'; camera_id:number|null; camera_label?:string; status:FollowupStatus; owner:string; note:string; ticket:string; appointment_at:string|null; updated_at:string; updated_by:string; opened_at:string; closed_at:string|null; close_reason:string|null; revision:number; history?:Followup[]};
export type FollowupCamera = {id:number; label:string};
export type FollowupSnapshot = {records:Followup[]; canEdit:boolean};
export type FollowupDetail = {cameras:FollowupCamera[]; records:Followup[]};
export const centralClock = (value:string|number|null|undefined) => {
  const d = new Date(value || 0);
  return value && Number.isFinite(+d) ? new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(d) : 'No reliable time recorded';
};
export const centralInput = (value:string|null) => {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value));
  const part = (k:string)=>parts.find(p=>p.type===k)?.value;
  return part('year')+'-'+part('month')+'-'+part('day')+'T'+part('hour')+':'+part('minute');
};
// The server interprets the entered wall clock in America/Chicago, not the device's timezone.
const URL = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-service-followup';
async function request<T>(body:unknown):Promise<T>{
  const token=await readParentAccessToken();
  if(!token) throw Error('Your COS session is unavailable.');
  const res=await fetch(URL,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data=await res.json().catch(()=>null);
  if(!res.ok || data?.contract!=='COS_SERVICE_FOLLOWUP_V1') throw Error(data?.error || 'Follow-up could not be confirmed. Try again.');
  return data as T;
}
export const serviceFollowup = {
  read:()=>request<FollowupSnapshot>({action:'read'}),
  detail:(productId:string,unitKey:string)=>request<FollowupDetail>({action:'detail',productId,unitKey}),
  save:(body:Record<string,unknown>)=>request<FollowupSnapshot>({action:'save',...body}),
};
