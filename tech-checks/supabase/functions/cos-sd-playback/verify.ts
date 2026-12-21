// Decode a short, complete recorded sample. Do not save or return video or frames.
import LibAV from 'npm:@voyagerx/libav.js@0.0.21';
import { avcSize, hevcSize } from '../cos-camera-desk/sps.ts';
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
export async function decodePackets(packets: Uint8Array[], hevc: boolean, width: number, height: number, budgetMs?:number) {
  const deadline=budgetMs===undefined?Infinity:performance.now()+budgetMs;
  const guard=()=>{if(performance.now()>deadline)throw new Error("decode_resource_budget");};
  const av=await LibAV.LibAV({noworker:true,nothreads:true});
  await av.av_log_set_level(av.AV_LOG_QUIET);
  const [,ctx,pkt,frame]=await av.ff_init_decoder(hevc?'hevc':'h264',{});
  let decoded=0, strict=false;
  const api=av as any;
  try {
    guard();
    if(typeof api.AVCodecContext_err_recognition_s==='function'){await api.AVCodecContext_err_recognition_s(ctx,8);strict=true;}
    else if(typeof api.av_opt_set==='function'){strict=(await api.av_opt_set(ctx,'err_detect','explode',0))===0;}
    // Keep decoded frames in native WASM memory and release them immediately.
    // Copying every 4K pixel plane back to JS needlessly consumes Edge CPU/RAM.
    const methods=['ff_copyin_packet','avcodec_send_packet','avcodec_receive_frame','av_packet_unref','av_frame_unref','AVFrame_width','AVFrame_height'];
    if(methods.some(m=>typeof api[m]!=='function'))throw new Error('native_decode_api_unavailable');
    const drain=async()=>{
      while(true){
        guard();
        const err=await api.avcodec_receive_frame(ctx,frame);
        if(err===-11||err===-6||err===-541478725||err===-Number(api.EAGAIN))return;
        if(err<0)throw new Error('decode_frame_failed');
        try {
          if(await api.AVFrame_width(frame)!==width||await api.AVFrame_height(frame)!==height)throw new Error('invalid_decoded_frame');
          if(typeof api.AVFrame_decode_error_flags==='function' && await api.AVFrame_decode_error_flags(frame)!==0)throw new Error('decode_frame_failed');
          decoded++;
        } finally {await api.av_frame_unref(frame);}
      }
    };
    for(let i=0;i<packets.length;i++){
      guard();
      await api.ff_copyin_packet(pkt,{data:packets[i],flags:i===0?1:0,pts:i,dts:i});
      const err=await api.avcodec_send_packet(ctx,pkt);
      await api.av_packet_unref(pkt);
      if(err<0)throw new Error('decode_packet_failed');
      await drain();
      packets[i]=new Uint8Array(0);
    }
    const err=await api.avcodec_send_packet(ctx,0);
    if(err<0&&err!==-541478725)throw new Error('decode_flush_failed');
    await drain();
    return {decoded,strict};
  } catch(e) {
    const reason=(e as Error).message;
    const safe=['native_decode_api_unavailable','decode_frame_failed','invalid_decoded_frame','decode_packet_failed','decode_flush_failed','decode_resource_budget'].includes(reason)?reason:'decoder_failed';
    throw Object.assign(new Error(safe),{decoded});
  } finally {await av.ff_free_decoder(ctx,pkt,frame);}
}
export async function verifyReplay(r:Replay, beforeDecode?: (evidence:Record<string,unknown>)=>Promise<void>) {
  const base={codec:r.hevc?'H.265':'H.264',bytes:r.bytes,transfer_ms:r.wallMs};
  if(!['duration reached','window ended'].includes(r.stopReason)) return {...base,state:'unverified',reason:r.stopReason==='byte budget'?'byte_limit':'incomplete_transfer'};
  if(r.parameterChange)return {...base,state:'unverified',reason:'codec_headers_changed'};
  if(!r.sps||!r.pps||(r.hevc&&!r.vps)) return {...base,state:'unverified',reason:'missing_codec_headers'};
  const size=r.hevc?hevcSize(r.sps):avcSize(r.sps);
  if(!size||size[0]*size[1]>4096*2160) return {...base,state:'unverified',reason:'unsupported_dimensions'};
  if(!r.hevc&&r.avcExtensions)return {...base,state:"unverified",reason:"unsupported_avc_extension"};
  const picture=(n:Uint8Array)=>r.hevc?((n[0]>>1)&63)<32:(n[0]&31)>=1&&(n[0]&31)<=5;
  const aus=r.aus.filter(a=>a.nals.some(picture));
  const ticks=aus.map(a=>a.ts).sort((a,b)=>a-b);
  const ds=ticks.slice(1).map((n,i)=>n-ticks[i]);
  const clock={range_s:ticks.length>1?Math.round((ticks.at(-1)!-ticks[0])/90)/1000:0,duplicates:ds.filter(n=>n===0).length,jumps:ds.filter(n=>n>45000).length};
  const duration=span(ticks);
  const meta={...base,width:size[0],height:size[1],seconds:Math.round(duration*1000)/1000,frames:aus.length,clock};
  if(!aus[0]?.key||aus.length<6)return {...meta,state:'unverified',reason:'no_usable_picture_sequence'};
  const issue=r.malformed?'malformed_rtp_video':r.lost?'rtp_sequence_discontinuity':duration<4.5||duration>5.75?'incomplete_or_discontinuous_clip':null;
  // A native WASM decode still spends CPU proportional to picture size. Do not
  // launch a known oversized workload on a 2-second CPU Edge worker.
  // The check remains unverified; index availability is not a playback pass.
  if(beforeDecode)await beforeDecode(meta);
  if(size[0]*size[1]*aus.length>400_000_000)return {...meta,state:'unverified',reason:issue??'decode_resource_budget',decode_reason:'decode_resource_budget',decoded:0};
  const packets=aus.map((a,i)=>annexB(i===0?[...(r.hevc?[r.vps!]:[]),r.sps!,r.pps!,...a.nals.filter(picture)]:a.nals.filter(picture)));
  let decoded=0,strict=false;
  try {({decoded,strict}=await decodePackets(packets,r.hevc,size[0],size[1],1050));} catch(e) {const problem=e as Error & {decoded?:number};const reason=['native_decode_api_unavailable','decode_frame_failed','invalid_decoded_frame','decode_packet_failed','decode_flush_failed','decode_resource_budget'].includes(problem.message)?problem.message:'decoder_failed';return {...meta,state:'unverified',reason:issue??reason,decode_reason:reason,decoded:problem.decoded??0};}
  return {...meta,decoded,strict,state:!issue&&decoded===aus.length&&strict?'verified':'unverified',reason:issue??(!strict?'strict_decoder_unavailable':decoded===aus.length?'all_sample_frames_decoded':'incomplete_decode')};
}
