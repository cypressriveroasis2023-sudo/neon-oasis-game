// REVIEW CANDIDATE: disabled unless a separately approved pilot enables it.
import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {createServiceRequestHandler, WAKE_SUBJECT} from './request-handler.mjs';
import {gmailSender} from '../cos-down-unit-email/index.ts';
const url=Deno.env.get('SUPABASE_URL')!;
const config={auth:{persistSession:false,autoRefreshToken:false}};
const admin=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,config);
const userClient=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,config);
const rpc=async(name:string,args:Record<string,unknown>)=>{
 const {data,error}=await admin.rpc(name,args);if(error)throw Error('request_unavailable');return data;
};
const authenticate=async(token:string)=>{
 const {data,error}=await userClient.auth.getUser(token);
 if(error||!data?.user?.id)return null;
 const actor=await rpc('cos_vendor_actor_v1',{p_user:data.user.id});
 return {id:data.user.id,owner:actor?.owner===true};
};
const sendWake=async(id:string)=>{
 try{
  const send=gmailSender(n=>Deno.env.get(n));
  const reference=await send({to:['jmartin@camerasonsite.com'],cc:[],bcc:[],subject:WAKE_SUBJECT+' '+id,
   body:'A Cameras Onsite owner requested a service call. This is a wake-up notice only. Verify the private COS request before acting.'},'cos-service-'+id);
  return{state:'sent',reference};
 }catch{return{state:'review'};} // a network loss may follow a successful send: do not replay.
};
Deno.serve(createServiceRequestHandler({authenticate,rpc,sendWake,enabled:Deno.env.get('COS_SERVICE_REQUEST_ENABLED')==='true'}));
