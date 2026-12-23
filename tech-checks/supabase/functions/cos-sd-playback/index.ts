// Pilot: private cron-authenticated, read-only at explicitly identified field cameras.
// The DB claim enforces one pilot replay in flight, closed day, and matching saved audit.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { get, guarded, login, INFO, REC_CHANNELS, recSearch, SEARCH } from '../cos-sd-check/camera.ts';
import { assertIdentity, channels, recordPage } from '../cos-sd-check/evidence.ts';
import { centralDay, dayWindow } from '../cos-sd-check/rules.ts';
import { pullClip } from './replay.ts';
import { verifyReplay, decodePackets } from './verify.ts';
import {packFrames, type DecodeGroup} from './decode-wire.ts';
import { samples } from './fixtures.ts';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
function allowed(t:any) {
  if(t.placement!=='FIELD'||t.hold||!t.serial||!t.product||typeof t.host!=='string'||!/^\d{1,3}(\.\d{1,3}){3}$/.test(t.host))return false;
  const ip=(t.host as string).split('.').map(Number),[a,b]=ip;
  return ip.join('.')===t.host&&ip.every(v=>v<=255)&&a>0&&a<224&&![10,127].includes(a)&&!(a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&[0,168].includes(b)||a===100&&b>=64&&b<=127||a===198&&[18,19].includes(b))&&(t.kind==='recorder'?t.port===81:[80,1400,1500,1600,1700].includes(t.port));
}
async function probe(db:any,t:any,day:string,channel:number,attempt:number,claim:number,decode:DecodeGroup) {
  if(!allowed(t)) return {state:'unverified',reason:'identity_or_endpoint_hold'};
  const {data:hint,error:hintError}=await db.from('camera_login_hints').select('password_index').eq('camera_device_id',t.camera_device_id).maybeSingle();
  const {data:secrets,error}=await db.rpc('get_camera_playback_secrets');
  const acc=Array.isArray(secrets)?secrets[0]:secrets;
  const user=acc?.username,pwd=[acc?.password,...(acc?.alt_passwords??[])][Number(hint?.password_index??0)];
  if(error||hintError||!user||!pwd)return {state:'unverified',reason:'saved_login_unavailable'};
  let s;
  try {s=await login(guarded(t.host),t.host,t.port,user,pwd);assertIdentity(await get(s,INFO),t.serial);}
  catch(e){const m=(e as Error).message;return {state:'unverified',reason:/serial/i.test(m)?'live_identity_unverified':/refused|401|403/i.test(m)?'access_refused':'connection_unverified'};}
  const recorder=t.kind==='recorder';
  if(recorder&&!channels(await get(s,REC_CHANNELS)).includes(channel))return {state:'unverified',reason:'channel_assignment_unverified'};
  const [b,e]=dayWindow(day);
  // Search short windows and select only a seek point inside an actual listed segment.
  let seek:number|undefined;
  for(const offset of attempt===1?[0.5,0.25,0.75]:[0.75,0.25,0.5]){
    const at=Math.floor(b+(e-b)*offset);
    const p=recordPage(await get(s,recorder?recSearch(channel):SEARCH,'Begin='+at+'&End='+(at+600)),at,at+600,recorder);
    if(p.partial) continue;
    const seg=p.segments.find(x=>x.e-x.b>=12);
    if(seg){seek=Math.floor(seg.b+2);break;}
  }
  if(seek===undefined)return {state:'unverified',reason:'no_usable_sample_window'};
  const progress=async(stage:string,evidence:Record<string,unknown>)=>{
    const result=await db.rpc('cos_sd_playback_pilot_progress_v1',{p_claim:claim,p_stage:stage,p_evidence:evidence});
    if(result.error||result.data!==true)throw new Error('progress_save_failed');
  };
  try {
    await progress('transfer',{});
    const r=await pullClip(t.host,t.port<1000?554:t.port+54,recorder?'/c'+channel+'/b'+seek+'/e'+(seek+5)+'/replay/':'/media/record1',seek,5,user,pwd,attempt===1,30000,recorder,7000);
    // No raw RTSP headers or video are returned. Seek offset is approximate to keyframe.
    return {...await verifyReplay(r,meta=>progress('decode',meta),decode),seek_at:new Date(seek*1000).toISOString()};
  } catch(e) {return {state:'unverified',reason:(e as Error).message==='progress_save_failed'?'audit_save_failed':'replay_connection_unverified'};}
}
Deno.serve(async req=>{
  if(req.method!=='POST')return reply({error:'method'},405);
  const secret=req.headers.get('x-camera-cron-secret');
  if(!secret)return reply({error:'forbidden'},403);
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const {data:valid}=await db.rpc('verify_camera_health_cron_secret',{candidate:secret});
  if(valid!==true)return reply({error:'forbidden'},403);
  let b:any;try{b=await req.json();}catch{return reply({error:'body'},400);}
  const decode:DecodeGroup=async(packets,hevc,width,height)=>{
    const res=await fetch(Deno.env.get('SUPABASE_URL')!+'/functions/v1/cos-sd-playback-decode',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{'content-type':'application/octet-stream','x-camera-cron-secret':secret,'x-sample-codec':hevc?'hevc':'h264','x-sample-width':String(width),'x-sample-height':String(height),'x-region':'us-east-1'},
      body:packFrames(packets)
    }).catch(()=>{throw new Error('decode_worker_unavailable');});
    if(res.status===546||res.status===504)throw new Error('decode_resource_budget');
    const result=await res.json().catch(()=>null);
    if(!result||!Number.isSafeInteger(result.decoded)||result.decoded<0||result.decoded>packets.length)throw new Error('decode_worker_unavailable');
    if(!res.ok)throw Object.assign(new Error(['decode_resource_budget','native_decode_api_unavailable','decode_frame_failed','invalid_decoded_frame','decode_packet_failed','decode_flush_failed'].includes(result.error)?result.error:'decode_worker_unavailable'),{decoded:result.decoded});
    if(typeof result.strict!=='boolean')throw new Error('decode_worker_unavailable');
    return {decoded:result.decoded,strict:result.strict};
  };
  if(b.action==='decoder_test'||b.action==='isolated_decoder_test'){
    try{
      const decoded=[];for(const [i,v] of samples.entries())decoded.push(await (b.action==='isolated_decoder_test'?decode:decodePackets)(v.map(x=>Uint8Array.from(atob(x),c=>c.charCodeAt(0))),i===1,64,64));
      return reply({ok:decoded.every(n=>n.decoded===50&&n.strict),decoded});
    }catch(e){const m=(e as Error).message;return reply({ok:false,error:['native_decode_api_unavailable','decode_frame_failed','invalid_decoded_frame','decode_packet_failed','decode_flush_failed'].includes(m)?m:'decoder_self_test_failed'},500);}
  }
  const day=centralDay(Date.now(),-1);
  if(b.action!=='probe'||b.day!==day||!Number.isSafeInteger(b.id)||!Number.isInteger(b.channel)||b.channel<0||b.channel>32)return reply({error:'invalid_pilot_request'},400);
  const {data:c,error}=await db.rpc('cos_sd_playback_pilot_claim_v1',{p_day:day,p_id:b.id,p_channel:b.channel});
  if(error||!c)return reply({error:'claim_failed'},409);
  if(c.state!=='claimed')return reply({state:c.state,reason:c.reason});
  let evidence:Record<string,unknown>;
  try{evidence=await probe(db,c.target,day,b.channel,Number(c.attempt??1),c.claim,decode);}catch{evidence={state:'unverified',reason:'read_unverified'};}
  const {data:saved,error:saveError}=await db.rpc('cos_sd_playback_pilot_finish_v1',{p_claim:c.claim,p_evidence:evidence});
  return reply(saveError?{state:'unverified',reason:'audit_save_failed'}:{state:saved,evidence},saveError?503:200);
});
