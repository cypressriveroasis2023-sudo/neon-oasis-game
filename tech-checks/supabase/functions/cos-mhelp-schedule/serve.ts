// Entry. The token store and request allowance are the shared reviewed sources.
import {nativeMhelpTokens} from '../cos-operations-pages/mhelpTokenRuntime.ts';
import {MhelpReconnectRequiredError} from '../cos-operations-pages/mhelpTokenSession.ts';
import {createSchedule} from './index.ts';
const NATIVE='https://tughscoxralhofrckvxy.supabase.co';
const env=(name:string)=>Deno.env.get(name);
const tokens=nativeMhelpTokens(env);
const rpc=async(name:string,body:Record<string,unknown>)=>{
 const service=env('SUPABASE_SERVICE_ROLE_KEY');if(env('SUPABASE_URL')!==NATIVE||!service)throw Error('Store unavailable');
 const response=await fetch(NATIVE+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('Store unavailable');}
 return response.json();
};
Deno.serve(createSchedule({env,fetch,mhelpFetch:tokens.fetch,config:()=>tokens.getPartnerConfig(),reconnectRequired:cause=>cause instanceof MhelpReconnectRequiredError,rpc}));
