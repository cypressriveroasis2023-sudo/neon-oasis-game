// Read-only preview. The caller supplies envelopes obtained directly from the
// connected vAlarm Gmail mailbox, never forwarded bodies or user-pasted headers.
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const identity = new RegExp('^'+uuid+'$');
const watchfulLink = 'https://v2\\.watchful\\.co\\.nz/devices/('+uuid+')/(?:edit|camera/('+uuid+'))';
const groupedRow = new RegExp('^.{1,180} '+watchfulLink+'$');
const recoveryHeading = /^Back to healthy \(([1-9]\d{0,2})\)$/;
const recoveryIntro = 'These recovered on their own and need no action — listed so a device that is quietly flapping is still visible.';
const recoveryTransition = 'Every device: Unhealthy → Healthy';
const sectionHeading = /^(?:Back to healthy|NVRs offline|Cameras offline) \([1-9]\d{0,2}\)$/;
const siteHeading = /^.{1,180} \(([1-9]\d{0,2})\)$/;
const maxGroupedRows = 100;
const row = new RegExp('^.{1,180} '+watchfulLink+' (Healthy|Unhealthy|Degraded|Unknown) → (Healthy|Unhealthy|Degraded|Unknown)(?: \\+ [0-9]+ cameras?)?$');
const clock = /^(\d\d):(\d\d):(\d\d) ([+-])(\d\d):(\d\d)$/;
const day = 86_400_000;
const mailbox = 'valarm@camerasonsite.com';
export type MailEnvelope = {mailbox:string;id:string;receivedAt:number;headers:readonly {name:string;value:string}[];text:string};
export type ValarmNotice = {messageId:string;device:string;camera?:string; state:'failing'|'recovered'; occurredAt:number};
export type PreviewBinding = {unitId:string;device:string;camera?:string;channelLabel?:string};
export type CardNotice = Pick<ValarmNotice,'state'|'occurredAt'> & {label:string};
const key = ({device,camera}:{device:string;camera?:string})=>device+'/'+(camera??'recorder');

function eventTime(line:string,received:number) {
  const t=clock.exec(line);
  if(!t) return NaN;
  const [,hh,mm,ss,sign,oh,om]=t;
  if(+hh>23||+mm>59||+ss>59||+oh>14||+om>59||(+oh===14&&+om!==0)) return NaN;
  const offset=(sign==='-'?-1:1)*(+oh*60 + +om)*60_000;
  const base=Math.floor((received+offset)/day)*day-offset+(+hh*3600 + +mm*60 + +ss)*1000;
  const ts=base<=received+60_000?base:base-day;
  // No date is printed in a row. Accept only a plausible issuance window.
  // Delayed/replayed alerts need a dated source and are held.
  return ts<=received+60_000 && received-ts<=6*3_600_000?ts:NaN;
}

// Grouped Watchful digests put the transition once under “Back to healthy”,
// then list counted site groups. Consume the whole section or report nothing:
// a missing timestamp, count mismatch, duplicate ID or unknown layout must not
// quietly transplant a recovery onto an unrelated device.
function groupedRecoveries(lines:readonly string[], start:number, end:number, total:number, sent:number, messageId:string): ValarmNotice[] {
  if(total>maxGroupedRows||lines[start+1]!==recoveryIntro||lines[start+2]!==recoveryTransition) return [];
  const result:ValarmNotice[]=[];
  const seen=new Set<string>();
  let i=start+3;
  while(i<end){
    const site=siteHeading.exec(lines[i++]);
    if(!site||+site[1]>total-result.length) return [];
    for(let j=0;j<+site[1];j++){
      if(i+1>=end) return [];
      const m=groupedRow.exec(lines[i++]);
      const occurredAt=eventTime(lines[i++],sent);
      if(!m||!Number.isFinite(occurredAt)) return [];
      const [,device,camera]=m;
      const id=key({device,camera});
      if(seen.has(id)) return [];
      seen.add(id);
      result.push({messageId,device,camera,state:'recovered',occurredAt});
    }
  }
  return result.length===total?result:[];
}

export function parseValarm(mail:MailEnvelope): ValarmNotice[] {
  const header=(name:string)=>mail.headers.filter(h=>h.name.toLowerCase()===name).map(h=>h.value.trim());
  const from=header('from'), auth=header('authentication-results'), subject=header('subject'), date=header('date');
  const sent=date.length===1?Date.parse(date[0]):NaN;
  if(mail.mailbox!==mailbox||!mail.id||!Number.isFinite(mail.receivedAt)||!Number.isFinite(sent)||Math.abs(sent-mail.receivedAt)>10*60_000||
     from.length!==1||! /^(?:Watchful\s*<noreply@watchful\.cloud>|noreply@watchful\.cloud)$/i.test(from[0])||
     auth.length!==1||!/^mx\.google\.com;/i.test(auth[0])||
     !/\bdkim=pass\b[^;]*\bheader\.i=@watchful\.cloud(?=\s|;|$)/i.test(auth[0])||
     !/\bdmarc=pass\b[^;]*\bheader\.from=watchful\.cloud(?=\s|;|$)/i.test(auth[0])||
     subject.length!==1||!/^Watchful — /.test(subject[0])||
     mail.text.length>200_000) return [];
  const lines=mail.text.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(lines[0]!=='DEVICE HEALTH UPDATE') return [];
  const end=lines.indexOf('Open Watchful portal https://v2.watchful.co.nz');
  if(end<1) return [];
  const notices:ValarmNotice[]=[];
  for(let i=1;i<end;i++){
    const head=recoveryHeading.exec(lines[i]);
    if(head){
      let sectionEnd=i+1;
      while(sectionEnd<end&&!sectionHeading.test(lines[sectionEnd])) sectionEnd++;
      // The digest can instead use explicit transitions on each row. Only a
      // scoped “Every device:” marker invokes the strict grouped grammar.
      if(lines.slice(i+1,sectionEnd).some(line=>line.startsWith('Every device: '))){
        notices.push(...groupedRecoveries(lines,i,sectionEnd,+head[1],sent,mail.id));
        i=sectionEnd-1;
        continue;
      }
    }
    const r=row.exec(lines[i]);
    if(!r||r[3]===r[4]||i+1>=end) continue;
    const state=r[4]==='Unhealthy'?'failing':r[4]==='Healthy'&&(r[3]==='Unhealthy'||r[3]==='Degraded')?'recovered':null;
    const occurredAt=eventTime(lines[i+1],sent);
    if(state&&Number.isFinite(occurredAt)) notices.push({messageId:mail.id,device:r[1],camera:r[2],state,occurredAt});
  }
  return notices;
}

export function previewWatchfulByUnit(events:readonly ValarmNotice[],bindings:readonly PreviewBinding[], now:number):Record<string,CardNotice[]> {
  const byUnit:Record<string,CardNotice[]>=Object.create(null);
  const byKey=new Map<string,PreviewBinding[]>();
  const targetCount=new Map<string,number>();
  const target=(b:PreviewBinding)=>JSON.stringify([b.unitId,b.camera?b.channelLabel:'recorder']);
  for(const b of bindings){
    if(!identity.test(b.unitId)||!identity.test(b.device)||(b.camera?(!identity.test(b.camera)||!b.channelLabel?.trim()||b.channelLabel.length>70):Boolean(b.channelLabel))) continue;
    const k=key(b);byKey.set(k,[...(byKey.get(k)??[]),b]);
    targetCount.set(target(b),(targetCount.get(target(b))??0)+1);
  }
  const latest=new Map<string,{event:ValarmNotice;conflict:boolean}>();
  for(const ev of events){
    if(!Number.isFinite(now)||!Number.isFinite(ev.occurredAt)||ev.occurredAt>now||!['failing','recovered'].includes(ev.state)) continue;
    const k=key(ev), old=latest.get(k);
    if(!old||ev.occurredAt>old.event.occurredAt) latest.set(k,{event:ev,conflict:false});
    else if(ev.occurredAt===old.event.occurredAt&&ev.state!==old.event.state) old.conflict=true;
  }
  for(const [k,{event,conflict}] of latest){
    const candidates=byKey.get(k);
    if(conflict||candidates?.length!==1) continue;
    const [b]=candidates;
    if(targetCount.get(target(b))!==1) continue;
    (byUnit[b.unitId]??=[]).push({label:b.camera?b.channelLabel!:'Recorder',state:event.state,occurredAt:event.occurredAt});
  }
  for(const list of Object.values(byUnit)) list.sort((a,b)=>b.occurredAt-a.occurredAt||a.label.localeCompare(b.label));
  return byUnit;
}

// Bridge the board's exact A# to the preview's stable COS UUID. No unit-name or
// address fallbacks. Ambiguous or non-Field inventory never receives a badge.
export function valarmByProduct(fieldMap:unknown, byUnit:Readonly<Record<string,CardNotice[]>>): ReadonlyMap<string,CardNotice[]> {
  const map=fieldMap as {inventoryItems?:unknown;items?:unknown}|undefined;
  const rows=Array.isArray(map?.inventoryItems)?map.inventoryItems:Array.isArray(map?.items)?map.items:[];
  const out=new Map<string,CardNotice[]>(), seenProduct=new Set<string>(), seenId=new Set<string>();
  const invalidProduct=new Set<string>(), invalidId=new Set<string>();
  for(const r of rows) if(r&&typeof r.id==='string'&&typeof r.productId==='string'){
    if(seenProduct.has(r.productId)) invalidProduct.add(r.productId);
    if(seenId.has(r.id)) invalidId.add(r.id);
    seenProduct.add(r.productId);seenId.add(r.id);
  }
  for(const r of rows){
    if(!r||typeof r.id!=='string'||typeof r.productId!=='string'||!identity.test(r.id)||!/^\d+$/.test(r.productId)||
      invalidProduct.has(r.productId)||invalidId.has(r.id)||String(r.placement??r.currentLocationType).toLowerCase()!=='field'||
      (r.placement&&r.currentLocationType&&String(r.placement).toLowerCase()!==String(r.currentLocationType).toLowerCase())||
      r.retired||r.active===false||r.support) continue;
    const list=byUnit[r.id];
    if(list?.length) out.set(r.productId,list);
  }
  return out;
}

export function summarizeValarm(notices:readonly CardNotice[]) {
  const failing=notices.filter(n=>n.state==='failing');
  const ordered=[...(failing.length?failing:notices)].sort((a,b)=>b.occurredAt-a.occurredAt);
  return ordered.length?{...ordered[0],headline:failing.length>1?`${failing.length} failures reported`:failing.length?'Failure reported':'Recovery reported'}:null;
}
