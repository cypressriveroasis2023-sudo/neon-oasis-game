// Native strict software decode. No images or media are returned or saved.
import LibAV from 'npm:@voyagerx/libav.js@0.0.21';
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
