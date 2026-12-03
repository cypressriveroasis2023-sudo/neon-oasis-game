/**
 * Scheduled self-repair for the mHelpDesk connection (James, 3 Dec 2026).
 *
 * When mHelpDesk has rejected COS's saved renewal key, this signs in with the saved mHelpDesk user name and
 * password, and hands the fresh pair to the shared reconnect function (claim, portal check, one renewal, commit).
 * The Owner form's reauthorize check re-reads the signed-in Owner. This one calls `stillCurrent` and throws 403
 * unless this attempt is still the newest, still started, and under 3 minutes old. Nothing is saved on that 403.
 * While mHelpDesk is connected it does nothing and contacts nobody at mHelpDesk.
 *
 * No credential, token or provider body may leave this handler or reach a log.
 */
import {MhelpReconnectError} from '../cos-operations-pages/mhelpReconnect.ts';
const NATIVE='https://tughscoxralhofrckvxy.supabase.co';
const AUTH='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/camera-mhelp-readiness';
const TOKEN='https://login.mhelpdesk.com/connect/token';
const SCOPE='openid profile offline_access mhdapi';
type Row=Record<string,unknown>;
export type AutoReconnectOptions={
 env:(name:string)=>string|undefined;
 fetch:typeof fetch;
 /** Resolves while mHelpDesk is connected; rejects with `reconnectRequired` when the saved key was rejected. */
 connected:()=>Promise<unknown>;
 reconnectRequired:(cause:unknown)=>boolean;
 reconnect:{status:(value:unknown)=>Promise<{state?:unknown;revision?:unknown}>;reconnect:(value:unknown,reauthorize?:()=>Promise<void>)=>Promise<{state?:unknown;revision?:unknown}>};
 /** True only while this opened attempt is still the one the limiter may finish. */
 stillCurrent:(attempt:number)=>Promise<boolean>;
 /** Opens one attempt. Every opened row counts, whatever later outcome it gets. */
 gate:(revision:number)=>Promise<Row>;
 record:(attempt:number,outcome:string)=>Promise<unknown>;
};
const row=(v:unknown):v is Row=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const token=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=16384&&!/[\s\x00-\x1f\x7f]/.test(v);
const oauth=(v:unknown)=>typeof v==='string'&&/^[a-z_]{1,40}$/.test(v)?v:null;
const reply=(body:Row,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
async function boundedJson(input:Request|Response,maximum:number):Promise<unknown>{
 if(!input.body||Number(input.headers.get('Content-Length'))>maximum)throw Error('Invalid body');
 const reader=input.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let length=0,raw='';
 try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.byteLength;if(length>maximum)throw Error('Invalid body');raw+=decoder.decode(r.value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 finally{try{void reader.cancel().catch(()=>{});}catch{/* cleanup only */}try{reader.releaseLock();}catch{/* cleanup only */}}
}
/** One sign-in with the saved user. Returns a pair, or a fixed reason; never a provider message. */
export async function signIn(options:Pick<AutoReconnectOptions,'env'|'fetch'>):Promise<{pair:{accessToken:string;refreshToken:string}}|{reason:'login_not_configured'|'client_not_configured'|'sign_in_refused'|'sign_in_unavailable';oauthError?:string|null}>{
 const username=options.env('COS_MHELP_LOGIN_USERNAME'),password=options.env('COS_MHELP_LOGIN_PASSWORD');
 if(!text(username,320)||!text(password,1024))return {reason:'login_not_configured'};
 const id=options.env('COS_MHELP_CLIENT_ID'),secret=options.env('COS_MHELP_CLIENT_SECRET');
 if(!token(id)||!token(secret))return {reason:'client_not_configured'};
 let response:Response;
 try{
  response=await options.fetch(TOKEN,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
   body:new URLSearchParams({grant_type:'password',client_id:id,client_secret:secret,scope:SCOPE,username,password}).toString(),
   redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
 }catch{return {reason:'sign_in_unavailable'};}
 let body:unknown;
 try{body=await boundedJson(response,32768);}catch{return {reason:'sign_in_unavailable'};}
 if(!row(body))return {reason:'sign_in_unavailable'};
 if(!response.ok){
  // 400/401 with a standard OAuth error is mHelpDesk refusing this user name and password (or asking for more
  // than a password). Anything else is treated as a passing fault and retried sooner.
  const error=oauth(body.error);
  return response.status>=400&&response.status<500&&error&&error!=='invalid_request'?{reason:'sign_in_refused',oauthError:error}:{reason:'sign_in_unavailable',oauthError:error};
 }
 if(!token(body.access_token)||!token(body.refresh_token))return {reason:'sign_in_unavailable'};
 return {pair:{accessToken:body.access_token,refreshToken:body.refresh_token}};
}
export function createAutoReconnect(options:AutoReconnectOptions){
 return async(req:Request):Promise<Response>=>{
  if(req.method!=='POST')return reply({error:'Method not allowed'},405);
  if(options.env('SUPABASE_URL')!==NATIVE)return reply({error:'Auto reconnect unavailable'},503);
  const secret=req.headers.get('x-camera-cron-secret');
  if(!secret||secret.length>4096||/\s/.test(secret))return reply({error:'Forbidden'},403);
  try{
   const auth=await options.fetch(AUTH,{method:'POST',headers:{'Content-Type':'application/json','x-camera-cron-secret':secret},body:'{"action":"authenticate"}',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
   if(auth.status!==200)throw Error('Forbidden');
   const proof=await boundedJson(auth,256);
   if(!row(proof)||proof.authenticated!==true||Object.keys(proof).length!==1)throw Error('Forbidden');
  }catch{return reply({error:'Forbidden'},403);}
  try{
   const input=await boundedJson(req,512);
   if(new URL(req.url).search||!row(input)||Object.keys(input).length!==1||input.action!=='auto_reconnect')throw Error('Invalid request');
  }catch{return reply({error:'Invalid request'},400);}
  // 1. Connected? Then there is nothing to repair and nothing is sent to mHelpDesk.
  // loginConfigured is a yes/no only, so the saved user can be confirmed in place before it is ever needed.
  const loginConfigured=text(options.env('COS_MHELP_LOGIN_USERNAME'),320)&&text(options.env('COS_MHELP_LOGIN_PASSWORD'),1024);
  try{await options.connected();return reply({ok:true,action:'none',state:'connected',loginConfigured});}
  catch(cause){if(!options.reconnectRequired(cause))return reply({ok:false,action:'none',state:'unknown',reason:'connection_state_unavailable'},503);}
  // 2. A reconnect is needed. Never sign in without the saved user, and never more often than the limiter allows.
  if(!loginConfigured)return reply({ok:false,action:'none',state:'reconnect_required',reason:'login_not_configured'});
  let revision:number;
  try{const status=await options.reconnect.status({});if(!Number.isSafeInteger(status.revision)||Number(status.revision)<1||status.state==='pending')return reply({ok:false,action:'none',state:'reconnect_required',reason:status.state==='pending'?'reconnect_already_running':'store_unavailable'});revision=Number(status.revision);}
  catch{return reply({ok:false,action:'none',state:'reconnect_required',reason:'store_unavailable'},503);}
  let attempt:number;
  try{const gate=await options.gate(revision);if(gate.allowed!==true||!Number.isSafeInteger(gate.attempt))return reply({ok:false,action:'waiting',state:'reconnect_required',reason:typeof gate.reason==='string'&&/^[a-z_]{1,40}$/.test(gate.reason)?gate.reason:'limited'});attempt=Number(gate.attempt);}
  catch{return reply({ok:false,action:'none',state:'reconnect_required',reason:'limiter_unavailable'},503);}
  const finish=async(outcome:string,body:Row,status=200)=>{await options.record(attempt,outcome).catch(()=>{});return reply(body,status);};
  // 3. Sign in, then hand the pair to the existing reconnect path, which verifies the portal and a renewal before saving.
  const signed=await signIn(options);
  if('reason' in signed)return finish(signed.reason,{ok:false,action:'sign_in',state:'reconnect_required',reason:signed.reason,...(signed.oauthError?{oauthError:signed.oauthError}:{})});
  const reauthorize=async()=>{
   let current=false;
   try{current=await options.stillCurrent(attempt);}catch{current=false;}
   if(current!==true)throw new MhelpReconnectError(403);
  };
  try{
   const saved=await options.reconnect.reconnect({accessToken:signed.pair.accessToken,refreshToken:signed.pair.refreshToken,expectedRevision:revision,requestId:crypto.randomUUID()},reauthorize);
   if(saved.state!=='committed')return finish('reconnect_unconfirmed',{ok:false,action:'reconnect',state:'reconnect_required',reason:'reconnect_unconfirmed'});
   return finish('reconnected',{ok:true,action:'reconnected',state:'connected',revision:Number.isSafeInteger(saved.revision)?saved.revision:null});
  }catch(cause){
   const status=cause instanceof MhelpReconnectError?cause.status:row(cause)&&Number.isInteger((cause as Row).status)?Number((cause as Row).status):503;
   if(status===403)return finish('reconnect_failed',{ok:false,action:'reconnect',state:'reconnect_required',reason:'attempt_not_current'},403);
   return finish('reconnect_failed',{ok:false,action:'reconnect',state:'reconnect_required',reason:status===409?'reconnect_already_running':'reconnect_failed'});
  }
 };
}
