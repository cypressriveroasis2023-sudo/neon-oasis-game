// Draft server-only endpoint contract; deliberately not Deno.serve or deployable entrypoint.
// Requires a separately provisioned dispatch cron credential, approved private source and transport.
import {runScheduledDispatch,type DispatchDeps} from './runner.ts';
type Options={env:(key:string)=>string|undefined;now?:()=>Date;load:(now:Date)=>Promise<Omit<DispatchDeps,'now'>>};
const TECH_CHECK='https://goqrnolcvqnirjmzaeyk.supabase.co';
const HEAD='x-cos-dispatch-cron-secret';
// Fixed length digests, then compare every byte. No external call or logging of secrets.
async function matches(a:string,b:string){if(!a||!b||a.length>1024||b.length>1024||/\s/.test(a)||/\s/.test(b))return false;const [x,y]=await Promise.all([a,b].map(s=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));let n=0;const left=new Uint8Array(x),right=new Uint8Array(y);for(let i=0;i<left.length;i++)n|=left[i]^right[i];return n===0;}
async function body(req:Request){if(!req.body)return null;const reader=req.body.getReader(),dec=new TextDecoder();let size=0,s='';try{while(true){const v=await reader.read();if(v.done)break;size+=v.value.byteLength;if(size>128)return null;s+=dec.decode(v.value,{stream:true});}return JSON.parse(s+dec.decode());}catch{return null;}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}}
/** A dedicated invocation, never an authenticated Owner browser or generic camera cron route.
 * No caller can supply recipients, content, sender, day, timestamp, or plan revision.
 */
export function createDispatchCron(options:Options){return async(req:Request):Promise<Response>=>{
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 if(req.method!=='POST')return reply({ok:false,reason:'method'},405);
 if(options.env('SUPABASE_URL')!==TECH_CHECK||req.headers.has('origin')||req.headers.has('authorization')||new URL(req.url).search)return reply({ok:false,reason:'forbidden'},403);
 if(!await matches(req.headers.get(HEAD)||'',options.env('COS_DISPATCH_CRON_SECRET')||''))return reply({ok:false,reason:'forbidden'},403);
 const b=await body(req);if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==1||b.action!=='tick')return reply({ok:false,reason:'invalid'},400);
 // Server clock only; no spoofed date/time. Loader must re-read exact current approved source/config.
 try{const now=options.now?.()??new Date();const deps=await options.load(now);const result=await runScheduledDispatch({...deps,now});const counts:Record<string,number>={};for(const r of result.results)counts[r.status]=(counts[r.status]||0)+1;return reply({ok:true,status:result.status,...(result.reason?{reason:result.reason}:{}),counts});}catch{return reply({ok:false,reason:'dispatch_unavailable'},503);}
};}
