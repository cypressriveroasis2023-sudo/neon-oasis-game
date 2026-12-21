// Decode a short, complete recorded sample. Do not save or return video or frames.
import LibAV from 'npm:@voyagerx/libav.js@0.0.21';
import { avcSize, hevcSize } from '../cos-camera-desk/sps.ts';
import { omitAvcReplayMetadata } from '../cos-camera-desk/replayAccessUnits.ts';
import type { pullClip } from './replay.ts';
type Replay = Awaited<ReturnType<typeof pullClip>>;
export function span(ticks: number[]) {
  if (ticks.length<6) return 0;
  const sorted=[...ticks].sort((a,b)=>a-b);
  const gaps=sorted.slice(1).map((n,i)=>n-sorted[i]);
  if (gaps.some(g=>g<=0 || g>45000)) return 0;
  return (sorted.at(-1)!-sorted[0])/90000;
}
function annexB(nals: Uint8Array[]) {
  const bytes=new Uint8Array(nals.reduce((s,n)=>s+4+n.length,0));
  let o=0;
  for(const n of nals){bytes[o+3]=1;bytes.set(n,o+4);o+=4+n.length;}
  return bytes;
}
export async function decodePackets(packets: Uint8Array[], hevc: boolean, width: number, height: number) {
  const av=await LibAV.LibAV({noworker:true,nothreads:true});
  await av.av_log_set_level(av.AV_LOG_QUIET);
  const [,ctx,pkt,frame]=await av.ff_init_decoder(hevc?'hevc':'h264',{});
  let decoded=0, strict=false;
  const check=(frames: any[])=>{
    for(const f of frames){
      if(f.width!==width || f.height!==height || !(f.data instanceof Uint8Array) || !f.data.length) throw new Error('invalid_decoded_frame');
      decoded++;
    }
  };
  try {
    // Request strict decoding where exposed; record whether the packaged decoder supports it.
    // A default decoder returning every frame establishes sampled decode, not absence of corruption.
    if(typeof (av as any).AVCodecContext_err_recognition_s==='function'){await (av as any).AVCodecContext_err_recognition_s(ctx,8);strict=true;}
    else if(typeof (av as any).av_opt_set==='function'){strict=(await (av as any).av_opt_set(ctx,'err_detect','explode',0))===0;}
    for (let i=0;i<packets.length;i++){
      check(await av.ff_decode_multi(ctx,pkt,frame,[{data:packets[i],flags:i===0?1:0,pts:i,dts:i}],false));
      packets[i]=new Uint8Array(0);
    }
    check(await av.ff_decode_multi(ctx,pkt,frame,[],true));
    return {decoded,strict};
  } finally {await av.ff_free_decoder(ctx,pkt,frame);}
}
export async function verifyReplay(r:Replay) {
  const base={codec:r.hevc?'H.265':'H.264',bytes:r.bytes,transfer_ms:r.wallMs};
  if(r.lost || !['duration reached','window ended'].includes(r.stopReason)) return {...base,state:'unverified',reason:r.lost?'rtp_sequence_discontinuity':r.stopReason==='byte budget'?'byte_limit': 'incomplete_transfer'};
  if(r.parameterChange)return {...base,state:'unverified',reason:'codec_headers_changed'};
  if(!r.sps||!r.pps||(r.hevc&&!r.vps)) return {...base,state:'unverified',reason:'missing_codec_headers'};
  const size=r.hevc?hevcSize(r.sps):avcSize(r.sps);
  if(!size||size[0]*size[1]>4096*2160) return {...base,state:'unverified',reason:'unsupported_dimensions'};
  if(!r.hevc) omitAvcReplayMetadata(r.aus,r.sps,r.avcExtensions);
  const picture=(n:Uint8Array)=>r.hevc?((n[0]>>1)&63)<32:(n[0]&31)>=1&&(n[0]&31)<=5;
  const aus=r.aus.filter(a=>a.nals.some(picture));
  const ticks=aus.map(a=>a.ts).sort((a,b)=>a-b);
  const ds=ticks.slice(1).map((n,i)=>n-ticks[i]);
  const clock={range_s:ticks.length>1?Math.round((ticks.at(-1)!-ticks[0])/90)/1000:0,duplicates:ds.filter(n=>n===0).length,jumps:ds.filter(n=>n>45000).length};
  const duration=span(ticks);
  const meta={...base,width:size[0],height:size[1],seconds:Math.round(duration*1000)/1000,frames:aus.length,clock};
  if(!aus[0]?.key||duration<4.5||duration>5.75) return {...meta,state:'unverified',reason:'incomplete_or_discontinuous_clip'};
  const packets=aus.map((a,i)=>annexB(i===0?[...(r.hevc?[r.vps!]:[]),r.sps!,r.pps!,...a.nals]:a.nals));
  let decoded=0,strict=false;
  try {({decoded,strict}=await decodePackets(packets,r.hevc,size[0],size[1]));} catch(e) {return {...meta,state:'unverified',reason:(e as Error).message==='invalid_decoded_frame'?'decoded_frame_shape_mismatch':'decoder_failed'};}
  return {...meta,decoded,strict,state:decoded===aus.length&&strict?'verified':'unverified',reason:!strict?'strict_decoder_unavailable':decoded===aus.length?'all_sample_frames_decoded':'incomplete_decode'};
}
