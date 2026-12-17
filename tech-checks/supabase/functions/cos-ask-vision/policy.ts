export type Actor = {id:string; name:string; role:'owner'|'it'};
export function actorFor(user:any, profile:any, boundOwner:string|null):Actor|null {
  if (!user?.id || !user.email_confirmed_at || profile?.user_id!==user.id || profile.active!==true || profile.archived_at || profile.must_change_password) return null;
  if (profile.role!=='it' && !(profile.role==='owner' && user.id===boundOwner)) return null;
  return {id:user.id,name:String(profile.full_name || profile.username || 'COS user'),role:profile.role};
}
export const uuid=(v:unknown):v is string=>typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
export function mayView(actor:Actor,row:{actor_id:string}):boolean {return actor.role==='owner'||row.actor_id===actor.id;}
export function inputValid(v:any):boolean {
  return !!v && uuid(v.requestId) && uuid(v.threadId) && typeof v.prompt==='string' && v.prompt.trim().length>0 && v.prompt.length<=12000 && !v.prompt.includes('\0') &&
    (v.image==null || (typeof v.image==='string' && v.image.length<=2800000 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v.image)));
}
export function displayText(v:unknown) {
  return String(v??'').replace(/\b(?:I am|I’m|I'm) (?:ChatGPT|GPT-[\w.-]+)/gi,'I’m Vision').replace(/\b(?:Watchful|Becklar|Eyeforce)\b/gi,'Central Station');
}
export const COMPANY_RULES = `Cameras Onsite (COS). James is Owner. IT works within verified IT permissions. mHelp is authority for inventory and Field/Shop placement; exact Product ID (A#) required for identity binding, conflicts stay unverified. Field IP verification uses VCC/InHand evidence, not mHelp IP or tracker assumptions. Online requires valid fresh response; Offline requires valid confirmed no response; Unknown/Unverified is not Offline. Shop and support equipment excluded from Field counts. COS checks every ten minutes; show source times. All field camera operations use cellular bandwidth; keep retrieval requests small, one firmware update at a time. Never change live schedules or send customer emails automatically. For matching Central Station schedules, supported light and sound follow regular armed hours. Preserve original settings, verify readback, and restore after temporary changes. If a feature is unsupported, don't mark it a mismatch. Never invent event times, footage evidence, source results, or completion. Use Cameras Onsite branding, Vision name, and Central Station terminology. Distinguish verified source evidence, company rule, general technical guidance, inference and missing information. Ask for missing information only after checking permitted sources. Do not provide passwords, tokens, private owner communications, or employee-sensitive information. Never identify a person from images. You can propose authorized actions but cannot execute or approve changes in this release.`;
