// A Watchful calendar date is a wall-clock time even when serialized with Z.
// Never treat it as UTC or guess a customer's time zone.
export function instant(local: string, zone: string): number {
  if (!zone || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)+$/.test(zone))
    throw new Error("site time zone missing");
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.000)?Z?$/.exec(local);
  if (!m) throw new Error("invalid site-local timestamp");
  const base = Date.parse(m[1] + "Z");
  if (!Number.isFinite(base) || new Date(base).toISOString().slice(0, 19) !== m[1])
    throw new Error("invalid site-local date");
  const f = new Intl.DateTimeFormat("en-CA", {timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  const wall = (ms:number) => {
    const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x=>[x.type,x.value]));
    return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
  };
  const candidates = new Set<number>();
  for (let h = -48; h <= 48; h += 6) {
    const probe = base + h*3600_000;
    const candidate = base - (wall(probe)-probe);
    if (wall(candidate) === base) candidates.add(candidate);
  }
  if (candidates.size !== 1) throw new Error("ambiguous or nonexistent local time");
  return [...candidates][0];
}
export type Window = { start: number; end: number; eventId: string; project: string; zone: string };
export type CalendarEvent = { id:string; name:string; startDate:string; endDate:string; armingEventType:string; isEnabled:boolean };
export type Approval = { project:string; zone:string; eventId:string; eventName:string; startLocal:string; endLocal:string };
/** Only accept a fresh independent calendar read of the exact approved event.
 * Do not use a log of an attempted creation as confirmation. An overlapping
 * enabled event is a conflict, even when its type is also Armed. */
export function exactWindow(a: Approval, read: {project:string; zone:string; at:number; events:CalendarEvent[]}, now:number):Window {
  const start=instant(a.startLocal,a.zone), end=instant(a.endLocal,a.zone);
  if (!a.eventId || !a.project || start >= end || !Number.isFinite(now) || !Number.isFinite(read.at) ||
      read.at>now || now-read.at>5*60_000 || read.project!==a.project || read.zone!==a.zone)
    throw new Error("calendar identity, freshness or window invalid");
  const matches=read.events.filter(e=>e.id===a.eventId);
  const e=matches[0];
  if (matches.length!==1 || e.name!==a.eventName || e.armingEventType!=="Armed" || e.isEnabled!==true ||
      instant(e.startDate,a.zone)!==start || instant(e.endDate,a.zone)!==end)
    throw new Error("exact approved Armed event not verified");
  for(const other of read.events) {
    if(other.id===e.id || other.isEnabled===false) continue;
    const os=instant(other.startDate,a.zone), oe=instant(other.endDate,a.zone);
    if(oe<=os || (os<end && oe>start)) throw new Error("overlapping or invalid calendar event");
  }
  return {start,end,eventId:a.eventId,project:a.project,zone:a.zone};
}
export function due(phase:"apply"|"restore",now:number,w:Window,attempted:boolean,failed=false):boolean {
  if(!Number.isFinite(now) || !Number.isFinite(w.start) || !Number.isFinite(w.end) || w.start>=w.end) return false;
  return phase==="apply" ? !failed && now>=w.start && now<w.end : attempted && (failed || now>=w.end);
}

type Choice="closed"|"closed_christmas"|"closed_both_holidays"|"closed_whole_break"|"normal";
type LocalWindow={startLocal:string;endLocal:string;name:string;custom:boolean};
export function requestedWindow(choice:Choice,phaseName:string,custom:any,calendar?:{name:string;holiday_date:string;start_local:string;end_local:string}|null):LocalWindow|null {
  if(calendar){
    if(choice!=="closed"||!["apply","restore"].includes(phaseName)) return null;
    return {startLocal:custom?.christmas_start_local||calendar.start_local,endLocal:custom?.christmas_end_local||calendar.end_local,
      name:"COS Holiday - "+calendar.name+" "+calendar.holiday_date.slice(0,4),custom:!!(custom?.christmas_start_local||custom?.christmas_end_local)};
  }
  const xmas=phaseName.endsWith("_christmas"), ny=phaseName.endsWith("_newyear");
  if(!xmas&&!ny) return null;
  if(choice==="closed_whole_break"){
    if(phaseName!=="apply_christmas"&&phaseName!=="restore_newyear") return null;
    return {startLocal:custom?.christmas_start_local||"2026-12-24T18:00:00",endLocal:custom?.newyear_end_local||"2027-01-02T07:00:00",
      name:"COS Holiday - Whole Break",custom:!!(custom?.christmas_start_local||custom?.newyear_end_local)};
  }
  if(choice!=="closed_both_holidays"&&!(choice==="closed_christmas"&&xmas)) return null;
  return xmas?{startLocal:custom?.christmas_start_local||"2026-12-24T18:00:00",endLocal:custom?.christmas_end_local||"2026-12-26T07:00:00",
    name:"COS Holiday - Christmas",custom:!!(custom?.christmas_start_local||custom?.christmas_end_local)}
    :{startLocal:custom?.newyear_start_local||"2026-12-31T18:00:00",endLocal:custom?.newyear_end_local||"2027-01-02T07:00:00",
    name:"COS Holiday - New Year",custom:!!(custom?.newyear_start_local||custom?.newyear_end_local)};
}
export type Gate={unit:string;site:string;start:number;end:number;apply:boolean;restoreUntil:number;custom:boolean;project:string;zone:string;name:string;startLocal:string;endLocal:string};
type CandidateRows={choices:any[];siteUnits:any[];sites:any[];schedules:any[];windows:any[]};
const key=(v:unknown)=>String(v??"").trim().toUpperCase();
/** Shared by both legacy writers. Fail closed on missing/duplicate site and
 * project identity. This is a TIME guard, not a substitute for live calendar,
 * exact product, native capability or restoration validation. */
export function legacyGates(units:string[],rows:CandidateRows,phaseName:string,calendar:any):{gates:Map<string,Gate>;held:{unit:string;reason:string}[]} {
  const gates=new Map<string,Gate>(),held:{unit:string;reason:string}[]=[];
  for(const unit of units){
    try{
      const memberships=rows.siteUnits.filter(x=>key(x.unit_key)===key(unit)&&key(x.send_status)!=="REMOVED");
      const labels=[...new Set(memberships.map(x=>String(x.site_label)))];
      if(labels.length!==1) throw new Error("missing or ambiguous site");
      const site=labels[0], choices=rows.choices.filter(x=>key(x.unit_key)===key(unit)&&x.site_label===site);
      if(choices.length!==1) throw new Error("missing or ambiguous approved choice");
      const mapping=rows.sites.filter(x=>x.site_label===site&&x.confirmed===true), normal=rows.schedules.filter(x=>x.site_label===site);
      if(mapping.length!==1||normal.length!==1||!mapping[0].watchful_project_id||
        mapping[0].watchful_project_id!==normal[0].watchful_project_id||mapping[0].watchful_timezone!==normal[0].time_zone)
        throw new Error("confirmed Watchful identity or site time zone missing");
      const override=rows.windows.filter(x=>x.site_label===site);
      if(override.length>1) throw new Error("ambiguous custom window");
      const wanted=requestedWindow(choices[0].choice,phaseName,override[0],calendar);
      if(!wanted) throw new Error("no approved window for this phase");
      const zone=normal[0].time_zone,start=instant(wanted.startLocal,zone),end=instant(wanted.endLocal,zone);
      if(start>=end) throw new Error("invalid window");
      const next=phaseName==="restore_christmas"&&choices[0].choice==="closed_both_holidays"?requestedWindow("closed_both_holidays","apply_newyear",override[0],null):null;
      const restoreUntil=next?instant(next.startLocal,zone):Infinity;
      if(end>restoreUntil) throw new Error("overlapping Christmas and New Year windows");
      gates.set(unit,{unit,site,start,end,apply:phaseName.startsWith("apply"),restoreUntil,custom:wanted.custom,project:mapping[0].watchful_project_id,zone,...wanted});
    }catch(e){held.push({unit,reason:String((e as Error).message)});}
  }
  return {gates,held};
}
export function gateDue(g:Gate|undefined,now:number):boolean {
  return !!g&&Number.isFinite(now)&&(g.apply?now>=g.start&&now<g.end:now>=g.end&&now<g.restoreUntil);
}
export async function loadLegacyGates(db:any,label:string,units:string[],phaseName:string,calendar:any){
  const requests=[
    ["holiday_schedule_choices","unit_key,site_label,choice"],
    ["holiday_site_units","site_label,unit_key,send_status"],
    ["holiday_watchful_sites","site_label,watchful_project_id,watchful_timezone,confirmed"],
    ["holiday_watchful_schedules","site_label,watchful_project_id,time_zone"],
    ["holiday_site_windows","site_label,christmas_start_local,christmas_end_local,newyear_start_local,newyear_end_local"],
  ];
  const out=await Promise.all(requests.map(([table,cols])=>db.from(table).select(cols).eq("holiday_label",label)));
  if(out.some(r=>r.error||!Array.isArray(r.data))) throw new Error("approved holiday timing source unavailable");
  const [choices,siteUnits,sites,schedules,windows]=out.map(r=>r.data);
  return legacyGates(units,{choices,siteUnits,sites,schedules,windows},phaseName,calendar);
}
