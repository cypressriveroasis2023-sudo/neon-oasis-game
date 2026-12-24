// Full media regression: actual mp4-muxer, generated HEVC pictures in decode
// order, actual ffprobe/FFmpeg verification. No cameras, credentials or
// production services. Compare all decoded frame hashes and timestamps.
import {toMp4} from './clip.ts';

const text = new TextDecoder();
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
async function run(command: 'ffmpeg'|'ffprobe', args: string[]): Promise<string> {
  const out = await new Deno.Command(command,{args,stdout:'piped',stderr:'piped'}).output();
  assert(out.success,command+' failed: '+text.decode(out.stderr));
  return text.decode(out.stdout);
}
function hexDump(value: string): Uint8Array {
  const hex=value.trim().split('\n').map(line=>line.split(': ')[1].split('  ')[0].replaceAll(' ','')).join('');
  assert(hex.length%2===0,'Invalid config dump');
  return Uint8Array.from(hex.match(/../g)!.map(s=>parseInt(s,16)));
}
function getSets(config: Uint8Array): Map<number,Uint8Array> {
  const view=new DataView(config.buffer,config.byteOffset,config.byteLength);
  const sets=new Map<number,Uint8Array>();
  let off=23;
  for(let i=0;i<config[22];i++){
    const type=config[off++]&63,count=view.getUint16(off);off+=2;
    for(let j=0;j<count;j++){const size=view.getUint16(off);off+=2;sets.set(type,config.slice(off,off+size));off+=size;}
  }
  assert(sets.has(32)&&sets.has(33)&&sets.has(34),'Missing HEVC parameter sets');
  return sets;
}
type Packet={pos:string;size:string;pts_time:string;flags:string};
const frames=(path:string)=>run('ffmpeg',['-v','error','-xerror','-i',path,'-f','framemd5','-']);
for(const bframes of [0,3]) Deno.test('native decode all 75 HEVC pictures, exact timing, B-frames='+bframes,async()=>{
  const dir=await Deno.makeTempDir();
  try{
    const original=dir+'/source.mp4', target=dir+'/muxed.mp4';
    await run('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=720x576:rate=15','-t','5','-an',
      '-c:v','libx265','-preset','ultrafast','-x265-params','pools=1:frame-threads=1:keyint=15:min-keyint=15:scenecut=0:bframes='+bframes+':log-level=error',
      '-tag:v','hvc1','-pix_fmt','yuv420p',original]);
    const info=JSON.parse(await run('ffprobe',['-v','error','-show_entries','packet=pos,size,pts_time,flags:stream=extradata','-show_data','-of','json',original]));
    const sets=getSets(hexDump(info.streams[0].extradata)), file=await Deno.readFile(original);
    const dv=new DataView(file.buffer,file.byteOffset,file.byteLength);
    const pictures=(info.packets as Packet[]).map(p=>{
      const nals:Uint8Array[]=[];
      let off=Number(p.pos),end=off+Number(p.size);
      while(off<end){const n=dv.getUint32(off);off+=4;assert(n>0&&off+n<=end,'Malformed synthetic sample');nals.push(file.slice(off,off+n));off+=n;}
      return {ts:Math.round(Number(p.pts_time)*90000),key:p.flags.includes('K'),nals};
    });
    assert(pictures.length===75,'Incorrect source picture count');
    if(bframes)assert(pictures.some((p,i)=>i>0&&p.ts<pictures[i-1].ts),'Fixture must use reordered PTS');
    const expected=await frames(original);
    for(const withMetadata of [false,true]){
      const input=pictures.flatMap(a=>withMetadata&&a.ts>0&&a.ts%90000===0?
        [{ts:a.ts-1,nals:[new Uint8Array([0x4e,1,5,16,...Array(16).fill(1),0x80])],key:false},structuredClone(a)]:[structuredClone(a)]);
      const mp4=toMp4(input,sets.get(33)!,sets.get(34)!,720,576,sets.get(32)!);
      assert(input.length===75,'Each timed sample must represent a picture');
      await Deno.writeFile(target,new Uint8Array(await mp4.arrayBuffer()));
      const probe=JSON.parse(await run('ffprobe',['-v','error','-show_entries','stream=duration,nb_frames,codec_name','-of','json',target])).streams[0];
      assert(probe.codec_name==='hevc' && Number(probe.nb_frames)===75 && Math.abs(Number(probe.duration)-5)<0.001,'Wrong picture count or duration');
      assert(await frames(target)===expected,'Decoded picture content or presentation timestamps differ');
    }
  }finally{await Deno.remove(dir,{recursive:true});}
});
