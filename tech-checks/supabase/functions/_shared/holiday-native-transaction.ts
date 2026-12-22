// Native Alibi candidate core. The adapter must bind the exact approved
// camera and serialize all writers to that camera with a durable lease.
// No network, credentials, or cron changes are performed by this module.
import * as M from "../cos-match-watchful/match.ts";
import { due, type Window } from "./holiday-approved-window.ts";
import { priorityIdentity, type PriorityScope } from "./holiday-priority-field-policy.ts";
export type Identity={camera:number; product:string; serial:string; model:string; port:number; unit:string};
export type Page="intrusionPlan"|"intrusionLink";
export type Pages=Record<Page,unknown>;
export type Snapshot={identity:Identity; placement:string; verified:boolean; at:number; pages:Pages; legacy:unknown; ruleEnabled:unknown; disarmMode:unknown; caps:unknown};
export type Prepared={identity:Identity; window:Window; normal:M.Armed; holiday:M.Armed; baseline:Pages; legacy:unknown; target:Pages; warnings:("sound"|"light")[]; scope?:"shop058"|"priorityField";priority?:PriorityScope};
const clone=structuredClone;
const ALL_DAY:M.Armed=Object.fromEntries(Array.from({length:7},(_,d)=>[String(d),["00:00:00-23:59:59"]]));
function hold(s:string):never {throw new Error("HOLD: "+s)}
export const SHOP058={unit:"SOLARSPOTTER 058",product:"2300347",project:"01a231e7-ce52-73f1-b3da-17cf91af2050",zone:"America/Chicago",site:"Solar Spotter 058 Test",cameras:[39,38,37]} as const;
function shopIdentity(i:Identity,w:Window){
  return i.unit===SHOP058.unit && i.product===SHOP058.product && SHOP058.cameras.some(c=>c===i.camera) &&
    w.project===SHOP058.project && w.zone===SHOP058.zone && w.end-w.start===30*60_000;
}
function sameIdentity(expected:Identity,r:Snapshot,now:number,scope?:"shop058"|"priorityField") {
  return r.placement===(scope==="shop058"?"SHOP":"FIELD") && r.verified===true && expected.product.length>0 &&
    expected.serial.length>0 && expected.model.length>0 && expected.unit.length>0 &&
    Number.isInteger(expected.camera) && Number.isInteger(expected.port) && expected.port>0 &&
    M.same(expected,r.identity) && Number.isFinite(r.at) && r.at<=now && now-r.at<=5*60_000;
}
function verified(p:Prepared,r:Snapshot,normal:boolean,now:number) {
  const hours=normal?p.normal:p.holiday, target=normal?p.baseline:p.target;
  const priority=p.scope==="priorityField";
  const skipWarningSchedule=priority&&(normal||p.priority?.warningPolicy==="intrusion_only");
  return sameIdentity(p.identity,r,now,p.scope) && M.enabled(r.ruleEnabled)===true &&
    [0,"0"].includes(r.disarmMode as number|string) && M.enabled((r.pages.intrusionPlan as any)?.Enabled)===true &&
    M.same(r.pages.intrusionPlan,target.intrusionPlan) && M.matches("intrusion",r.pages.intrusionPlan,hours) &&
    ((normal||priority&&p.priority?.warningPolicy==="intrusion_only")?M.same(r.pages.intrusionLink,target.intrusionLink):M.warningPaddingEquivalent(r.pages.intrusionLink,target.intrusionLink)) &&
    (skipWarningSchedule||!p.warnings.length||M.outputsMatch(r.pages.intrusionLink,hours)) &&
    (skipWarningSchedule||p.warnings.every(k=>M.warningOn(r.pages.intrusionLink,k)===true)) &&
    M.legacyMatches(r.legacy,hours) && (!normal||M.same(r.legacy,p.legacy));
}
/** Prepare only from verified normal settings, never a historical already-modified baseline.
 * Unsupported/missing or disabled supported warnings are held, not silently changed. */
export function prepare(identity:Identity,r:Snapshot,normal:M.Armed,window:Window,now:number):Prepared {
  return prepareScoped(identity,r,normal,window,now);
}
/** Separate shop policy. Not an authorization to call a device. */
export function prepareShop058(identity:Identity,r:Snapshot,normal:M.Armed,window:Window,now:number):Prepared {
  if(!shopIdentity(identity,window)) hold("outside exact 058 SHOP scope");
  return prepareScoped(identity,r,normal,window,now,"shop058");
}
/** Separate priority Field policy. Caller must persist the full original and
 * authenticated exact owner approval (including warning policy), not a fingerprint.
 * Cannot be passed to the existing production Field executor. */
export function preparePriorityField(identity:Identity,r:Snapshot,normal:M.Armed,window:Window,now:number,a:PriorityScope):Prepared {
  if(!priorityIdentity(identity,window,a)||!sameIdentity(identity,r,now,"priorityField")||now>=window.end)
    hold("exact priority Field identity or timing not verified");
  const h=M.build("intrusion",r.pages.intrusionPlan,ALL_DAY);
  if(!h.ok) hold("native intrusion plan unsupported");
  // Confirm supported capabilities and original warning switch states, but do not
  // require a currently disabled warning to be enabled in the normal baseline.
  const hWarnings=M.buildWarningMatch(r.pages.intrusionLink,ALL_DAY,identity.model,r.identity.model,r.caps);
  if(!hWarnings.ok||hWarnings.missing.length) hold("priority warning capability not verified");
  const supported=(["sound","light"] as const).filter(k=>!hWarnings.unsupported.includes(k));
  if(supported.some(k=>M.warningOn(r.pages.intrusionLink,k)===null))hold("original warning switch unknown");
  const p:Prepared={identity:clone(identity),scope:"priorityField",priority:clone(a),window:clone(window),
    normal:clone(normal),holiday:clone(ALL_DAY),baseline:clone(r.pages),legacy:clone(r.legacy),
    target:{intrusionPlan:clone(h.data),intrusionLink:clone(a.warningPolicy==="enable_supported"?hWarnings.data:r.pages.intrusionLink)},
    warnings:a.warningPolicy==="enable_supported"?supported:[]};
  if(!verified(p,r,true,now))hold("original intrusion/native/legacy settings not verified");
  return p;
}
function prepareScoped(identity:Identity,r:Snapshot,normal:M.Armed,window:Window,now:number,scope?:"shop058"|"priorityField"):Prepared {
  if (!sameIdentity(identity,r,now,scope)||!Number.isFinite(window.start)||!Number.isFinite(window.end)||window.start>=window.end||now>=window.end)
    hold("exact "+(scope==="shop058"?"SHOP":"FIELD")+" identity or timing not verified");
  const normalWarning=M.buildWarningMatch(r.pages.intrusionLink,normal,identity.model,r.identity.model,r.caps);
  const holidayWarning=M.buildWarningMatch(r.pages.intrusionLink,ALL_DAY,identity.model,r.identity.model,r.caps);
  if(!normalWarning.ok||!holidayWarning.ok||normalWarning.missing.length||holidayWarning.missing.length||
      normalWarning.activate.length||holidayWarning.activate.length) hold("warning capability or normal switches not verified");
  const h=M.build("intrusion",r.pages.intrusionPlan,ALL_DAY);
  if(!h.ok) hold("native intrusion plan unsupported");
  const warnings=(["sound","light"] as const).filter(k=>!normalWarning.unsupported.includes(k));
  const p:Prepared={identity:clone(identity),window:clone(window),normal:clone(normal),holiday:clone(ALL_DAY),baseline:clone(r.pages),legacy:clone(r.legacy),
    target:{intrusionPlan:clone(h.data),intrusionLink:clone(holidayWarning.data)},warnings};
  if(scope) p.scope=scope;
  if(!verified(p,r,true,now)) hold("original native, warning or legacy hours do not match Watchful exactly");
  return p;
}
type State="normal"|"holiday"|"both"|"unknown";
function state(p:Prepared,k:Page,v:unknown):State {
  const n=M.same(v,p.baseline[k]), h=k==="intrusionLink"?M.warningPaddingEquivalent(v,p.target[k]):M.same(v,p.target[k]);
  return n&&h?"both":n?"normal":h?"holiday":"unknown";
}
export type Journal={attempted:Page[]; applied:Page[]; restored:Page[]; error:string|null; restoreErrors:string[]};
export type Adapter={
  now():number;
  /** Read with fresh connection, exact device identity, no cached settings. */
  read(fresh:boolean):Promise<Snapshot>;
  /** Atomically durable immutable baseline + lease + independent restore enabled. */
  restoreArmed(p:Prepared):Promise<boolean>;
  /** Fresh independent calendar verification of the approved Armed event. */
  calendarVerified(p:Prepared):Promise<boolean>;
  /** Persist attempts before writes, with current exclusive revision/lease. */
  persist(j:Journal):Promise<void>;
  /** Compare full current page immediately before one PUT. No blind retries.
   * Enforce latest start/end, lease and exact identity at the write boundary. */
  write(k:Page,expected:unknown,target:unknown,phase:"apply"|"restore",p:Prepared):Promise<void>;
};
const order:Page[]=["intrusionPlan","intrusionLink"];
/** Caller may not mark a run active or restored until this returns and an
 * independent server read of every camera is recorded. Preserve historic error. */
export async function execute(p:Prepared,j:Journal,a:Adapter,phase:"apply"|"restore"):Promise<"active"|"restored"|"held"> {
  if(p.scope!==undefined) return "held";
  return executeScoped(p,j,a,phase);
}
export async function executeShop058(p:Prepared,j:Journal,a:Adapter,phase:"apply"|"restore"):Promise<"active"|"restored"|"held"> {
  if(p.scope!=="shop058"||!shopIdentity(p.identity,p.window)) return "held";
  return executeScoped(p,j,a,phase);
}
/** The adapter's calendarVerified must independently call exactPriorityWindow
 * with the immutable approved scope; no anonymous or live route is installed. */
export async function executePriorityField(p:Prepared,j:Journal,a:Adapter,phase:"apply"|"restore"):Promise<"active"|"restored"|"held"> {
  if(p.scope!=="priorityField"||!p.priority||!priorityIdentity(p.identity,p.window,p.priority))return "held";
  return executeScoped(p,j,a,phase);
}
export function verifyPriorityField(p:Prepared,r:Snapshot,normal:boolean,now:number):boolean{
  return p.scope==="priorityField"&&!!p.priority&&priorityIdentity(p.identity,p.window,p.priority)&&verified(p,r,normal,now);
}
/** Independent fresh server readback, including exact original legacy pages. */
export function verifyShop058(p:Prepared,r:Snapshot,normal:boolean,now:number):boolean {
  return p.scope==="shop058" && shopIdentity(p.identity,p.window) && verified(p,r,normal,now);
}
async function executeScoped(p:Prepared,j:Journal,a:Adapter,phase:"apply"|"restore"):Promise<"active"|"restored"|"held"> {
  const fails=(e:unknown)=>String((e as Error)?.message??e).slice(0,300);
  const attempted=()=>j.attempted.length>0;
  const unchanged=M.same(p.baseline,p.target);
  const completedWithoutWrites=unchanged&&j.applied.length===order.length;
  const restoreDue=()=>due("restore",a.now(),p.window,attempted()||completedWithoutWrites,!!j.error);
  if(phase==="apply"?!due("apply",a.now(),p.window,attempted(),!!j.error):!restoreDue()) return "held";
  if(phase==="apply" && (!await a.restoreArmed(p)||!await a.calendarVerified(p))) return "held";
  for(const k of phase==="apply"?order:[...order].reverse()) {
    try{
      const r=await a.read(false);
      if(!sameIdentity(p.identity,r,a.now(),p.scope)) hold("identity changed");
      const s=state(p,k,r.pages[k]);
      if(s==="unknown") hold("unrelated edit; not overwriting "+k);
      if(phase==="apply"){
        if(!due(phase,a.now(),p.window,attempted(),!!j.error)||!await a.restoreArmed(p)||!await a.calendarVerified(p)) hold("window closed, calendar unverified or restore unarmed");
        if(s==="holiday"&&!j.attempted.includes(k)) hold("holiday page not written by this run");
        if(s==="normal"){
          if(j.attempted.includes(k)) hold("prior write outcome uncertain; no blind retry");
          j.attempted.push(k);await a.persist(clone(j));
          if(!due(phase,a.now(),p.window,true,!!j.error)) hold("window closed before write");
          await a.write(k,r.pages[k],p.target[k],phase,p);
        }
      }else if(s==="holiday"){
        if(!j.attempted.includes(k)) hold("holiday page not owned by this run");
        await a.write(k,r.pages[k],p.baseline[k],phase,p);
      }
      const after=await a.read(false), v=state(p,k,after.pages[k]);
      if(!sameIdentity(p.identity,after,a.now(),p.scope) ||
        (phase==="apply" ? !["holiday","both"].includes(v) : !M.same(after.pages[k],p.baseline[k])))
        hold("page readback mismatch "+k);
      const arr=phase==="apply"?j.applied:j.restored;
      if(!arr.includes(k)) arr.push(k);
      await a.persist(clone(j));
    }catch(e){
      if(phase==="apply"){j.error=fails(e);await a.persist(clone(j));return "held";}
      j.restoreErrors.push(fails(e));await a.persist(clone(j));
    }
  }
  let independent=false;
  try { independent=verified(p,await a.read(true),phase==="restore",a.now()) && (phase==="restore"||await a.calendarVerified(p)); } catch { independent=false; }
  if(!independent){
    if(phase==="apply") j.error="independent native/legacy verification failed";
    else j.restoreErrors.push("independent exact normal verification failed");
    await a.persist(clone(j));return "held";
  }
  return phase==="apply"&&!j.error&&due(phase,a.now(),p.window,attempted(),false)?"active":
    phase==="restore"&&!j.restoreErrors.length&&restoreDue()?"restored":"held";
}
