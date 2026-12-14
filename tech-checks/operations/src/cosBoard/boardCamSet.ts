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
.camset .cs-f input[type=number],.camset .cs-f input[type=text],.camset .cs-f select,.camset input[type=time]{font:inherit;font-size:15px;padding:7px 9px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#0b0d12;color:inherit;color-scheme:dark;min-width:0;width:100%;box-sizing:border-box}
.camset .cs-rng{display:flex;gap:8px;align-items:center}.camset .cs-rng input[type=range]{flex:1;min-width:0;accent-color:var(--cos-lux,#d8bf8a)}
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
.camset .cs-pic{position:relative;width:100%;aspect-ratio:16/9;border-radius:10px;overflow:hidden;background:#05070a;margin:4px 0 8px;touch-action:manipulation}
.camset .cs-pic img{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}
.camset .cs-pic svg{position:absolute;inset:0;width:100%;height:100%}
.camset .cs-pic .cs-none{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:13px;opacity:.7;text-align:center;padding:10px}
.camset .cs-pic.drawing{outline:2px solid #f2c14e;cursor:crosshair}
.camset textarea{width:100%;box-sizing:border-box;min-height:140px;font:12px/1.4 ui-monospace,Menlo,monospace;background:#0b0d12;color:inherit;border:1px solid rgba(255,255,255,.18);border-radius:8px;padding:8px}
.camset details.cs-adv>summary{cursor:pointer;font-size:13px;opacity:.8;margin:8px 0 4px}
.camset .cs-recent{list-style:none;margin:6px 0 0;padding:0;font-size:13px}
.camset .cs-recent li{padding:5px 0;border-bottom:1px solid var(--cos-hair,rgba(255,255,255,.06))}
.camset .cs-clips{margin:0;padding-left:18px;font-size:13px}
@media (max-width:620px){.camset .cs-f{grid-template-columns:1fr}.camset .cs-day{grid-template-columns:1fr}}
`;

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
const ACT = { 24:"Play a voice warning", 25:"Flash the white light", 28:"Voice warning on a schedule", 29:"White light on a schedule" };
/* James, 14 Dec 2026 ("Fix both"): on the Helios 012 test the camera kept the white light on when only its switch (25) was
   turned off; it went off only with its schedule (29) off too. So the light switch moves its schedule with it. */
const LIGHT = 25, LIGHT_SCHED = 29;
const setAct = (a, on) => { a.Enabled = on ? 1 : 0; if(a.ActParam && "Enabled" in a.ActParam) a.ActParam.Enabled = a.Enabled; };
/** Flip one action's switch; the white light takes its schedule with it. */
export function flipAct(acts, a){
  setAct(a, !a.Enabled);
  const sched = a.ActID===LIGHT ? ((acts||[]).find(x=>x && x.ActID===LIGHT_SCHED) || null) : null;
  if(sched) setAct(sched, a.Enabled===1);
  return sched;
}

const clone = x => JSON.parse(JSON.stringify(x));
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const hhmm = t => String(t||"").slice(0,5);
const toSec = t => { const [a,b,c]=String(t||"0:0:0").split(":").map(Number); return (a||0)*3600+(b||0)*60+(c||0); };

export function makeCamSet(dep){
  const {h, toast, boldPaint, boldIcon, hooks} = dep;
  const ST = new Map();   // per unit
  const state = v => { if(!ST.has(v.k)) ST.set(v.k,{cams:null, camId:null, read:{}, busy:"", msg:null, el:null, body:null, open:{}}); return ST.get(v.k); };

  function box(v){
    if(!hooks || !hooks.camset || !hooks.desk || dep.can()!==true || !v.u || v.u.s!=="v" || v.mhOnly) return null;
    const d = state(v);
    if(!d.el){
      d.body = h("div",{class:"desk-body"});
      const sum = h("summary",null,h("span",{class:"ft",text:"Camera settings"}),h("span",{class:"fl",text:"Motion · intrusion · light · sound · schedules · picture"}));
      d.el = h("details",{class:"box fold desk camset",id:"cardCamSet"},sum,d.body);
      boldPaint(d.el, "Camera settings", sum);
      d.el.addEventListener("toggle",()=>{ if(d.el.open && !d.cams && !d.busy) loadCams(v,d); });
    }
    draw(v,d);
    return d.el;
  }
  async function run(v, d, label, job){
    if(d.busy) return; d.busy=label; d.msg={run:true, text:label}; draw(v,d);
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
      await readCam(v, d, true);
    });
  }
  async function readCam(v, d, inside){
    const go = async ()=>{
      const r = await hooks.camset.read(d.camId);
      if(!r.ok){ d.msg={err:true, text:r.error}; return; }
      const pages = {}; for(const p of r.data.pages) pages[p.key] = {page:p, o:clone(p.data), w:clone(p.data), msg:null, undo:null, arm:false, draw:null};
      d.read[d.camId] = {info:r.data, pages, at:Date.now()};
      dep.picture(d.camId).then(src=>{ const x=d.read[d.camId]; if(x){ x.pic=src||""; draw(v,d); } }).catch(()=>{});
    };
    if(inside) return go();
    return run(v, d, "Reading every setting from the camera…", go);
  }

  /* ---------- drawing ---------- */
  function draw(v, d){
    if(!d.body) return;
    const kids = [];
    const hero = h("div",{class:"dk-hero"},boldIcon("cam"),h("div",null,h("b",{text:"The camera's own settings, live"}),
      h("span",{text:"Change a setting, then tap Save twice. COS reads it back from the camera and keeps the old value for Undo."})));
    hero.firstChild.style.setProperty("--tone","#7fb3ff");
    kids.push(hero);
    if(d.cams && d.cams.length) kids.push(h("div",{class:"dk-cams",role:"group","aria-label":"Camera"},d.cams.map(c=>h("button",{class:"dk-cam",type:"button","aria-pressed":String(c.id===d.camId),disabled:!!d.busy,
      onclick:()=>{ if(d.camId!==c.id){ d.camId=c.id; d.msg=null; if(!d.read[c.id]) void readCam(v,d); else draw(v,d); } }},boldIcon("cam"),h("span",{title:c.name},c.name.replace(/^.*\/\s*/,"")||c.name)))));
    if(d.msg) kids.push(h("p",{class:"cs-msg "+(d.msg.err?"err":d.msg.run?"warn":"ok"),text:d.msg.text}));
    const R = d.camId && d.read[d.camId];
    if(R){
      const I = R.info;
      kids.push(h("div",{class:"cs-head"},h("b",{text:I.camera}),h("span",{text:[I.model, I.firmware && "firmware "+I.firmware].filter(Boolean).join(" · ")}),
        h("button",{class:"dk-go alt",type:"button",disabled:!!d.busy,onclick:()=>readCam(v,d)},"Read again")));
      const groups = [];
      for(const k of Object.keys(R.pages)){ const g=R.pages[k].page.group; if(!groups.includes(g)) groups.push(g); }
      for(const g of groups){
        const keys = Object.keys(R.pages).filter(k=>R.pages[k].page.group===g);
        const changed = keys.filter(k=>!same(R.pages[k].o, R.pages[k].w)).length;
        const det = h("details",{class:"cs-grp"});
        if(d.open[g]===true || (d.open[g]===undefined && g==="Motion")) det.open = true;
        det.addEventListener("toggle",()=>{ d.open[g]=det.open; });
        det.append(h("summary",null,h("span",{text:g}),h("small",{text:changed ? changed+" not saved" : groupLine(g, keys.map(k=>R.pages[k]))})),
          h("div",null, keys.map(k=>pageCard(v, d, R, R.pages[k]))));
        kids.push(det);
      }
      if(R.info.recent && R.info.recent.length){
        kids.push(h("h4",{text:"Changes made from COS"}), h("ul",{class:"cs-recent"}, R.info.recent.map(c=>h("li",{text:
          [new Date(c.at).toLocaleString("en-US",{timeZone:"America/Chicago",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}), labelOf(R, c.setting), c.ok?"saved":"camera refused", c.by].filter(Boolean).join(" · ")}))));
      }
    } else if(d.cams && d.cams.length && !d.busy){
      kids.push(h("button",{class:"dk-go",type:"button",onclick:()=>readCam(v,d)},"Read this camera's settings"));
    }
    d.body.replaceChildren(...kids);
  }
  const labelOf = (R, key) => (R.pages[key] && R.pages[key].page.label) || key;
  function groupLine(g, list){
    const on = x => x && x.w && typeof x.w==="object" && "Enabled" in x.w ? (x.w.Enabled ? "on" : "off") : null;
    const find = k => list.find(x=>x.page.key===k);
    if(g==="Motion") return "Motion "+(on(find("motion"))||"?");
    if(g.startsWith("Intrusion")) return "Intrusion "+(on(find("intrusion"))||"?");
    return list.length+" settings";
  }

  function pageCard(v, d, R, P){
    const el = h("div",{class:"cs-page"});
    const redraw = () => { const n = pageCard(v, d, R, P); el.replaceWith(n); };
    const dirty = !same(P.o, P.w);
    const head = h("h5",null,P.page.label,
      P.page.watchful ? h("span",{class:"cs-tag",text:"Watchful / Becklar",title:"Changing this changes when and how alarms reach monitoring."}) : null,
      !P.page.write ? h("span",{class:"cs-tag ro",text:"Read only"}) : null,
      dirty ? h("span",{class:"cs-dirty",text:"Not saved"}) : null);
    const ed = editor(P, R, () => { if(!el.querySelector(".cs-dirty") && !same(P.o, P.w)) head.append(h("span",{class:"cs-dirty",text:"Not saved"})); }, redraw);
    const acts = h("div",{class:"cs-acts"});
    if(P.page.write){
      const save = h("button",{class:"dk-go",type:"button",disabled:!!d.busy || !!P.saving},P.saving ? "Saving…" : P.arm ? "Tap again to save to the camera" : "Save");
      save.addEventListener("click",()=>{
        if(same(P.o, P.w)){ toast("Nothing changed on this setting."); return; }
        if(!P.arm){ P.arm=true; save.textContent="Tap again to save to the camera"; clearTimeout(P.armT); P.armT=setTimeout(()=>{ P.arm=false; if(save.isConnected) save.textContent="Save"; }, 5000); return; }
        P.arm=false; clearTimeout(P.armT); void saveIt(v, d, R, P, P.w, false, redraw);
      });
      acts.append(save);
      if(dirty) acts.append(h("button",{class:"dk-go alt",type:"button",onclick:()=>{ P.w=clone(P.o); P.msg=null; P.draw=null; redraw(); }},"Discard"));
      if(P.undo!=null) acts.append(h("button",{class:"dk-go alt",type:"button",disabled:!!P.saving,onclick:()=>saveIt(v, d, R, P, P.undo, true, redraw)},"Undo"));
    }
    el.append(head);
    if(P.page.watchful && P.page.write) el.append(h("p",{class:"note",text:"Monitoring depends on this. A change here changes when and how alarms reach Watchful and Becklar."}));
    el.append(ed, acts);
    if(P.msg) el.append(h("p",{class:"cs-msg "+(P.msg.err?"err":P.msg.warn?"warn":"ok"),text:P.msg.text}));
    el.append(advanced(P, redraw));
    return el;
  }
  async function saveIt(v, d, R, P, value, isUndo, redraw){
    P.saving=true; P.msg=null; redraw();
    try{
      const r = await hooks.camset.save(d.camId, P.page.key, value);
      if(!r.ok){ P.msg={err:true, text:r.error}; return; }
      const before = clone(P.o);
      P.o = clone(r.data.data); P.w = clone(r.data.data); P.draw=null;
      P.undo = isUndo ? null : (r.data.unchanged ? P.undo : clone(r.data.before ?? before));
      R.info.recent = r.data.recent || R.info.recent;
      P.msg = r.data.unchanged ? {text:"The camera already had this."} :
        r.data.matches ? {text:(isUndo ? "Put back. " : "Saved. ")+"The camera reads back the same."} :
        {warn:true, text:(isUndo ? "Put back" : "Saved")+", and the camera adjusted some values itself. What it has now is shown."};
      toast(isUndo ? "Put back on the camera." : "Saved to the camera.");
    } finally { P.saving=false; redraw(); draw(v, d); }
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
    if(/Link$/.test(k)) return linkEditor(w, R, touched, ro);
    if(k==="intrusionAreas") return areaEditor(P, R, (w.PolygonInfoList||[]).map((a,i)=>({name:"Area "+(i+1), item:a, pts:()=>a.PointList||[], set:pts=>{ a.PointList=pts; a.PointNum=pts.length; }})), touched, ro, redraw);
    if(k==="motionAreas") return areaEditor(P, R, (w.RECTAreas||[]).map((a,i)=>({name:"Area "+(i+1), item:a, pts:()=>(a.AreaInfoList&&a.AreaInfoList.PointList)||[], set:pts=>{ a.AreaInfoList.PointList=pts; a.AreaInfoList.PointNum=pts.length; }})), touched, ro, redraw);
    if(k==="hybridAreas") return areaEditor(P, R, [{name:"Area", item:w, pts:()=>w.PointList||[], set:pts=>{ w.PointList=pts; w.PointNum=pts.length; }}], touched, ro, redraw);
    if(k==="motionGrid") return h("div",null, form(w, touched, ro, ["Grid"]),
      h("p",{class:"note",text:"The grid itself is drawn in the camera's own web page for now. Motion areas (shapes) below can be drawn here."}));
    if(k==="video") return h("div",null,(w.VideoStreamInfos||[]).map((s,i)=>h("div",{class:"cs-sub"},h("b",{text:["Main stream (recorded)","Sub stream","Third stream"][i]||("Stream "+(i+1))}), form(s, touched, ro, ["ID"]))));
    if(k==="privacy") return h("div",null, h("p",{class:"note",text:(w.Num||0)+" privacy masks. Edit them under All values."}));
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
    const val = obj[key], name = NAMES[key] || key;
    let ctl;
    if(typeof val==="number" && SWITCH.test(key) && (val===0 || val===1)){
      ctl = h("button",{class:"cs-sw",type:"button",role:"switch","aria-checked":String(val===1),"aria-label":name,disabled:ro});
      ctl.addEventListener("click",()=>{ obj[key] = obj[key] ? 0 : 1; ctl.setAttribute("aria-checked", String(obj[key]===1)); touched(); });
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
  function planEditor(days, listKey, touched, ro, redraw){
    if(!Array.isArray(days) || !days.length) return h("p",{class:"note",text:"No week schedule on this page."});
    const used = s => s && s.Begin !== UNUSED && toSec(s.End) > toSec(s.Begin);
    const setAll = ranges => { for(const day of days){ const L=day[listKey]||[]; L.forEach((s,i)=>{ const r=ranges[i]; s.Begin=r?r[0]:UNUSED; s.End=r?r[1]:UNUSED; if("Enabled" in s) s.Enabled = r ? 1 : 0; }); } touched(); redraw(); };
    const presets = ro ? null : h("div",{class:"cs-acts"},
      h("button",{class:"cs-x",type:"button",onclick:()=>setAll([["00:00:00","23:59:59"]])},"All day, every day"),
      h("button",{class:"cs-x",type:"button",onclick:()=>setAll([["00:00:00","06:00:00"],["18:00:00","23:59:59"]])},"Nights 6 PM – 6 AM"),
      h("button",{class:"cs-x",type:"button",onclick:()=>setAll([])},"Off every day"),
      h("button",{class:"cs-x",type:"button",onclick:()=>{ const mon=(days.find(x=>x.ID===1)||days[0])[listKey]||[]; for(const day of days){ (day[listKey]||[]).forEach((s,i)=>{ const m=mon[i]; if(m){ s.Begin=m.Begin; s.End=m.End; if("Enabled" in s) s.Enabled=m.Enabled; } }); } touched(); redraw(); }},"Copy Monday to every day"));
    const rows = days.slice().sort((a,b)=>(a.ID||0)-(b.ID||0)).map(day=>{
      const L = day[listKey] || [];
      const bar = h("div",{class:"cs-bar"}, L.filter(used).map(s=>{ const a=toSec(s.Begin)/864, b=toSec(s.End)/864; const i=h("i"); i.style.left=a+"%"; i.style.width=Math.max(.5,b-a)+"%"; return i; }));
      const slots = h("div",{class:"cs-slots"}, L.map((s,i)=>{
        if(!used(s)) return null;
        const a = h("input",{type:"time",value:hhmm(s.Begin),disabled:ro,"aria-label":DAY[day.ID]+" from"});
        const b = h("input",{type:"time",value:hhmm(s.End)==="23:59"?"23:59":hhmm(s.End),disabled:ro,"aria-label":DAY[day.ID]+" to"});
        a.addEventListener("change",()=>{ s.Begin=(a.value||"00:00")+":00"; touched(); redraw(); });
        b.addEventListener("change",()=>{ s.End=b.value==="23:59" ? "23:59:59" : (b.value||"23:59")+":00"; touched(); redraw(); });
        return h("span",{class:"cs-slot"}, a, "–", b, ro ? null : h("button",{class:"cs-x",type:"button","aria-label":"Remove",onclick:()=>{ s.Begin=UNUSED; s.End=UNUSED; if("Enabled" in s) s.Enabled=0; touched(); redraw(); }},"✕"));
      }), ro ? null : (L.some(s=>!used(s)) ? h("button",{class:"cs-x",type:"button",onclick:()=>{ const s=L.find(x=>!used(x)); s.Begin="08:00:00"; s.End="17:00:00"; if("Enabled" in s) s.Enabled=1; touched(); redraw(); }},"+ Add time") : null),
        L.some(used) ? null : h("span",{class:"note",text:"Off all day"}));
      return h("div",{class:"cs-day"}, h("b",{text:DAY[day.ID] || ("Day "+day.ID)}), h("div",null, bar, slots));
    });
    return h("div",null, presets, rows);
  }

  /* What an alarm sets off: a switch for each; the voice warning picks its clip and count, the light its flash time and
     brightness. */
  function linkEditor(w, R, touched, ro){
    const acts = Array.isArray(w.Actions) ? w.Actions : [];
    if(!acts.length) return h("p",{class:"note",text:"This alarm sets nothing off on the camera."});
    const clips = R.pages.clips && R.pages.clips.o && Array.isArray(R.pages.clips.o.FileInfoList) ? R.pages.clips.o.FileInfoList : [];
    const sws = new Map();
    const sched = acts.find(x=>x && x.ActID===LIGHT_SCHED);
    const rows = acts.map(a=>{
      const name = ACT[a.ActID] || ("Linked action #"+a.ActID);
      const sw = h("button",{class:"cs-sw",type:"button",role:"switch","aria-checked":String(a.Enabled===1),"aria-label":name,disabled:ro});
      sws.set(a.ActID, sw);
      sw.addEventListener("click",()=>{
        const moved = flipAct(acts, a); sw.setAttribute("aria-checked", String(a.Enabled===1));
        if(moved){ const s2=sws.get(LIGHT_SCHED); if(s2) s2.setAttribute("aria-checked", String(moved.Enabled===1)); }
        touched(); });
      const extra = [];
      if(a.ActParam && a.ActID===24){
        const sel = h("select",{disabled:ro,"aria-label":"Voice clip"}, clips.map(c=>h("option",{value:String(c.ID),selected:c.ID===a.ActParam.AudioFileID},String(c.FileName||"Clip "+c.ID).replace(/\.pcm$/i,""))));
        if(!clips.length) sel.append(h("option",{value:String(a.ActParam.AudioFileID),selected:true},"Clip "+a.ActParam.AudioFileID));
        sel.addEventListener("change",()=>{ a.ActParam.AudioFileID=Number(sel.value); touched(); });
        extra.push(h("label",{class:"cs-f"},h("span",{text:"Voice clip"}),sel), field(a.ActParam, "WarnCount", touched, ro));
      } else if(a.ActParam && a.ActID===25){
        extra.push(field(a.ActParam, "Interval", touched, ro), field(a.ActParam, "Luminance", touched, ro));
        if(sched) extra.push(h("p",{class:"note",text:"Turns its schedule on or off with it. The camera keeps the light on while the schedule is on."}));
      } else if(a.ActParam && a.ActID===28){
        extra.push(field(a.ActParam, "TimeMode", touched, ro), h("p",{class:"note",text:"Its times and clips are under All values."}));
      }
      return h("div",{class:"cs-sub"}, h("label",{class:"cs-f"},h("span",{text:name}),sw), extra);
    });
    return h("div",null, h("p",{class:"note",text:"Numbered actions are the camera's own; leave them as they are unless you know what they do (some send the alarm to monitoring)."}), rows);
  }

  /* Areas drawn on the camera's picture: points run 0 to 9999 across and down. Pick an area, tap "Draw", tap the corners
     on the picture, then "Finish". */
  function areaEditor(P, R, areas, touched, ro, redraw){
    if(!areas.length) return h("p",{class:"note",text:"No areas on this page."});
    P.sel = Math.min(P.sel||0, areas.length-1);
    const A = areas[P.sel];
    const pic = h("div",{class:"cs-pic"+(P.draw?" drawing":"")});
    if(R.pic) pic.append(h("img",{src:R.pic,alt:"Camera picture"}));
    else pic.append(h("div",{class:"cs-none",text:R.pic===""?"No picture of this camera yet. The shapes still save.":"Loading the camera's picture…"}));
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
      const rc=pic.getBoundingClientRect();
      const X=Math.max(0,Math.min(9999,Math.round((ev.clientX-rc.left)/rc.width*9999))), Y=Math.max(0,Math.min(9999,Math.round((ev.clientY-rc.top)/rc.height*9999)));
      if(P.draw.length<10){ P.draw.push({X,Y}); redraw(); } else toast("Ten corners at most.");
    });
    const pick = areas.length>1 ? h("div",{class:"dk-cams",role:"group","aria-label":"Area"}, areas.map((a,i)=>h("button",{class:"dk-cam",type:"button","aria-pressed":String(i===P.sel),disabled:!!P.draw,onclick:()=>{ P.sel=i; redraw(); }},a.name))) : null;
    const tools = ro ? null : h("div",{class:"cs-acts"},
      P.draw ? [
        h("span",{class:"note",text:"Tap the corners on the picture ("+P.draw.length+" so far)."}),
        h("button",{class:"dk-go",type:"button",onclick:()=>{ if(P.draw.length<3){ toast("Tap at least three corners."); return; } A.set(P.draw.map(p=>({X:p.X,Y:p.Y}))); if("Enabled" in A.item) A.item.Enabled=1; P.draw=null; touched(); redraw(); }},"Finish"),
        h("button",{class:"cs-x",type:"button",onclick:()=>{ P.draw.pop(); redraw(); }},"Undo corner"),
        h("button",{class:"cs-x",type:"button",onclick:()=>{ P.draw=null; redraw(); }},"Cancel")]
      : [h("button",{class:"dk-go alt",type:"button",onclick:()=>{ P.draw=[]; redraw(); }},"Draw "+A.name.toLowerCase()),
         A.pts().length ? h("button",{class:"cs-x",type:"button",onclick:()=>{ A.set([]); if("Enabled" in A.item) A.item.Enabled=0; touched(); redraw(); }},"Clear "+A.name.toLowerCase()) : null]);
    return h("div",null, pick, pic, tools, h("div",{class:"cs-sub"},h("b",{text:A.name}), form(A.item, touched, ro, ["ID","PointNum","PointList","AreaInfoList","DetectTargetList","Num","RECTArea"])));
  }
  function clipsList(w){
    const list = Array.isArray(w.FileInfoList) ? w.FileInfoList : [];
    return list.length ? h("ol",{class:"cs-clips"}, list.map(c=>h("li",{text:String(c.FileName||"Clip "+c.ID).replace(/\.pcm$/i,"")}))) : h("p",{class:"note",text:"No voice clips on this camera."});
  }
  /* Every value of the page, as the camera holds it, editable as text. */
  function advanced(P, redraw){
    const det = h("details",{class:"cs-adv"});
    const ta = h("textarea",{spellcheck:"false","aria-label":"All values",readonly:!P.page.write || null});
    det.append(h("summary",{text:"All values"+(P.page.write?" (edit as text)":"")}), ta);
    det.addEventListener("toggle",()=>{ if(det.open) ta.value = JSON.stringify(P.w, null, 1); });
    if(P.page.write) ta.addEventListener("change",()=>{
      try{ P.w = JSON.parse(ta.value); P.msg=null; redraw(); }
      catch(_){ P.msg={err:true, text:"That text is not valid. Nothing changed."}; redraw(); }
    });
    return det;
  }

  return { box };
}
