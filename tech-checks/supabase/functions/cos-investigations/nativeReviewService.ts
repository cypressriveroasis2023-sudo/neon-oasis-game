import {reviewNext,type Dependencies} from './nativeReview.ts';
const MODEL='gpt-5.6-terra';
const uuid=(s:unknown)=>typeof s==='string'&&/^[0-9a-f-]{36}$/i.test(s);
const sha=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
function focusOf(f:unknown):'person'|'vehicle'|'equipment'|'power'|'general'{
 const v=String(f??'').toLowerCase();
 return /power|unplug|battery|offline/.test(v)?'power':/forklift|equipment|machine|excavator/.test(v)?'equipment':/truck|vehicle|trailer/.test(v)?'vehicle':/person|people|individual/.test(v)?'person':'general';
}
async function jpegDigest(jpeg:string){
 const bytes=Uint8Array.from(atob(jpeg),c=>c.charCodeAt(0));
 const h=await crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(h),b=>b.toString(16).padStart(2,'0')).join('');
}
// Optional server-only shadow task. Existing collector and Dot report workflows
// continue independently. No model or DB request at all when not explicitly enabled.
export async function nativeShadow(db:any,env:(k:string)=>string|undefined,request:typeof fetch=fetch){
 const key=env('OPENAI_API_KEY');
 if(env('COS_NATIVE_REVIEW_SHADOW')!=='true'||env('COS_ASK_VISION_PAID_ENABLED')!=='true'||!key)return {status:'disabled'};
 const {data:binding,error:be}=await db.from('cos_investigator_owner').select('user_id').eq('singleton',true).maybeSingle();
 if(be||!binding?.user_id)return {status:'held'};
 const {data:profile,error:pe}=await db.from('profiles').select('role,active,archived_at,must_change_password').eq('user_id',binding.user_id).maybeSingle();
 if(pe||profile?.role!=='owner'||profile.active!==true||profile.archived_at||profile.must_change_password)return {status:'held'};
 const {data:rows,error}=await db.from('cos_investigations').select('id,revision,status,phase,work').eq('owner_id',binding.user_id).eq('status','running').eq('phase','review').is('approved_at',null).order('updated_at',{ascending:true}).limit(8);
 if(error)throw Error('Native review queue unavailable');
 if(!rows?.length)return {status:'idle'};
 const deps:Dependencies={
   enabled:true,
   reserve:async r=>{
     const {data,error}=await db.rpc('cos_native_vision_reserve_v1',{p_case:r.caseId,p_revision:r.revision,p_digest:r.digest,p_model:r.model,p_frames:r.frames});
     if(error||!data||!['reserved','cached','held','budget','stale'].includes(data.state)||data.state==='reserved'&&!uuid(data.id))throw Error('Native review reservation unavailable');
     return data;
   },
   invoke:async body=>{
     const response=await request('https://api.openai.com/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(45000)});
     if(!response.ok)throw Error('Model request failed');
     const d=await response.json();
     if(d.choices?.[0]?.finish_reason!=='stop')throw Error('Incomplete model result');
     return {output:d.choices?.[0]?.message?.content,model:d.model,usage:{input:d.usage?.prompt_tokens,output:d.usage?.completion_tokens}};
   },
   complete:async(id,result,usage,model)=>{
     const {data,error}=await db.rpc('cos_native_vision_finish_v1',{p_attempt:id,p_candidate:result,p_input:usage.input,p_output:usage.output,p_returned_model:model});
     if(error||data?.state!=='completed')throw Error('Candidate not stored for current revision');
   },
   fail:async id=>{
     await db.rpc('cos_native_vision_finish_v1',{p_attempt:id,p_candidate:null,p_input:null,p_output:null,p_returned_model:null});
   }
 };
 for(const c of rows){
   const w=c.work;
   if(!uuid(c.id)||!Array.isArray(w?.evidence)||!Array.isArray(w?.cameras))continue;
   const deadline=Date.now()+18000;
   // Pull only already-staged pictures, never a camera, URL, or live source. The
   // original collector hash and exact camera/sample association scope the result.
   // Large pictures are skipped rather than silently downsized or downloaded again.
   for(const e of w.evidence.slice(0,120)){
     if(Date.now()>deadline)return {status:'scan_limit'};
     if(!uuid(e.id)||!sha(e.sha256)||!Number.isFinite(e.seconds)||!e.path?.startsWith(c.id+'/')||
       !w.cameras.some((cam:any)=>cam.id===e.cameraId)||!Array.isArray(e.samples))continue;
     const sorted=e.samples.filter((s:any)=>uuid(s.id)&&s.path?.startsWith(c.id+'/')&&Number.isFinite(s.offset)&&s.offset>=0&&s.offset<=e.seconds).sort((a:any,b:any)=>a.offset-b.offset);
     if(!sorted.length)continue;
     const selected=sorted.length<=3?sorted:[sorted[0],sorted[Math.floor((sorted.length-1)/2)],sorted.at(-1)];
     const {data:samples,error:se}=await db.from('cos_investigation_frames').select('frame_id,jpeg').eq('case_id',c.id).in('frame_id',selected.map((f:any)=>f.id));
     if(se)continue;
     const frames=[];
     for(const f of selected){
       const jpeg=samples?.find((s:any)=>s.frame_id===f.id)?.jpeg;
       if(typeof jpeg!=='string'||jpeg.length>499970||!jpeg.startsWith('/9j/'))continue;
       try{frames.push({sampleId:f.id,sha256:await jpegDigest(jpeg),offset:f.offset,jpeg:'data:image/jpeg;base64,'+jpeg});}catch{/* invalid source */}
     }
     if(!frames.length)continue;
     const result=await reviewNext({id:c.id,revision:c.revision,phase:c.phase,status:c.status,focus:focusOf(w.focus),clips:[{entryId:e.id,sourceSha256:e.sha256,verified:true,frames}]},deps);
     if(result.status==='sampled'||result.status==='failed')return result;
     if(result.status==='budget'||result.status==='stale')break;
   }
 }
 return {status:'no_new_evidence'};
}
