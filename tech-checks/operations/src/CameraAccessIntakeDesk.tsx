import {useState} from 'react';
import {readParentAccessToken} from './cosPowerAlarms';
import './cameraAccessIntake.css';

const setupGuide='https://cypressriveroasis2023-sudo.github.io/neon-oasis-game/tech-checks/camera-access-guide/';
const upgradeText=`Hi! Alibi is retiring its original app. Install Alibi Vigilant Mobile 2 and use your existing login; your devices and settings carry over. Guide: ${setupGuide} Need help? Call 281-517-7600. Cameras Onsite`;
const setupText=(test:boolean)=>`${test?'TEST ONLY: ':''}Hi! We received your camera access request. Here is your Alibi Vigilant Mobile 2 setup guide: ${setupGuide} Camera access is not yet confirmed. Welcome to Cameras Onsite!`;
const endpoint='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-access-intake';
type Scope={productId:string;unit:string;customer:string;address:string};
type Invite={id:string;expiresAt:string;kind:string;link:string;sms:string};
type Row={id:string;kind:'test'|'field';productId:string|null;customer:string|null;address:string|null;issuedAt:string;expiresAt:string;revokedAt:string|null;submittedAt:string|null;fullName:string|null;company:string|null;site:string|null;email:string|null;mobile:string|null;alibiStatus:string|null;alibiEmail:string|null;reviewedAt:string|null;outcome:string|null;scopeCurrent:boolean};
async function call(payload:Record<string,unknown>) {
 const token=await readParentAccessToken();if(!token)throw new Error('Sign in to COS to continue.');
 const response=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store',signal:AbortSignal.timeout(15000),redirect:'error'});
 const j=await response.json().catch(()=>null);
 if(!response.ok||j?.ok!==true)throw new Error(typeof j?.error==='string'?j.error:'COS could not verify the request.');
 return j;
}
const date=(iso:string)=>Number.isFinite(Date.parse(iso))?new Date(iso).toLocaleString('en-US',{timeZone:'America/Chicago',dateStyle:'medium',timeStyle:'short'}):'Time unknown';
const validScope=(v:any):v is Scope=>v&&typeof v.productId==='string'&&/^\d{3,12}$/.test(v.productId)&&typeof v.customer==='string'&&typeof v.address==='string'&&typeof v.unit==='string';
const validInvite=(v:any,kind:string):v is Invite=>v&&typeof v.id==='string'&&v.kind===kind&&typeof v.expiresAt==='string'&&typeof v.link==='string'&&/^https:\/\/cypressriveroasis2023-sudo\.github\.io\/neon-oasis-game\/tech-checks\/camera-access-request\/#[a-f0-9]{64}$/.test(v.link)&&typeof v.sms==='string'&&v.sms.includes(v.link)&&v.sms.endsWith('Welcome to Cameras Onsite!');
const validRows=(v:unknown):v is Row[]=>Array.isArray(v)&&v.every(r=>r&&typeof r.id==='string'&&['test','field'].includes(r.kind)&&typeof r.issuedAt==='string'&&typeof r.expiresAt==='string'&&typeof r.scopeCurrent==='boolean'&&['customer','address','fullName','company','site','email','mobile','alibiStatus','alibiEmail','submittedAt','reviewedAt','revokedAt','productId','outcome'].every(k=>r[k]===null||typeof r[k]==='string'));
const message=(e:unknown)=>e instanceof Error?e.message:'COS could not verify the outcome. Refresh the queue before repeating.';

export default function CameraAccessIntakeDesk({owner}:{owner:boolean}){
 const [open,setOpen]=useState(false),[mode,setMode]=useState<'test'|'field'>('test');
 const [product,setProduct]=useState(''),[scope,setScope]=useState<Scope|null>(null),[armed,setArmed]=useState(false);
 const [invite,setInvite]=useState<Invite|null>(null),[rows,setRows]=useState<Row[]|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[confirm,setConfirm]=useState('');
 const [unknownCreate,setUnknownCreate]=useState(false);
 const [setupRow,setSetupRow]=useState('');
 const [upgradeOpen,setUpgradeOpen]=useState(false);
 function change(next:'test'|'field'){setMode(next);setScope(null);setArmed(false);setInvite(null);setError('');}
 function guarded<T>(fn:()=>Promise<T>){if(busy)return;setBusy(true);setError('');setNotice('');void fn().catch(e=>setError(message(e))).finally(()=>setBusy(false));}
 async function readQueue(){setRows(null);const s=await call({action:'list'});if(!validRows(s.rows))throw new Error('COS returned an incomplete request queue.');setRows(s.rows);}
 const prepare=()=>guarded(async()=>{setScope(null);setArmed(false);setInvite(null);const s=await call({action:'prepare',productId:product.trim()});if(!validScope(s.scope)||s.scope.productId!==product.trim())throw new Error('COS could not verify this exact Product ID.');setScope(s.scope);});
 const create=()=>guarded(async()=>{
  if(!armed||unknownCreate||(mode==='field'&&!scope))return;
  setArmed(false);setInvite(null);setUnknownCreate(true);
  const r=await call({action:'create',kind:mode,productId:mode==='field'?scope!.productId:null,customer:mode==='field'?scope!.customer:null,address:mode==='field'?scope!.address:null});
  if(!validInvite(r,mode))throw new Error('COS could not verify the new invitation. Check the queue before repeating.');
  setInvite(r);setUnknownCreate(false);setNotice('Invitation created. No text has been sent.');
 });
 const action=(r:Row,type:'revoke'|'reviewed'|'follow_up')=>{
  const k=r.id+':'+type;
  if(confirm!==k){setConfirm(k);return;}
  setConfirm('');guarded(async()=>{
   await call(type==='revoke'?{action:'revoke',id:r.id}:{action:'review',id:r.id,outcome:type});
   await readQueue();setNotice(type==='revoke'?'Invitation revoked.':'Review status saved; no camera access was created.');
  });
 };
 const copy=()=>guarded(async()=>{
  if(!invite)return;
  if(!navigator.clipboard?.writeText)throw new Error('Select and copy the displayed message manually.');
  await navigator.clipboard.writeText(invite.sms);setNotice('Invitation text copied. Review the recipient and message before sending.');
 });
 return <section className='ord-card ca-intake' aria-label='Camera access requests'>
  <h3>Camera access requests</h3>
  <p className='ord-note'>Create a private Alibi app signup link for a customer and read their completed form in COS. Nothing is sent or granted automatically.</p>
  {!open?<button type='button' className='secondary' onClick={()=>setOpen(true)}>Open camera access requests</button>:<>
  <button type='button' className='secondary' onClick={()=>{setOpen(false);setInvite(null);setRows(null);setArmed(false);setConfirm('');setSetupRow('');setUpgradeOpen(false);}}>Close camera access requests</button>
  {owner&&<div className='ca-invite'>
   <h4>Existing customers: app upgrade notice</h4><p>For verified current customers who already use Alibi at an active site. No new access request or camera sharing is needed for the app upgrade.</p><button type='button' className='secondary' onClick={()=>setUpgradeOpen(!upgradeOpen)}>{upgradeOpen?'Close app upgrade notice':'Prepare app upgrade notice'}</button>
   {upgradeOpen&&<div className='ca-ready'><label>App upgrade text<textarea readOnly rows={5} value={upgradeText}/></label><button type='button' className='secondary' disabled={busy} onClick={()=>guarded(async()=>{if(!navigator.clipboard?.writeText)throw new Error('Select and copy the displayed message manually.');await navigator.clipboard.writeText(upgradeText);setNotice('App upgrade text copied. No message sent.');})}>Copy app upgrade notice</button><a href={setupGuide} target='_blank' rel='noreferrer'>Preview customer guide ↗</a><p>Send only to verified existing Alibi customers. Never infer an account or recipient from equipment alone. Review the message and exact audience in the approved COS texting route; pilot first.</p></div>}
  </div>}
  {owner&&<div className='ca-invite'>
   <h4>1. Prepare an invitation</h4>
   <label className='ca-mode'>Invitation type<select value={mode} disabled={busy||unknownCreate} onChange={e=>change(e.target.value as 'test'|'field')}><option value='test'>Owner test only (fictional / no camera access)</option><option value='field'>Actual customer site</option></select></label>
   {mode==='test'?<p className='ca-alert'>Test requests are marked TEST and cannot stand for customer authorization or a site assignment.</p>:<>
    <label>Exact mHelp Product ID (A#)<input value={product} inputMode='numeric' maxLength={12} onChange={e=>{setProduct(e.target.value.replace(/\D/g,''));setScope(null);setArmed(false);setInvite(null);}} disabled={busy||unknownCreate} placeholder='Product ID from Fleet'/></label>
    <button type='button' className='secondary' onClick={prepare} disabled={busy||unknownCreate||!/^\d{3,12}$/.test(product)}>Verify exact field site</button>
    {scope&&<div className='ca-scope'><strong>{scope.customer}</strong><span>{scope.address}</span><span>{scope.unit} · A#{scope.productId}</span><p>Confirm this is the intended Alibi site and recipient before creating a link. The form itself reveals no site inventory.</p></div>}
   </>}
   {!invite&&<button type='button' className={armed?'ca-confirm':'secondary'} disabled={busy||unknownCreate||(mode==='field'&&!scope)} onClick={()=>{if(!armed)setArmed(true);else create();}}>{armed?'Confirm: create private 72-hour link':'Review invitation scope'}</button>}
   {armed&&<p role='status'>Create one one-time link for this exact scope? No text or access grant will occur.</p>}
   {unknownCreate&&<p className='ca-alert'>Creation is unconfirmed. Refresh the queue below before generating another invitation. A link cannot be recovered from the saved hash; revoke that unused record if needed.</p>}
   {unknownCreate&&rows!==null&&<button type='button' className='secondary' disabled={busy} onClick={()=>{setUnknownCreate(false);setNotice('Re-check the newest invitation and revoke unused links before starting again.');}}>I checked the saved queue</button>}
   {invite&&<div className='ca-ready'>
    <strong>{invite.kind==='test'?'TEST invitation ready':'Private invitation ready'}</strong><p>Expires {date(invite.expiresAt)} CT. Link is shown only now; keep it private.</p>
    <label>Welcome text<textarea aria-label='Welcome text' readOnly rows={4} value={invite.sms}/></label>
    <button type='button' className='secondary' onClick={copy} disabled={busy}>Copy welcome text</button>
    <button type='button' className='secondary' onClick={()=>{setInvite(null);setScope(null);setArmed(false);}}>Prepare another invitation</button>
    <p>Paste the copied welcome text into the existing approved COS text composer. For internal pilot use only the approved recipient and fictional details. No recipient is chosen and no text sent here.</p>
   </div>}
  </div>}
  <div className='ca-queue'>
   <h4>{owner?'2. Read completed requests':'Review completed requests'}</h4>
   <p>Review the latest 100 invitations and submitted details. Verify customer authority and the exact current site with the customer independently before providing any camera access.</p>
   <button type='button' className='secondary' disabled={busy} onClick={()=>guarded(readQueue)}>Read saved requests</button>
   {rows?.length===0&&<p>No saved invitations.</p>}
   {rows?.map(r=>{
    const status=r.submittedAt?(r.reviewedAt?r.outcome==='follow_up'?'Follow-up recorded':'Reviewed':'Waiting for review'):r.revokedAt?'Revoked':Date.parse(r.expiresAt)<=Date.now()?'Expired':'Waiting for customer';
    return <article key={r.id} className='ca-row'>
     <div className='ca-row-title'><strong>{r.kind==='test'?'TEST • not a customer':r.customer}</strong><span>{status}</span></div>
     <p>Issued {date(r.issuedAt)} CT · Ref {r.id.slice(0,8)}</p>
     {r.kind==='field'&&<p>A#{r.productId} · {r.address} <b>{r.scopeCurrent?'Current source matches saved scope':'HOLD: site scope changed or is unverified'}</b></p>}
     {r.submittedAt&&<><dl><div><dt>Name</dt><dd>{r.fullName}</dd></div><div><dt>Claimed company</dt><dd>{r.company}</dd></div><div><dt>Claimed site</dt><dd>{r.site}</dd></div><div><dt>Email</dt><dd>{r.email}</dd></div><div><dt>Mobile</dt><dd>{r.mobile}</dd></div><div><dt>Alibi account?</dt><dd>{r.alibiStatus}</dd></div>{r.alibiEmail&&<div><dt>Alibi email</dt><dd>{r.alibiEmail}</dd></div>}</dl>
      <p>Submitted {date(r.submittedAt)} CT. Paperwork only; access is not approved or granted.</p>
      {r.reviewedAt&&r.outcome==='reviewed'&&(r.kind==='test'||r.scopeCurrent)&&<div className='ca-ready'><strong>Setup instructions • camera access not verified</strong><p>Paperwork was reviewed, not the camera share. Send only after verifying the recipient. The guide contains no private site or camera information.</p><button type='button' className='secondary' onClick={()=>setSetupRow(setupRow===r.id?'':r.id)}>{setupRow===r.id?'Close setup text':'Prepare setup instructions text'}</button>{setupRow===r.id&&<><label>Setup instructions text<textarea readOnly rows={5} value={setupText(r.kind==='test')}/></label><button type='button' className='secondary' disabled={busy} onClick={()=>guarded(async()=>{if(!navigator.clipboard?.writeText)throw new Error('Select and copy the displayed message manually.');await navigator.clipboard.writeText(setupText(r.kind==='test'));setNotice('Setup instructions copied. No message sent. Verify recipient in approved COS text composer.');})}>Copy setup instructions</button><a href={setupGuide} target='_blank' rel='noreferrer'>Preview setup guide ↗</a></>}</div>}
      <p className='ca-alert'>Access readiness requires authorized vendor share readback: correct account, exact cameras and approved permissions. No readiness message until verified.</p>
      {!r.reviewedAt&&<div className='ca-actions'><button type='button' className='secondary' disabled={busy} onClick={()=>action(r,'reviewed')}>{confirm===r.id+':reviewed'?'Confirm reviewed':'Mark paperwork reviewed'}</button><button type='button' className='secondary' disabled={busy} onClick={()=>action(r,'follow_up')}>{confirm===r.id+':follow_up'?'Confirm follow-up':'Needs follow-up'}</button></div>}
     </>}
     {owner&&!r.submittedAt&&!r.revokedAt&&Date.parse(r.expiresAt)>Date.now()&&<button type='button' className='secondary' disabled={busy} onClick={()=>action(r,'revoke')}>{confirm===r.id+':revoke'?'Confirm revoke unused link':'Revoke unused link'}</button>}
    </article>;
   })}
  </div>
  {busy&&<p role='status'>Working…</p>}
  {error&&<p className='ca-error' role='alert'>{error}</p>}
  {notice&&<p className='ca-notice' role='status'>{notice}</p>}
 </>}
 </section>;
}