// @ts-nocheck
/* Camera settings on the unit card (James, 13 Dec 2026: "the options for the cameras in the camera card ... toggle things
   on and off and draw motions grid etc turn lights on motions on sound on and the plan schedules, in COS"; "Yes";
   "make sure ... you get all the settings we need. ALL").

   Every settings page Tech Check's cos-camera-settings reads from the camera is shown here, in groups. Each page is edited
   on a copy and only goes to the camera when Save is tapped twice; the server checks the new value has the camera's own
   shape, reads it back and logs before / after with who did it, and Undo puts the old value back the same way.
   Plain controls where the meaning is known (switches, sliders, week schedules, what an alarm sets off, areas drawn on
   the camera's own picture); every value of every page is also there under "All values" so nothing is out of reach.
   This file draws only. It is handed h(), the hooks and the picture reader by boardApp.ts and reads nothing itself. */

import {cameraButtonLabel, cameraPeriod, settingGroups, settingMatches, SETTINGS_PANEL_CSS} from './settingsPanel';
export const CAMSET_CSS = `
.camset .cs-head{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline;margin:2px 0 10px}
.camset .cs-head b{font-size:16px}.camset .cs-head span{font-size:13px;opacity:.75}
.camset .cs-grp{margin:0 0 10px;border:1px solid var(--cos-hair,rgba(255,255,255,.08));border-radius:12px;background:rgba(255,255,255,.02)}
.camset .cs-grp>summary{cursor:pointer;padding:12px 14px;font-weight:700;display:flex;justify-content:space-between;gap:8px;list-style:none}
.camset .cs-grp>summary::-webkit-details-marker{display:none}
.camset .cs-grp>summary small{font-weight:500;opacity:.7}
.camset .cs-grp>div{padding:0 12px 12px}
.camset .cs-page{border-top:1px solid var(--cos-hair,rgba(255,255,255,.07));padding:12px 0 4px}
.camset .cs-page:first-child{border-top:0}
.camset .cs-page h5{margin:0 0 8px;font-size:15px;display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.camset .cs-tag{font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px;background:rgba(242,193,78,.16);color:#f2c14e}
.camset .cs-tag.ro{background:rgba(255,255,255,.08);color:inherit;opacity:.8}
.camset .cs-dirty{font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px;background:rgba(127,179,255,.18);color:#9cc4ff}
.camset .cs-f{display:grid;grid-template-columns:minmax(120px,1fr) minmax(0,1.4fr);gap:8px 12px;align-items:center;margin:0 0 6px;font-size:14px}
.camset .cs-f>span{opacity:.85}
.camset .cs-f input[type=number],.camset .cs-f input[type=text],.camset .cs-f select,.camset input[type=time]{font:inherit;font-size:15px;padding:7px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#02050b;color:inherit;color-scheme:dark;min-width:0;width:100%;box-sizing:border-box}
.camset .cs-rng{display:flex;gap:8px;align-items:center}.camset .cs-rng input[type=range]{flex:1;min-width:0;accent-color:var(--cos-lux,#9fb3cc)}
.camset .cs-rng output{min-width:34px;text-align:right;font-variant-numeric:tabular-nums}
.camset .cs-sw{position:relative;width:52px;height:30px;border-radius:999px;border:0;background:rgba(255,255,255,.18);cursor:pointer;flex:none;justify-self:start}
.camset .cs-sw::after{content:"";position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;transition:left .15s}
.camset .cs-sw[aria-checked="true"]{background:#2ecc71}.camset .cs-sw[aria-checked="true"]::after{left:25px}
.camset .cs-sub{margin:6px 0 8px;padding:8px 10px;border-left:2px solid var(--cos-lux-soft,#555);background:rgba(255,255,255,.02);border-radius:0 8px 8px 0}
.camset .cs-sub>b{display:block;font-size:13px;margin:0 0 6px;opacity:.85}
.camset .cs-acts{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0 4px;align-items:center}
.camset .cs-msg{margin:6px 0;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.05);font-size:14px}
.camset .cs-msg.err{border-left:3px solid #e74c3c}.camset .cs-msg.ok{border-left:3px solid #2ecc71}.camset .cs-msg.warn{border-left:3px solid #f2c14e}
.camset .cs-day{display:grid;grid-template-columns:44px minmax(0,1fr);gap:4px 10px;align-items:start;margin:0 0 8px}
.camset .cs-day>b{padding-top:6px;font-size:13px}
.camset .cs-bar{position:relative;height:14px;border-radius:4px;background:rgba(255,255,255,.06);margin:4px 0 6px}
.camset .cs-bar i{position:absolute;top:0;bottom:0;background:rgba(46,204,113,.6);border-radius:3px}
.camset .cs-slots{display:flex;flex-wrap:wrap;gap:6px}
.camset .cs-slot{display:flex;gap:4px;align-items:center}.camset .cs-slot input{width:auto!important;padding:5px 6px!important;font-size:14px!important}
.camset .cs-x{padding:4px 8px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer}
.camset .cs-frame{margin:10px 0}
.camset .cs-frame-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 12px}
.camset .cs-age{display:block;font-size:15px;font-variant-numeric:tabular-nums}
.camset .cs-frame time,.camset .cs-frame-status{font-size:12px;color:#b9c7d9}
.camset .cs-frame-status{margin:4px 0 6px;overflow-wrap:anywhere}
.camset .cs-wait .cs-frame-status{color:#f2c14e}
.camset .cs-refresh{min-height:40px;font-size:13px;font-weight:700}
.camset .cs-refresh:disabled,.camset [data-needs-frame]:disabled{opacity:.55;cursor:default}
.camset .cs-pic{position:relative;width:100%;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#05070a;margin:4px 0 8px;touch-action:manipulation}
.camset .cs-pic img{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
.camset .cs-pic svg{position:absolute;inset:0;width:100%;height:100%}
.camset .cs-pic .cs-none{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:13px;opacity:.7;text-align:center;padding:10px}
.camset .cs-pic.drawing{outline:2px solid #f2c14e;cursor:crosshair}
.camset textarea{width:100%;box-sizing:border-box;min-height:140px;font:12px/1.4 ui-monospace,Menlo,monospace;background:#02050b;color:inherit;border:1px solid rgba(255,255,255,.18);border-radius:8px;padding:8px}
.camset details.cs-adv>summary{cursor:pointer;font-size:13px;opacity:.8;margin:8px 0 4px}
.camset .cs-recent{list-style:none;margin:6px 0 0;padding:0;font-size:13px}
.camset .cs-recent li{padding:5px 0;border-bottom:1px solid var(--cos-hair,rgba(255,255,255,.06))}
.camset .cs-clips{margin:0;padding-left:18px;font-size:13px}
.camset .cs-checked{font-size:13px;color:#b9c7d9;margin:4px 0 12px}
.camset .cs-plan{margin:12px 0;padding:12px;border:1px solid rgba(109,143,191,.32);border-radius:12px;min-width:0}
.camset .cs-plan h6{font-size:16px;margin:0 0 8px;color:#dfe7f2}
.camset fieldset{border:0;padding:0;margin:0;min-width:0}
.camset .cs-plan .cs-x{min-height:40px}.camset .cs-review{white-space:pre-wrap;overflow-wrap:anywhere;max-height:220px;overflow:auto;font-size:12px}
.camset .cs-grp,.camset .cs-sub,.camset .cs-page{min-width:0}.camset .cs-slot{max-width:100%;flex-wrap:wrap}
@media (max-width:620px){.camset .cs-f{grid-template-columns:1fr}.camset .cs-day{grid-template-columns:1fr}}
` + SETTINGS_PANEL_CSS;

/* Monday first: the camera's week plans number the days 1 (Monday) to 7 (Sunday) (read from Helios 007 Cam 1, whose
   Saturday afternoon plan sits on day 6 here and on day 6 of the old 0-6 Sunday-first plan). */
const DAY = {1:"Mon",2:"Tue",3:"Wed",4:"Thu",5:"Fri",6:"Sat",7:"Sun"};
const UNUSED = "24:00:00";
/* Plain names for the camera's fields. Anything not listed shows its own name. */
const NAMES = {
  Enabled:"On", Enable:"On", Mode:"Mode", Sensitivity:"Sensitivity", Duration:"Must last (s)", TargetSize:"Target size",
  IntervalTime:"Seconds between alerts", PastTime:"Seconds kept before an alarm", LightMode:"Light mode", Type:"Type",
  Brightness:"Brightness", Contrast:"Contrast", Saturation:"Color", Sharpness:"Sharpness", ImageRotation:"Rotation",
  "2DNoiseReduce":"Noise reduction (2D)", "3DNoiseReduce":"Noise reduction (3D)", SourceType:"Source",
  RedOffset:"Red", BlueOffset:"Blue", Gain:"Volume", AlarmGain:"Alarm volume", InputGain:"Mic level", IsMute:"Muted",
  EncodeFormat:"Codec", BitRate:"Bit rate (kbps)", BitRateType:"Bit rate type", FrameRate:"Frames per second",
  IFrameInterval:"Key frame every", ImageQuality:"Quality", SmoothLevel:"Smoothing", SmartEncodeMode:"Smart encode",
  GOPType:"GOP type", SVCMode:"SVC", Width:"Width", Height:"Height", DetectType:"Detect", DiffValue:"Change level",
  Threshold:"Threshold", BaseValue:"Base", AlThshold:"Alarm threshold", Percentage:"Percent of area", TimeThreshold:"Seconds inside",
  Priority:"Priority", IsEnableEntireImage:"Whole picture", ObjectCount:"Count objects", AERecoveryTime:"Exposure recovery",
  LinearAntiFlicker:"Anti-flicker", CompensationLevel:"Compensation", HLCSensitivity:"Headlight comp.", Iris:"Iris",
  Shutter:"Shutter", MinShutter:"Fastest shutter", MaxShutter:"Slowest shutter", IsEnableSlowShutter:"Slow shutter",
  SlowestShutter:"Slowest slow shutter", MinGain:"Min gain", MaxGain:"Max gain", Level:"Level", RefBrightness:"Target brightness",
  HoldTime:"Hold time", Time:"Switch delay (s)", Interval:"Flash for (s)", Luminance:"Light brightness", WarnCount:"Times to play",
  AudioFileID:"Voice clip", TimeMode:"Schedule mode", RunMode:"Run mode", RelayMode:"Relay mode",
  VehicleEnabled:"Vehicles", NonVehicleEnabled:"Bikes", PersonEnabled:"People", StoreEnabled:"Store on",
};
const SUBS = { WideDynamic:"Wide dynamic range", Metering:"Metering", DayNight:"Day / night", IrisInfo:"Iris", ShutterInfo:"Shutter",
  GainInfo:"Gain", NoiseReduction:"Noise reduction", Resolution:"Picture size", VideoEncodeInfo:"Encoding", RecordStrategy:"Recording",
  PictureStrategy:"Pictures", AIPictureStrategy:"AI pictures", ObjectCount:"Object count", StaticObjectDetection:"Left-behind objects",
  ShieldOnceTimeInfo:"Disarm once", Area:"Area", RECTArea:"Box", ObjectMaxSize:"Largest object", ObjectMinSize:"Smallest object",
  BeginTime:"Start", EndTime:"End" };
/* Known ranges (0-255 picture and volume levels; 0-100 sensitivity and light). */
const RANGE = { Brightness:[0,255], Contrast:[0,255], Saturation:[0,255], Sharpness:[0,255], "2DNoiseReduce":[0,255], "3DNoiseReduce":[0,255],
  Gain:[0,255], AlarmGain:[0,255], InputGain:[0,255], Sensitivity:[0,100], Luminance:[0,100], RefBrightness:[0,100],
  Level:[1,9], Percentage:[1,100], TimeThreshold:[0,10], WarnCount:[1,10], Interval:[1,60], IntervalTime:[0,300], PastTime:[0,120],
  RedOffset:[0,255], BlueOffset:[0,255], CompensationLevel:[-100,100] };
const SWITCH = /^(Enabled|Enable|IsMute|IsEnable\w*|\w+Enabled)$/;
/* What an alarm sets off. Only the ones read on the camera with their settings are named; the rest are shown by number
   and left as they are unless someone changes them on purpose (some of them are how an alarm reaches Watchful). */
const ACT = { 24:"Play a voice warning", 25:"Flash the white light", 28:"Sound warning schedule", 29:"Light warning schedule" };
/* James, 14 Dec 2026 ("Fix both"): on the Helios 012 test the camera kept the white light on when only its switch (25) was
   turned off; it went off only with its schedule (29) off too. So the light switch moves its schedule with it. */
const LIGHT = 25, LIGHT_SCHED = 29;
const isOn = v => v===undefined || v===1 || v===true || v==='1';
const setAct = (a, on) => { a.Enabled = typeof a.Enabled==='boolean' ? on : on ? 1 : 0; if(a.ActParam && 'Enabled' in a.ActParam) a.ActParam.Enabled = typeof a.ActParam.Enabled==='boolean' ? on : on ? 1 : 0; };
/** Flip one action's switch; the white light takes its schedule with it. Returns the schedule it moved, or null. */
export function flipAct(acts, a){
  const on = !isOn(a.Enabled);
  setAct(a, on);
  const sched = a.ActID===LIGHT ? ((acts||[]).find(x=>x && x.ActID===LIGHT_SCHED) || null) : null;
  if(sched) setAct(sched, on);
  return sched;
}

const clone = x => JSON.parse(JSON.stringify(x));
const canonical = x => Array.isArray(x) ? x.map(canonical) : x && typeof x==='object' ? Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])) : x;
const same = (a,b) => JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const hhmm = t => String(t||"").slice(0,5);
const toSec = t => { const [a,b,c]=String(t||"0:0:0").split(":").map(Number); return (a||0)*3600+(b||0)*60+(c||0); };
const enabled = v => v===undefined || v===1 || v===true || v==='1';
const checkedAt = t => new Date(t).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'})+' Central';
export function scheduleIssues(value){
  const issues=[];
  const walk=(v,path)=>{
    if(!v || typeof v!=='object') return;
    for(const [k,days] of Object.entries(v)){
      if((k==='Days' || k==='ShieldDayPlanList') && Array.isArray(days)){
        if(days.map(d=>Number(d?.ID)).sort((a,b)=>a-b).join()!=='1,2,3,4,5,6,7') issues.push('A schedule must contain each day Monday through Sunday once.');
        for(const day of days){
          const ranges=[];
          for(const s of day.TimeSectionInfos || day.ShieldTimeSectionList || []){
            if(!enabled(s.Enabled) || (s.Begin===UNUSED && s.End===UNUSED)) continue;
            const valid=t=>/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(String(t)) || t===UNUSED;
            if(!valid(s.Begin) || !valid(s.End) || toSec(s.End)<=toSec(s.Begin)) issues.push((DAY[day.ID]||'Day')+': end time must be after start. Split an overnight period across two days.');
            else ranges.push([toSec(s.Begin),toSec(s.End)]);
          }
          ranges.sort((a,b)=>a[0]-b[0]);
          if(ranges.some((r,i)=>i && r[0]<ranges[i-1][1])) issues.push((DAY[day.ID]||'Day')+': time periods overlap.');
        }
      }else if(v[k] && typeof v[k]==='object') walk(v[k],path+'.'+k);
    }
  };
  walk(value,''); return [...new Set(issues)];
}

export function makeCamSet(dep){
  const {h, toast, boldPaint, boldIcon, hooks} = dep;
  const ST = new Map();   // per unit
  const state = v => { if(!ST.has(v.k)) ST.set(v.k,{cams:null, camId:null, read:{}, busy:"", msg:null, el:null, body:null, open:{}}); return ST.get(v.k); };

  // One capture for the selected camera, shared by all its previews. Updating the picture in place
  // keeps draft points, field focus, the open group and the save confirmation intact.
  const refreshMs = 30_000, maxAgeMs = 60_000;
  let active=null, selected=null, destroyed=false;
  const visible = d => !destroyed && !document.hidden && dep.can()===true && d===selected &&
    d.el.open && d.el.isConnected && !!d.el.closest('#sheet.open');
  const current = R => active?.R===R && visible(active.d) && R.confirmed && R.frame &&
    Date.now()-R.frame.at < maxAgeMs && R.frame.at <= Date.now()+5000;

  function pause(){
    if(!active) return;
    const {R, timer, request}=active;
    active=null;
    clearInterval(timer);
    request?.abort();
    R.confirmed=false;
  }
  // A camera at the same address may have been replaced. Hide the old editor and keep its drafts
  // until another settings read succeeds. A picture by itself cannot clear an identity error.
  function checkIdentity(R,result){
    if(!R || !['identity_unverified','identity_mismatch'].includes(result.status)) return;
    if(active?.R===R) pause();
    R.identityError=result.error || 'Camera identity could not be verified.';
    if(R.frame){ URL.revokeObjectURL(R.frame.src); R.frame=null; }
  }
  function sync(){
    const d=selected, R=d?.read[d.camId];
    if(!d || !visible(d) || !R || R.identityError || !d.body.querySelector('.cs-frame')){ pause(); return; }
    if(active?.R!==R){
      pause();
      active={d, R, id:d.camId, next:R.retryPaused ? Infinity : 0, timer:setInterval(sync,1000)};
    }
    if(!active.request && !d.busy && Date.now()>=active.next) void refresh(active);
    else paint(d.body,R);
  }
  document.addEventListener('visibilitychange',sync);
  function destroy(){
    destroyed=true;
    pause();
    document.removeEventListener('visibilitychange',sync);
    for(const d of ST.values()) for(const R of Object.values(d.read)) if(R.frame) URL.revokeObjectURL(R.frame.src);
    for(const d of ST.values()) d.request?.abort();
    ST.clear();
  }
  async function refresh(view){
    if(!view || view!==active || view.request || !visible(view.d) || view.d.busy) return;
    const {d,R,id}=view;
    const request=new AbortController();
    view.request=request;
    R.retryPaused=false;
    const timeout=setTimeout(()=>request.abort(),45000);
    view.next=Date.now()+refreshMs;
    paint(d.body,R);
    let src;
    try{
      const shot=await dep.picture(id,request.signal);
      if(active!==view || !visible(d) || d.read[d.camId]!==R) return;
      if(!shot.ok){
        R.error=shot.error || 'Could not load the new picture.';
        if(/password|sign.in|login|access|401|403/i.test(R.error)){ R.retryPaused=true; view.next=Infinity; }
        return;
      }
      const image=new Image();
      src=URL.createObjectURL(shot.jpeg);
      image.src=src;
      await image.decode();
      if(active!==view || !visible(d) || d.read[d.camId]!==R) return;
      if(request.signal.aborted || !image.naturalWidth || !image.naturalHeight) throw new Error();
      if(!Number.isFinite(shot.at) || (R.frame && shot.at<=R.frame.at) || Date.now()-shot.at>=maxAgeMs){
        R.error='A newer picture could not be verified.';
        return;
      }
      const previous=R.frame;
      R.frame={src,at:shot.at,stamp:checkedAt(shot.at),ratio:image.naturalWidth+' / '+image.naturalHeight};
      src=null;
      R.error='';
      R.confirmed=true;
      if(previous) URL.revokeObjectURL(previous.src);
    }catch(_){
      if(active===view) R.error=request.signal.aborted?'The new picture timed out.':'Could not load the new picture.';
    }finally{
      clearTimeout(timeout);
      if(src) URL.revokeObjectURL(src);
      if(active===view){
        view.request=null;
        if(R.error){
          R.confirmed=false;
          view.next=Math.max(view.next,Date.now()+refreshMs);
        }
        paint(d.body,R);
      }
    }
  }
  function frameBox(R,pic){
    const button=h('button',{class:'cs-refresh cs-x',type:'button',onclick:()=>{
      if(active?.R===R) void refresh(active);
    }},'Refresh picture');
    const el=h('div',{class:'cs-frame'},
      h('div',{class:'cs-frame-head'},h('div',null,h('b',{class:'cs-age'}),h('time')),button),
      h('div',{class:'cs-frame-status',role:'status'}),pic);
    paint(el,R);
    return el;
  }
  function paint(root,R){
    const frame=R.frame, pending=active?.R===R && !!active.request, ready=!!current(R);
    const sec=frame ? Math.max(0,Math.floor((Date.now()-frame.at)/1000)) : 0;
    const age=sec<60 ? sec+' sec' : sec<3600 ? Math.floor(sec/60)+' min '+String(sec%60).padStart(2,'0')+' sec' :
      Math.floor(sec/3600)+' hr '+Math.floor(sec%3600/60)+' min';
    let status='Auto-refresh every '+refreshMs/1000+' sec';
    if(pending) status=ready?'Refreshing…':frame?'Last picture · Getting a new picture…':'Getting a new picture…';
    else if(!ready) status=(frame?'Last picture only. ':'')+(R.error || 'Waiting for a current picture.')+' Drawing paused.'+
      (R.retryPaused?' Tap Refresh picture to retry.':'');
    const set=(el,text)=>{ if(el.textContent!==text) el.textContent=text; };
    for(const el of root.matches('.cs-frame') ? [root] : root.querySelectorAll('.cs-frame')){
      const pic=el.querySelector('.cs-pic');
      el.classList.toggle('cs-wait',!ready);
      set(el.querySelector('.cs-age'),'Picture age · '+(frame?age:'Unavailable'));
      set(el.querySelector('time'),frame?frame.stamp:'');
      set(el.querySelector('.cs-frame-status'),status);
      el.querySelector('.cs-refresh').disabled=!!pending;
      if(frame){
        pic.querySelector('.cs-none')?.remove();
        let img=pic.querySelector('img');
        if(!img){ img=h('img',{alt:'Camera picture',draggable:'false'}); pic.prepend(img); }
        if(img.src!==frame.src){ img.src=frame.src; pic.style.aspectRatio=frame.ratio; }
      }else{
        if(!pic.querySelector('.cs-none')) pic.prepend(h('div',{class:'cs-none'}));
        set(pic.querySelector('.cs-none'),pending?'Taking a picture…':'No picture available');
      }
    }
    for(const button of root.querySelectorAll('[data-needs-frame]')) button.disabled=!ready;
  }

  function box(v){
    if(!hooks || !hooks.camset || !hooks.desk || dep.can()!==true || !v.u || v.u.s!=="v" || v.mhOnly) return null;
    const d = state(v);
    selected = d;
    if(!d.el){
      d.body = h("div",{class:"desk-body"});
      const sum = h("summary",null,h("span",{class:"ft",text:"Camera settings"}),h("span",{class:"fl",text:"Motion · intrusion · light · sound · schedules · picture"}));
      d.el = h("details",{class:"box fold desk camset",id:"cardCamSet"},sum,d.body);
      boldPaint(d.el, "Camera settings", sum);
      d.el.addEventListener("toggle",()=>{ if(!d.el.isConnected || d!==selected) return; if(d.el.open && !d.cams && !d.busy) loadCams(v,d); sync(); });
    }
    draw(v,d);
    return d.el;
  }
  async function run(v, d, label, job){
    if(d.busy) return;
    if(dep.isLocked?.(v)){d.msg={err:true,text:'The schedule check is still running. Wait for its result before reading or saving settings.'};draw(v,d);return;}
    d.busy=label; d.msg={run:true, text:label}; draw(v,d);
    try{ await job(); } catch(_){ d.msg={err:true, text:"Something went wrong. Try again."}; }
    finally{ d.busy=""; if(d.msg && d.msg.run) d.msg=null; draw(v,d); }
  }
  function loadCams(v, d){
    return run(v, d, "Getting this unit's cameras…", async ()=>{
      const c = await hooks.desk.cameras(v.k);
      if(!c.ok){ d.msg={err:true, text:c.error}; return; }
      // recorders and their channels are never changed from COS
      d.cams = c.data.filter(x=>x.id < 1_000_000 && !/^ALI-(NR|HR)/i.test(String(x.model||"")));
      if(!d.cams.length){ d.msg={err:true, text:"COS has no Alibi cameras on this unit whose settings it can change."}; return; }
      d.camId = d.camId || d.cams[0].id;
      d.msg={run:true,text:"Reading camera settings…"}; draw(v,d);
      await readCam(v, d, true);
    });
  }
  function clearHours(R){
    for(const p of R.info.unavailable) delete p.alternateHours;
  }
  function hoursView({week,readAt}){
    return h('section',{class:'cs-hours','aria-label':'Camera intrusion hours'},
      h('div',{class:'cs-line'},h('b',null,'Camera intrusion hours'),h('span',{class:'cs-tag ro'},'Read only')),
      h('small',null,'Alternate schedule read · Camera local time'),
      h('time',{datetime:readAt,text:'Read · '+checkedAt(readAt)}),
      h('dl',null,week.map(({day,periods})=>h('div',null,
        h('dt',{text:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][day]}),
        h('dd',null,periods.length?periods.map(s=>h('span',{text:cameraPeriod(s.begin,s.end)})):'Off')))));
  }
  function readFailure(d,cameraId,error,status=""){
    d.msg={err:true,text:error};
    const old=d.read[cameraId];
    if(!old) return;
    old.failed=true;
    clearHours(old);
    checkIdentity(old,{status,error});
    for(const p of Object.values(old.pages)){
      p.arm=false;
      p.blocked=true;
      p.page.write=false;
      p.observed=null;
      p.msg={warn:true,text:'Previous reading only. Read again before editing.'};
    }
  }
  async function readCam(v, d, inside=false, keys=undefined){
    const go = async ()=>{
      const cameraId=d.camId, old=d.read[cameraId];
      const progress = p=>{
        if(d.camId!==cameraId) return;
        d.progress=p;
        const work=d.body.querySelector('.cs-working');
        if(work) paintProgress(work,p);
      };
      d.request=new AbortController();
      let r;
      try { r=await hooks.camset.read(cameraId,{keys,progress,signal:d.request.signal}); }
      catch {readFailure(d,cameraId,'Could not finish reading this camera. Try again.');return;}
      finally {d.request=null;d.progress=null;}
      if(!r.ok){ readFailure(d,cameraId,r.error,r.status); return; }
      const info=r.data;
      if(old && (old.info.camera!==info.camera || old.info.identity?.storedSerial!==info.identity?.storedSerial || old.info.identity?.observedSerial!==info.identity?.observedSerial || old.info.unit!==info.unit ||
          old.info.model!==info.model || old.info.identity?.verified!==info.identity?.verified)){
        readFailure(d,cameraId,'The camera identity changed. Close and reload COS to check this unit before editing.','identity_mismatch');return;
      }
      // A focused retry updates just those pages. Everything else keeps its own
      // original time, baseline and draft, including unresolved save conflicts.
      const targeted=!!(keys && old?.info.catalog && info.catalog);
      const pages=targeted?{...old.pages}:{};
      if(targeted && (old.info.firmware!==info.firmware || !same(old.info.catalog,info.catalog))){
        readFailure(d,cameraId,'Camera firmware or settings changed. Read the whole camera again.');return;
      }
      if(targeted){
        info.unavailable=[...old.info.unavailable.filter(p=>!keys.includes(p.key)),...info.unavailable];
        info.partial=info.unavailable.length>0;
        info.readAt=old.info.readAt;
      }
      for(const p of info.pages){
        const prev=old?.pages[p.key], dirty=prev && (!same(prev.o,prev.w)||prev.draw), conflict=dirty && !same(prev.o,p.data);
        const saved=(info.recent||[]).find(c=>c.setting===p.key && c.ok && c.before!=null && same(c.after,p.data));
        pages[p.key] = {page:p, o:clone(conflict?prev.o:p.data), w:clone(dirty?prev.w:p.data), observed:conflict?clone(p.data):null,
          blocked:!!conflict, msg:conflict?{warn:true,text:'The camera changed since you started editing. Your draft is kept below. Review the latest values before saving.'}:null,
          undo:prev?.undo!=null && same(prev.o,p.data)?clone(prev.undo):saved?clone(saved.before):null, arm:false,
          draw:prev?.draw||null,sel:prev?.sel,at:p.readAt||info.readAt};
      }
      for(const [key,prev] of Object.entries(old?.pages||{})){
        if(pages[key] && !info.unavailable.some(p=>p.key===key)) continue;
        pages[key]={...prev,page:{...prev.page,write:false},blocked:true,observed:null,arm:false,
          msg:{warn:true,text:'This page could not be read again. Its previous values and unsaved draft are retained, but are not verified. Read again to retry.'}};
      }
      info.pages=Object.values(pages).map(p=>p.page).filter(p=>!info.unavailable.some(m=>m.key===p.key));
      const reading={info, pages, loadedAt:targeted?old.loadedAt:Date.now(), at:targeted?old.at:Date.parse(info.readAt)||Date.now(),query:old?.query||'',
        missingOnly:old?.missingOnly && info.partial,frame:old?.frame,
        retryPaused:old?.retryPaused, error:old?.retryPaused ? old.error : ''};
      d.read[cameraId] = reading;
    };
    if(inside) return go();
    return run(v, d, keys?"Retrying missing settings…":"Reading camera settings…", go);
  }
  function paintProgress(el,p){
    const done=p.retryDone??p.done, total=p.retryTotal??p.total;
    el.querySelector('span').textContent=(p.retrying?'Retrying missing pages':'Reading settings')+' · '+done+' of '+total+' checked · '+p.loaded+' loaded';
    const bar=el.querySelector('progress');
    bar.max=total||1;
    bar.value=done;
  }
  function draw(v,d){
    if(!d.body) return;
    const kids=[];
    if(d.cams?.length) kids.push(h("div",{class:"dk-cams",role:"group","aria-label":"Camera"},d.cams.map(c=>h("button",{class:"dk-cam",type:"button","aria-pressed":String(c.id===d.camId),disabled:!!d.busy,
      onclick:()=>{ if(d.camId!==c.id){ pause(); d.camId=c.id; d.msg=null; if(!d.read[c.id] || d.read[c.id].failed || Date.now()-d.read[c.id].loadedAt>60000) void readCam(v,d); else draw(v,d); } }},h("span",{title:c.name},cameraButtonLabel(c.name))))));
    if(d.msg?.run){
      const work=h('div',{class:'cs-working',role:'status'},h('span',{text:d.msg.text}),h('progress',{'aria-label':'Camera request'}));
      if(d.progress) paintProgress(work,d.progress);
      kids.push(work);
    }else if(d.msg) kids.push(h('p',{class:'cs-msg '+(d.msg.err?'err':'ok'),role:'status',text:d.msg.text}));
    const R = d.camId && d.read[d.camId];
    if(R?.identityError){
      if(!d.msg) kids.push(h('p',{class:'cs-msg err',text:R.identityError}));
      kids.push(h('button',{class:'dk-go alt',type:'button',disabled:!!d.busy,onclick:()=>readCam(v,d)},'Read again'));
    }else if(R){
      const I=R.info;
      const missing=new Map(I.unavailable.map(p=>[p.key,p]));
      const retry=I.unavailable.filter(p=>p.retryable!==false && p.reason!=='unsupported').map(p=>p.key);
      const refs=new Map();
      for(const p of [...(I.catalog||[]),...I.pages,...I.unavailable,...Object.values(R.pages).map(x=>x.page)]) refs.set(p.key,p);
      const total=refs.size, loaded=R.failed?0:I.pages.length;
      const detail=I.unavailable.filter(p=>p.reason==='unsupported').length;
      const health=R.failed?'Previous readings only':loaded+' of '+total+' pages loaded'+(detail?' · '+detail+' unsupported':'');
      const head=h('div',{class:'cs-head'},
        h('div',{class:'cs-line'},h('div',null,h('b',{text:I.camera}),h('span',{text:I.model})),
          h('button',{class:'dk-go alt',type:'button',disabled:!!d.busy,onclick:()=>readCam(v,d)},'Read again')),
        h('progress',{max:Math.max(1,total),value:loaded,'aria-label':'Settings pages loaded'}),
        h('div',{class:'cs-line',role:'status'},h('div',null,
          h('span',{class:'cs-health'+(R.failed||retry.length?' pending':''),text:health}),
          !R.failed && retry.length?h('span',null,detail?retry.length+' to retry':I.unavailable.some(p=>p.reason==='incomplete')?'Some camera replies stopped before they finished.':'Some settings could not be read'):null),
          !R.failed && retry.length?h('button',{class:'dk-go',type:'button',disabled:!!d.busy,onclick:()=>readCam(v,d,false,retry)},'Retry missing'):null),
        h('p',{class:'cs-checked',text:'Last scan · '+checkedAt(R.at)}));
      kids.push(head);
      if(I.identity?.observedSerial && !I.identity.verified) kids.push(h('p',{class:'cs-msg warn',text:'Read only until COS can verify the camera serial number.'}));
      const search=h('input',{type:'search','aria-label':'Find a setting',placeholder:'Find a setting…',value:R.query,autocomplete:'off'});
      const only=h('button',{type:'button',class:'cs-x',hidden:!missing.size||R.failed,'aria-pressed':String(!!R.missingOnly)},'Missing ('+missing.size+')');
      kids.push(h('div',{class:'cs-find'},h('label',null,boldIcon('search'),search),only));
      const groups=new Map();
      for(const p of refs.values()){
        if(!groups.has(p.group)) groups.set(p.group,[]);
        groups.get(p.group).push(p);
      }
      const sections=[];
      for(const [g,list] of groups){
        const [icon,tone,description]=settingGroups[g]||['details','#8abaff',''];
        const det=h('details',{class:'cs-grp'});
        const n=list.filter(p=>R.pages[p.key] && !missing.has(p.key) && !R.failed).length;
        const primary=R.pages[{Motion:'motion','Intrusion (Watchful)':'intrusion'}[g]];
        const flag=primary?.o?.Enabled;
        const mode=!primary?.blocked && [1,0,true,false,'1','0'].includes(flag) ? (enabled(flag)?'On':'Off')+' · ' : '';
        const count=h('span',{class:'cs-count'+(n<list.length?' pending':''),text:n+' / '+list.length});
        const glyph=boldIcon(icon);
        glyph.style.setProperty('--tone',tone);
        const summary=h('summary',null,glyph,h('span',null,g,h('small',{text:mode+description})),count);
        const content=h('div');
        det.append(summary,content);
        const entries=[];
        for(const ref of list){
          const P=R.pages[ref.key], miss=missing.get(ref.key);
          const entry=h('div',{class:'cs-entry'});
          if(miss){
            const message={incomplete:'Camera reply cut short',timeout:'Camera timed out',session:'Camera session ended',unsupported:'Not supported by this camera'}[miss.reason]||'No usable response';
            entry.append(h('div',{class:'cs-missing cs-line'},h('div',null,h('b',{text:ref.label}),h('small',{class:miss.reason,text:message})),
              !R.failed && retry.includes(ref.key)?h('button',{type:'button',class:'cs-x',disabled:!!d.busy,'aria-label':'Retry '+ref.label,onclick:()=>readCam(v,d,false,[ref.key])},'Retry'):null));
            if(!R.failed && ref.key==='intrusionPlan' && miss.alternateHours) entry.append(hoursView(miss.alternateHours));
          }
          if(P){
            // A model-specific field must never prevent the rest of the card from opening.
            try {entry.append(pageCard(v,d,R,P));}
            catch {
              const safe={...P,page:{...P.page,write:false}};
              entry.append(h('div',{class:'cs-page'},h('h5',{text:P.page.label}),
                h('p',{class:'note',text:'This camera uses a different format. Review the values below.'}),advanced(safe,()=>{},false)));
            }
          }
          const fields=[...entry.querySelectorAll('.cs-f>span,.cs-sub>b,.cs-plan h6')].map(el=>el.textContent).join(' ');
          entries.push({ref,entry,fields});
          content.append(entry);
        }
        const initial=d.open[g]??(groups.size===1 || (total<=2 && g.startsWith('Intrusion')));
        sections.push({g,entries,det,initial});
        det.addEventListener('toggle',()=>{
          if(!det.isConnected || R.query || R.missingOnly || det.open===(d.open[g]??initial)) return;
          // Reuse the just-confirmed capture if the group opens in the same second.
          // Asking twice can return the same capture stamp and pause the drawing tools.
          if(det.open && active?.R===R && det.querySelector('.cs-frame') && active.next!==Infinity &&
              (!current(R) || Date.now()-R.frame.at>=1000)) void refresh(active);
          d.open[g]=det.open;
        });
        kids.push(det);
      }
      const empty=h('p',{class:'cs-msg',role:'status',text:'No matching settings. Try a different name or clear the filter.'});
      kids.push(empty);
      function filter(){
        R.query=search.value;
        let any=false;
        for(const {g,entries,det,initial} of sections){
          let show=false;
          for(const {ref,entry,fields} of entries){
            entry.hidden=!!(R.missingOnly && !missing.has(ref.key)) || !settingMatches(R.query,ref,fields);
            if(!entry.hidden) show=true;
          }
          det.hidden=!show;
          det.open=show && (!!R.query || !!R.missingOnly || (d.open[g]??initial));
          if(show) any=true;
        }
        empty.hidden=any;
      }
      search.addEventListener('input',filter);
      only.addEventListener('click',()=>{ R.missingOnly=!R.missingOnly; only.setAttribute('aria-pressed',String(R.missingOnly)); filter(); });
      filter();
      if(!kids.some(el=>el?.querySelector('.cs-frame'))) kids.push(frameBox(R,h('div',{class:'cs-pic'})));
      if(I.firmware) kids.push(h('p',{class:'cs-checked',text:'Firmware '+I.firmware}));
      if(I.recent?.length){
        kids.push(h('details',{class:'cs-history'},h('summary',null,'Changes made from COS'),h("ul",{class:"cs-recent"}, I.recent.map(c=>h("li",{text:
          [new Date(c.at).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}), labelOf(R,c.setting), c.setting==='reboot'?restartWord(c.answer):c.answer?.startsWith('pending:')?'baseline saved before change':c.ok?'verified':'not verified', c.by].filter(Boolean).join(" · ")})))));
      }
    } else if(!d.busy){
      kids.push(h('button',{class:'dk-go',type:'button',onclick:()=>d.cams?.length?readCam(v,d):loadCams(v,d)},d.cams?.length?"Read this camera's settings":"Load cameras"));
    }
    d.body.replaceChildren(...kids);
    // The unit card can be moved into the sheet just after box() returns.
    if(d===selected) queueMicrotask(sync);
  }
  /* A restart from the card's Reset button (cos-camera-restart) is in the same log. It is not a setting and has no value. */
  const labelOf = (R,key) => R.pages[key]?.page.label || (key==='reboot' ? 'Camera restart' : key);
  const restartWord = answer => { const a=String(answer||''); return /^requested\b/i.test(a) ? 'asked' : /^sent, not confirmed/i.test(a) ? 'sent, not confirmed' : /^(sent|Succeed)\b/i.test(a) ? 'sent' : 'not sent'; };

  function pageCard(v, d, R, P){
    const el = h("div",{class:"cs-page",'data-setting':P.page.key});
    const redraw = () => { const n = pageCard(v, d, R, P); el.replaceWith(n); };
    const dirty = !same(P.o, P.w);
    const head = h("h5",null,P.page.label,
      P.page.watchful ? h("span",{class:"cs-tag",text:"Watchful / Becklar",title:"Changing this changes when and how alarms reach monitoring."}) : null,
      !P.page.write ? h("span",{class:"cs-tag ro",text:"Read only"}) : null,
      dirty ? h("span",{class:"cs-dirty",text:"Not saved"}) : null);
    const touched=()=>{
      const changed=!same(P.o,P.w);
      P.arm=false;
      clearTimeout(P.armT);
      const save=acts.querySelector('button');
      if(save){save.hidden=!changed;save.textContent='Save';}
      const discard=acts.querySelector('[data-discard]');
      if(discard) discard.hidden=!changed;
      if(changed && !head.querySelector('.cs-dirty')) head.append(h('span',{class:'cs-dirty',text:'Not saved'}));
      if(!changed) head.querySelector('.cs-dirty')?.remove();
      el.querySelector('.cs-msg.ok')?.remove();
      if(!P.blocked) P.msg=null;
    };
    const ed = h('fieldset',{disabled:!!d.busy},editor(P,R,touched,redraw));
    const acts = h("div",{class:"cs-acts"});
    if(P.page.write){
      const save = h("button",{class:"dk-go",type:"button",hidden:!dirty,disabled:!!d.busy || !!P.saving || !!P.blocked},P.saving ? "Saving…" : P.arm ? "Tap again to save to the camera" : "Save");
      save.addEventListener("click",()=>{
        if(same(P.o, P.w)){ toast("Nothing changed on this setting."); return; }
        const issues=scheduleIssues(P.w); if(issues.length){ P.msg={err:true,text:issues.join(' ')}; redraw(); return; }
        if(!P.arm){ P.arm=true; save.textContent="Tap again to save to the camera"; clearTimeout(P.armT); P.armT=setTimeout(()=>{ P.arm=false; if(save.isConnected) save.textContent="Save"; }, 5000); return; }
        P.arm=false; clearTimeout(P.armT); void saveIt(v, d, R, P, P.w, false, redraw);
      });
      acts.append(save);
      acts.append(h("button",{class:"dk-go alt",type:"button","data-discard":true,hidden:!dirty,disabled:!!d.busy,onclick:()=>{ P.arm=false; P.w=clone(P.o); if(!P.blocked) P.msg=null; P.draw=null; redraw(); }},"Discard"));
      if(P.undo!=null) acts.append(h("button",{class:"dk-go alt",type:"button",disabled:!!d.busy || !!P.saving || !!P.blocked,onclick:()=>saveIt(v, d, R, P, P.undo, true, redraw)},"Undo"));
    }
    el.append(head);
    if(P.at) el.append(h('div',{class:'cs-stamp',text:(P.blocked?'Last read · ':'Read · ')+checkedAt(P.at)}));
    if(P.page.watchful && P.page.write) el.append(h("p",{class:"note",text:"Changes affect monitored alarms."}));
    el.append(ed, acts);
    if(P.msg) el.append(h("p",{class:"cs-msg "+(P.msg.err?"err":P.msg.warn?"warn":"ok"),text:P.msg.text}));
    if(P.blocked){
      el.append(h('button',{class:'dk-go alt',type:'button',disabled:!!d.busy,onclick:()=>readCam(v,d)},'Read again'));
      if(P.observed!=null) el.append(h('details',{class:'cs-adv'},h('summary',null,'Review latest camera values and your draft'),
        h('b',null,'Latest camera values'),h('pre',{class:'cs-review',text:JSON.stringify(P.observed,null,2)}),
        h('b',null,'Your unsaved draft'),h('pre',{class:'cs-review',text:JSON.stringify(P.w,null,2)})),
        h('button',{class:'dk-go alt',type:'button',disabled:!!d.busy,onclick:()=>{P.o=clone(P.observed);P.w=clone(P.observed);P.observed=null;P.blocked=false;P.msg={text:'Latest camera values loaded. Adjust them and review before saving.'};P.undo=null;redraw();}},'Use latest camera values'));
    }
    el.append(advanced(P, redraw,!!d.busy));
    return el;
  }
  async function saveIt(v, d, R, P, value, isUndo, redraw){
    if(d.busy || P.blocked || R.failed || !P.page.write || d.read[d.camId]!==R || R.pages[P.page.key]!==P) return;
    if(dep.isLocked?.(v)){P.msg={warn:true,text:'The schedule check is still running. Wait for its result before saving.'};redraw();return;}
    if(/^(intrusion|intrusionPlan|intrusionLink|arming)$/.test(P.page.key)) clearHours(R);
    P.saving=true; P.msg=null; d.busy='Saving this setting…'; const cameraId=d.camId; draw(v,d);
    try{
      const r = await hooks.camset.save(cameraId, P.page.key, clone(value), clone(P.o));
      if(!r.ok){ checkIdentity(R,r);
        P.msg={err:true, text:'Not verified. '+r.error}; P.blocked=true; P.observed=r.observed==null?null:clone(r.observed); R.info.recent=r.recent||R.info.recent;
        if(r.attempted && dep.onSaved)await dep.onSaved(v,P.page.key);return; }
      const before = clone(P.o);
      if(active?.R===R && !R.retryPaused && ['privacy','picture','lightMode','exposure','whiteBalance','video'].includes(P.page.key)) active.next=0;
      P.o = clone(r.data.data); P.w = clone(r.data.data); P.draw=null; P.at=new Date().toISOString();
      P.undo = isUndo ? null : (r.data.unchanged ? P.undo : clone(r.data.before ?? before));
      R.info.recent = r.data.recent || R.info.recent;
      P.msg = r.data.unchanged ? {text:"The camera already had this."} :
        {text:(isUndo ? "Put back. " : "Saved. ")+"The camera reads back the same."};
      if(r.data.warning) P.msg={warn:true,text:P.msg.text+' '+r.data.warning};
      if(dep.onSaved) {try{await dep.onSaved(v, P.page.key);}catch(_){/* the observed camera save remains verified */}}
      toast(isUndo ? "Put back on the camera." : "Saved to the camera.");
    } catch(_){P.blocked=true;P.msg={err:true,text:'Not verified. The save outcome is unknown. Read again before making another change.'};}
    finally { P.saving=false; d.busy=''; draw(v, d); }
  }

  /* ---------- editors ---------- */
  function editor(P, R, touched, redraw){
    const k = P.page.key, w = P.w;
    if(w==null) return h("p",{class:"note",text:"The camera has nothing set here."});
    if(k==="clips") return clipsList(w);
    const ro = !P.page.write;
    if(/Plan$/.test(k)) return h("div",null, form(w, touched, ro, ["Days","Num"]), planEditor(w.Days, "TimeSectionInfos", touched, ro, redraw));
    if(k==="arming") return h("div",null, form(w, touched, ro, ["ShieldWeekPlanInfo"]),
      h("div",{class:"cs-sub"},h("b",{text:"Disarmed at these times (alarm actions held off)"}), planEditor(w.ShieldWeekPlanInfo && w.ShieldWeekPlanInfo.ShieldDayPlanList, "ShieldTimeSectionList", touched, ro, redraw)));
    if(/Link$/.test(k)) return linkEditor(w, R, touched, ro, redraw);
    if(k==="intrusionAreas") return areaEditor(P, R, (w.PolygonInfoList||[]).map((a,i)=>({name:"Area "+(i+1), item:a, pts:()=>a.PointList||[], set:pts=>{ a.PointList=pts; a.PointNum=pts.length; }})), touched, ro, redraw);
    if(k==="motionAreas") return areaEditor(P, R, (w.RECTAreas||[]).map((a,i)=>({name:"Area "+(i+1), item:a, pts:()=>(a.AreaInfoList&&a.AreaInfoList.PointList)||[], set:pts=>{ a.AreaInfoList.PointList=pts; a.AreaInfoList.PointNum=pts.length; }})), touched, ro, redraw);
    if(k==="hybridAreas") return areaEditor(P, R, [{name:"Area", item:w, pts:()=>w.PointList||[], set:pts=>{ w.PointList=pts; w.PointNum=pts.length; }}], touched, ro, redraw);
    if(k==="motionGrid") return h("div",null, form(w, touched, ro, ["Grid"]),
      h("p",{class:"note",text:"The grid itself is drawn in the camera's own web page for now. Motion areas (shapes) below can be drawn here."}));
    if(k==="video") return h("div",null,(w.VideoStreamInfos||[]).map((s,i)=>h("div",{class:"cs-sub"},h("b",{text:["Main stream (recorded)","Sub stream","Third stream"][i]||("Stream "+(i+1))}), form(s, touched, ro, ["ID"]))));
    if(k==="privacy") return h("div",null,frameBox(R,h("div",{class:"cs-pic"})), h("p",{class:"note",text:(w.Num||0)+" privacy masks. Edit them under All values."}));
    return form(w, touched, ro, []);
  }
  /* One control per plain field: a switch for on/off fields, a slider where the range is known, a number or text box
     otherwise; objects open as a sub-box. Lists are left to their own editors and to All values. */
  function form(obj, touched, ro, skip){
    const rows = [];
    for(const [key, val] of Object.entries(obj||{})){
      if(skip.includes(key)) continue;
      if(val && typeof val==="object" && !Array.isArray(val)){
        rows.push(h("div",{class:"cs-sub"},h("b",{text:SUBS[key]||key}), form(val, touched, ro, [])));
        continue;
      }
      if(Array.isArray(val)) continue;
      rows.push(field(obj, key, touched, ro));
    }
    return h("div",null,rows);
  }
  function field(obj, key, touched, ro){
    const val = obj[key], name = NAMES[key] || key.replace(/([a-z])([A-Z])/g,"$1 $2");
    let ctl;
    if(SWITCH.test(key) && (typeof val==='boolean' || val===0 || val===1)){
      ctl = h("button",{class:"cs-sw",type:"button",role:"switch","aria-checked":String(enabled(val)),"aria-label":name,disabled:ro});
      ctl.addEventListener("click",()=>{ const on=!enabled(obj[key]);obj[key]=typeof obj[key]==='boolean'?on:on?1:0;ctl.setAttribute("aria-checked",String(on));touched(); });
    } else if(typeof val==="number" && RANGE[key]){
      const [lo,hi] = RANGE[key], out = h("output",{text:String(val)});
      const r = h("input",{type:"range",min:String(Math.min(lo,val)),max:String(Math.max(hi,val)),step:"1",value:String(val),disabled:ro,"aria-label":name});
      r.addEventListener("input",()=>{ obj[key]=Number(r.value); out.textContent=r.value; touched(); });
      ctl = h("div",{class:"cs-rng"}, r, out);
    } else if(typeof val==="number"){
      ctl = h("input",{type:"number",value:String(val),step:"1",disabled:ro,"aria-label":name});
      ctl.addEventListener("change",()=>{ const n=Number(ctl.value); if(Number.isFinite(n)){ obj[key]=n; touched(); } else ctl.value=String(obj[key]); });
    } else if(typeof val==="string"){
      ctl = h("input",{type:"text",value:val,disabled:ro,"aria-label":name,maxlength:"200"});
      ctl.addEventListener("change",()=>{ obj[key]=ctl.value; touched(); });
    } else {
      ctl = h("span",{text:String(val)});
    }
    return h("label",{class:"cs-f"},h("span",{text:name}),ctl);
  }

  /* Week schedule: Monday to Sunday, up to four on-times a day; the slots the camera does not use read 24:00. */
  function planEditor(days, listKey, touched, ro, redraw, dynamic=false){
    if(!Array.isArray(days) || !days.length) return h("p",{class:"note",text:"No week schedule on this page."});
    const used = s => s && s.Begin !== UNUSED && enabled(s.Enabled);
    const setEnabled=(s,on)=>{if('Enabled' in s) s.Enabled=typeof s.Enabled==='boolean'?on:typeof s.Enabled==='string'?(on?'1':'0'):(on?1:0);};
    const fill=(day,ranges)=>{
      const L=day[listKey]||[];
      if(dynamic && L.length && L.length<ranges.length) while(L.length<ranges.length && L.length<4) L.push(clone(L[L.length-1]));
      if(ranges.length>L.length) return false;
      L.forEach((s,i)=>{const r=ranges[i];s.Begin=r?r[0]:dynamic?'00:00:00':UNUSED;s.End=r?r[1]:dynamic?'23:59:59':UNUSED;setEnabled(s,!!r);});
      if('Num' in day) day.Num=L.length; return true;
    };
    const setAll = ranges => {
      if(days.some(day=>!Array.isArray(day[listKey]) || !day[listKey].length || (!dynamic && day[listKey].length<ranges.length))){toast('This camera cannot hold that preset. Edit the available periods.');return;}
      for(const day of days) fill(day,ranges); touched(); redraw();
    };
    const presets = ro ? null : h("div",{class:"cs-acts"},
      h("button",{class:"cs-x",type:"button",onclick:()=>setAll([["00:00:00","23:59:59"]])},"All day, every day"),
      h("button",{class:"cs-x",type:"button",onclick:()=>setAll([["00:00:00","06:00:00"],["18:00:00","23:59:59"]])},"Nights 6 PM – 6 AM"),
      h("button",{class:"cs-x",type:"button",onclick:()=>setAll([])},"Off every day"),
      h("button",{class:"cs-x",type:"button",onclick:()=>{ const mon=(days.find(x=>x.ID===1)||days[0])[listKey]||[]; setAll(mon.filter(used).map(s=>[s.Begin,s.End])); }},"Copy Monday to every day"));
    const rows = days.slice().sort((a,b)=>(a.ID||0)-(b.ID||0)).map(day=>{
      const L = day[listKey] || [];
      const bar = h("div",{class:"cs-bar"}, L.filter(s=>used(s) && toSec(s.End)>toSec(s.Begin)).map(s=>{ const a=toSec(s.Begin)/864, b=toSec(s.End)/864; const i=h("i"); i.style.left=a+"%"; i.style.width=Math.max(.5,b-a)+"%"; return i; }));
      const slots = h("div",{class:"cs-slots"}, L.map((s,i)=>{
        if(!used(s)) return null;
        const a = h("input",{type:"time",value:hhmm(s.Begin),disabled:ro,"aria-label":DAY[day.ID]+" from"});
        const b = h("input",{type:"time",value:hhmm(s.End)==="23:59"?"23:59":hhmm(s.End),disabled:ro,"aria-label":DAY[day.ID]+" to"});
        a.addEventListener("change",()=>{ s.Begin=(a.value||"00:00")+":00"; touched(); redraw(); });
        b.addEventListener("change",()=>{ s.End=b.value==="23:59" ? "23:59:59" : (b.value||"23:59")+":00"; touched(); redraw(); });
        return h("span",{class:"cs-slot"}, a, "–", b, ro ? null : h("button",{class:"cs-x",type:"button","aria-label":"Remove",onclick:()=>{ s.Begin=dynamic?'00:00:00':UNUSED; s.End=dynamic?'23:59:59':UNUSED; setEnabled(s,false); touched(); redraw(); }},"✕"));
      }), ro ? null : (L.some(s=>!used(s)) || (dynamic && L.length>0 && L.length<4) ? h("button",{class:"cs-x",type:"button",onclick:()=>{ let s=L.find(x=>!used(x));if(!s){s=clone(L[L.length-1]);L.push(s);if('Num' in day)day.Num=L.length;} s.Begin="08:00:00"; s.End="17:00:00"; setEnabled(s,true); touched(); redraw(); }},"+ Add time") : null),
        L.some(used) ? null : h("span",{class:"note",text:"Off all day"}));
      return h("div",{class:"cs-day"}, h("b",{text:DAY[day.ID] || ("Day "+day.ID)}), h("div",null, bar, slots));
    });
    return h("div",null, presets, rows);
  }

  /* What an alarm sets off: a switch for each; the voice warning picks its clip and count, the light its flash time and
     brightness. */
  function linkEditor(w, R, touched, ro, redraw){
    const acts = Array.isArray(w.Actions) ? w.Actions : [];
    if(!acts.length) return h("p",{class:"note",text:"This alarm sets nothing off on the camera."});
    const clips = R.pages.clips && R.pages.clips.o && Array.isArray(R.pages.clips.o.FileInfoList) ? R.pages.clips.o.FileInfoList : [];
    const sws = new Map();
    const sched = acts.find(x=>x && x.ActID===LIGHT_SCHED);
    const rows = acts.map(a=>{
      const name = ACT[a.ActID] || ("Linked action #"+a.ActID);
      const sw = h("button",{class:"cs-sw",type:"button",role:"switch","aria-checked":String(enabled(a.Enabled)),"aria-label":name,disabled:ro});
      sws.set(a.ActID, sw);
      sw.addEventListener("click",()=>{
        const moved = flipAct(acts, a); sw.setAttribute("aria-checked", String(enabled(a.Enabled)));
        if(moved){ const s2=sws.get(LIGHT_SCHED); if(s2) s2.setAttribute("aria-checked", String(enabled(moved.Enabled))); }
        touched(); if(moved || a.ActID===28 || a.ActID===29) redraw(); });
      const extra = [];
      if(a.ActParam && a.ActID===24){
        const sel = h("select",{disabled:ro,"aria-label":"Voice clip"}, clips.map(c=>h("option",{value:String(c.ID),selected:c.ID===a.ActParam.AudioFileID},String(c.FileName||"Clip "+c.ID).replace(/\.pcm$/i,""))));
        if(!clips.length) sel.append(h("option",{value:String(a.ActParam.AudioFileID),selected:true},"Clip "+a.ActParam.AudioFileID));
        sel.addEventListener("change",()=>{ a.ActParam.AudioFileID=Number(sel.value); touched(); });
        extra.push(h("label",{class:"cs-f"},h("span",{text:"Voice clip"}),sel), field(a.ActParam, "WarnCount", touched, ro));
      } else if(a.ActParam && a.ActID===25){
        extra.push(field(a.ActParam, "Interval", touched, ro), field(a.ActParam, "Luminance", touched, ro));
        if(sched) extra.push(h("p",{class:"note",text:"Turns the light warning schedule on or off with it. The camera keeps the light on while that schedule is on."}));
      } else if(a.ActParam && (a.ActID===28 || a.ActID===29)){
        const days=a.ActID===28?a.ActParam.AudioCustomInfo?.Days:a.ActParam.LightCustomInfo?.LightWeekPlanInfo?.Days;
        const weekly=a.ActParam.TimeMode===0;
        extra.push(h('p',{class:'note',text:(enabled(a.Enabled)?'Enabled':'Switched off')+' · '+(weekly?'Uses the weekly schedule below.':'A different camera schedule mode is selected. Weekly times below are inactive.')+(a.ActID===29 ? ' The white light switch turns this on or off with it.' : ' The switch and the schedule are separate.')}));
        if(!weekly && typeof a.ActParam.TimeMode==='number') extra.push(h('button',{class:'cs-x',type:'button',disabled:ro,onclick:()=>{a.ActParam.TimeMode=0;touched();redraw();}},'Use this weekly schedule'));
        extra.push(h('div',{class:'cs-plan','data-plan':a.ActID===28?'sound':'light'},h('h6',null,name),
          h('p',{class:'note',text:'Local camera time · 23:59 means through midnight. Changes stay as a draft until Save. Existing clip, volume and flash settings are kept for each period.'}),
          planEditor(days,'TimeSectionInfos',touched,ro || !weekly,redraw,true)));
      }
      return h("div",{class:"cs-sub"}, h("label",{class:"cs-f"},h("span",{text:name}),sw), extra);
    });
    const named=rows.filter((_,i)=>ACT[acts[i].ActID]);
    const other=rows.filter((_,i)=>!ACT[acts[i].ActID]);
    return h('div',null,named,other.length?h('details',{class:'cs-adv'},
      h('summary',{text:'Other linked actions ('+other.length+')'}),
      h('p',{class:'note',text:'These camera codes can control alarm delivery to monitoring. Only change a code if you know its function.'}),other):null);
  }

  /* Areas drawn on the camera's picture: points run 0 to 9999 across and down. Pick an area, tap "Draw", tap the corners
     on the picture, then "Finish". */
  function areaEditor(P, R, areas, touched, ro, redraw){
    if(!areas.length) return h("div",null,frameBox(R,h("div",{class:"cs-pic"})),h("p",{class:"note",text:"No areas on this page."}));
    P.sel = Math.min(P.sel||0, areas.length-1);
    const A = areas[P.sel];
    const pic = h("div",{class:"cs-pic"+(P.draw?" drawing":"")});
    const NS="http://www.w3.org/2000/svg";
    const svg=document.createElementNS(NS,"svg"); svg.setAttribute("viewBox","0 0 10000 10000"); svg.setAttribute("preserveAspectRatio","none");
    areas.forEach((a,i)=>{
      const pts = (P.draw && i===P.sel) ? P.draw : a.pts();
      if(!pts.length) return;
      const on = !("Enabled" in a.item) || a.item.Enabled===1;
      const poly=document.createElementNS(NS, pts.length>2 && !(P.draw && i===P.sel) ? "polygon" : "polyline");
      poly.setAttribute("points", pts.map(p=>p.X+","+p.Y).join(" "));
      poly.setAttribute("fill", i===P.sel ? "rgba(242,193,78,.22)" : on ? "rgba(46,204,113,.15)" : "none");
      poly.setAttribute("stroke", i===P.sel ? "#f2c14e" : on ? "#2ecc71" : "rgba(255,255,255,.5)");
      poly.setAttribute("stroke-width","60"); poly.setAttribute("vector-effect","non-scaling-stroke"); poly.style.strokeWidth="2.5px";
      svg.append(poly);
      if(P.draw && i===P.sel) for(const p of pts){ const c=document.createElementNS(NS,"circle"); c.setAttribute("cx",p.X); c.setAttribute("cy",p.Y); c.setAttribute("r","90"); c.setAttribute("fill","#f2c14e"); svg.append(c); }
    });
    pic.append(svg);
    if(P.draw) pic.addEventListener("click",ev=>{
      if(!current(R)) return;
      const rc=pic.getBoundingClientRect();
      const X=Math.max(0,Math.min(9999,Math.round((ev.clientX-rc.left)/rc.width*9999))), Y=Math.max(0,Math.min(9999,Math.round((ev.clientY-rc.top)/rc.height*9999)));
      if(P.draw.length<10){ P.draw.push({X,Y}); redraw(); } else toast("Ten corners at most.");
    });
    const pick = areas.length>1 ? h("div",{class:"dk-cams",role:"group","aria-label":"Area"}, areas.map((a,i)=>h("button",{class:"dk-cam",type:"button","aria-pressed":String(i===P.sel),disabled:!!P.draw,onclick:()=>{ P.sel=i; redraw(); }},a.name))) : null;
    const tools = ro ? null : h("div",{class:"cs-acts"},
      P.draw ? [
        h("span",{class:"note",text:"Tap the corners on the picture ("+P.draw.length+" so far)."}),
        h("button",{class:"dk-go",type:"button","data-needs-frame":true,disabled:!current(R),onclick:()=>{ if(!current(R)) return; if(P.draw.length<3){ toast("Tap at least three corners."); return; } A.set(P.draw.map(p=>({X:p.X,Y:p.Y}))); if("Enabled" in A.item) A.item.Enabled=1; P.draw=null; touched(); redraw(); }},"Finish"),
        h("button",{class:"cs-x",type:"button",onclick:()=>{ P.draw.pop(); redraw(); }},"Undo corner"),
        h("button",{class:"cs-x",type:"button",onclick:()=>{ P.draw=null; redraw(); }},"Cancel")]
      : [h("button",{class:"dk-go alt",type:"button","data-needs-frame":true,disabled:!current(R),onclick:()=>{ if(!current(R)) return; P.draw=[]; redraw(); }},"Draw "+A.name.toLowerCase()),
         A.pts().length ? h("button",{class:"cs-x",type:"button",onclick:()=>{ A.set([]); if("Enabled" in A.item) A.item.Enabled=0; touched(); redraw(); }},"Clear "+A.name.toLowerCase()) : null]);
    return h("div",null, pick, frameBox(R,pic), tools, h("div",{class:"cs-sub"},h("b",{text:A.name}), form(A.item, touched, ro, ["ID","PointNum","PointList","AreaInfoList","DetectTargetList","Num","RECTArea"])));
  }
  function clipsList(w){
    const list = Array.isArray(w.FileInfoList) ? w.FileInfoList : [];
    return list.length ? h("ol",{class:"cs-clips"}, list.map(c=>h("li",{text:String(c.FileName||"Clip "+c.ID).replace(/\.pcm$/i,"")}))) : h("p",{class:"note",text:"No voice clips on this camera."});
  }
  /* Every value of the page, as the camera holds it, editable as text. */
  function advanced(P, redraw,busy=false){
    const det = h("details",{class:"cs-adv"});
    const ta = h("textarea",{spellcheck:"false","aria-label":"All values",readonly:!P.page.write || busy || null,disabled:busy});
    det.append(h("summary",{text:"Advanced · All values"+(P.page.write?" (edit as text)":"")}), ta);
    det.addEventListener("toggle",()=>{ if(det.open) ta.value = JSON.stringify(P.w, null, 1); });
    if(P.page.write) ta.addEventListener("change",()=>{
      try{ P.arm=false; P.w = JSON.parse(ta.value); P.msg=null; redraw(); }
      catch(_){ P.msg={err:true, text:"That text is not valid. Nothing changed."}; redraw(); }
    });
    return det;
  }

  function invalidate(v){
    const d=ST.get(v.k); if(!d || !d.cams) return;
    for(const R of Object.values(d.read)) clearHours(R);
    for(const R of Object.values(d.read)) for(const P of Object.values(R.pages)) {P.blocked=true;P.msg={warn:true,text:'Schedules were checked or changed. Read again before saving; your draft has been kept.'};}
    // Match and settings now share one visible area. Refresh the loaded settings
    // for this unit after a check even while the results occupy that area.
    if(d.el?.closest(".sheet.open") && !d.busy){
      const dirty=Object.values(d.read[d.camId]?.pages||{}).some(P=>!same(P.o,P.w));
      if(!dirty) void readCam(v,d);
      else {d.msg={err:true,text:'Your unsaved draft has been kept. Read again to review the camera’s latest settings.'};draw(v,d);}
    }else {d.msg={err:true,text:'Read again for the latest settings after the schedule check.'};draw(v,d);}
  }
  return { box, invalidate, pause, destroy, busy:v=>!!ST.get(v.k)?.busy };
}
