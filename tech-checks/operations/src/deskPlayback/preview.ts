import {MAX_PREVIEW_BYTES,MAX_PREVIEW_SECONDS,MAX_PREVIEW_FRAMES,PREVIEW_TIMEOUT_MS} from './limits';

export type PreviewResult = {file:Blob;frames:number;seconds:number};
type Request = {promise:Promise<PreviewResult>;cancel:()=>void};
let active:Request|undefined;

// The worker downloads only same-origin static code on demand. The media is
// transferred by structured clone from the already retrieved local File, never
// uploaded/fetched. Permit one conversion per device session and hard-stop it
// when cancelled, closed, or timed out even if the decoder is stalled.
export function makeCompatiblePreview(file:File):Request {
  if(active)throw new Error('Another compatible preview is being prepared.');
  if(!file.size||file.size>MAX_PREVIEW_BYTES)throw new Error('This file exceeds the local preview size limit.');
  if(typeof Worker!=='function'||typeof VideoEncoder!=='function')throw new Error('This device has no compatible local video encoder.');
  const worker=new Worker(new URL('./preview.worker.ts',import.meta.url),{type:'module'});
  let cancel=()=>{};
  const request:Request={promise:new Promise((resolve,reject)=>{
    let settled=false;
    const finish=(error?:Error,result?:PreviewResult)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      worker.terminate();
      if(active===request)active=undefined;
      if(result)resolve(result);else reject(error||new Error('Compatible preview unavailable.'));
    };
    const timer=setTimeout(()=>finish(new Error('The local preview exceeded its time limit.')),PREVIEW_TIMEOUT_MS);
    cancel=()=>finish(new Error('Compatible preview cancelled.'));
    worker.onerror=()=>finish(new Error('The local decoder could not start.'));
    worker.onmessageerror=()=>finish(new Error('The local decoder returned an unreadable result.'));
    worker.onmessage=({data})=>{
      if(data?.ok!==true||!(data.buffer instanceof ArrayBuffer)||!data.buffer.byteLength||data.buffer.byteLength>MAX_PREVIEW_BYTES||
         !Number.isSafeInteger(data.frames)||data.frames<=0||data.frames>MAX_PREVIEW_FRAMES||
         !Number.isFinite(data.seconds)||data.seconds<=0||data.seconds>MAX_PREVIEW_SECONDS){
        finish(new Error('Could not verify a complete compatible preview of this recording.'));return;
      }
      finish(undefined,{file:new Blob([data.buffer],{type:'video/mp4'}),frames:data.frames,seconds:data.seconds});
    };
    // Blob is immutable; no original bytes or receipt are modified.
    void file.arrayBuffer().then(bytes=>{if(!settled)worker.postMessage(bytes,[bytes]);}).catch(()=>finish(new Error('Could not read the local video.')));
  }),cancel:()=>cancel()};
  active=request;
  return request;
}
