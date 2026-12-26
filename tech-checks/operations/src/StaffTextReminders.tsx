// Owner-only internal Dialpad reminders; no customer site selection or arbitrary phone field.
import {useRef,useState} from 'react';
import {readParentAccessToken} from './cosPowerAlarms';
import {cosTime} from './cosTime';

const URL='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-staff-text';
const kinds={service:'Service job',swap:'Swap job',equipment:'Equipment',po:'PO',receipt:'Receipt'} as const;
type Kind=keyof typeof kinds;
type Person={key:string;name:string;last4:string};
type Audit={id:string;name:string;last4:string;kind:Kind;reference:string;state:string;at:string};
type Setup={ready:boolean;quiet:boolean;recipients:Person[];recent:Audit[]};
const validRef=(s:string)=>/^[A-Z0-9#._-]{1,32}$/.test(s.trim().toUpperCase());
const validNeed=(s:string)=>s.trim().length>=5&&s.trim().length<=180&&!/https?:|www\.|[\x00-\x1f\x7f]|\b(?:password|passcode|api key|credit card)\b/i.test(s);
const labels:Record<string,string>={sent:'Accepted by Dialpad',failed:'Not confirmed sent',unknown:'Uncertain — do not resend',already:'Reminder already recorded today',off:'Recipient opted out',cap:'Daily limit reached',quiet:'Outside texting hours',unverified_recipient:'Recipient not verified',forbidden:'Owner access needed',invalid:'Invalid request',sending:'Pending/uncertain — do not resend'};
const message=(kind:Kind,ref:string,need:string)=>`COS operations reminder: ${kinds[kind]} ${ref.trim().toUpperCase()}. ${need.trim().replace(/\s+/g,' ')} Please update the record when complete. Thank you.`;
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
  const changed=()=>{setArmed(false);setStatus('');setDone(false);request.current=crypto.randomUUID();};
  const load=async()=>{setBusy(true);setStatus('');try{const s=await call({action:'setup'});if(!Array.isArray(s.recipients)||!Array.isArray(s.recent))throw Error('Staff roster could not be verified.');setSetup(s);}catch(e){setSetup(null);setStatus((e as Error).message);}finally{setBusy(false);}};
  const toggle=()=>{setOpen(v=>!v);if(!open&&!setup)void load();setArmed(false);};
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
      <div role='status' className='ord-note'>{setup?setup.ready?setup.quiet?'Outside texting hours (8 AM–9 PM Central).':'Dialpad office line verified.': 'Dialpad office line unavailable.':busy?'Reading staff roster…':'Staff roster unavailable.'}</div>
      <button type='button' className='secondary' disabled={busy} onClick={()=>void load()}>Read staff roster again</button>
      {setup&&<>
      <label className='tbd-field'>Assigned technician<select aria-label='Assigned technician' value={staff} disabled={busy} onChange={e=>{setStaff(e.target.value);changed();}}><option value=''>Choose one staff member</option>{setup.recipients.map(p=><option key={p.key} value={p.key}>{p.name} · ends {p.last4}</option>)}</select></label>
      {setup.recipients.length===0&&<p className='ord-problem'>No verified staff recipients. Sending is disabled.</p>}
      <label className='tbd-field'>Record type<select aria-label='Record type' value={kind} disabled={busy} onChange={e=>{setKind(e.target.value as Kind);changed();}}>{Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className='tbd-field'>Record number<input type='search' inputMode='text' aria-label='Record number' value={ref} maxLength={32} disabled={busy} placeholder='e.g. 23159 or A#123456' onChange={e=>{setRef(e.target.value);changed();}}/></label>
      <label className='tbd-field'>What needs to be completed<textarea aria-label='What needs to be completed' value={need} maxLength={180} rows={3} disabled={busy} placeholder='Record plate numbers and add photos' onChange={e=>{setNeed(e.target.value);changed();}}/></label>
      {person&&validRef(ref)&&validNeed(need)&&<p className='tbd-preview' aria-label='Staff text preview'>To {person.name} · ends {person.last4}<br/>{message(kind,ref,need)}</p>}
      <button type='button' className='tbd-go staff-text-send' data-armed={armed||undefined} disabled={!can} onClick={()=>void send()}>{busy?'Working…':armed?`Confirm text to ${person?.name}`:'Send staff reminder'}</button>
      <p className='ord-note'>One per person, record and Central day. An uncertain send is held, never retried blindly.</p>
      <h4>Staff reminder audit</h4>
      {setup.recent.length?<ul className='ord-lines staff-text-audit'>{setup.recent.map(a=><li key={a.id}><b>{a.name} · {a.last4} · {kinds[a.kind]} {a.reference}</b><span>{labels[a.state]||'Unverified'} · {cosTime(a.at,'Unknown time')}</span></li>)}</ul>:<p className='ord-note'>No staff sends recorded.</p>}
      </>}
      {status&&<p role='status' aria-live='polite' className='tbd-say'>{status}</p>}
    </div>}
  </section>;
}
