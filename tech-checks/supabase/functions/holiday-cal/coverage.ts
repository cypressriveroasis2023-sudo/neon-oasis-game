// Read-only reconciliation of exact saved channel schedule evidence; never modifies a device.
import {centralMs, isHandUnit, planChannel, windowsFor} from "../cos-match-watchful/holiday.ts";

type Row = Record<string, any>;
export type TargetState = "verified" | "attention" | "pending" | "restored";
export type Target = {key: string; unit: string; name: string; channel: number; state: TargetState; reason: string; verified_at: string | null; restored_at: string | null};
const when = (s: unknown) => Date.parse(String(s ?? ""));
const local = (s: unknown) => String(s ?? "").replace(" ", "T").slice(0, 19);
const equalLocal = (a: unknown, b: unknown) => {const x = local(a), y = local(b); return !!x && !!y && x.slice(0,16) === y.slice(0,16) && (x.slice(16) || ":00") === (y.slice(16) || ":00");};
const key = (id: unknown, ch: number) => String(id) + ":" + ch;
const activeRecord = (d: Row) => d.activation_state === "active" && d.monitoring_enabled === true && !d.do_not_use;
const recorder = (d: Row) => /^ALI-NR/i.test(String(d.device_model ?? ""));
const direct = (d: Row) => d.source === "vigilant_control_center" && d.device_type === "IPC";
export const BAD_OUTCOMES = ["held","failed","unreachable","login_failed","login_skipped","not_verified","written_NOT_verified","not_reached","not_attempted","login_wait","login_gave_up"];
const badOutcomes = new Set(BAD_OUTCOMES);
const channelOfEvent = (e: Row) => {const m = /^channel (\d+)(?:[:;]|\b)/i.exec(String(e.detail ?? "")); return m ? Number(m[1]) : null;};

export function reconcileSite(h: Row, site: Row, own: Row | null, data: {plans: Row[]; devices: Row[]; roster: Row[]; watchful: Row[]; events: Row[]; bindings: Row[]; complete: boolean; duplicateUnits: Set<string>; now: number}) {
  const choice = site.answer?.choice;
  if (!choice || choice === "normal" || site.status === "removed") return null;
  const wins = windowsFor(h, choice, own).map(w => ({...w, s: centralMs(w.start), e: centralMs(w.end)})).filter(w=>Number.isFinite(w.s) && w.e>w.s);
  const now = data.now;
  const approvedAt = Math.max(0, ...[site.answer?.at, own?.created_at, h.approved_at].map(when).filter(Number.isFinite));
  const current = wins.find(w=>now>=w.s-30*60000 && now<w.e);
  const prior = [...wins].reverse().find(w=>w.e<=now);
  const future = wins.find(w=>w.s-30*60000>now);
  const w = current ?? prior ?? future;
  const phase = !w ? "unknown" : current ? "active" : prior ? "ended" : "future";
  const bindings = data.bindings.filter(b=>b.site_label===site.site);
  const binding = bindings.length === 1 && bindings[0].confirmed === true ? bindings[0] : null;
  const events = data.watchful.filter(e=>e.site_label===site.site);
  const latest = events[0];
  // Watchful 'kept' is based on an exact enabled, Armed calendar event read. An 'added' write response is not readback.
  const sameRun = latest?.run_id != null ? events.filter(e=>e.run_id===latest.run_id) : [];
  const wf = w && binding ? sameRun.find(e=>e.action==="kept" && e.choice===choice && String(e.watchful_project_id)===String(binding.watchful_project_id) && equalLocal(e.start_local,w.start) && equalLocal(e.end_local,w.end)) : null;
  const wfBad = sameRun.some(e=>["failed","held","would_add","would_remove","no_watchful_site"].includes(e.action));
  const watchful = !!wf && !wfBad && data.complete ? {matched:true, at:wf.observed_at, reason:"Exact armed holiday entry read from Watchful."} : {matched:false,at:null,reason: !binding ? "No single confirmed Watchful site." : wfBad ? "Latest Watchful check has an exception." : "Exact approved window has no saved Watchful readback."};
  const byUnit = [...new Set<string>(site.units ?? [])];
  const targets: Target[] = [], unknown: {unit:string; reason:string}[] = [], manual: string[] = [];
  const seen = new Set<string>();
  for (const unit of byUnit) {
    if (isHandUnit(unit)) {manual.push(unit); continue;}
    if (data.duplicateUnits.has(unit)) {unknown.push({unit,reason:"Unit is assigned to more than one holiday site."});continue;}
    const devs = data.devices.filter(d=>d.unit_key===unit && activeRecord(d));
    const plans = data.plans.filter(p=>p.unit_key===unit && planChannel(p.rule_path)!==null);
    const candidates = new Map<string,{d:Row; ch:number; p:Row|null}>();
    for(const d of devs) {
      if(direct(d)) candidates.set(key(d.id,0),{d,ch:0,p:null});
      if(recorder(d)) {
        const rs = data.roster.filter(r=>Number(r.recorder)===Number(d.id) && r.unit_key===unit && r.placement==="FIELD" && Number.isInteger(Number(r.channel)) && Number(r.channel)>0);
        for(const r of rs) candidates.set(key(d.id,Number(r.channel)),{d,ch:Number(r.channel),p:null});
        const ps = plans.filter(p=>Number(p.camera_device_id)===Number(d.id) && Number(planChannel(p.rule_path))>0);
        if(!rs.length) unknown.push({unit,reason:"Recorder channel roster not independently accounted for."});
        if(!rs.length && !ps.length) continue;
      }
    }
    for(const p of plans) {
      const id=Number(p.camera_device_id), ch=planChannel(p.rule_path)!;
      const d=devs.find(x=>Number(x.id)===id && (ch===0?direct(x):recorder(x)));
      if(!d) {unknown.push({unit,reason:"Saved camera target no longer maps to an active monitored device."});continue;}
      const k=key(id,ch);
      if(candidates.get(k)?.p) {unknown.push({unit,reason:"Duplicate exact channel plan."});continue;}
      candidates.set(k,{d,ch,p});
    }
    if(!candidates.size) unknown.push({unit,reason:"No exact eligible camera/channel targets available."});
    for(const [k,{d,ch,p}] of candidates) {
      if(seen.has(k)) {unknown.push({unit,reason:"Duplicate camera/channel identity."});continue;} seen.add(k);
      const a=when(p?.applied_at), r=when(p?.restored_at), earlier=w ? w.s-30*60000 : Infinity;
      const activeProof=!!w && !!p && p.applied_verified===true && a>=Math.max(earlier,approvedAt) && a<w!.e && (!Number.isFinite(r)||r<a) && a<=now;
      const restoreProof=!!p && p.restored_verified===true && !!w && Number.isFinite(r) && r>=w.e && r>=a && r<=now;
      const failure = data.events.find(e=>Number(e.camera_device_id)===Number(d.id) && e.unit_key===unit && (ch===0 || channelOfEvent(e)===ch || channelOfEvent(e)===null) && badOutcomes.has(e.outcome) && when(e.observed_at)>Math.max(Number.isFinite(a)?a:0, Number.isFinite(r)?r:0,earlier) && when(e.observed_at)<=now);
      let state:TargetState="attention", reason="No saved 24/7 schedule readback since the current approved window.";
      if(phase==="future") {state="pending";reason="Approved window has not started.";}
      else if(failure) reason=String(failure.detail || failure.outcome).slice(0,180);
      else if(phase==="ended" && restoreProof && data.complete){state="restored";reason="Normal schedule readback saved after window ended.";}
      else if(phase==="ended") reason="Holiday window ended; normal schedule restoration is not verified.";
      else if(activeProof && watchful.matched && data.complete){state="verified";reason="Saved camera readback and exact approved Watchful window match.";}
      else if(activeProof) reason=watchful.reason;
      else if(p?.last_error) reason=String(p.last_error).slice(0,180);
      targets.push({key:k,unit,name:String(d.device_name||unit)+(ch? " · camera "+ch:""),channel:ch,state,reason,verified_at:activeProof?p!.applied_at:null,restored_at:restoreProof?p!.restored_at:null});
    }
  }
  if(!byUnit.length)unknown.push({unit:"No unit",reason:"No units assigned to this holiday site."});
  return {phase,window:w?{start:w.start,end:w.end}:null,watchful,targets,unknown,manual,complete:data.complete};
}

export function totalsFor(sites: Array<{coverage?: ReturnType<typeof reconcileSite>}>) {
 const unknownUnits=new Set<string>(), manualUnits=new Set<string>();
 const result={expected:0,verified:0,attention:0,pending:0,restored:0,unknownUnits:0,manualUnits:0,sitesComplete:0,sitesNotComplete:0};
 for(const s of sites){const c=s.coverage;if(!c)continue;
   result.expected+=c.targets.length;for(const t of c.targets)result[t.state]++;
   c.unknown.forEach(x=>unknownUnits.add(x.unit));c.manual.forEach(x=>manualUnits.add(x));
   if(c.complete && c.targets.length && !c.unknown.length && !c.manual.length && c.targets.every(t=>t.state==="verified"||t.state==="restored"))result.sitesComplete++;else result.sitesNotComplete++;
 }
 result.unknownUnits=unknownUnits.size;result.manualUnits=manualUnits.size;
 return result;
}
