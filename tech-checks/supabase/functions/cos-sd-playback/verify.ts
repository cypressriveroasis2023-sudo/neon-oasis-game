// Decode a short, complete recorded sample. Do not save or return video or frames.
import {decodePackets} from './decoder.ts';
export {decodePackets} from './decoder.ts';
import {independentGroups, type DecodeGroup} from './decode-wire.ts';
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
export async function verifyReplay(r:Replay, beforeDecode?: (evidence:Record<string,unknown>)=>Promise<void>, remoteDecode?: DecodeGroup) {
  const base={codec:r.hevc?'H.265':'H.264',bytes:r.bytes,transfer_ms:r.wallMs,rtp_errors:r.rtpErrors,ignored_non_video_payloads:r.ignoredPayloads};
  if(!['duration reached','window ended'].includes(r.stopReason)){
    // Only bounded diagnostic categories; no raw URL, server response, IP, or credential.
    const m=r.stopReason;
    const transfer_reason=m==='byte budget'?'byte_limit':m==='time budget'?'time_limit':m==='picture budget'?'picture_limit':m==='unreliable playback clock'?'unreliable_clock':
      /^DESCRIBE ->/.test(m)?'describe_rejected':/^SETUP ->/.test(m)?'setup_rejected':/^PLAY ->/.test(m)?'play_rejected':
      /missing negotiated interleaved/.test(m)?'transport_unverified':/no video track|ambiguous video track|unsupported video packetization/.test(m)?'video_track_unverified':
      /closed the stream|stopped sending/.test(m)?'stream_ended':/auth failed/.test(m)?'replay_auth_failed':'protocol_or_transfer_unverified';
    return {...base,state:'unverified',reason:m==='byte budget'?'byte_limit':'incomplete_transfer',transfer_reason};
  }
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
  // Independent IDR groups use separate authenticated CPU requests, with no
  // additional camera reads. Never split predictive pictures at arbitrary points.
  if(beforeDecode)await beforeDecode(meta);
  const groups=remoteDecode?independentGroups(aus,r.hevc,size[0]*size[1]):[aus];
  if(groups.length>16)return {...meta,state:"unverified",reason:issue??"decode_resource_budget",decode_reason:"decode_resource_budget",decoded:0};
  let decoded=0,strict=true;
  for(const group of groups){
    if(size[0]*size[1]*group.length>400_000_000)return {...meta,state:'unverified',reason:issue??'decode_resource_budget',decode_reason:'decode_resource_budget',decoded,decode_groups:groups.length};
    const packets=group.map((a,i)=>annexB(i===0?[...(r.hevc?[r.vps!]:[]),r.sps!,r.pps!,...a.nals.filter(picture)]:a.nals.filter(picture)));
    try {
      const result=remoteDecode?await remoteDecode(packets,r.hevc,size[0],size[1]):await decodePackets(packets,r.hevc,size[0],size[1],1050);
      decoded+=result.decoded;
      strict=strict&&result.strict;
      if(!result.strict||result.decoded!==group.length)return {...meta,decoded,strict,state:'unverified',reason:issue??(!strict?'strict_decoder_unavailable':'incomplete_decode'),decode_groups:groups.length};
    } catch(e) {
      const problem=e as Error & {decoded?:number};
      const reason=['native_decode_api_unavailable','decode_frame_failed','invalid_decoded_frame','decode_packet_failed','decode_flush_failed','decode_resource_budget','decode_worker_unavailable'].includes(problem.message)?problem.message:'decoder_failed';
      return {...meta,state:'unverified',reason:issue??reason,decode_reason:reason,decoded:decoded+(problem.decoded??0),decode_groups:groups.length};
    }
  }
  return {...meta,decoded,strict,decode_groups:groups.length,state:!issue&&decoded===aus.length&&strict?'verified':'unverified',reason:issue??(!strict?'strict_decoder_unavailable':decoded===aus.length?'all_sample_frames_decoded':'incomplete_decode')};
}
