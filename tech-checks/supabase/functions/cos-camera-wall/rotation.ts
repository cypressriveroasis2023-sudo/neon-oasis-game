// The timed routes need the same owner/IT authorization as manual capture.
// Sharing a recent saved picture prevents two open phones from requesting it twice.
export async function cardClaim(db:any,body:Record<string,unknown>) {
  const av=body.action==='avsnap';
  const id=av?body.device:body.camera_id, port=av?body.port:0;
  if(typeof id!=='number'||!Number.isSafeInteger(id)||id<=0 || typeof port!=='number' ||
     !Number.isSafeInteger(port) || (av && port<=0) || typeof body.pid!=='string' || !/^\d{1,16}$/.test(body.pid))
    return {state:'denied'} as const;
  const {data:state,error}=await db.rpc('cos_wall_card_claim_v1',{p_device:id,p_port:port,p_pid:body.pid});
  if(error) return {state:'error'} as const;
  if(state==='capture') return {state} as const;
  if(state==='denied') return {state:'denied'} as const;
  if(state!=='saved') return {state:'skip'} as const;
  if(av){
    const path='avigilon/'+id+'-'+port+'.jpg';
    const {data:info}=await db.storage.from('camera-wall').info(path);
    const at=info?.updated_at??info?.updatedAt;
    if(!at || !Number.isFinite(Date.parse(at))) return {state:'skip'} as const;
    const {data:link}=await db.storage.from('camera-wall').createSignedUrl(path,3600);
    if(!link?.signedUrl) return {state:'skip'} as const;
    return {state:'reuse',result:{ok:true,url:link.signedUrl,at,taken:0}} as const;
  }
  const {data:rows}=await db.rpc('cos_wall_read_v1');
  const at=rows?.find((r:any)=>Number(r.camera_device_id)===id)?.taken_at;
  if(!at || !Number.isFinite(Date.parse(at))) return {state:'skip'} as const;
  const {data:link}=await db.storage.from('camera-wall').createSignedUrl(id+'.mp4',3600);
  if(!link?.signedUrl) return {state:'skip'} as const;
  return {state:'reuse',result:{id,url:link.signedUrl,takenAt:at}} as const;
}

// A short batch gives every worker a bounded CPU cost. Each independent router
// saves its receipt immediately, even if another camera times out.
export async function rotate(db:any,capture:(target:any)=>Promise<Record<string,unknown>>) {
  const started=Date.now();
  const {data:targets,error}=await db.rpc('cos_wall_batch_v1',{p_limit:8});
  if(error || !Array.isArray(targets) || targets.length>8 ||
    new Set(targets.map(t=>t.host)).size!==targets.length) throw Error('Invalid picture batch');
  const outcomes=await Promise.allSettled(targets.map(async t=>{
    const row=await capture(t);
    if(row.camera_device_id!==t.camera_device_id) throw Error('Assignment changed');
    const {data:n,error:write}=await db.rpc('cos_wall_save_v1',{p_rows:[row]});
    if(write || n!==1) throw Error('Missing receipt');
    return row.ok===true;
  }));
  const saved=outcomes.filter(r=>r.status==='fulfilled').length;
  const taken=outcomes.filter(r=>r.status==='fulfilled' && r.value).length;
  return {ok:saved===targets.length,rotation:true,requested:targets.length,taken,failed:saved-taken,unsaved:targets.length-saved,ms:Date.now()-started};
}
