/// <reference lib="webworker" />
// Existing COS software decoder, pinned. Static assets are bundled locally,
// not a remote decoder service. The original file stays with the caller.
import LibAV from '@voyagerx/libav.js';
import factoryUrl from '../../node_modules/@voyagerx/libav.js/dist/libav-0.21.8.0-vrew.wasm.mjs?url';
import wasmUrl from '../../node_modules/@voyagerx/libav.js/dist/libav-0.21.8.0-vrew.wasm.wasm?url';
import {Muxer,ArrayBufferTarget} from 'mp4-muxer';
import {MAX_PREVIEW_BYTES,MAX_PREVIEW_PIXELS,MAX_PREVIEW_SECONDS,MAX_PREVIEW_FRAMES} from './limits';

const scope=self as unknown as DedicatedWorkerGlobalScope;
const assert=(ok:unknown,reason:string)=>{if(!ok)throw new Error(reason);};

async function transcode(input:ArrayBuffer) {
  assert(input instanceof ArrayBuffer&&input.byteLength>0&&input.byteLength<=MAX_PREVIEW_BYTES,'input size');
  // The application owns the outer worker and terminates it on all outcomes.
  const factory=new URL(factoryUrl,scope.location.href),wasm=new URL(wasmUrl,scope.location.href);
  assert(factory.origin===scope.location.origin&&wasm.origin===scope.location.origin,'decoder must be local');
  // This upstream build includes an FFmpeg jsfetch protocol. Even a malformed
  // file with external data references must not cause a network read. Restrict
  // the worker's fetch capability to its one immutable same-origin WASM asset
  // during initialization, then revoke it before handing it any media bytes.
  const originalFetch=scope.fetch.bind(scope);
  let loading=true;
  scope.fetch=(resource,init)=>{
    const url=new URL(resource instanceof Request?resource.url:String(resource),scope.location.href);
    const method=init?.method||(resource instanceof Request?resource.method:'GET');
    if(!loading||url.href!==wasm.href||method.toUpperCase()!=='GET'||init?.body||resource instanceof Request)
      return Promise.reject(new Error('Media network access is disabled.'));
    return originalFetch(url.href,{method:'GET',credentials:'omit',redirect:'error'});
  };
  const av=await LibAV.LibAV({noworker:true,nothreads:true,toImport:factory.href,wasmurl:wasm.href});
  loading=false;
  let encoder:VideoEncoder|undefined;
  try {
    await av.av_log_set_level(av.AV_LOG_ERROR);
    await av.writeFile('input.mp4',new Uint8Array(input));
    const [fmt,streams]=await av.ff_init_demuxer_file('input.mp4','mov');
    assert(streams.length===1&&streams[0].codec_type===av.AVMEDIA_TYPE_VIDEO,'expected single video');
    const s=streams[0],width=await av.AVCodecParameters_width(s.codecpar),height=await av.AVCodecParameters_height(s.codecpar);
    assert(width>=2&&height>=2&&width%2===0&&height%2===0&&width*height<=MAX_PREVIEW_PIXELS&&s.duration>0&&s.duration<=MAX_PREVIEW_SECONDS,'dimensions or duration');
    const hevc=await av.avcodec_find_decoder_by_name('hevc');
    assert(hevc&&await av.avcodec_find_decoder(s.codec_id)===hevc,'expected HEVC');
    const [_,ctx,pkt,frame]=await av.ff_init_decoder(s.codec_id,{codecpar:s.codecpar,time_base:[s.time_base_num,s.time_base_den]});
    assert(await av.av_opt_set(ctx,'max_pixels',String(MAX_PREVIEW_PIXELS),0)===0&&await av.av_opt_set(ctx,'err_detect','explode',0)===0,'strict decoder unavailable');

    const config:VideoEncoderConfig={codec:'avc1.420028',width,height,bitrate:Math.min(8_000_000,Math.max(600_000,width*height*4)),
      framerate:30,latencyMode:'quality',avc:{format:'avc'},hardwareAcceleration:'no-preference'};
    const support=await VideoEncoder.isConfigSupported(config);
    assert(support.supported,'local AVC encoder unavailable');

    let encoded=0,decoded=0,packetCount=0,outputBytes=0,first:number|undefined,prev=-1,lastDur=0,encError:unknown;
    const pending=new Map<number,number>(),durations=new Map<number,number>();
    const target=new ArrayBufferTarget();
    const mux=new Muxer({target,video:{codec:'avc',width,height},fastStart:'in-memory',firstTimestampBehavior:'strict'});
    encoder=new VideoEncoder({output:(chunk,meta)=>{
      try{
        const duration=pending.get(chunk.timestamp);
        if(duration===undefined)throw new Error('unexpected encoding timestamp');
        pending.delete(chunk.timestamp);
        outputBytes+=chunk.byteLength;
        assert(outputBytes<=MAX_PREVIEW_BYTES,'preview size');
        const bytes=new Uint8Array(chunk.byteLength);chunk.copyTo(bytes);
        mux.addVideoChunkRaw(bytes,chunk.type,chunk.timestamp,duration,meta);
        encoded++;
      }catch(e){encError=e;}
    },error:e=>{encError=e;}});
    encoder.configure(support.config ?? config);
    const enc=encoder;
    const tick=(lo?:number,hi=0)=>lo===undefined?NaN:(hi*4294967296+(lo>>>0))*s.time_base_num*1e6/s.time_base_den;
    const again=(r:number)=>r===-av.EAGAIN||r===-6||r===-11;
    const drain=async()=>{
      for(;;){
        const rc=await av.avcodec_receive_frame(ctx,frame);
        if(again(rc)||rc===av.AVERROR_EOF)return;
        assert(rc>=0,'decode error');
        try{
          assert(((await av.AVFrame_flags(frame))&1)===0,'corrupt frame');
          assert(await av.AVFrame_width(frame)===width&&await av.AVFrame_height(frame)===height,'changed frame size');
          const f=await av.ff_copyout_frame_video(frame);
          // Only validated 8-bit planar 4:2:0; do not guess a pixel layout.
          if(f.format!==av.AV_PIX_FMT_YUV420P||!f.layout||!(f.data instanceof Uint8Array))throw new Error('unsupported pixel format');
          const pts=Math.round(tick(f.pts,f.ptshi)),dur=durations.get(pts);
          if(!Number.isSafeInteger(pts)||dur===undefined||dur<1000||dur>2_000_000||decoded>=MAX_PREVIEW_FRAMES)throw new Error('invalid picture timing');
          durations.delete(pts);
          if(first===undefined)first=pts;
          const ts=pts-first;
          assert(ts>prev&&(prev<0||Math.abs(ts-prev-lastDur)<=2000),'non-contiguous pictures');
          prev=ts;lastDur=dur;
          pending.set(ts,dur);
          const vf=new VideoFrame(f.data,{format:'I420',codedWidth:width,codedHeight:height,layout:f.layout,timestamp:ts,duration:dur});
          try{enc.encode(vf,{keyFrame:decoded===0||decoded%60===0});}finally{vf.close();}
          decoded++;
          // Bound the encoder's frame queue. No full decoded video in JS.
          if(enc.encodeQueueSize>8)await enc.flush();
          if(encError)throw encError;
        }finally{await av.av_frame_unref(frame);}
      }
    };
    let result:number;
    do{
      const [rc,chunks]=await av.ff_read_frame_multi(fmt,pkt,{maxPackets:8,limit:1024*1024});
      result=rc;
      assert(result===av.AVERROR_EOF||again(result),'demux error');
      const a=chunks[s.index]||[];
      assert(a.length||result===av.AVERROR_EOF,'demux stalled');
      for(const p of a){
        assert(++packetCount<=MAX_PREVIEW_FRAMES,'frame limit');
        const pts=Math.round(tick(p.pts,p.ptshi)),dur=Math.round(tick(p.duration,p.durationhi));
        assert(Number.isSafeInteger(pts)&&!durations.has(pts)&&Number.isSafeInteger(dur)&&dur>0,'invalid packet timing');
        durations.set(pts,dur);
        await av.ff_copyin_packet(pkt,p);
        const r=await av.avcodec_send_packet(ctx,pkt);
        await av.av_packet_unref(pkt);
        assert(r>=0,'invalid packet');
        await drain();
      }
    }while(result!==av.AVERROR_EOF);
    const final=await av.avcodec_send_packet(ctx,0);
    assert(final>=0||final===av.AVERROR_EOF,'flush failed');
    await drain();
    await enc.flush();
    if(encError)throw encError;
    const seconds=(prev+lastDur)/1e6;
    // Every timed input sample must produce exactly one decoded and encoded
    // picture, with its presentation timestamp and entire recorded duration.
    assert(decoded>0&&decoded===packetCount&&encoded===decoded&&!pending.size&&!durations.size&&
      Math.abs(seconds-s.duration)<=.05,'incomplete preview');
    mux.finalize();
    assert(target.buffer.byteLength>0&&target.buffer.byteLength<=MAX_PREVIEW_BYTES,'preview size');
    return {buffer:target.buffer,frames:decoded,seconds};
  }finally{
    if(encoder&&encoder.state!=='closed')encoder.close();
    av.terminate();
  }
}

// Deliberately do not forward FFmpeg logs, private input contents or URLs.
scope.onmessage=async ({data})=>{
  try{
    const result=await transcode(data);
    scope.postMessage({ok:true,...result},[result.buffer]);
  }catch{scope.postMessage({ok:false});}
};
