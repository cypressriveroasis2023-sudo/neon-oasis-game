// Isolated *draft* server coordinator. No HTTP handler, credentials, live
// transport, cron or release switch is installed by importing this module.
// The production FIELD/Auto approval and worker are intentionally not involved.
import * as N from "./holiday-native-transaction.ts";
import * as W from "./holiday-approved-window.ts";
import * as M from "../cos-match-watchful/match.ts";

const S=N.SHOP058, clone=structuredClone;
type BoundCamera={identity:N.Identity;connectionRevision:string};
export type Inventory={at:number;verified:boolean;product:string;unit:string;placement:string;placementHeld:boolean;
  productBindings:string[];cameras:BoundCamera[]};
export type Calendar={at:number;verified:boolean;project:string;site:string;calendarId:string;zone:string;mode:string;
  rawWeek:unknown;normal:M.Armed;events:W.CalendarEvent[]};
export type Request={runId:string;product:string;unit:string;cameraIds:number[];project:string;zone:string;startLocal:string;endLocal:string};
export type Preview={request:Request;createdAt:number;window:W.Window;calendar:Calendar;bindings:BoundCamera[];
  prepared:N.Prepared[];event:Omit<W.CalendarEvent,"id">;digest:string};
export type OwnerProof={actorId:string;role:"owner";verified:true;runId:string;digest:string;approvedAt:number};
export type Phase="preview"|"queued"|"applying"|"active"|"restoring"|"restored"|"held"|"needs_attention";
export type ReadReceipt={at:number;camera:N.Snapshot;verified:boolean};
export type Run={preview:Preview;approval:OwnerProof|null;phase:Phase;calendarAttempted:boolean;eventId:string|null;
  calendarRemoved:boolean;calendarRemovalAttempted:boolean;restoreAttempts:Record<number,N.Page[]>;cameraRecords:Record<number,N.Journal>;error:string|null;restoreErrors:string[];
  activeAt:number|null;restoreStartedAt:number|null;restoredAt:number|null;
  leaseRecoveries:{at:number;priorLease:string;priorRevision:number;evidenceId:string}[];
  holidayReads:Record<number,ReadReceipt>;normalReads:Record<number,ReadReceipt>;holidayCalendar:Calendar|null;normalCalendar:Calendar|null;
  independentRead:{at:number;cameraIds:number[];calendarExact:boolean}|null};
export type Claim={run:Run;lease:string;revision:number};
/** Private durable store contract. Implementations must serialize the entire
 * shop and competing writers, enforce immutable preview/approval, CAS every save,
 * and never transfer a write lease while a request may still be in flight.
 * releaseEnabled is false unless separately enabled by authorized server code.
 * No implementation should use client-supplied approval, identities or receipts. */
export interface Store{
  insertPreview(p:Preview):Promise<void>;
  load(runId:string):Promise<Run|null>;
  approve(runId:string,proof:OwnerProof):Promise<void>;
  claim(runId:string,phase:"apply"|"restore",now:number):Promise<Claim|null>;
  save(claim:Claim):Promise<void>; // increments claim.revision only after durable CAS
  release(claim:Claim):Promise<void>;
  fence(claim:Claim,phase:"apply"|"restore"):Promise<boolean>;
  releaseEnabled():Promise<boolean>;
  independentRestoreReady(runId:string,end:number):Promise<boolean>;
}
export type Fence=()=>Promise<void>;
/** Trusted server transport only. It must acquire the common writer fence,
 * verify exact binding + connection revision and compare the complete expected
 * page/calendar immediately before ONE request, invoking fence last. On timeout
 * it must retain the outstanding request hold until genuinely quiescent; no
 * blind retries. A fresh read must use a new validated device connection.
 * No mode-change, weekly-calendar-write, dispatch, email or arbitrary camera API. */
export interface Transport{
  now():number;
  inventory():Promise<Inventory>;
  calendar():Promise<Calendar>;
  camera(binding:BoundCamera,fresh:boolean):Promise<N.Snapshot>;
  quiescent():Promise<boolean>;
  createEvent(expected:Calendar,event:Preview["event"],fence:Fence):Promise<string>;
  removeEvent(expected:Calendar,event:W.CalendarEvent,fence:Fence):Promise<void>;
  writeCamera(binding:BoundCamera,page:N.Page,expected:unknown,target:unknown,phase:"apply"|"restore",fence:Fence):Promise<void>;
}
const fail=(m:string):never=>{throw new Error("058 HOLD: "+m)};
const short=(e:unknown)=>String((e as Error)?.message??e).slice(0,300);
const fresh=(at:number,now:number)=>Number.isFinite(at)&&at<=now&&now-at<=300_000;
const exactIds=(v:number[])=>v.length===3&&S.cameras.every(id=>v.filter(x=>x===id).length===1);
function requestWindow(r:Request):W.Window{
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(r.runId)||
    r.product!==S.product||r.unit!==S.unit||!exactIds(r.cameraIds)||r.project!==S.project||r.zone!==S.zone)
    fail("exact shop request required");
  const start=W.instant(r.startLocal,r.zone),end=W.instant(r.endLocal,r.zone);
  if(end-start!==30*60_000) fail("exact thirty-minute Central window required");
  return {start,end,eventId:"pending:"+r.runId,project:r.project,zone:r.zone};
}
function inventory(i:Inventory,now:number):BoundCamera[]{
  if(!i.verified||!fresh(i.at,now)||i.product!==S.product||i.unit!==S.unit||i.placement!=="SHOP"||
    i.placementHeld||!M.same(i.productBindings,[S.product])) fail("fresh unique SHOP product placement required");
  // Cam1 may exist in discovery, but must never be selected for native reads.
  if(new Set(i.cameras.map(c=>c.identity.camera)).size!==i.cameras.length||
     i.cameras.some(c=>![...S.cameras,40].includes(c.identity.camera))) fail("ambiguous shop camera inventory");
  const chosen=S.cameras.map(id=>{
    const c=i.cameras.find(c=>c.identity.camera===id);
    if(!c||c.identity.product!==S.product||c.identity.unit!==S.unit||!c.identity.serial||
      !c.identity.model||!Number.isInteger(c.identity.port)||c.identity.port<=0||!c.connectionRevision)
      fail("exact camera binding missing for "+id);
    return clone(c!);
  });
  if(new Set(chosen.map(c=>c.identity.serial)).size!==3||new Set(chosen.map(c=>c.identity.port)).size!==3) fail("duplicate camera serial or port");
  return chosen;
}
function calendar(c:Calendar,now:number){
  if(!c.verified||!fresh(c.at,now)||c.project!==S.project||c.site!==S.site||!c.calendarId||
    c.zone!==S.zone||c.mode!=="Test"||c.rawWeek==null||
    !c.normal||!Array.isArray(c.events)||c.events.some(e=>!e.id)||
    new Set(c.events.map(e=>e.id)).size!==c.events.length) fail("fresh exact Watchful Test site required");
  return c;
}
function sameCalendar(a:Calendar,b:Calendar){
  return a.project===b.project&&a.site===b.site&&a.mode===b.mode&&a.zone===b.zone&&a.calendarId===b.calendarId&&
    M.same(a.rawWeek,b.rawWeek)&&M.same(a.normal,b.normal)&&
    M.same([...a.events].sort((x,y)=>x.id.localeCompare(y.id)),[...b.events].sort((x,y)=>x.id.localeCompare(y.id)));
}
function noConflict(c:Calendar,w:W.Window,name:string){
  for(const e of c.events){
    if(e.name===name) fail("existing pilot name collision");
    if(e.isEnabled===false) continue;
    const start=W.instant(e.startDate,c.zone),end=W.instant(e.endDate,c.zone);
    if(start>=end||start<w.end&&end>w.start) fail("overlapping Watchful event");
  }
}
function ownEvent(p:Preview,c:Calendar,id?:string|null,restoring=false):W.CalendarEvent{
  const matches=c.events.filter(e=>e.name===p.event.name);
  if(matches.length!==1||(id&&matches[0].id!==id)) fail("exact own calendar event not found");
  const e=matches[0];
  if(restoring&&id){
    if(e.armingEventType!=="Armed"||e.isEnabled!==true||W.instant(e.startDate,S.zone)!==p.window.start||W.instant(e.endDate,S.zone)!==p.window.end) fail("owned event payload changed");
    if(c.calendarId!==p.calendar.calendarId) fail("calendar ID changed");
    return e;
  }
  W.exactWindow({project:S.project,zone:S.zone,eventId:e.id,eventName:p.event.name,
    startLocal:p.request.startLocal,endLocal:p.request.endLocal},c,c.at);
  if(!sameCalendar({...c,events:c.events.filter(x=>x.id!==e.id)},p.calendar))
    fail("calendar differs from approved baseline");
  return e;
}
function stable(v:unknown):string{
  if(v===undefined) fail("undefined preview value");
  if(v===null||typeof v!=="object") return JSON.stringify(v);
  if(Array.isArray(v)) return "["+v.map(stable).join(",")+"]";
  const o=v as Record<string,unknown>;
  return "{"+Object.keys(o).sort().map(k=>JSON.stringify(k)+":"+stable(o[k])).join(",")+"}";
}
async function digest(p:Omit<Preview,"digest">):Promise<string>{
  const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(stable(p)));
  return Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,"0")).join("");
}
async function validPreview(p:Preview){
  const {digest:hash,...body}=p;
  if(await digest(body)!==hash||!M.same(requestWindow(p.request),p.window)||
    !exactIds(p.bindings.map(b=>b.identity.camera))||!exactIds(p.prepared.map(b=>b.identity.camera))) fail("preview receipt integrity");
}
function proofMatches(p:Preview,a:OwnerProof|null){
  return !!a&&a.verified===true&&a.role==="owner"&&!!a.actorId&&a.runId===p.request.runId&&a.digest===p.digest&&
    a.approvedAt>=p.createdAt&&a.approvedAt-p.createdAt<=300_000&&a.approvedAt<p.window.start;
}
/** Read-only against devices; persists immutable exact proposed changes. */
export async function preview(r:Request,s:Store,t:Transport):Promise<Preview>{
  const w=requestWindow(r);
  if(t.now()>=w.start) fail("preview must precede approved start");
  const bindings=inventory(await t.inventory(),t.now());
  const c=calendar(await t.calendar(),t.now());
  const event={name:"COS 058 SHOP "+r.runId,startDate:r.startLocal,endDate:r.endLocal,armingEventType:"Armed",isEnabled:true};
  noConflict(c,w,event.name);
  const prepared:N.Prepared[]=[];
  for(const b of bindings){
    const read=await t.camera(b,true);
    prepared.push(N.prepareShop058(b.identity,read,c.normal,w,t.now()));
  }
  if(!sameCalendar(c,calendar(await t.calendar(),t.now()))||
    !M.same(bindings,inventory(await t.inventory(),t.now()))||t.now()>=w.start)
    fail("identity, calendar or timing changed while reading preview");
  const body={request:clone(r),createdAt:t.now(),window:w,calendar:clone(c),bindings,prepared,event};
  const p={...body,digest:await digest(body)};
  await s.insertPreview(clone(p));return p;
}
/** The trusted server verifies the authenticated session, live owner role
 * and explicit submission of this exact receipt. The caller supplies no
 * "verified" flag, actor ID, approval timestamp or scope overrides. */
export interface OwnerAuthorizer{
  verifyExactApproval(runId:string,digest:string):Promise<{actorId:string;role:string;active:boolean;verified:boolean}|null>;
}
export async function approve(runId:string,receiptDigest:string,auth:OwnerAuthorizer,s:Store,t:Transport){
  const r=await s.load(runId);
  if(!r||r.phase!=="preview"||r.approval||!await s.releaseEnabled()) fail("shop release disabled or not a new preview");
  await validPreview(r!.preview);
  if(receiptDigest!==r!.preview.digest) fail("exact owner preview digest required");
  const actor=await auth.verifyExactApproval(runId,receiptDigest);
  if(!actor||actor.role!=="owner"||actor.verified!==true||actor.active!==true||!actor.actorId) fail("authenticated active owner required");
  const proof:OwnerProof={actorId:actor!.actorId,role:"owner",verified:true,runId,digest:receiptDigest,approvedAt:t.now()};
  if(!proofMatches(r!.preview,proof)||!await s.independentRestoreReady(runId,r!.preview.window.end)||t.now()>=r!.preview.window.start)
    fail("exact owner approval or independent restore missing");
  await s.approve(runId,clone(proof));
}
export function newRun(p:Preview):Run{
  return {preview:clone(p),approval:null,phase:"preview",calendarAttempted:false,eventId:null,calendarRemoved:false,calendarRemovalAttempted:false,restoreAttempts:Object.fromEntries(S.cameras.map(id=>[id,[]])),
    cameraRecords:Object.fromEntries(S.cameras.map(id=>[id,{attempted:[],applied:[],restored:[],error:null,restoreErrors:[]}])),
    error:null,restoreErrors:[],activeAt:null,restoreStartedAt:null,restoredAt:null,leaseRecoveries:[],holidayReads:{},normalReads:{},holidayCalendar:null,normalCalendar:null,independentRead:null};
}
export async function tick(runId:string,phase:"apply"|"restore",s:Store,t:Transport):Promise<Phase>{
  const claim=await s.claim(runId,phase,t.now());
  if(!claim) return "held";
  const r=claim.run,p=r.preview;
  const persist=()=>s.save(claim);
  const getCalendar=async()=>calendar(await t.calendar(),t.now());
  const getBindings=async()=>inventory(await t.inventory(),t.now());
  const began=()=>r.calendarAttempted||Object.values(r.cameraRecords).some(j=>j.attempted.length>0);
  const checkBindings=async()=>{if(!M.same(p.bindings,await getBindings())) fail("binding or connection revision changed");};
  const fence=async()=>{
    if(!await s.fence(claim,phase)||!await t.quiescent()||!proofMatches(p,r.approval))
      fail("lease, outstanding request or owner proof not verified");
    await checkBindings();
    if(phase==="apply"&&(!await s.releaseEnabled()||!await s.independentRestoreReady(runId,p.window.end)||
      !W.due("apply",t.now(),p.window,began(),!!r.error))) fail("apply disabled, expired or independent restore unarmed");
    if(phase==="restore"&&t.now()<p.window.end&&!r.error) fail("restore too early");
    // Verify revision again after network reads.
    if(!await s.fence(claim,phase)) fail("lease lost");
  };
  const allRead=async(normal:boolean,record=false)=>{
    await checkBindings();
    for(const b of p.bindings){
      const prep=p.prepared.find(x=>x.identity.camera===b.identity.camera)!;
      const read=await t.camera(b,true);
      const verified=N.verifyShop058(prep,read,normal,t.now());
      if(record){(normal?r.normalReads:r.holidayReads)[b.identity.camera]={at:t.now(),camera:clone(read),verified};await persist();}
      if(!verified) fail("independent camera readback failed "+b.identity.camera);
    }
  };
  const adapter=(b:BoundCamera,prep:N.Prepared):N.Adapter=>({
    now:()=>t.now(),read:f=>t.camera(b,f),
    restoreArmed:()=>s.independentRestoreReady(runId,p.window.end),
    calendarVerified:async()=>{try{ownEvent(p,await getCalendar(),r.eventId);return !!r.eventId;}catch{return false;}},
    persist:async j=>{r.cameraRecords[b.identity.camera]=clone(j);await persist();},
    write:async(k,expected,target,dir)=>{
      if(dir!==phase||!M.same(prep.identity,b.identity)) fail("camera write scope mismatch");
      if(dir==="restore"){
        if(!r.restoreAttempts[b.identity.camera].includes(k)) r.restoreAttempts[b.identity.camera].push(k);
        await persist();
      }
      await t.writeCamera(b,k,expected,target,dir,async()=>{
        await fence();
        if(dir==="apply") ownEvent(p,await getCalendar(),r.eventId);
        if(!await s.fence(claim,phase)) fail("lease lost at camera boundary");
      });
    },
  });
  try{
    await validPreview(p);
    if(!proofMatches(p,r.approval)||r.approval!.approvedAt>t.now()) return "held";
    if(r.phase==="restored") return "restored";
    if(phase==="apply"){
      if(r.phase==="active") return "active";
      if(r.error||!["queued","applying"].includes(r.phase)||!W.due("apply",t.now(),p.window,began()))
        return "held";
      await fence();
      if(!r.calendarAttempted){
        await allRead(true);
        const before=await getCalendar();
        if(!sameCalendar(before,p.calendar)) fail("calendar baseline changed before apply");
        noConflict(before,p.window,p.event.name);
        r.phase="applying";r.calendarAttempted=true;await persist();
        // No blind repeat on lost create response. Restoration discovers only
        // the unique exact UUID-named event against the saved original calendar.
        const id=await t.createEvent(before,p.event,fence);
        if(!id) fail("calendar create returned no exact ID");
        const created=ownEvent(p,await getCalendar(),id);
        r.eventId=created.id;await persist();
      }else if(!r.eventId) fail("prior calendar creation outcome uncertain");
      ownEvent(p,await getCalendar(),r.eventId);
      for(const b of p.bindings){
        const prep=clone(p.prepared.find(x=>x.identity.camera===b.identity.camera)!);
        prep.window.eventId=r.eventId!;
        const journal=clone(r.cameraRecords[b.identity.camera]);
        const status=await N.executeShop058(prep,journal,adapter(b,prep),"apply");
        if(status!=="active") fail("camera "+b.identity.camera+" apply: "+(journal.error??status));
      }
      await allRead(false,true);const holidayCal=await getCalendar();ownEvent(p,holidayCal,r.eventId);
      r.holidayCalendar=clone(holidayCal);await fence();
      r.activeAt=t.now();r.phase="active";await persist();return r.phase;
    }
    // Off release never prevents independent restoration. No early successful
    // rollback: early restoration is only permitted when a historical error exists.
    if(!began()||t.now()<p.window.end&&!r.error) return "held";
    await fence();
    r.phase="restoring";r.restoreStartedAt??=t.now();await persist();
    for(const b of [...p.bindings].reverse()){
      const prep=clone(p.prepared.find(x=>x.identity.camera===b.identity.camera)!);
      const j=clone(r.cameraRecords[b.identity.camera]);
      if(!j.attempted.length&&!j.applied.length) continue;
      if(r.error&&t.now()<p.window.end) j.error??="whole-shop apply held";
      try{
        const state=await N.executeShop058(prep,j,adapter(b,prep),"restore");
        if(state!=="restored") fail("camera "+b.identity.camera+" restore "+state);
      }catch(e){r.restoreErrors.push(short(e));await persist();}
    }
    try{
      const c=await getCalendar();
      if(r.calendarAttempted&&!sameCalendar(c,p.calendar)){
        const e=ownEvent(p,c,r.eventId,true);
        // Record discovered ID before attempting the exact owned deletion.
        r.eventId=e.id;r.calendarRemovalAttempted=true;await persist();
        await t.removeEvent(c,e,fence);
      }
      if(!sameCalendar(await getCalendar(),p.calendar)) fail("original calendar not independently restored");
      r.calendarRemoved=true;await persist();
    }catch(e){r.restoreErrors.push(short(e));await persist();}
    await allRead(true,true);
    const finalCal=await getCalendar();r.normalCalendar=clone(finalCal);await persist();
    const calendarExact=sameCalendar(finalCal,p.calendar);
    if(!calendarExact||!await t.quiescent()) fail("final calendar or outstanding request uncertain");
    r.calendarRemoved=true;
    r.independentRead={at:t.now(),cameraIds:[...S.cameras],calendarExact};
    const clean=!r.error&&!r.restoreErrors.length&&Object.values(r.cameraRecords).every(j=>!j.error&&!j.restoreErrors.length);
    r.phase=clean&&r.activeAt!==null&&r.restoreStartedAt>=p.window.end?"restored":"needs_attention";
    r.restoredAt=t.now();await persist();return r.phase;
  }catch(e){
    if(phase==="apply"){r.error??=short(e);r.phase=began()?"needs_attention":"held";}
    else{r.restoreErrors.push(short(e));r.phase="needs_attention";}
    await persist();return r.phase;
  }finally{
    // Store must refuse release if an outstanding request is not settled.
    if(await t.quiescent()) await s.release(claim);
  }
}
