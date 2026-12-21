// Bounded, private in-memory transfer to the isolated decoder. No camera data
// other than the compressed pictures is sent, and no media is stored.
export type DecodeGroup=(packets:Uint8Array[],hevc:boolean,width:number,height:number)=>Promise<{decoded:number,strict:boolean}>;
export const MAX_WIRE=6*1024*1024+4096;
export const MAX_FRAMES=500;
type AU={nals:Uint8Array[],ts:number,key:boolean};
export function independentGroups<T extends AU>(aus:T[],hevc:boolean,pixelsPerFrame=1):T[][] {
  const groups:T[][]=[];
  for(const a of aus){
    // Only IDR pictures are allowed to start a new decoder. HEVC CRA/RASL
    // and ordinary I pictures may still reference earlier pictures.
    const idr=a.nals.some(n=>hevc?[19,20].includes((n[0]>>1)&63):(n[0]&31)===5);
    if(!groups.length||(idr&&groups.at(-1)!.length*pixelsPerFrame>=75_000_000))groups.push([]);
    groups.at(-1)!.push(a);
  }
  return groups;
}
export function packFrames(packets:Uint8Array[]):Uint8Array<ArrayBuffer> {
  if(!packets.length||packets.length>MAX_FRAMES||packets.some(p=>!p.length))throw new Error('invalid_sample');
  const bytes=4+packets.reduce((n,p)=>n+4+p.length,0);
  if(bytes>MAX_WIRE)throw new Error('invalid_sample');
  const out=new Uint8Array(bytes),view=new DataView(out.buffer);
  view.setUint32(0,packets.length);
  let off=4;
  for(const p of packets){view.setUint32(off,p.length);off+=4;out.set(p,off);off+=p.length;}
  return out;
}
export function unpackFrames(data:Uint8Array):Uint8Array[] {
  if(data.length<8||data.length>MAX_WIRE)throw new Error('invalid_sample');
  const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const count=view.getUint32(0);
  if(count<1||count>MAX_FRAMES)throw new Error('invalid_sample');
  const out:Uint8Array[]=[];let off=4;
  for(let n=0;n<count;n++){
    if(off+4>data.length)throw new Error('invalid_sample');
    const size=view.getUint32(off);off+=4;
    if(!size||off+size>data.length)throw new Error('invalid_sample');
    out.push(data.subarray(off,off+size));off+=size;
  }
  if(off!==data.length)throw new Error('invalid_sample');
  return out;
}
