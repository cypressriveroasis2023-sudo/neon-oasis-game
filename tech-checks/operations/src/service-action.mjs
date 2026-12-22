// Read-only display + explicit Owner click. No automatic job creation on an
// outage or mounting the card. API returns server-owned receipt; never trust
// name-only identity or browser-local persistence.
const PID=/^[1-9][0-9]{0,14}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const statuses={queued:'Service request queued',claimed:'Checking mHelp',copying:'Copying the latest completed service call',copied:'Verifying the new service call',created:'Service ticket created',existing:'Existing service ticket found',recovered:'Unit recovered; no ticket created',held:'Service request needs review',review:'Unconfirmed result; do not create another ticket'};
const active=new Set(['queued','claimed','copying','copied','review']);
export function serviceActionEligible(row,ownerEnabled){
 return ownerEnabled===true&&row?.place==='field'&&row.status==='down'&&row.identityVerified===true&&row.countable!==false&&PID.test(String(row.productId||''));
}
export function serviceReceipt(value){
 if(!value||typeof value!=='object'||!UUID.test(value.id)||!Object.hasOwn(statuses,value.state))return null;
 const hasNumber=PID.test(String(value.number||''));
 if(['created','existing'].includes(value.state)&&!hasNumber)return null;
 if(value.number!=null&&!hasNumber)return null;
 return{id:value.id,state:value.state,number:hasNumber?String(value.number):null,notification:value.notification||null};
}
export function mountServiceAction({row,ownerEnabled,api,document:doc=globalThis.document,makeId=()=>crypto.randomUUID()}){
 if(!serviceActionEligible(row,ownerEnabled))return null;
 const product=String(row.productId);let pending=false,requestId=null,receipt=null;
 const host=doc.createElement('section');host.className='cos-service-action';
 const main=doc.createElement('button');main.type='button';main.textContent='Service';main.title='Create or reuse one open mHelp service call; no appointment is booked.';
 main.setAttribute('aria-label','Service — create or reuse an open mHelp ticket for '+String(row.name||'unit'));
 const message=doc.createElement('span');message.setAttribute('role','status');message.className='cos-service-status';
 const refresh=doc.createElement('button');refresh.type='button';refresh.textContent='Check status';refresh.hidden=true;
 host.append(main,message,refresh);
 function show(value){
  const r=serviceReceipt(value);if(!r)return false;receipt=r;
  message.textContent=statuses[r.state]+(r.number?' · #'+r.number:'')+(r.notification==='review'?' · signal not confirmed':'');
  refresh.hidden=false;
  main.disabled=active.has(r.state)||['created','existing'].includes(r.state);
  main.textContent=r.number?'Service #'+r.number:r.state==='held'?'Review service request':'Service';
  return true;
 }
 async function check(){
  refresh.disabled=true;
  try{const response=await api({action:'status',product});if(response?.request&&Object.keys(response.request).length){if(!show(response.request))throw Error()}else if(!receipt)message.textContent='No service request recorded.';}
  catch{message.textContent='Status unavailable. Do not assume a ticket was created.';}
  finally{refresh.disabled=false;}
 }
 main.onclick=async()=>{
  if(pending||main.disabled)return;pending=true;main.disabled=true;requestId??=makeId();message.textContent='Submitting service request…';
  try{const response=await api({action:'request',product,requestId});if(!show({...response?.request,notification:response?.notification}))throw Error();}
  catch{message.textContent='Request result unconfirmed. Check status before trying again.';refresh.hidden=false;main.disabled=true;}
  finally{pending=false;}
 };
 refresh.onclick=check;
 // In an embedded real card, a status read on mount is non-AI and cannot create.
 // It also keeps a newly loaded phone or desktop from creating an extra request.
 main.disabled=true;Promise.resolve().then(async()=>{try{const result=await api({action:'status',product});if(!result?.request||typeof result.request!=='object')throw Error();if(Object.keys(result.request).length){if(!show(result.request))throw Error();}else main.disabled=false;}
 catch{message.textContent='Status unavailable. Check status before requesting service.';refresh.hidden=false;main.disabled=true;}});
 return host;
}
