/** Customer camera-access intake. No messaging, provisioning, or camera settings. */
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN=/^[0-9a-f]{64}$/;
const PRODUCT=/^[0-9]{3,12}$/;
const ORIGIN='https://cypressriveroasis2023-sudo.github.io';
const PUBLIC_PATH='/neon-oasis-game/tech-checks/camera-access-request/';
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
type RecordValue=Record<string,unknown>;
interface Deps {
 origin:string; publicPath:string;
 who:(token:string)=>Promise<string|null>;
 rpc:(name:string,args:RecordValue)=>Promise<unknown>;
 token:()=>string;
}
function record(v:unknown):v is RecordValue {return !!v&&typeof v==='object'&&!Array.isArray(v);}
function keys(v:RecordValue, allowed:string[]) {return Object.keys(v).length===allowed.length&&Object.keys(v).every(k=>allowed.includes(k));}
function words(v:unknown,min:number,max:number):string|null {
 if(typeof v!=='string'||/[\u0000-\u001f\u007f]/.test(v))return null;
 const x=v.trim(); return x.length>=min&&x.length<=max?x:null;
}
const mail=(v:unknown)=>{const x=words(v,3,254);return x&&EMAIL.test(x)?x.toLowerCase():null;};
function phone(v:unknown):string|null {
 if(typeof v!=='string'||v.length>35||!/^\+?[\d(). -]+$/.test(v.trim()))return null;
 const digits=v.replace(/\D/g,'');
 const intl=v.trim().startsWith('+')?'+'+digits:digits.length===10?'+1'+digits:digits.length===11&&digits.startsWith('1')?'+'+digits:'';
 return /^\+[1-9][0-9]{7,14}$/.test(intl)?intl:null;
}
export function readSubmission(a:RecordValue){
 if(!keys(a,['action','token','fullName','company','site','email','mobile','alibiStatus','alibiEmail'])||typeof a.token!=='string'||!TOKEN.test(a.token))return null;
 const name=words(a.fullName,2,120),company=words(a.company,2,160),site=words(a.site,2,200),email=mail(a.email),mobile=phone(a.mobile),status=a.alibiStatus;
 if(!name||!company||!site||!email||!mobile||!['yes','no','unsure'].includes(String(status)))return null;
 const alibi=status==='yes'?mail(a.alibiEmail):null;
 if(status==='yes'&&!alibi||status!=='yes'&&a.alibiEmail!=='')return null;
 return {token:a.token,p_name:name,p_company:company,p_site:site,p_email:email,p_mobile:mobile,p_alibi_status:status,p_alibi_email:alibi};
}
const hash=async(t:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(t))),x=>x.toString(16).padStart(2,'0')).join('');
const generate=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
async function body(req:Request):Promise<unknown>{
 if(!req.body||req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return null;
 const declared=req.headers.get('content-length');
 if(declared&&(!/^\d+$/.test(declared)||Number(declared)>8192))return null;
 const reader=req.body.getReader();let n=0;const chunks:Uint8Array[]=[];
 try {
  for(;;){const item=await reader.read();if(item.done)break; n+=item.value.length;if(n>8192){await reader.cancel();return null;}chunks.push(item.value);}
  const all=new Uint8Array(n);let at=0;for(const chunk of chunks){all.set(chunk,at);at+=chunk.length;}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));
 }catch{return null;}finally{reader.releaseLock();}
}
export function createHandler(d:Deps){
 return async(req:Request):Promise<Response>=>{
  const headers=new Headers({'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin'});
  const reply=(b:unknown,s=200)=>new Response(JSON.stringify(b),{status:s,headers});
  const origin=req.headers.get('origin');
  if(origin!==d.origin)return reply({error:'Request origin is not allowed.'},403);
  headers.set('Access-Control-Allow-Origin',d.origin);headers.set('Access-Control-Allow-Headers','authorization, content-type');headers.set('Access-Control-Allow-Methods','POST, OPTIONS');
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST'||new URL(req.url).search)return reply({error:'Use POST without query parameters.'},405);
  const a=await body(req);
  if(!record(a)||typeof a.action!=='string')return reply({error:'The request could not be read.'},400);
  const unavailable={error:'This invitation is expired, already used, revoked or incorrect. Please contact Cameras Onsite for a new link.'};
  try{
   if(a.action==='check'){
    if(!keys(a,['action','token'])||typeof a.token!=='string'||!TOKEN.test(a.token))return reply(unavailable,409);
    const available=await d.rpc('cos_camera_access_check_v1',{p_hash:await hash(a.token)});
    return available===true?reply({ok:true}):reply(unavailable,409);
   }
   if(a.action==='submit'){
    const s=readSubmission(a);if(!s)return reply({error:'Please check your contact details and Alibi app selection.'},400);
    const {token,...fields}=s;
    const saved=await d.rpc('cos_camera_access_submit_v1',{p_hash:await hash(token),...fields});
    return saved===true?reply({ok:true}):reply(unavailable,409);
   }
   const auth=(req.headers.get('authorization')??'').replace(/^Bearer\s+/i,'').trim();
   if(!auth||auth.length>8192)return reply({error:'Sign in to COS.'},401);
   const actor=await d.who(auth);if(!actor||!UUID.test(actor))return reply({error:'Sign in to COS.'},401);
   if(a.action==='prepare'){
    if(!keys(a,['action','productId'])||typeof a.productId!=='string'||!PRODUCT.test(a.productId))return reply({error:'Use an exact mHelp Product ID.'},400);
    const scope=await d.rpc('cos_camera_access_prepare_v1',{p_actor:actor,p_product:a.productId});
    return record(scope)?reply({ok:true,scope}):reply({error:'No eligible current field placement was verified for this account and Product ID.'},409);
   }
   if(a.action==='create'){
    if(!keys(a,['action','kind','productId','customer','address'])||!['test','field'].includes(String(a.kind)))return reply({error:'Review the invitation scope first.'},400);
    if(a.kind==='test'?(a.productId!==null||a.customer!==null||a.address!==null):
     (typeof a.productId!=='string'||!PRODUCT.test(a.productId)||!words(a.customer,1,250)||!words(a.address,1,500)))return reply({error:'Review the invitation scope first.'},400);
    const token=d.token();if(!TOKEN.test(token))throw Error('Token unavailable');
    const saved=await d.rpc('cos_camera_access_create_v1',{p_actor:actor,p_hash:await hash(token),p_kind:a.kind,p_product:a.productId,p_customer:a.customer,p_address:a.address});
    if(!record(saved)||typeof saved.id!=='string'||!UUID.test(saved.id)||typeof saved.expiresAt!=='string')return reply({error:'The invitation is not authorized, the placement changed, or the hourly limit was reached. Review before trying again.'},409);
    const link=d.origin+d.publicPath+'#'+token;
    const sms='Hi! Please complete this secure form to request access to your cameras in the Alibi mobile app: '+link+' Our team will review your request. Welcome to Cameras Onsite!';
    return reply({ok:true,id:saved.id,expiresAt:saved.expiresAt,kind:a.kind,link,sms});
   }
   if(a.action==='list'&&keys(a,['action'])){
    const rows=await d.rpc('cos_camera_access_list_v1',{p_actor:actor});
    return Array.isArray(rows)?reply({ok:true,rows}):reply({error:'Camera access requests are restricted to Owner and IT.'},403);
   }
   if(a.action==='revoke'&&keys(a,['action','id'])&&typeof a.id==='string'&&UUID.test(a.id)){
    const done=await d.rpc('cos_camera_access_revoke_v1',{p_actor:actor,p_id:a.id});
    return done===true?reply({ok:true}):reply({error:'The invitation was not eligible for revocation.'},409);
   }
   if(a.action==='review'&&keys(a,['action','id','outcome'])&&typeof a.id==='string'&&UUID.test(a.id)&&['reviewed','follow_up'].includes(String(a.outcome))){
    const done=await d.rpc('cos_camera_access_review_v1',{p_actor:actor,p_id:a.id,p_outcome:a.outcome});
    return done===true?reply({ok:true}):reply({error:'The request was already reviewed or is unavailable.'},409);
   }
   return reply({error:'Unsupported request.'},400);
  }catch{return reply({error:'Cameras Onsite could not confirm this request. Do not repeat blindly; check the saved queue or contact the office.'},503);}
 };
}

if(import.meta.main){
 const url=Deno.env.get('SUPABASE_URL')??'',service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',anon=Deno.env.get('SUPABASE_ANON_KEY')??'';
 Deno.serve(createHandler({origin:ORIGIN,publicPath:PUBLIC_PATH,token:generate,
  who:async token=>{
   if(!url||!anon)return null;
   const r=await fetch(url+'/auth/v1/user',{headers:{apikey:anon,Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000),redirect:'error',cache:'no-store'});
   if(!r.ok)return null;
   const u=await r.json().catch(()=>null);
   return typeof u?.id==='string'&&UUID.test(u.id)&&u.is_anonymous!==true?u.id:null;
  },
  rpc:async(name,args)=>{
   if(!url||!service)throw Error('Not configured');
   const r=await fetch(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000),redirect:'error',cache:'no-store'});
   if(!r.ok){await r.body?.cancel();throw Error('Not available');}
   return r.json();
  }
 }));
}
