// Isolated Owner-only handler candidate. Unit/description are not accepted from
// caller; queue obtains exact product assignment. No direct mHelp write.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRODUCT=/^[1-9][0-9]{0,14}$/;
const COS_ORIGIN='https://cypressriveroasis2023-sudo.github.io';
export const WAKE_SUBJECT='COS Service Request';
export function createServiceRequestHandler({authenticate,rpc,sendWake,enabled=false}){
 return async req=>{
  const origin=req.headers.get('origin');
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
  if(origin===COS_ORIGIN)Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'});
  const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
  if(origin!==null&&origin!==COS_ORIGIN)return reply({error:'Origin not allowed'},403);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'POST required'},405);
  if(!enabled)return reply({error:'Service request pilot is not enabled.'},503);
  const bearer=req.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if(!bearer)return reply({error:'Sign in required'},401);
  let actor;try{actor=await authenticate(bearer);}catch{return reply({error:'Sign in required'},401)}
  if(!actor?.owner||!UUID.test(actor.id))return reply({error:'Owner access required'},403);
  let body;try{const raw=await req.text();if(raw.length>1024)throw Error();body=JSON.parse(raw);}catch{return reply({error:'Invalid request'},400)}
  if(!body||typeof body!=='object'||Array.isArray(body)||!PRODUCT.test(body.product)||!['status','request'].includes(body.action))return reply({error:'Invalid request'},400);
  if(body.action==='status'){
   if(Object.keys(body).some(k=>!['action','product'].includes(k)))return reply({error:'Invalid request'},400);
   try{return reply({ok:true,request:await rpc('cos_service_request_status_v1',{p_actor:actor.id,p_product:body.product})});}catch{return reply({error:'Request status unavailable'},503)}
  }
  if(Object.keys(body).some(k=>!['action','product','requestId'].includes(k))||!UUID.test(body.requestId))return reply({error:'Invalid request'},400);
  let queued;
  try{queued=await rpc('cos_service_request_enqueue_v1',{p_actor:actor.id,p_id:body.requestId,p_product:body.product})}
  catch{return reply({error:'Current exact mHelp field assignment could not be verified. Nothing queued.'},409)}
  if(!queued||!UUID.test(queued.id)||!['queued','claimed','copying','copied','created','existing','recovered','held','review'].includes(queued.state))return reply({error:'Request result could not be confirmed. Check status before retrying.'},503);
  const signal=(action,reference=null)=>rpc('cos_service_request_signal_v1',{p_actor:actor.id,p_id:queued.id,p_action:action,p_reference:reference});
  // Only one signal per row. Even if an old message arrives twice, worker claim is atomic.
  if(queued.state==='queued'){
   let claimed=false;try{claimed=await signal('claim')===true}catch{return reply({ok:true,request:queued,notification:'unconfirmed'})}
   if(claimed){
    let result;
    try{result=await sendWake(queued.id)}catch{result={state:'review'}}
    const state=['sent','failed','review'].includes(result?.state)?result.state:'review';
    const reference=state==='sent'&&typeof result.reference==='string'?result.reference:null;
    try{await signal(state,reference)}catch{return reply({ok:true,request:queued,notification:'unconfirmed'})}
    return reply({ok:true,request:queued,notification:state});
   }
  }
  return reply({ok:true,request:queued});
 };
}
