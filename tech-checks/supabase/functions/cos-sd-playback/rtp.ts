// Strict pilot-only RTP parsing. Do not reinterpret malformed or missing video.
export function videoMedia(sdp:string) {
  const section=sdp.split(/(?=^m=)/m).find(s=>/^m=video\s/m.test(s));
  if(!section)throw new Error('no video track');
  const pts=section.split(/\r?\n/)[0].trim().split(/\s+/).slice(3).map(Number);
  const tracks=[...section.matchAll(/^a=rtpmap:(\d+)\s+(H264|H265)\/90000\s*$/gim)].filter(m=>pts.includes(Number(m[1])));
  if(tracks.length!==1)throw new Error('ambiguous video track');
  const pt=Number(tracks[0][1]);
  const fmtp=[...section.matchAll(/^a=fmtp:(\d+)\s+([^\r\n]+)/gim)].find(m=>Number(m[1])===pt)?.[2]??'';
  // This parser handles non-interleaved H264 and HEVC without decoding-order IDs.
  if(/(?:packetization-mode\s*=\s*2|sprop-max-don-diff\s*=\s*[1-9])/i.test(fmtp))throw new Error('unsupported video packetization');
  return {section,fmtp,pt,hevc:tracks[0][2].toUpperCase()==='H265'};
}
export function parseRtp(pkt:Uint8Array) {
  if(pkt.length<12||pkt[0]>>6!==2)return null;
  const v=new DataView(pkt.buffer,pkt.byteOffset,pkt.byteLength);
  let offset=12+4*(pkt[0]&15), end=pkt.length;
  if(offset>end)return null;
  if(pkt[0]&16){if(offset+4>end)return null;offset+=4+v.getUint16(offset+2)*4;}
  if(pkt[0]&32){const padding=pkt[end-1];if(!padding||padding>end-offset)return null;end-=padding;}
  if(offset>=end)return null;
  return {pt:pkt[1]&127,seq:v.getUint16(2),ts:v.getUint32(4),ssrc:v.getUint32(8),payload:pkt.subarray(offset,end)};
}
export function unwrap90k(prior:number|undefined,tick:number) {
  if(prior===undefined)return tick;
  const delta=(tick-(prior>>>0))|0;
  return prior+delta;
}
export function consecutive(prior:number,next:number){return ((prior+1)&65535)===next;}
export function aggregate(payload:Uint8Array,offset:number,min:number) {
  const result:Uint8Array[]=[];
  while(offset<payload.length){
    if(offset+2>payload.length)return null;
    const n=payload[offset]*256+payload[offset+1];offset+=2;
    if(n<min||offset+n>payload.length)return null;
    result.push(payload.slice(offset,offset+n));offset+=n;
  }
  return result.length?result:null;
}
export function fragment(payload:Uint8Array,hevc:boolean){
  const h=hevc?2:1,offset=h+1;
  if(payload.length<=offset)return null;
  const f=payload[h],start=!!(f&128),end=!!(f&64),type=f&(hevc?63:31);
  if((start&&end)||(!hevc&&((f&32)!==0||type===0||type>=24))||(hevc&&type>=48))return null;
  const header=hevc?new Uint8Array([(payload[0]&129)|(type<<1),payload[1]]):new Uint8Array([(payload[0]&224)|type]);
  return {start,end,header,payload:payload.slice(offset)};
}

// Stop on a complete preceding sample, not merely the next raw timestamp.
// The caller has already verified packet integrity up to this boundary;
// malformed or discontinuous packets remain held by the final gate.
export function completeSample(ticks:number[],next:number,seconds:number){
  if(ticks.length<6||next-ticks[0]<seconds*90000)return false;
  const sorted=[...ticks].sort((a,b)=>a-b);
  if(sorted.some((t,i)=>i>0&&(t-sorted[i-1]<=0||t-sorted[i-1]>45000)))return false;
  const duration=(sorted.at(-1)!-sorted[0])/90000;
  return duration>=seconds-0.25&&duration<=seconds+0.75;
}

// RFC 3550 section 5.1: ignore unrecognized payload types. Do not let
// those packets advance or reset the negotiated video's sequence state.
// Any actual gap or SSRC change in video packets still fails the sample.
export class VideoSequence {
  private prior:{seq:number,ssrc:number}|undefined;
  ignored=0;
  accept(r:{pt:number,seq:number,ssrc:number},videoPt:number) {
    if(r.pt!==videoPt){this.ignored++;return null;}
    const previous=this.prior;
    this.prior={seq:r.seq,ssrc:r.ssrc};
    return {discontinuity:previous!==undefined&&(!consecutive(previous.seq,r.seq)||previous.ssrc!==r.ssrc),ssrcChanged:previous!==undefined&&previous.ssrc!==r.ssrc};
  }
}
