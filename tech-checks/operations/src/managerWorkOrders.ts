// One read-only work order row, not a second jobs database. Status and appointment time
// are from mHelp. Truck readiness and equipment evidence are NOT inferred from a schedule.
import type {Schedule, ScheduleJob, TicketStatus} from './mhelpSchedule';
import type {ManagerSnapshot} from './managerBridge';
export type WorkOrderRow = {key:string; ticket:string|null; site:string; job:string; tech:string; time:string; status:string; next:string; tone:'bad'|'warn'|'info'|'ok'; equipment:string[]};
export type WorkOrders = {rows:WorkOrderRow[]; note:string; asOf:number|null; fresh:boolean};
const localDay=(now:number)=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(v=>[v.type,v.value]));return p.year+'-'+p.month+'-'+p.day;};
const time=(j:ScheduleJob)=>j.allDay?'All day':new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit'}).format(new Date(j.start));
const labels:Record<TicketStatus,{status:string;next:string;tone:WorkOrderRow['tone']}>={
 ready_ops:{status:'Ready for Ops review',next:'Review actual tech notes, photos, equipment and camera evidence before closeout.',tone:'warn'},
 ready_billing:{status:'Ready for Billing',next:'Accounting handoff; verify billing contact and any approved instructions.',tone:'info'},
 closed:{status:'Closed in MHelp',next:'No additional closeout action unless a separate issue remains.',tone:'ok'},
 cancelled:{status:'Cancelled in MHelp',next:'Do not dispatch.',tone:'info'},
 open:{status:'Open in MHelp',next:'Verify access, equipment receipt, stock certification and job-specific readiness.',tone:'info'},
 other:{status:'Other MHelp status',next:'Open the work order and verify the exact status.',tone:'warn'},
 unverified:{status:'Status unverified',next:'Check MHelp; do not infer completion or dispatch clearance.',tone:'warn'}
};
export function managerWorkOrders(schedule:Schedule|null|undefined,m:ManagerSnapshot|null,now:number):WorkOrders{
 if(!schedule||schedule.readAt===null)return {rows:[],note:'MHelp schedule not available. Check MHelp directly.',asOf:null,fresh:false};
 const fresh=schedule.day===localDay(now)&&schedule.readAt<=now+60000&&now-schedule.readAt<=30*60000&&!schedule.lastReason;
 const by=new Map<string,ScheduleJob[]>();
 for(const j of schedule.jobs){
   // Exact ticket number only. An appointment without a ticket is not merged by name.
   const key=j.ticket&&/^\d+$/.test(j.ticket)?'wo:'+j.ticket:'appointment:'+j.id;
   by.set(key,[...(by.get(key)??[]),j]);
 }
 const rows=[...by].map(([key,jobs])=>{
   const j=jobs[0],ticket=key.startsWith('wo:')?j.ticket:null;
   const status=jobs.every(x=>x.ticketStatus===j.ticketStatus&&x.site===j.site&&x.job===j.job)?j.ticketStatus??'unverified':'unverified';
   const v=labels[fresh&&ticket?status:'unverified'];
   const techs=[...new Set(jobs.map(x=>x.tech||'Unassigned'))];
   // These are references recorded on the truck, not a proof the entire job is ready.
   const equipment=fresh&&ticket&&m&&m.day===schedule.day?m.techs.filter(t=>!t.test&&techs.includes(t.name)).flatMap(t=>t.units.filter(u=>u.tag&&(u.ticket===ticket||u.ticket==='#'+ticket)).map(u=>u.type+' '+u.tag+' ('+u.status+')')):[];
   return {key,ticket,site:j.site,job:j.job,tech:techs.join(', '),time:jobs.map(time).filter((s,i,a)=>a.indexOf(s)===i).join(' / '),...v,equipment:[...new Set(equipment)]};
 });
 const stamp=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit'}).format(new Date(schedule.readAt));
 return {rows,note:fresh?'MHelp read '+stamp+' CT. Scheduled appointments only; job readiness and camera recovery are separate.':'Schedule stale or incomplete (last read '+stamp+' CT). All ticket statuses are unverified; check MHelp directly.',asOf:schedule.readAt,fresh};
}
