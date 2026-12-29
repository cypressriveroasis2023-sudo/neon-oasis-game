/**
 * Today's mHelpDesk schedule for the COS wall board (James, 3 Dec 2026): the tech, the job, and what they are doing.
 *
 * Two callers, one function:
 *  - the Tech Check cron job sends {"action":"refresh"} with the camera cron secret. One run reads today's
 *    appointments, the ticket behind each one, and any tech (team) or customer name not saved this week, then
 *    saves the projected day in Operations (public.cos_mhelp_schedule_save).
 *  - the COS app sends {"action":"read"} with the person's own sign-in. It is let through only when the
 *    Operations function answers the same question the Victron page asks (GET /api/vrm-fleet), then it gets
 *    the saved day. Nothing at mHelpDesk is contacted on a read.
 *
 * Read-only at mHelpDesk: GET requests only, through the shared token store and request allowance.
 * No credential, token or raw provider body leaves this handler or reaches a log. Phone numbers, emails and
 * contact lines are cut from the "what they are doing" note before it is saved, because it goes on a wall TV.
 */
import {normalizeStatusId, projectStatusLabels} from '../cos-mhelp-ticket-census/project.ts';

const NATIVE='https://tughscoxralhofrckvxy.supabase.co';
const AUTH='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/camera-mhelp-readiness';
const API='https://connect.mhelpdesk.com/api/v1.0';
export const SCHEDULE_CONTRACT='cos-mhelp-schedule-v1';
export const MAX_JOBS=60;
type Row=Record<string,unknown>;
export type TicketStatus='ready_ops'|'ready_billing'|'closed'|'cancelled'|'open'|'other'|'unverified';
export type Job={id:string;start:string;end:string;allDay:boolean;tech:string|null;team:string|null;site:string;customer:string|null;
 job:string;stage:'scheduled'|'done'|'return'|'withdrawn';what:string|null;place:string|null;ticket:string|null;ticketStatus:TicketStatus};
export type ScheduleOptions={
 env:(name:string)=>string|undefined;
 fetch:typeof fetch;
 /** The shared mHelpDesk fetch: it admits each request against the daily allowance and supplies the saved access. */
 mhelpFetch:typeof fetch;
 /** Resolves with the saved portal while mHelpDesk is connected. */
 config:()=>Promise<{portalId?:string}>;
 reconnectRequired:(cause:unknown)=>boolean;
 /** Operations RPC with the service role. */
 rpc:(name:string,body:Row)=>Promise<unknown>;
 now?:()=>Date;
};
const row=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):string|null=>typeof v==='number'&&Number.isSafeInteger(v)&&v>0?String(v):typeof v==='string'&&/^[1-9][0-9]{0,14}$/.test(v)?v:null;
const ALLOWED_ORIGINS=new Set(['https://cypressriveroasis2023-sudo.github.io','https://cos-vision-integration-preview.pages.dev']);
function headers(origin:string|null):Record<string,string>{
 const allowed=!origin||ALLOWED_ORIGINS.has(origin);
 return {...(allowed?{'Access-Control-Allow-Origin':origin||'https://cypressriveroasis2023-sudo.github.io'}:{}),
  'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Max-Age':'600',
  'Vary':'Origin','Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
}
async function boundedJson(input:Request|Response,maximum:number):Promise<unknown>{
 if(!input.body||Number(input.headers.get('Content-Length'))>maximum)throw Error('Invalid body');
 const reader=input.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let length=0,raw='';
 try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.byteLength;if(length>maximum)throw Error('Invalid body');raw+=decoder.decode(r.value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 finally{try{void reader.cancel().catch(()=>{});}catch{/* cleanup only */}try{reader.releaseLock();}catch{/* cleanup only */}}
}

/** The Chicago calendar day that holds `now`, as UTC bounds. A DST day keeps its real 23 or 25 hours. */
export function centralDay(now:Date){
 if(!Number.isFinite(now.getTime()))throw Error('A valid time is required');
 const format=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 const parts=(at:Date)=>Object.fromEntries(format.formatToParts(at).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
 const today=parts(now);
 const midnight=(offset:number)=>{
  const local=Date.UTC(today.year,today.month-1,today.day+offset);let candidate=local;
  for(let i=0;i<3;i++){const p=parts(new Date(candidate)),delta=local-Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);candidate+=delta;if(!delta)break;}
  return candidate;
 };
 return {day:new Date(Date.UTC(today.year,today.month-1,today.day)).toISOString().slice(0,10),startUtc:new Date(midnight(0)).toISOString(),endUtc:new Date(midnight(1)).toISOString()};
}

/* ---------- Turning mHelpDesk's words into a line for the wall ---------- */
const decode=(s:string)=>s.replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&#39;|&apos;/gi,"'").replace(/&quot;/gi,'"').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>');
/** Plain text from mHelpDesk's rich text: tags become line breaks, entities are decoded, controls dropped. */
export function plain(v:unknown,limit=4000):string{
 if(typeof v!=='string')return '';
 return decode(v.slice(0,limit).replace(/<\s*(br|\/p|\/div|\/li)\b[^>]*>/gi,'\n').replace(/<[^>]*>/g,' ')).replace(/[\x00-\x09\x0b-\x1f\x7f]/g,' ').replace(/[ \t]+/g,' ').trim();
}
const PHONE=/(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, EMAIL=/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi;
/** No phone number, email or contact line ever reaches the wall. */
export function scrub(s:string):string{return s.replace(EMAIL,'').replace(PHONE,'').replace(/\b(contact|poc|phone|cell|call)\b\s*:?.*$/i,'').replace(/\s{2,}/g,' ').replace(/^[\s,;:·-]+|[\s,;:·-]+$/g,'');}
const clip=(s:string,n:number)=>s.length<=n?s:s.slice(0,n-1).replace(/\s+\S*$/,'')+'…';
/** "*SERVICE CALL SCHEDULED*" → job "Service call", stage scheduled. */
export function jobKind(typeName:unknown):{job:string;stage:Job['stage']}{
 let t=plain(typeName,120).replace(/\*/g,' ').replace(/\[inactive\]/i,' ').replace(/\s+/g,' ').trim().toUpperCase();
 let stage:Job['stage']='scheduled';
 if(/RETURN TRIP REQUIRED/.test(t)){stage='return';t=t.replace(/RETURN TRIP REQUIRED/,'');}
 else if(/\bCOMPLETE\b|UNIT ONLINE/.test(t)){stage='done';t=t.replace(/\/?\s*\bCOMPLETE\b/,'');}
 t=t.replace(/\bSCHEDULED\b|\bPENDING\b/g,'').replace(/\s+/g,' ').trim();
 const named:Record<string,string>={'SERVICE CALL':'Service call','PICK-UP':'Pick-up','PICKUP FOR NON PAYMENT':'Pick-up (non-payment)','DELIVERY':'Delivery','UNIT SWAP':'Unit swap',
  'UNIT STAND SWAP':'Stand swap','STAND SWAP':'Stand swap','MODEM SWAP':'Modem swap','INSTALLATION':'Installation','MOVE UNITS':'Move units','MOVE UNIT(S)':'Move units',
  'SPIDER WEB CLEAN':'Spider web clean','SPIDER WEBS':'Spider web clean','EMERGENCY':'Emergency','INSPECTION':'Inspection','UNIT ONLINE/':'Service call','UNIT ONLINE':'Service call'};
 const job=named[t]||(t?t.charAt(0)+t.slice(1).toLowerCase():'Job');
 return {job,stage};
}
/** The city from an "Address: 15330 Vantage Parkway E., Houston, Tx 77032" line, when there is one. */
export function cityOf(text:string):string|null{
 const m=/,\s*([A-Za-z][A-Za-z .'-]{1,40}?)\s*,?\s*(?:TX|Texas)\b\.?\s*(?:\d{5}(?:-\d{4})?)?/i.exec(text);
 if(!m)return null;
 const city=m[1].trim().replace(/\s+/g,' ');
 return /\d/.test(city)?null:city.replace(/\b\w/g,c=>c.toUpperCase()).replace(/\b(Ft|St)\b\.?/g,s=>s.replace('.','')+'.');
}
/** "Marin, Nick" → "Nick Marin". A team that is not a person keeps its own name. */
export function techName(team:unknown):string|null{
 const t=plain(team,120);if(!t)return null;
 const m=/^([^,]{1,40}),\s*([^,]{1,40})$/.exec(t);
 return m?(m[2]+' '+m[1]).replace(/\s+/g,' ').trim():t;
}
/** Anything that opens a door or reaches a person stays off the wall: gate codes, lock combos, contact lines. */
const PRIVATE=/\b(contact|poc|phone|cell|e-?mail|gate\s*code|code\s*[:#]|lock|combo|password|passcode|key\s*box|lockbox)\b/i;
/** A name with any private tail cut off: "CityZen Properties LLC - GATE CODE 8675" → "CityZen Properties LLC". */
export function cleanName(v:string):string{
 const cut=v.search(PRIVATE);const s=(cut>=0?v.slice(0,cut):v).replace(EMAIL,'').replace(PHONE,'');
 return s.replace(/[\s,;:·(\[-]+$/,'').replace(/\s{2,}/g,' ').trim();
}
/** What the tech is doing: the ticket's own words, whole sentences only, never a contact, code or sign-off. */
export function whatOf(subjectRest:string,summary:string):string|null{
 const sentences=[subjectRest,...summary.split('\n')].flatMap(line=>line.replace(/^\*+|\*+$/g,'').replace(/\*{2,}/g,'. ').split(/(?<=[.!?])\s+/))
  .map(s=>s.replace(/\b\d{1,2}:\d{2}\s*(am|pm)\b.*$/i,'')
   // A street address at the front ("16217 NORTH FREEWAY HOUSTON 77090 ...") belongs to the map, not the note.
   .replace(/^\d{2,6}\s+[A-Za-z0-9 .,'-]{3,80}?\b\d{5}(?:-\d{4})?\b[\s,]*/,'')
   // A sign-off: "Victor 11/16/2026", "/JM 12-3-26", "Teddy".
   .replace(/[\s/]+(?:[A-Z][a-z]+|[A-Z]{2,3})\s+\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\s*$/,'').replace(/\s+\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\s*$/,'')
   .split(/(?:^|\s+)(?:[A-Z][a-z]+\s+)?(?:good (?:morning|afternoon|evening)|hello|hi there|thanks|thank you)\b/i)[0]
   .trim())
  .filter(s=>s.length>=3&&!/^(address|addr)\b/i.test(s)&&!PRIVATE.test(s)&&s.search(PHONE)<0&&s.search(EMAIL)<0&&/[a-z]{3}/i.test(s));
 let out='';const seen=new Set<string>();
 for(const s of sentences){const key=s.toLowerCase().replace(/[^a-z0-9]/g,'');if(seen.has(key))continue;seen.add(key);const next=out?out+' '+s:s;if(out&&next.length>100)break;out=next;if(out.length>=60)break;}
 if(!out)return null;
 out=out.charAt(0).toUpperCase()+out.slice(1);
 return clip(out,110);
}
/** Use the provider's exact status dictionary, not the appointment or job type. Never promote missing evidence. */
export function ticketStatus(label:unknown):TicketStatus{
 if(typeof label!=='string')return 'unverified';
 const t=label.trim().replace(/\s+/g,' ').toLowerCase();
 if(['ready for op review','ready for ops review','ready for operations review','ready for ops notes'].includes(t))return 'ready_ops';
 if(t==='ready for billing')return 'ready_billing';
 if(t==='closed'||t==='invoiced')return 'closed';
 if(['cancelled','canceled','voided','void'].includes(t))return 'cancelled';
 if(['open','new','in progress','scheduled'].includes(t))return 'open';
 return t?'other':'unverified';
}
/** One saved job from an appointment and the ticket behind it. Null for anything that should not show. */
export function projectJob(appointment:unknown,ticket:unknown,names:{team:Record<string,string>;customer:Record<string,string>},statuses:ReadonlyMap<string,string>=new Map()):Job|null{
 if(!row(appointment)||appointment.isDeleted===true||appointment.isHidden===true)return null;
 const aid=id(appointment.id),start=typeof appointment.startUTC==='string'?Date.parse(appointment.startUTC):NaN,end=typeof appointment.endUTC==='string'?Date.parse(appointment.endUTC):NaN;
 if(!aid||!Number.isFinite(start)||!Number.isFinite(end)||end<start||end-start>7*86400000)return null;
 const t=row(ticket)?ticket:{};
 const subject=plain(t.subject||appointment.subject,300),[sitePart,...rest]=subject.split(/\*{2,}/);
 const summary=plain(t.summary||appointment.description,2000);
 const team=id(appointment.teamId),customerId=id(t.customerId);
 const kind=t.typeName?jobKind(t.typeName):{job:'Job',stage:'scheduled' as const};
 const status=id(t.statusId);
 const statusKey=normalizeStatusId(t.statusId), authoritative=statusKey!==null?statuses.get(statusKey):undefined;
 const actual=ticketStatus(authoritative);
 const stage:Job['stage']=status==='4'?'withdrawn':status==='3'?'done':kind.stage;
 const customer=customerId?names.customer[customerId]||null:null;
 const site=clip(cleanName(sitePart.replace(/\*+/g,' ').replace(/\s+/g,' ').trim())||(customer?cleanName(customer):'')||'Job',90);
 return {id:aid,start:new Date(start).toISOString(),end:new Date(end).toISOString(),allDay:appointment.isAllDay===true,
  tech:team?techName(names.team[team]):null,team,site,customer:customer&&cleanName(customer)&&cleanName(customer).toLowerCase()!==site.toLowerCase()?clip(cleanName(customer),80):null,
  job:kind.job,stage,what:whatOf(rest.join(' '),summary),place:cityOf(summary)||cityOf(plain(appointment.description,2000)),ticket:id(t.ticketNumber),ticketStatus:actual};
}

/* ---------- The handler ---------- */
const rowsOf=(body:unknown):unknown[]|null=>Array.isArray(body)?body:row(body)?(['results','Results','data','Data'].map(k=>body[k]).find(Array.isArray) as unknown[]|undefined)||null:null;
export function createSchedule(options:ScheduleOptions){
 const now=options.now||(()=>new Date());
 const get=async(path:string,query:Record<string,string>={}):Promise<unknown>=>{
  const url=new URL(API+path);for(const [k,v] of Object.entries(query))url.searchParams.set(k,v);
  // The shared fetch replaces this placeholder with the saved access after admitting the request.
  const response=await options.mhelpFetch(url.href,{method:'GET',headers:{Authorization:'Bearer saved',Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(25000)});
  if(!response.ok){try{await response.body?.cancel();}catch{/* cleanup only */}throw Object.assign(Error('mhelp_http'),{status:response.status});}
  return boundedJson(response,4194304);
 };
 const refresh=async(reply:(b:Row,s?:number)=>Response)=>{
  const fail=async(reason:string,status=503)=>{await options.rpc('cos_mhelp_schedule_fail',{p_reason:reason}).catch(()=>{});return reply({ok:false,reason,mhelpWrites:0},status);};
  let portalId:string;
  try{const config=await options.config();if(typeof config.portalId!=='string'||!/^[1-9][0-9]{0,14}$/.test(config.portalId))throw Error('Portal unavailable');portalId=config.portalId;}
  catch(cause){return fail(options.reconnectRequired(cause)?'reconnect_required':'connection_state_unavailable');}
  const day=centralDay(now()),prefix='/portal/'+portalId;
  let saved:{team:Record<string,string>;customer:Record<string,string>};
  try{const n=await options.rpc('cos_mhelp_schedule_names',{});if(!row(n)||!row(n.team)||!row(n.customer))throw Error('names');saved={team:n.team as Record<string,string>,customer:n.customer as Record<string,string>};}
  catch{return fail('store_unavailable');}
  let appointments:Row[];
  try{
   const body=await get(prefix+'/Appointments',{startDateUtc:day.startUtc,endDateUtc:day.endUtc,pageSize:'500',sort:'StartUtc'});
   const list=rowsOf(body);if(!list)throw Error('shape');
   if(row(body)&&Number.isSafeInteger(body.totalRows)&&Number(body.totalRows)>list.length)return fail('schedule_page_incomplete');
   appointments=list.filter(row).filter(a=>a.isDeleted!==true&&a.isHidden!==true).slice(0,MAX_JOBS);
  }catch{return fail('appointments_unavailable');}
  // The ticket behind each appointment: its job type, status, customer and notes. A ticket that cannot be read
  // still shows its appointment, with the appointment's own subject.
  const tickets=new Map<string,Row>();
  for(const tid of [...new Set(appointments.map(a=>id(a.ticketId)).filter(Boolean) as string[])]){
   try{const t=await get(prefix+'/Tickets/'+tid);if(row(t)&&id(t.ticketId)===tid&&String(t.portalId)===portalId)tickets.set(tid,t);}catch{/* the appointment still shows */}
  }
  const fresh:{kind:'team'|'customer';id:string;name:string}[]=[];
  for(const team of [...new Set(appointments.map(a=>id(a.teamId)).filter(Boolean) as string[])].filter(t=>!saved.team[t])){
   try{const t=await get(prefix+'/teams/'+team);const name=row(t)?plain(t.name,200):'';if(name&&id(t.teamId)===team){saved.team[team]=name;fresh.push({kind:'team',id:team,name});}}catch{/* no name: shows as not assigned */}
  }
  for(const customer of [...new Set([...tickets.values()].map(t=>id(t.customerId)).filter(Boolean) as string[])].filter(c=>!saved.customer[c])){
   try{const c=await get(prefix+'/customers/'+customer,{Fields:'customerId,name'});const name=row(c)?plain(c.name,200):'';if(name&&id(c.customerId)===customer){saved.customer[customer]=name;fresh.push({kind:'customer',id:customer,name});}}catch{/* site name still shows */}
  }
  // One shared-budget GET for the status dictionary, never per appointment. A failed dictionary leaves status unverified.
  let statuses:ReadonlyMap<string,string>=new Map();
  if(tickets.size){try{statuses=new Map(projectStatusLabels(await get(prefix+'/ticketstatus')).map(r=>[r.statusId,r.label]));}catch{/* never fall back to a guessed customer-defined status ID */}}
  const jobs=appointments.map(a=>projectJob(a,tickets.get(id(a.ticketId)||'')||null,saved,statuses)).filter(Boolean) as Job[];
  jobs.sort((a,b)=>a.start.localeCompare(b.start)||(a.tech||'~').localeCompare(b.tech||'~'));
  try{await options.rpc('cos_mhelp_schedule_save',{p_day:day.day,p_jobs:jobs,p_names:fresh.map(n=>({kind:n.kind,id:n.id,name:n.name}))});}
  catch{return fail('store_unavailable');}
  return reply({ok:true,contract:SCHEDULE_CONTRACT,day:day.day,jobs:jobs.length,ticketsRead:tickets.size,namesRead:fresh.length,mhelpWrites:0});
 };
 return async(req:Request):Promise<Response>=>{
  const origin=req.headers.get('Origin'),h=headers(origin);
  const reply=(body:Row,status=200)=>new Response(JSON.stringify(body),{status,headers:h});
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:h});
  if(req.method!=='POST')return reply({error:'Use POST.'},405);
  if(options.env('SUPABASE_URL')!==NATIVE)return reply({error:'Schedule unavailable'},503);
  let action:unknown;
  try{
   const input=await boundedJson(req,512);
   if(new URL(req.url).search||!row(input)||Object.keys(input).length!==1)throw Error('Invalid request');
   action=input.action;
  }catch{return reply({error:'Invalid request'},400);}
  if(action==='refresh'){
   const secret=req.headers.get('x-camera-cron-secret');
   if(!secret||secret.length>4096||/\s/.test(secret))return reply({error:'Forbidden'},403);
   try{
    const auth=await options.fetch(AUTH,{method:'POST',headers:{'Content-Type':'application/json','x-camera-cron-secret':secret},body:'{"action":"authenticate"}',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(auth.status!==200)throw Error('Forbidden');
    const proof=await boundedJson(auth,256);
    if(!row(proof)||proof.authenticated!==true||Object.keys(proof).length!==1)throw Error('Forbidden');
   }catch{return reply({error:'Forbidden'},403);}
   return refresh(reply);
  }
  if(action==='read'){
   if(origin&&!ALLOWED_ORIGINS.has(origin))return reply({error:'Forbidden'},403);
   const authorization=req.headers.get('Authorization');
   if(!authorization||authorization.length>16384)return reply({error:'Sign in to see the schedule.'},401);
   let gate=503;
   try{
    const answer=await options.fetch(NATIVE+'/functions/v1/cos-operations-pages',{method:'POST',headers:{'Authorization':authorization,'Content-Type':'application/json',...(origin?{'Origin':origin}:{})},
     body:JSON.stringify({path:'/api/vrm-fleet',method:'GET',body:null}),signal:AbortSignal.timeout(20000)});
    gate=answer.status;try{await answer.body?.cancel();}catch{/* cleanup only */}
   }catch{gate=503;}
   if(gate===401||gate===403)return reply({error:'The schedule is not available for this sign-in.'},gate);
   if(gate!==200)return reply({error:'The schedule is unavailable.'},503);
   try{
    const saved=await options.rpc('cos_mhelp_schedule_read',{p_day:centralDay(now()).day});
    if(!row(saved))throw Error('read');
    return reply({contract:SCHEDULE_CONTRACT,...saved});
   }catch{return reply({error:'The schedule is unavailable.'},503);}
  }
  return reply({error:'Invalid request'},400);
 };
}
