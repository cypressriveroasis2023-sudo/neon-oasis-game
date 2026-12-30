// Join to the complete eligible inventory. Never expose hosts, serials, login
// responses or raw provider errors to the board or morning email.
import { centralDay, dayWindow, GAP_SECONDS, hours, judge, judgeRecorder } from './rules.ts';

export type Target = {
  camera_device_id:number; unit_key:string; camera:string; serial:string|null; host:string; port:number;
  placement:string|null; customer:string|null; kind:string; hold:string|null; product:string|null;
  followup_id?:number; attempted_at:string|null; attempts:number; retry:boolean; provider:string|null; seen_at:string|null;
  audit?:{serial?:string; product?:string; channels?:{n:number;rec:number}[]; unknown?:{n:number;error:string}[]; followup?:{state:string;at:string}}|null;
  gaps?:unknown[];
};

const directions:Record<string,string> = {
  power:'Router outages overlapped the gap. Check site power and the router history.',
  battery:'Check overnight battery voltage, charging and site power during the gap.',
  cos:'A COS change occurred nearby. Compare the maintenance log with the missing time.',
  unitcams:'Several channels show gaps. Check shared camera power and the recorder.',
  somecams:'Check the affected camera connections and compare nearby channels.',
  flickerunit:'Check the shared power supply and restart history for repeated short interruptions.',
  flicker:'Review short breaks against camera restarts, storage health and power.',
  card:'This pattern has repeated. Check card health, camera restarts and power.',
  camera:'Compare playback with nearby cameras and check power at this camera.'
};
const preserve='Save needed footage before servicing storage.';
function gapHint(gaps:unknown[]|undefined) {
  const spans=(gaps??[]).filter((g):g is number[]=>Array.isArray(g)&&g[1]>g[0]).sort((a,b)=>(b[1]-b[0])-(a[1]-a[0]));
  const longest=spans[0];
  const fmt=(s:number)=>new Date(s*1000).toLocaleTimeString('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  if(longest) return (longest[2]?'Cam '+longest[2]+' · ':'')+'Listed gap from '+fmt(longest[0])+' to '+fmt(longest[1])+'.';
  const breaks=(gaps??[]).filter((g:any)=>g?.n>0).reduce((n:number,g:any)=>n+g.n,0);
  return breaks?breaks+' short breaks in the recording list.':null;
}

function review(t:Target,x:any,length:number,now:number) {
  const recorder=t.kind==='recorder';
  const base={id:t.camera_device_id,unit:t.unit_key,camera:t.camera,placement:t.placement,customer:t.customer,
    recorder,at:x?.at??null,underWeek:false,reached:false,recordedS:null,daysHeld:null,oldestAt:null,
    freeMb:null,totalMb:null,sdNum:null,sdStatus:null,weekOld:null,motion:null,segments:null,
    found:null,cause:null,todo:null,unverified:true,pending:false};
  const issue=(reason:string,todo:string,verdict='amber')=>({...base,reason,todo,verdict});
  if (t.hold || !t.product || !t.serial || (x && (x.unit!==t.unit_key || x.placement!==t.placement ||
      (t.audit && (t.audit.serial!==t.serial || t.audit.product!==t.product))))) {
    return issue(t.hold||'Device assignment changed. Current recording status unknown.',
      'Verify the Product ID, device serial and camera port in COS before checking playback.');
  }
  if (!x) return {...issue('No result yet for this day.','Check the next automatic batch. If still missing, verify the SD job and device assignment.'),pending:true};
  if (!x.reached || x.recordedS==null) {
    const err=String(x.error??'');
    const age=now-Date.parse(t.seen_at??'');
    const fresh=age>=0&&age<=30*60000;
    if (/serial|Invalid connection/i.test(err)) return issue('Device identity could not be verified.','Compare the saved serial, Product ID and router port before retrying.');
    if (/^Cam |^Record|^Storage|^No assigned/.test(err)) {
      const detail=t.audit && /^[a-zA-Z0-9 ·,;().-]{1,150}$/.test(err)?err:'Storage or recording search incomplete';
      const message=issue('Unverified · '+detail,'Check recording search permissions and play the affected time directly. Preserve any needed footage.');
      if (/HTTP 40[13]/.test(err)) {
        message.reason=detail+' · access refused. Recording status unknown.';
        message.todo='Check channel access and playback permissions. Test playback before servicing storage.';
        message.verdict='login';
      }
      const zeros=t.audit?.channels?.filter(c=>c.rec===0).map(c=>c.n)??[];
      if (zeros.length) {
        message.reason='No recordings listed on Cam '+zeros.join(', ')+'. '+message.reason;
        message.verdict='red';
      }
      return message;
    }
    if (/login refused|HTTP 40[13]/i.test(err)) return issue('COS could not sign in or read recordings.','Check the saved account and playback permissions. Avoid repeated login attempts.','login');
    if (fresh&&t.provider==='offline') return issue('Currently offline. Storage and recordings are unverified.','Check connectivity and power, then verify recordings after reconnection.','offline');
    return issue(fresh&&t.provider==='online'?'Online now. The SD check did not finish.':'Could not confirm a connection. Recording status unknown.',
      'Check the router link, camera port and playback permissions. Retry after reconnection.',fresh&&t.provider==='online'?'login':'amber');
  }
  const s=x.recordedS;
  /* v30 (29 Dec 2026): the card page would not answer, the recording list did. Judged on the recordings alone. */
  if (!recorder && x.sdNum==null && /^Storage /.test(String(x.error??'')) && Number.isInteger(s) && s>=0 && s<=length) {
    const assessed=judge({day_s:length,reached:true,recorded_s:s,storage_unread:true});
    const core={...base,reached:true,unverified:false,recordedS:s,weekOld:x.weekOld,motion:x.motion,segments:x.segments,cause:x.cause??null};
    const code=String(x.error).match(/code \d+/)?.[0];
    const todo=assessed.verdict==='red' ? 'Open the camera\'s web page, check the SD card is in and recording is on. '+preserve
      : assessed.verdict==='amber' ? 'Test playback across the gap. COS could not read the card page'+(code?' ('+code+')':'')+'.'
      : null;
    return {...core,reason:assessed.reason,verdict:assessed.verdict,underWeek:false,found:null,todo,storageUnread:true};
  }
  if (!Number.isInteger(s)||s<0||s>length||x.sdNum==null||
      (x.sdNum>0&&(x.sdStatus==null||(x.sdStatus===3&&!(x.totalMb>0))))) {
    return issue('Storage or recording data incomplete.','Verify capacity and status on the device, then check playback.');
  }
  const core={...base,reached:true,unverified:false,recordedS:s,daysHeld:x.daysHeld,oldestAt:x.oldestAt,
    freeMb:x.freeMb,totalMb:x.totalMb,sdNum:x.sdNum,sdStatus:x.sdStatus,weekOld:x.weekOld,motion:x.motion,segments:x.segments,cause:x.cause??null};
  // Old collector versions treated failed pages as empty. Never dispatch based on those zeros.
  if (!t.audit && (!s||!x.sdNum)) return {...issue('Earlier check could not prove '+(!s?'zero footage':'the storage location')+'. '+(x.reason?.match(/^Cam [0-9, ]+/)?.[0]??''),
    'Verify the device and play this time before requesting service. The next automatic check validates each response.'),recordedS:s||null,unverified:!s};
  if (recorder && t.audit && (!t.audit.channels?.length ||
      t.audit.channels.some(c=>!Number.isInteger(c.rec)||c.rec<0||c.rec>length) ||
      Math.min(...t.audit.channels.map(c=>c.rec))!==s)) {
    return issue('Recorder channel results are incomplete.','Confirm all assigned channels and check playback on the recorder.');
  }
  const day={day_s:length,days_held:x.daysHeld,week_old:x.weekOld,total_mb:x.totalMb};
  const assessed=recorder?judgeRecorder({...day,hdd_num:x.sdNum,hdd_status:x.sdStatus,chans:t.audit?.channels??[{n:0,rec:s}]})
    :judge({...day,reached:true,recorded_s:s,sd_num:x.sdNum,sd_status:x.sdStatus});
  let {reason}=assessed, verdict:string=assessed.verdict;
  const underWeek=Boolean(x.daysHeld>0&&x.daysHeld<7);
  if (/under a week/.test(reason)) { verdict='green'; reason=hours(s)+' listed · estimated retention '+x.daysHeld+' days'; }
  if (recorder&&!t.audit&&s>0&&length-s>=GAP_SECONDS) reason='Shortest channel missing '+hours(length-s)+' of '+hours(length)+'.';
  let found:string|null=null, todo:string|null=null;
  if(verdict==='red') {
    todo=recorder?'Check the named channels, recorder drive and recording schedule. Test playback. '+preserve
      :'Check the card, recording schedule and playback on this camera. '+preserve;
  } else if (verdict==='amber') {
    if (!x.sdNum) todo='Verify whether this camera should use an SD card or a recorder. Test playback at the recording destination.';
    else if (x.sdStatus!==3) todo='Verify storage status directly and test playback. '+preserve;
    else {
      found=gapHint(t.gaps);
      todo='Test playback across the gap. '+(directions[x.cause]??'Compare power, restart history and storage status.');
    }
  }
  if (!t.audit) reason='Earlier check · '+reason;
  return {...core,reason,verdict,underWeek,found,todo};
}

export function reportFor(raw:any,targets:Target[],now=Date.now()) {
  const [b,e]=dayWindow(raw.day);
  const saved=new Map<number,any>(raw.cameras.map((x:any)=>[x.id,x]));
  if (!targets.length||new Set(targets.map(t=>t.camera_device_id)).size!==targets.length||saved.size!==raw.cameras.length) throw new Error('Inconsistent SD roster');
  const counts:Record<string,number>={field:0,red:0,amber:0,login:0,offline:0,green:0,grey:0,underWeek:0,recorders:0,notChecked:0,unverified:0};
  const cameras=targets.map(t=>{
    const x=saved.get(t.camera_device_id);
    const item=review(t,x,e-b,now);
    const followup=t.audit?.followup;
    if (followup && !t.hold && t.audit?.serial===t.serial && t.audit?.product===t.product) {
      const message=followup.state==='saved'?'Automatically rechecked recording index and storage.':followup.state==='preserved'
        ?'Later index contained less data; earlier verified evidence retained.':'Automatic recheck incomplete.';
      item.reason+=' · '+message;
    } else if (!t.hold && t.placement==='FIELD' && raw.day===centralDay(now,-1)
      && t.provider==='online' && now-Date.parse(t.seen_at??'')>=0 && now-Date.parse(t.seen_at??'')<=30*60000
      && item.verdict!=='green' && !/login refused|serial mismatch|HTTP 40[13]|invalid connection/i.test(String(x?.error??''))) {
      // Do not claim the problem is resolved, and don't obscure an urgent zero index.
      item.reason+=' · Eligible for automatic follow-up.';
    }
    if (t.placement!=='FIELD') {
      counts.grey++;
      return {...item,verdict:'grey',todo:null,found:null,underWeek:false,
        reason:t.placement==='SHOP'?'Shop · '+item.reason:'Placement unverified. Outside field totals.'};
    }
    counts.field++; counts[item.verdict]++;
    if (item.recorder) counts.recorders++;
    if (item.pending) counts.notChecked++;
    if (item.unverified) counts.unverified++;
    if (item.underWeek && item.verdict==='green') counts.underWeek++;
    return item;
  });
  return {...raw,cameras,counts};
}
