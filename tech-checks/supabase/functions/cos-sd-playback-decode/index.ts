// Internal CPU isolation for the six-unit COS pilot. No camera connections,
// no storage, no video output. Authenticated before reading any media.
import {createClient} from 'npm:@supabase/supabase-js@2';
import {decodePackets} from '../cos-sd-playback/decoder.ts';
import {unpackFrames,MAX_WIRE} from '../cos-sd-playback/decode-wire.ts';
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
Deno.serve(async req=>{
  if(req.method!=='POST')return reply({error:'method'},405);
  const secret=req.headers.get('x-camera-cron-secret');
  if(!secret)return reply({error:'forbidden'},403);
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
  const {data:valid}=await db.rpc('verify_camera_health_cron_secret',{candidate:secret});
  if(valid!==true)return reply({error:'forbidden'},403);
  const codec=req.headers.get('x-sample-codec');
  const width=Number(req.headers.get('x-sample-width')),height=Number(req.headers.get('x-sample-height'));
  if(!['h264','hevc'].includes(codec??'')||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>4096*2160||width>4096||height>4096||req.headers.get('content-type')!=='application/octet-stream'||Number(req.headers.get('content-length'))>MAX_WIRE||!req.body)return reply({error:'invalid_sample'},400);
  try {
    // Bound the actual streamed body; never trust its declared Content-Length.
    const body=new Uint8Array(MAX_WIRE);let off=0;
    const reader=req.body.getReader();
    try {while(true){const {done,value}=await reader.read();if(done)break;if(off+value.length>MAX_WIRE){await reader.cancel();return reply({error:'invalid_sample'},400);}body.set(value,off);off+=value.length;}}
    finally{reader.releaseLock();}
    const packets=unpackFrames(body.subarray(0,off));
    if(width*height*packets.length>400_000_000)return reply({error:'decode_resource_budget',decoded:0},422);
    // Full native decode, in a fresh request CPU budget independent of the
    // replay transfer. No pixels copied or held outside WASM.
    return reply(await decodePackets(packets,codec==='hevc',width,height,1500));
  }catch(e){
    const p=e as Error & {decoded?:number};
    const reason=['invalid_sample','native_decode_api_unavailable','decode_frame_failed','invalid_decoded_frame','decode_packet_failed','decode_flush_failed','decode_resource_budget'].includes(p.message)?p.message:'decoder_failed';
    return reply({error:reason,decoded:p.decoded??0},422);
  }
});
