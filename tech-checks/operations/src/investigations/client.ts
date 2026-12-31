import {readParentAccessToken} from '../cosPowerAlarms';

const origin = 'https://goqrnolcvqnirjmzaeyk.supabase.co';
const endpoint = origin + '/functions/v1/cos-investigations?forceFunctionRegion=us-east-1';

export const labels = {
  queued: 'Queued', running: 'In progress', ready: 'Ready for approval', approved: 'Approved',
  needs_input: 'Needs your input', failed: 'Needs attention', cancelled: 'Cancelled',
};
export type Status = keyof typeof labels;
export type Evidence = {id:string; camera:string; at:string; seconds:number; caption:string; key?:boolean; offset?:number; previewStart?:number; clock?:string; event?:string; headline?:string; posterOnly?:boolean; stillAt?:string; url?:string; original?:string; still?:string};
export type Entry = {at:string; source:string; text:string; url?:string};
export type Investigation = {
  id:string; title:string; revision:number; status:Status; stage:string; progress:number;
  created_at:string; started_at?:string; updated_at:string; question?:string; email?:string; site?:string;
  begin?:number; end?:number; gaps?:string[]; timeline?:Entry[]; evidence?:Evidence[];
  history?:{revision:number;at:string;status:string}[];
  shortSite?:string; files?:{pdf?:string;video?:string};
  archived?:Archived;
  report?:{confirmed?:string;possible?:string;questions?:string;response?:string;findings?:string;summary:string; customer:string; monitoring:string; coverage:string};
};
// Cleared out: hidden from the list, kept until purgeAfter, then deleted for good.
export type Archived = {at:string; purgeAfter:string};
export type Command =
  | {action:'start'; email:string; requestId:string}
  | {action:'cancel'|'approve'; id:string; revision:number}
  | {action:'revise'; id:string; revision:number; note:string};
type HistoryRead = {action:'history';id:string;revision:number};
type Read = HistoryRead | {action:'list'} | {action:'detail'; id:string};
export const active = (s:Status) => s==='queued' || s==='running';
// Cancel is offered until a case is approved or already cancelled.
export const cancellable = (s:Status) => s!=='approved' && s!=='cancelled';
export const attention = (s:Status) => s==='ready' || s==='needs_input' || s==='failed';

export class CaseError extends Error {
  constructor(message:string, readonly status=0){ super(message); }
}

// A pasted URL or generated link must never become a playback request from the owner's browser.
// Use one vocabulary for historical cases and for newly submitted requests.
// Raw input remains a private record. Reports use a separate strict allowlist.
export function displayText(v:string):string {
  return String(v??'').replace(/\b(?:chat\s*)?gpt(?:-\d+(?:\.\d+)*)?\b/gi,'Vision')
    .replace(/\b(?:watchful|becklar|stages|eyeforce)\b/gi,'Central Station')
    .replace(/\b(?:inhand|star4live|supabase|avigilon|reconeyez)\b/gi,'Cameras Onsite');
}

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
  if((v.files && ![v.files.pdf,v.files.video].every(x=>x==null || string(x))) ||
     (v.history && (!Array.isArray(v.history) || !v.history.every((x:any)=>x && Number.isSafeInteger(x.revision) && time(x.at) && string(x.status)))) ||
     (v.report && ![v.report.confirmed,v.report.possible,v.report.questions,v.report.response,v.report.findings].every(x=>x==null||string(x))) ||
     (v.shortSite!=null&&!string(v.shortSite)) ||
     v.evidence?.some((e:Evidence)=>[e.offset,e.previewStart].some(x=>x!=null&&(!Number.isFinite(x)||x<0)) ||
       (e.clock!=null&&!time(e.clock)) || [e.event,e.headline].some(x=>x!=null&&!string(x)) ||
       [e.posterOnly,e.key].some(x=>x!=null&&typeof x!=='boolean'))) throw invalid();
  const archived = v.archived && time(v.archived.at) && time(v.archived.purgeAfter) ? {at:v.archived.at,purgeAfter:v.archived.purgeAfter} : undefined;
  return {...v, archived,
    files:v.files?{pdf:mediaLink(v.files.pdf,v.id),video:mediaLink(v.files.video,v.id)}:undefined,
    timeline:v.timeline?.map((e:Entry)=>({...e,url:monitoringLink(e.url)})),
    evidence:v.evidence?.map((e:Evidence)=>({...e,url:mediaLink(e.url,v.id),original:mediaLink(e.original,v.id),still:mediaLink(e.still,v.id)})),
  };
}

export async function readCases(body:{action:'list'}, fetcher?:typeof fetch, token?:string|null):Promise<Investigation[]>;
export async function readCases(body:Command|HistoryRead|{action:'detail';id:string}, fetcher?:typeof fetch, token?:string|null):Promise<Investigation>;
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
  if(body.action==='history' && body.revision!==item.revision) throw invalid();
  if(('revision' in body && body.action!=='history' && item.revision<=body.revision) || (body.action==='approve' && item.status!=='approved') ||
     (body.action==='cancel' && item.status!=='cancelled')) throw invalid();
  return item;
}

// The COS register's locations for the chosen days, for the site picker. Owner and IT.
export async function readSites(begin:number, end:number, fetcher=fetch, token?:string|null):Promise<{site:string;units:string[]}[]> {
  const access=token===undefined ? await readParentAccessToken() : token;
  if(!access) throw new CaseError('Sign in to COS to continue.',401);
  const response=await fetcher(endpoint,{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000),
    headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify({action:'sites',begin,end})});
  const data=await response.json().catch(()=>null);
  if(!response.ok || !Array.isArray(data?.sites)) throw new CaseError('COS sites are unavailable.',response.status);
  return data.sites.filter((s:any)=>s && string(s.site) && Array.isArray(s.units) && s.units.every(string)).slice(0,2000);
}

async function post(body:object, fetcher:typeof fetch, token?:string|null){
  const access=token===undefined ? await readParentAccessToken() : token;
  if(!access) throw new CaseError('Sign in to COS to continue.',401);
  let response:Response;
  try {
    response=await fetcher(endpoint,{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000),
      headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},body:JSON.stringify(body)});
  } catch { throw new CaseError('COS could not confirm this request. Refresh to check its status.'); }
  const data=await response.json().catch(()=>null);
  if(!response.ok) throw new CaseError(string(data?.error) ? data.error.slice(0,400) : 'COS could not complete this request.',response.status);
  return data;
}

// Cleared-out cases, newest first.
export async function readArchived(fetcher=fetch, token?:string|null):Promise<Investigation[]> {
  const data=await post({action:'archived'},fetcher,token);
  if(!Array.isArray(data?.cases)) throw invalid();
  return data.cases.map(checked).filter((c:Investigation)=>!!c.archived);
}

// Clear a case out (on) or bring it back (off). Answers the archive dates, or null once restored.
export async function setArchived(id:string, on:boolean, fetcher=fetch, token?:string|null):Promise<Archived|null> {
  const data=await post({action:on?'archive':'restore',id},fetcher,token);
  if(data?.id!==id) throw invalid();
  if(!on){ if(data.archived!==null) throw invalid(); return null; }
  if(!data.archived || !time(data.archived.at) || !time(data.archived.purgeAfter)) throw invalid();
  return {at:data.archived.at,purgeAfter:data.archived.purgeAfter};
}
