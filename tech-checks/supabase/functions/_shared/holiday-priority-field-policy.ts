// Draft narrow policy for the two first-deadline Field sites. No API route,
// credentials, persistent approval, network access, or scheduler is installed.
// The normal production calendar policy still rejects ALL overlapping events.
import { instant, type CalendarEvent, type Window } from "./holiday-approved-window.ts";
import type { Identity } from "./holiday-native-transaction.ts";

export type WarningPolicy="intrusion_only"|"enable_supported";
const ZONE="America/Chicago";
const RANGER={unit:"RANGER 004",product:"2271864",project:"07e7e28b-bddf-4faf-bade-add7e3d84810",ids:[86],
  start:"2026-12-22T17:00:00",end:"2027-01-04T07:00:00",
  events:[{name:"Holiday break",start:"2026-12-22T17:00:00",end:"2027-01-04T06:30:00"},
    {name:"COS Holiday - Whole Break",start:"2026-12-23T00:00:00",end:"2027-01-04T07:00:00"}]} as const;
const SS014={unit:"SOLARSPOTTER 014",product:"2233381",project:"0d2ed736-4814-4bdd-a93a-892c9678fcfb",ids:[183,184,185,186],
  start:"2026-12-23T14:00:00",end:"2026-12-28T05:00:00",
  events:[{name:"COS Holiday - Christmas",start:"2026-12-23T14:00:00",end:"2026-12-28T05:00:00"}]} as const;
export const prioritySites=[RANGER,SS014] as const;
export type PriorityScope={unit:string;product:string;cameraIds:number[];project:string;zone:string;
  startLocal:string;endLocal:string;eventIds:string[];warningPolicy:WarningPolicy};
const fail=(s:string):never=>{throw Error("HOLD: "+s)};
function siteFor(a:PriorityScope){
  const s=prioritySites.find(s=>s.unit===a.unit);
  if(!s||a.product!==s.product||a.project!==s.project||a.zone!==ZONE||a.startLocal!==s.start||a.endLocal!==s.end||
    a.cameraIds.length!==s.ids.length||s.ids.some(id=>a.cameraIds.filter(x=>x===id).length!==1)||
    a.eventIds.length!==s.events.length||new Set(a.eventIds).size!==a.eventIds.length||a.eventIds.some(id=>!id||id.includes("|"))||
    !["intrusion_only","enable_supported"].includes(a.warningPolicy)) fail("exact priority site/camera/window/warning scope required");
  return s!;
}
/** Both Ranger events must be individually identified and explicitly approved;
 * compare raw Watchful timestamps as site-local wall times. Reject any additional
 * enabled event overlapping the union, including another Armed event. */
export function exactPriorityWindow(a:PriorityScope,read:{project:string;zone:string;mode:string;at:number;events:CalendarEvent[]},now:number):Window{
  const s=siteFor(a),start=instant(a.startLocal,ZONE),end=instant(a.endLocal,ZONE);
  if(read.project!==s.project||read.zone!==ZONE||read.mode!=="Auto"||!Number.isFinite(read.at)||read.at>now||now-read.at>300_000||
     !Number.isFinite(now)||new Set(read.events.map(e=>e.id)).size!==read.events.length) fail("fresh exact Auto calendar required");
  for(let i=0;i<s.events.length;i++){
    const expected=s.events[i],found=read.events.filter(e=>e.id===a.eventIds[i]);
    const e=found[0];
    if(found.length!==1||e.name!==expected.name||e.armingEventType!=="Armed"||e.isEnabled!==true||
       instant(e.startDate,ZONE)!==instant(expected.start,ZONE)||instant(e.endDate,ZONE)!==instant(expected.end,ZONE))
      fail("exact approved calendar event changed");
  }
  for(const e of read.events){
    if(a.eventIds.includes(e.id)||e.isEnabled===false) continue;
    const os=instant(e.startDate,ZONE),oe=instant(e.endDate,ZONE);
    if(os>=oe||os<end&&oe>start)fail("unapproved competing calendar event");
  }
  return {project:s.project,zone:ZONE,start,end,eventId:a.eventIds.join("|")};
}
/** Independent adapter must check authenticated owner approval of exact receipt,
 * fresh calendar, verified binding and durable restoration before invoking. */
export function priorityIdentity(i:Identity,w:Window,a:PriorityScope){
  const s=siteFor(a);
  return i.unit===s.unit&&i.product===s.product&&s.ids.some(id=>id===i.camera)&&w.project===s.project&&w.zone===ZONE&&
    w.start===instant(s.start,ZONE)&&w.end===instant(s.end,ZONE)&&w.eventId===a.eventIds.join("|");
}

/** Explicit non-reduction exception from the owner. 015 has existing 24/7
 * coverage independent of the holiday campaign. Names OR known device IDs
 * can hold a writer (never grant authorization). A fresh read may prove 24/7,
 * but the legacy writer must not claim ownership of it or reduce it. */
export function preserve015(unit:unknown,camera:unknown):boolean{
  return String(unit??"").trim().toUpperCase()==="SOLARSPOTTER 015"||[423,424,425,426].includes(Number(camera));
}
