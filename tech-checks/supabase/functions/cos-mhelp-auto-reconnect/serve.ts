// Scheduled entry. The token store, renewal guard and reconnect path are the shared reviewed sources.
// The reauthorize check is cos_mhelp_auto_reconnect_still_current. A false answer throws 403 and saves nothing.
import {nativeMhelpTokens} from '../cos-operations-pages/mhelpTokenRuntime.ts';
import {MhelpReconnectRequiredError} from '../cos-operations-pages/mhelpTokenSession.ts';
import {createAutoReconnect} from './index.ts';
const NATIVE='https://tughscoxralhofrckvxy.supabase.co';
const env=(name:string)=>Deno.env.get(name);
const tokens=nativeMhelpTokens(env);
const post=async(name:string,body:Record<string,unknown>)=>{
 const service=env('SUPABASE_SERVICE_ROLE_KEY');if(env('SUPABASE_URL')!==NATIVE||!service)throw Error('Limiter unavailable');
 const response=await fetch(NATIVE+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Limiter unavailable');
 return await response.json() as unknown;
};
const rpc=async(name:string,body:Record<string,unknown>)=>{
 const value=await post(name,body);
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Limiter unavailable');
 return value as Record<string,unknown>;
};
Deno.serve(createAutoReconnect({
 env,fetch,connected:()=>tokens.getPartnerConfig(),reconnectRequired:cause=>cause instanceof MhelpReconnectRequiredError,
 reconnect:tokens.reconnect,
 stillCurrent:async attempt=>(await post('cos_mhelp_auto_reconnect_still_current',{p_attempt:attempt}))===true,
 gate:revision=>rpc('cos_mhelp_auto_reconnect_gate',{p_revision:revision}),
 record:(attempt,outcome)=>rpc('cos_mhelp_auto_reconnect_result',{p_attempt:attempt,p_outcome:outcome}),
}));
