// Only called after the existing Dialpad signature and office-line checks.
// No job, PO, holiday, monitoring or external actions are performed from reply content.
export const replyCode=(request:string)=>request.replaceAll('-','').slice(0,12).toUpperCase();
export const replyPrefix=(request:string)=>'COS-R-'+replyCode(request);
export function readReplyRefs(text:string|null):string[]{
 if(text===null)return [];
 return [...new Set([...text.matchAll(/\bCOS-R-([A-F0-9]{12})(?![A-Za-z0-9_-])/gi)].map(m=>m[1].toUpperCase()))].slice(0,20);
}
export const stopRequested=(text:string|null)=>!!text&&/^(?:STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT|REMOVE ME)(?:[.! ]*)$/i.test(text.trim())||!!text&&/\b(?:stop texting|do not text|dont text|take me off)\b/i.test(text);
export type StaffEvent={id:string;direction:string;from:string|null;lines:string[];text:string|null};
export async function routeStaffReply(event:StaffEvent,office:string,enabled:boolean,hash:(p:string)=>Promise<string>,claim:(args:Record<string,unknown>)=>Promise<unknown>):Promise<'customer'|'staff'|'unavailable'>{
 if(!enabled||event.direction!=='inbound'||!event.from||!event.lines.includes(office))return 'customer';
 if(event.lines.length!==1||!/^[A-Za-z0-9_-]{1,40}$/.test(event.id))return 'unavailable';
 try{
  const state=await claim({p_event:event.id,p_phone:event.from,p_hash:await hash(event.from),p_body:event.text,p_refs:readReplyRefs(event.text),p_stop:stopRequested(event.text)});
  if(state==='not_staff')return 'customer';
  if(['threaded','unthreaded','ambiguous','wordless','stop_requested','duplicate','cap','new_request','dual_role'].includes(String(state)))return 'staff';
  return 'unavailable';
 }catch{return 'unavailable';}
}
