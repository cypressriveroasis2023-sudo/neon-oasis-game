// HEVC RTP timestamps are presentation timestamps, not decode timestamps.
// Only picture access units are timed samples. Prefix/suffix NALs remain in
// their original sequence; an isolated non-picture packet must not become a
// phantom frame or extend the recording's clock.
type Picture = {ts: number; nals: Uint8Array[]; key: boolean};
const type = (n: Uint8Array) => (n[0] >> 1) & 63;

export function joinHevcMetadata(aus: Picture[]): void {
  let keep = 0;
  let pending: Uint8Array[] = [];
  for (const a of aus) {
    if (a.nals.some(n => n.length >= 2 && type(n) < 32)) {
      if (pending.length) {
        a.nals = [...pending, ...a.nals];
        pending = [];
      }
      aus[keep++] = a;
    } else if (a.nals.length) {
      // Suffix SEI/filler/end markers belong to the preceding picture, whereas
      // prefix SEI belongs to the next picture. Once a prefix is pending keep
      // subsequent non-picture data in order until that picture is available.
      if (keep && !pending.length && a.nals.every(n => n.length >= 2 && [36, 37, 38, 40].includes(type(n)))) {
        aus[keep - 1].nals.push(...a.nals);
      } else pending.push(...a.nals);
    }
  }
  // A prefix for a picture outside the retrieved window is not a picture.
  // Do not invent a sample. Keep its bytes with the last captured sample.
  if (keep && pending.length) aus[keep - 1].nals.push(...pending);
  aus.length = keep;
}

// Only apply composition timing when the evidence is a bounded reordering of
// a single continuous picture clock. Recorder jumps still use the existing
// gap repair. The input stays in bitstream/decode order.
export function hevcReorderedTiming(aus: Picture[]): {pts:number[];dts:number[];duration:number[]} | null {
  if (aus.length < 3 || !aus.some((a,i) => i > 0 && a.ts < aus[i-1].ts)) return null;
  const sorted = aus.map((a,i) => ({ts:a.ts,i})).sort((a,b) => a.ts-b.ts);
  const gaps = sorted.slice(1).map((a,i) => a.ts-sorted[i].ts);
  const ordered = [...gaps].sort((a,b) => a-b);
  const median = ordered[ordered.length >> 1];
  if (!Number.isFinite(median) || median <= 0 || median > 180000 ||
    gaps.some(g=>g<=0 || g>Math.min(180000,median*4)) ||
    sorted.some((a,i)=>Math.abs(a.i-i)>16)) return null;
  const start = sorted[0].ts;
  const dts = sorted.map(a=>a.ts-start);
  return {
    pts:aus.map(a=>a.ts-start),
    dts,
    duration:[...gaps,median],
  };
}

// mp4-muxer 5 emits ctts version 0 (unsigned) even for negative composition
// offsets. The encoded 32-bit values are already correct two's complement;
// mark the strictly parsed composition table as version 1 (signed). Walk only
// container headers, never inspect or rewrite media payload bytes.
export function markSignedCtts(pieces:{pos:number;data:Uint8Array}[], size:number): void {
  const read = (pos:number): number => {
    let lo=0,hi=pieces.length-1;
    while(lo<=hi){
      const m=(lo+hi)>>1,p=pieces[m];
      if(pos<p.pos)hi=m-1;
      else if(pos>=p.pos+p.data.length)lo=m+1;
      else return p.data[pos-p.pos];
    }
    throw new Error('Missing MP4 composition table bytes.');
  };
  const uint=(pos:number,len:number)=>{let v=0;for(let i=0;i<len;i++)v=v*256+read(pos+i);return v;};
  const boxes=(start:number,end:number):number[]=>{
    const found:number[]=[];
    for(let off=start;off<end;){
      if(end-off<8)throw new Error('Invalid MP4 box.');
      let len=uint(off,4),header=8;
      const name=String.fromCharCode(...[4,5,6,7].map(i=>read(off+i)));
      if(len===1){if(end-off<16)throw new Error('Invalid MP4 extended box.');len=uint(off+8,8);header=16;}
      if(len===0)len=end-off;
      if(!Number.isSafeInteger(len)||len<header||off+len>end)throw new Error('Invalid MP4 box size.');
      const body=off+header;
      if(['moov','trak','mdia','minf','stbl'].includes(name))found.push(...boxes(body,off+len));
      if(name==='ctts'){
        if(len<header+8 || read(body)!==0 || uint(body+4,4)*8!==len-header-8)throw new Error('Invalid MP4 composition table.');
        found.push(body);
      }
      off+=len;
    }
    return found;
  };
  const positions=boxes(0,size);
  if(positions.length!==1)throw new Error('Missing or ambiguous MP4 composition table.');
  const pos=positions[0],p=pieces.find(p=>pos>=p.pos&&pos<p.pos+p.data.length);
  if(!p)throw new Error('Missing MP4 composition table.');
  p.data[pos-p.pos]=1;
}
