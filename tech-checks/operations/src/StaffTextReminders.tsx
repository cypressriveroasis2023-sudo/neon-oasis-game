// Owner-only internal Dialpad reminders; no customer site selection or arbitrary phone field.
import {useRef,useState} from 'react';
import {readParentAccessToken} from './cosPowerAlarms';
import {cosTime} from './cosTime';

const URL='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-staff-text';
const kinds={service:'Service job',swap:'Swap job',equipment:'Equipment',po:'PO',receipt:'Receipt'} as const;
type Kind=keyof typeof kinds;
type Person={key:string;name:string;last4:string};
type Audit={id:string;name:string;last4:string;kind:Kind;reference:string;state:string;at:string};
type Setup={ready:boolean;officeReady?:boolean;replyReady?:boolean;quiet:boolean;recipients:Person[];recent:Audit[]};
type StaffReply={id:string;name:string;last4:string;kind:Kind|null;reference:string|null;state:string;body:string|null;received_at:string;handled_at:string|null};
const replyStates=new Set(['threaded','unthreaded','ambiguous','wordless','stop_requested']);
function parseInbox(data:unknown):StaffReply[]|null{
 if(!Array.isArray(data)||data.length>100)return null;
 for(const r of data){if(!r||typeof r.id!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(r.id)||typeof r.name!=='string'||typeof r.last4!=='string'||!/^\d{4}$/.test(r.last4)||!replyStates.has(r.state)||!(r.kind===null||Object.hasOwn(kinds,r.kind))||!(r.reference===null||typeof r.reference==='string'&&validRef(r.reference))||!(r.body===null||typeof r.body==='string'&&r.body.length<=600)||typeof r.received_at!=='string'||!Number.isFinite(Date.parse(r.received_at))||!(r.handled_at===null||typeof r.handled_at==='string'&&Number.isFinite(Date.parse(r.handled_at))))return null;}
 return data;
}
const validRef=(s:string)=>/^[A-Z0-9#._-]{1,32}$/.test(s.trim().toUpperCase());
const validNeed=(s:string)=>s.trim().length>=5&&s.trim().length<=180&&!/https?:|www\.|[\x00-\x1f\x7f]|\b(?:password|passcode|api key|credit card)\b/i.test(s);
const labels:Record<string,string>={sent:'Accepted by Dialpad',failed:'Not confirmed sent',unknown:'Uncertain — do not resend',already:'Reminder already recorded today',off:'Recipient opted out',cap:'Daily limit reached',quiet:'Outside texting hours',unverified_recipient:'Recipient not verified',forbidden:'Owner access needed',invalid:'Invalid request',sending:'Pending/uncertain — do not resend'};
const message=(kind:Kind,ref:string,need:string,id:string)=>`COS operations reminder: ${kinds[kind]} ${ref.trim().toUpperCase()}. ${need.trim().replace(/\s+/g,' ')} Please update the record when complete. Reply with COS-R-${id.replaceAll('-','').slice(0,12).toUpperCase()} and your update. Thank you.`;
async function call(body:Record<string,unknown>) {
  const token=await readParentAccessToken();
  if(!token)throw Error('Sign in to COS first.');
  const r=await fetch(URL,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(60000)});
  const j=await r.json().catch(()=>null);
  if(!r.ok||!j?.ok)throw Error(typeof j?.error==='string'?j.error.slice(0,180):'Staff reminders unavailable. No send confirmed.');
  return j;
}
export default function StaffTextReminders(){
  const [open,setOpen]=useState(false),[setup,setSetup]=useState<Setup|null>(null),[staff,setStaff]=useState(''),[kind,setKind]=useState<Kind>('service'),[ref,setRef]=useState(''),[need,setNeed]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[armed,setArmed]=useState(false),[done,setDone]=useState(false);
  const request=useRef(crypto.randomUUID()), sending=useRef(false);
  const [inbox,setInbox]=useState<StaffReply[]|null>(null),[inboxBusy,setInboxBusy]=useState(false),[inboxStatus,setInboxStatus]=useState('');
  const loadInbox=async()=>{setInboxBusy(true);setInboxStatus('');try{const r=await call({action:'inbox'});const parsed=parseInbox(r.replies);if(!parsed)throw Error('Staff inbox unavailable.');setInbox(parsed);}catch(e){setInboxStatus((e as Error).message);}finally{setInboxBusy(false);}};
  const markHandled=async(id:string)=>{setInboxBusy(true);setInboxStatus('');try{const r=await call({action:'handled',event:id});if(!r.handled)throw Error('Not marked reviewed; read the inbox again.');await loadInbox();}catch(e){setInboxStatus((e as Error).message);}finally{setInboxBusy(false);}};
  const changed=()=>{setArmed(false);setStatus('');setDone(false);request.current=crypto.randomUUID();};
  const load=async()=>{setBusy(true);setStatus('');try{const s=await call({action:'setup'});if(!Array.isArray(s.recipients)||!Array.isArray(s.recent))throw Error('Staff roster could not be verified.');setSetup(s);}catch(e){setSetup(null);setStatus((e as Error).message);}finally{setBusy(false);}};
  const toggle=()=>{setOpen(v=>!v);if(!open&&!setup)void load();if(!open)void loadInbox();setArmed(false);};
  const person=setup?.recipients.find(p=>p.key===staff);
  const can=!!(setup?.ready&&!setup.quiet&&person&&validRef(ref)&&validNeed(need)&&!busy&&!done);
  const send=async()=>{if(!can||sending.current)return;if(!armed){setArmed(true);return;}sending.current=true;setBusy(true);setStatus('');setArmed(false);setDone(true);
    try{const r=await call({action:'send',request:request.current,staff,kind,reference:ref,need});setStatus(labels[String(r.result?.state)]||'No send confirmed; review the audit.');if(Array.isArray(r.recent))setSetup(s=>s?{...s,recent:r.recent}:s);}
    catch(e){setStatus((e as Error).message+' Check the audit before retrying.');}
    finally{sending.current=false;setBusy(false);}};
  return <section className='ord-card staff-text-panel' aria-label='Staff reminders'>
    <h3>Staff reminders</h3><p className='ord-note'>Internal team only. Send one reminder for missing notes, equipment plates, PO or receipt paperwork. Never sends to customer contacts.</p>
    <button type='button' className='secondary' aria-expanded={open} onClick={toggle}>{open?'Hide staff reminders':'Open staff reminders'}</button>
    {open&&<div className='staff-text-body'>
      <div role='status' className='ord-note'>{setup?setup.ready?setup.quiet?'Outside texting hours (8 AM–9 PM Central).':'Dialpad office line and reply access verified.': setup.officeReady?'Staff reply access not verified; sending is disabled.':'Dialpad office line unavailable.':busy?'Reading staff roster…':'Staff roster unavailable.'}</div>
      <button type='button' className='secondary' disabled={busy} onClick={()=>void load()}>Read staff roster again</button>
      {setup&&<>
      <label className='tbd-field'>Assigned technician<select aria-label='Assigned technician' value={staff} disabled={busy} onChange={e=>{setStaff(e.target.value);changed();}}><option value=''>Choose one staff member</option>{setup.recipients.map(p=><option key={p.key} value={p.key}>{p.name} · ends {p.last4}</option>)}</select></label>
      {setup.recipients.length===0&&<p className='ord-problem'>No verified staff recipients. Sending is disabled.</p>}
      <label className='tbd-field'>Record type<select aria-label='Record type' value={kind} disabled={busy} onChange={e=>{setKind(e.target.value as Kind);changed();}}>{Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className='tbd-field'>Record number<input type='search' inputMode='text' aria-label='Record number' value={ref} maxLength={32} disabled={busy} placeholder='e.g. 23159 or A#123456' onChange={e=>{setRef(e.target.value);changed();}}/></label>
      <label className='tbd-field'>What needs to be completed<textarea aria-label='What needs to be completed' value={need} maxLength={180} rows={3} disabled={busy} placeholder='Record plate numbers and add photos' onChange={e=>{setNeed(e.target.value);changed();}}/></label>
      {person&&validRef(ref)&&validNeed(need)&&<p className='tbd-preview' aria-label='Staff text preview'>To {person.name} · ends {person.last4}<br/>{message(kind,ref,need,request.current)}</p>}
      <button type='button' className='tbd-go staff-text-send' data-armed={armed||undefined} disabled={!can} onClick={()=>void send()}>{busy?'Working…':armed?`Confirm text to ${person?.name}`:'Send staff reminder'}</button>
      <p className='ord-note'>One per person, record and Central day. An uncertain send is held, never retried blindly.</p>
      <h4>Staff reminder audit</h4>
      {setup.recent.length?<ul className='ord-lines staff-text-audit'>{setup.recent.map(a=><li key={a.id}><b>{a.name} · {a.last4} · {kinds[a.kind]} {a.reference}</b><span>{labels[a.state]||'Unverified'} · {cosTime(a.at,'Unknown time')}</span></li>)}</ul>:<p className='ord-note'>No staff sends recorded.</p>}
      </>}
      <h4>Staff replies · private operations inbox</h4>
      <p className='ord-note'>Replies are evidence only. No ticket, PO, equipment or schedule is changed by a text. A missing or ambiguous reference must be reviewed before using the information.</p>
      <button type='button' className='secondary' disabled={inboxBusy} onClick={()=>void loadInbox()}>Read staff replies again</button>
      {inboxStatus&&<p role='status' className='ord-problem'>{inboxStatus}</p>}
      {inbox===null?<p className='ord-note'>{inboxBusy?'Reading replies…':'Replies unavailable.'}</p>:inbox.length===0?<p className='ord-note'>No staff replies recorded.</p>:<ul className='ord-lines staff-text-audit'>{inbox.map(r=><li key={r.id}><b>{r.name} · ends {r.last4} · {r.state==='threaded'&&r.kind?`${kinds[r.kind]} ${r.reference}`:'Needs exact record review'}</b><span>{r.state==='wordless'?'No message content received':r.state==='stop_requested'?'Asked to stop texts':r.state==='threaded'?'Matched reference':r.state==='ambiguous'?'Ambiguous reference':'Unthreaded'} · {cosTime(r.received_at,'Unknown time')}</span><p>{r.body??'(No message words retained)'}</p>{r.handled_at?<span>Reviewed · {cosTime(r.handled_at,'Unknown time')}</span>:<button type='button' className='secondary' disabled={inboxBusy} onClick={()=>void markHandled(r.id)}>Mark reviewed</button>}</li>)}</ul>}
      {status&&<p role='status' aria-live='polite' className='tbd-say'>{status}</p>}
    </div>}
  </section>;
}
