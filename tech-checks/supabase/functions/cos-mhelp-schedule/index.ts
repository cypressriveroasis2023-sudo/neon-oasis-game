/**
 * Today's mHelpDesk schedule for the COS wall board (James, 3 Dec 2026).
 *
 * Read-only at mHelpDesk: GET requests through the shared token store and request allowance. Nothing is ever
 * written to mHelpDesk, and no credential, token or raw provider body may leave this handler or reach a log.
 *
 * `describe` reports the SHAPE of what mHelpDesk returns for today (field names, value kinds, a few clipped
 * example rows) so the saved projection can be written against what the API really sends.
 */
const NATIVE='https://tughscoxralhofrckvxy.supabase.co';
const AUTH='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/camera-mhelp-readiness';
const API='https://connect.mhelpdesk.com/api/v1.0';
type Row=Record<string,unknown>;
export type ScheduleOptions={
 env:(name:string)=>string|undefined;
 fetch:typeof fetch;
 /** The shared mHelpDesk fetch: it admits each request against the daily allowance and supplies the saved access. */
 mhelpFetch:typeof fetch;
 /** Resolves with the saved portal while mHelpDesk is connected. */
 config:()=>Promise<{portalId?:string}>;
 reconnectRequired:(cause:unknown)=>boolean;
 now?:()=>Date;
};
const row=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const reply=(body:Row,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
async function boundedJson(input:Request|Response,maximum:number):Promise<unknown>{
 if(!input.body||Number(input.headers.get('Content-Length'))>maximum)throw Error('Invalid body');
 const reader=input.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let length=0,raw='';
 try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.byteLength;if(length>maximum)throw Error('Invalid body');raw+=decoder.decode(r.value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 finally{try{void reader.cancel().catch(()=>{});}catch{/* cleanup only */}try{reader.releaseLock();}catch{/* cleanup only */}}
}
/** The Chicago calendar day that holds `now`, as UTC bounds. A DST day keeps its real 23 or 25 hours. */
export function centralDay(now:Date,dayOffset=0){
 if(!Number.isFinite(now.getTime()))throw Error('A valid time is required');
 const format=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const parts=(at:Date)=>Object.fromEntries(format.formatToParts(at).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
 const today=parts(now);
 const midnight=(offset:number)=>{
  const local=Date.UTC(today.year,today.month-1,today.day+offset);let candidate=local;
  for(let i=0;i<3;i++){const p=parts(new Date(candidate)),delta=local-Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);candidate+=delta;if(!delta)break;}
  return candidate;
 };
 const start=midnight(dayOffset),end=midnight(dayOffset+1);
 return {day:new Date(Date.UTC(today.year,today.month-1,today.day+dayOffset)).toISOString().slice(0,10),startUtc:new Date(start).toISOString(),endUtc:new Date(end).toISOString()};
}
const kind=(v:unknown)=>v===null?'null':Array.isArray(v)?'array':typeof v;
const clip=(v:unknown)=>typeof v==='string'?v.slice(0,80):typeof v==='number'||typeof v==='boolean'||v===null?v:'('+kind(v)+')';
/** Field names with how often each kind of value was seen. No values. */
export function shape(rows:unknown[]){
 const fields:Record<string,Record<string,number>>={};
 for(const item of rows)if(row(item))for(const key of Object.keys(item).slice(0,200)){const k=kind(item[key]);(fields[key]||={})[k]=(fields[key][k]||0)+1;}
 return fields;
}
const rowsOf=(body:unknown):unknown[]|null=>Array.isArray(body)?body:row(body)?(['results','Results','data','Data'].map(k=>body[k]).find(Array.isArray) as unknown[]|undefined)||null:null;
export function createSchedule(options:ScheduleOptions){
 const now=options.now||(()=>new Date());
 const get=async(path:string,query:Record<string,string>={}):Promise<{status:number;body:unknown}>=>{
  const url=new URL(API+path);for(const [k,v] of Object.entries(query))url.searchParams.set(k,v);
  // The shared fetch replaces this placeholder with the saved access after admitting the request.
  const response=await options.mhelpFetch(url.href,{method:'GET',headers:{Authorization:'Bearer saved',Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(!response.ok){try{await response.body?.cancel();}catch{/* cleanup only */}return {status:response.status,body:null};}
  return {status:response.status,body:await boundedJson(response,4194304)};
 };
 const describe=async(path:string,query:Record<string,string>,examples:number)=>{
  try{
   const answer=await get(path,query),rows=rowsOf(answer.body);
   const envelope=row(answer.body)?Object.fromEntries(Object.entries(answer.body).filter(([,v])=>!Array.isArray(v)&&!row(v)).slice(0,20).map(([k,v])=>[k,clip(v)])):null;
   return {httpStatus:answer.status,envelope,rowCount:rows?rows.length:null,fields:rows?shape(rows):row(answer.body)?shape([answer.body]):null,
    examples:(rows||[]).filter(row).slice(0,examples).map(item=>Object.fromEntries(Object.entries(item as Row).slice(0,120).map(([k,v])=>[k,clip(v)])))};
  }catch{return {httpStatus:null,error:'read_failed'};}
 };
 return async(req:Request):Promise<Response>=>{
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(options.env('SUPABASE_URL')!==NATIVE)return reply({error:'Schedule unavailable'},503);
  const secret=req.headers.get('x-camera-cron-secret');
  if(!secret||secret.length>4096||/\s/.test(secret))return reply({error:'Forbidden'},403);
  try{
   const auth=await options.fetch(AUTH,{method:'POST',headers:{'Content-Type':'application/json','x-camera-cron-secret':secret},body:'{"action":"authenticate"}',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(auth.status!==200)throw Error('Forbidden');
   const proof=await boundedJson(auth,256);
   if(!row(proof)||proof.authenticated!==true||Object.keys(proof).length!==1)throw Error('Forbidden');
  }catch{return reply({error:'Forbidden'},403);}
  let action:unknown;
  try{
   const input=await boundedJson(req,512);
   if(new URL(req.url).search||!row(input)||Object.keys(input).length!==1)throw Error('Invalid request');
   action=input.action;
  }catch{return reply({error:'Invalid request'},400);}
  if(action!=='describe'&&action!=='describe_detail')return reply({error:'Invalid request'},400);
  let portalId:string;
  try{const config=await options.config();if(typeof config.portalId!=='string'||!/^[1-9][0-9]{0,14}$/.test(config.portalId))throw Error('Portal unavailable');portalId=config.portalId;}
  catch(cause){return reply({ok:false,reason:options.reconnectRequired(cause)?'reconnect_required':'connection_state_unavailable'},503);}
  const day=centralDay(now()),prefix='/portal/'+portalId;
  if(action==='describe_detail'){
   // Second look: the ticket behind each of today's appointments, and where the tech's name can be read.
   const found=await get(prefix+'/Appointments',{startDateUtc:day.startUtc,endDateUtc:day.endUtc,pageSize:'500',sort:'StartUtc'}).catch(()=>({status:0,body:null}));
   const live=(rowsOf(found.body)||[]).filter(row).filter(a=>a.isDeleted!==true);
   const ids=[...new Set(live.map(a=>a.ticketId).filter(v=>Number.isSafeInteger(v)&&Number(v)>0))].slice(0,3) as number[];
   const teams=[...new Set(live.map(a=>a.teamId).filter(v=>Number.isSafeInteger(v)&&Number(v)>0))].slice(0,2) as number[];
   const flat=(v:unknown)=>row(v)?Object.fromEntries(Object.entries(v).filter(([,x])=>!Array.isArray(x)&&!row(x)).slice(0,60).map(([k,x])=>[k,clip(x)])):Array.isArray(v)?'(array of '+v.length+')':clip(v);
   const nested=[];for(const id of ids.slice(0,2)){const t=await get(prefix+'/Tickets/'+id).catch(()=>({status:0,body:null}));const b=row(t.body)?t.body:{};
    nested.push({httpStatus:t.status,assigneeName:clip(b.assigneeName),customer:flat(b.customer),serviceLocation:flat(b.serviceLocation),appointment:Array.isArray(b.appointments)?flat(b.appointments[0]):flat(b.appointments)});}
   const dict=await get(prefix+'/ticketstatus').catch(()=>({status:0,body:null}));
   const types=await get(prefix+'/tickettypes').catch(()=>({status:0,body:null}));
   return reply({ok:true,contract:'cos-mhelp-schedule-describe-detail-v2',day,nested,
    statuses:(rowsOf(dict.body)||[]).filter(row).slice(0,60).map(r=>({statusId:clip(r.statusId),parentId:clip(r.parentId),statusText:clip(r.statusText),displayText:clip(r.displayText)})),
    types:{httpStatus:types.status,rows:(rowsOf(types.body)||[]).filter(row).slice(0,60).map(r=>flat(r))},
    appointments:live.map(a=>({start:clip(a.startUTC),end:clip(a.endUTC),teamId:clip(a.teamId),ticketId:clip(a.ticketId),isHidden:clip(a.isHidden),isAllDay:clip(a.isAllDay),workflowStatusId:clip(a.workflowStatusId)})),
    mhelpWrites:0});
  }
  const tickets=await describe(prefix+'/Tickets',{appointmentStart:day.startUtc,appointmentEnd:day.endUtc,pageSize:'500',sort:'ticketId'},3);
  const appointments=await describe(prefix+'/Appointments',{startDateUtc:day.startUtc,endDateUtc:day.endUtc,pageSize:'500',sort:'StartUtc'},3);
  const statuses=await describe(prefix+'/ticketstatus',{},40);
  const users=await describe(prefix+'/users',{},3);
  return reply({ok:true,contract:'cos-mhelp-schedule-describe-v1',day,tickets,appointments,statuses,users,mhelpWrites:0});
 };
}
