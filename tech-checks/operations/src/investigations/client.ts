import {readParentAccessToken} from '../cosPowerAlarms';

const origin = 'https://goqrnolcvqnirjmzaeyk.supabase.co';
const endpoint = origin + '/functions/v1/cos-investigations?forceFunctionRegion=us-east-1';

export const labels = {
  queued: 'Queued', running: 'In progress', ready: 'Ready for approval', approved: 'Approved',
  needs_input: 'Needs your input', failed: 'Needs attention', cancelled: 'Cancelled',
};
export type Status = keyof typeof labels;
export type Evidence = {id:string; camera:string; at:string; seconds:number; caption:string; stillAt?:string; url?:string; still?:string};
export type Entry = {at:string; source:string; text:string; url?:string};
export type Investigation = {
  id:string; title:string; revision:number; status:Status; stage:string; progress:number;
  created_at:string; updated_at:string; question?:string; email?:string; site?:string;
  begin?:number; end?:number; gaps?:string[]; timeline?:Entry[]; evidence?:Evidence[];
  report?:{summary:string; customer:string; monitoring:string; coverage:string};
};
export type Command =
  | {action:'start'; email:string; requestId:string}
  | {action:'cancel'|'approve'; id:string; revision:number}
  | {action:'revise'; id:string; revision:number; note:string};
type Read = {action:'list'} | {action:'detail'; id:string};
export const active = (s:Status) => s==='queued' || s==='running';
export const attention = (s:Status) => s==='ready' || s==='needs_input' || s==='failed';

export class CaseError extends Error {
  constructor(message:string, readonly status=0){ super(message); }
}

// A pasted URL or generated link must never become a playback request from the owner's browser.
export function mediaLink(raw:unknown,id:string):string|undefined {
  if(typeof raw!=='string') return;
  try {
    const u = new URL(raw);
    if(u.origin===origin && !u.username && !u.password && u.pathname.startsWith('/storage/v1/object/sign/cos-investigations/'+id+'/')
       && u.searchParams.get('token')) return u.href;
  } catch { /* unavailable */ }
}

export function monitoringLink(raw:unknown):string|undefined {
  if(typeof raw!=='string') return;
  try {
    const u=new URL(raw);
    if(u.href.startsWith('https://v2.watchful.co.nz/customer/')) return u.href;
  } catch { /* unavailable */ }
}
const string = (v:unknown):v is string => typeof v==='string';
const time = (v:unknown) => string(v) && Number.isFinite(Date.parse(v));
const invalid = () => new CaseError('The investigation response was incomplete. Refresh before continuing.');
function checked(v:any):Investigation {
  if(!v || !string(v.id) || !v.id || !string(v.status) || !Object.hasOwn(labels, v.status) ||
     !Number.isSafeInteger(v.revision) || v.revision<0 || !time(v.updated_at) || !time(v.created_at) ||
     !string(v.title) || !string(v.stage) || !Number.isFinite(v.progress) || v.progress<0 || v.progress>100 ||
     [v.site,v.email,v.question].some(x=>x!=null && !string(x)) ||
     [v.begin,v.end].some(x=>x!=null && !(Number.isFinite(x) && x>0 && x<1e11)) ||
     (v.gaps!=null && (!Array.isArray(v.gaps) || !v.gaps.every(string))) ||
     (v.report!=null && ![v.report.summary,v.report.customer,v.report.monitoring,v.report.coverage].every(string)) ||
     (v.timeline!=null && (!Array.isArray(v.timeline) || !v.timeline.every((e:Entry)=>e && string(e.at) && string(e.source) && string(e.text)))) ||
     (v.evidence!=null && (!Array.isArray(v.evidence) || !v.evidence.every((e:Evidence)=>e && string(e.id) && time(e.at) && (e.stillAt==null || time(e.stillAt)) && string(e.camera) && string(e.caption) && Number.isFinite(e.seconds) && e.seconds>=0)))) throw invalid();
  return {...v,
    timeline:v.timeline?.map((e:Entry)=>({...e,url:monitoringLink(e.url)})),
    evidence:v.evidence?.map((e:Evidence)=>({...e,url:mediaLink(e.url,v.id),still:mediaLink(e.still,v.id)})),
  };
}

export async function readCases(body:{action:'list'}, fetcher?:typeof fetch, token?:string|null):Promise<Investigation[]>;
export async function readCases(body:Command|{action:'detail';id:string}, fetcher?:typeof fetch, token?:string|null):Promise<Investigation>;
export async function readCases(body:Command|Read, fetcher=fetch, token?:string|null):Promise<Investigation|Investigation[]> {
  const access=token===undefined ? await readParentAccessToken() : token;
  if(!access) throw new CaseError('Sign in to COS to continue.',401);
  let response:Response;
  try {
    response=await fetcher(endpoint,{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000),
      headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify(body)});
  } catch {
    throw new CaseError(body.action==='list'||body.action==='detail' ? 'Unable to check progress. Reconnecting…' : 'COS could not confirm this request. Refresh to check its status.');
  }
  const data=await response.json().catch(()=>null);
  if(!response.ok) throw new CaseError(string(data?.error) ? data.error.slice(0,400) : 'COS could not complete this request.',response.status);
  if(body.action==='list'){
    if(!Array.isArray(data?.cases)) throw invalid();
    return data.cases.map(checked);
  }
  const item=checked(data?.item);
  if('id' in body && item.id!==body.id) throw invalid();
  if(('revision' in body && item.revision<=body.revision) || (body.action==='approve' && item.status!=='approved') ||
     (body.action==='cancel' && item.status!=='cancelled')) throw invalid();
  return item;
}
