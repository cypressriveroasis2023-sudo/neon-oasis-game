import test from 'node:test';
import assert from 'node:assert/strict';
import {managerWorkOrders} from '../src/managerWorkOrders.ts';
import {parseSchedule} from '../src/mhelpSchedule.ts';
const now=Date.parse('2026-12-28T23:00:00Z');
const job=(x={})=>({id:'123',start:now-3600000,end:now,allDay:false,tech:'Avery Fixture',site:'Fixture',customer:null,job:'Service call',stage:'scheduled',what:null,place:null,ticket:'23158',ticketStatus:'ready_ops',...x});
const schedule=(jobs,extra={})=>({day:'2026-12-28',readAt:now-60000,lastAttemptAt:now-60000,lastReason:null,jobs,...extra});
test('WO exact status takes precedence over appointment stage; separate billing and closeout',()=>{
 const v=managerWorkOrders(schedule([job(),job({id:'124',ticket:'23168',stage:'done',ticketStatus:'ready_billing'}),job({id:'125',ticket:'23163',ticketStatus:'closed'})]),null,now);
 assert.equal(v.fresh,true);
 assert.deepEqual(v.rows.map(x=>x.status),['Ready for Ops review','Ready for Billing','Closed in MHelp']);
 assert.match(v.rows[0].next,/tech notes, photos/);
 assert.match(v.rows[1].next,/Accounting/);
});
test('deduplicate exact WO, retain both techs, no guessed match or status',()=>{
 const v=managerWorkOrders(schedule([job(),job({id:'124',tech:'Second Tech'}),job({id:'125',ticket:null}),job({id:'126',ticket:null})]),null,now);
 assert.equal(v.rows.length,3); assert.equal(v.rows[0].tech,'Avery Fixture, Second Tech');
 assert.equal(v.rows[1].status,'Status unverified');
 const conflict=managerWorkOrders(schedule([job(),job({id:'124',ticketStatus:'closed'})]),null,now);
 assert.equal(conflict.rows[0].status,'Status unverified');
});
test('stale, failed, missing or prior dashboard payload is never treated as confirmed',()=>{
 for(const s of [schedule([job()],{day:'2026-12-27'}),schedule([job()],{readAt:now-31*60000}),schedule([job()],{lastReason:'failed'})]){
   const v=managerWorkOrders(s,null,now);assert.equal(v.fresh,false);assert.equal(v.rows[0].status,'Status unverified');
 }
 assert.equal(managerWorkOrders(null,null,now).fresh,false);
 assert.equal(managerWorkOrders(schedule([job({ticketStatus:undefined,stage:'done'})]),null,now).rows[0].status,'Status unverified');
});
test('exact recorded truck assignment only, not unit certification or full readiness',()=>{
 const m={day:'2026-12-28',techs:[{name:'Avery Fixture',test:false,units:[{type:'Helios',tag:'012',ticket:'23158',status:'assigned'},{type:'Helios',tag:'020',ticket:'23159',status:'assigned'}]}]};
 const r=managerWorkOrders(schedule([job()]),m,now).rows[0];
 assert.deepEqual(r.equipment,['Helios 012 (assigned)']);
 assert.match(r.next,/review actual|Review actual/);
 assert.equal(managerWorkOrders(schedule([job()]),{...m,day:'2026-12-27'},now).rows[0].equipment.length,0);
});
test('cached source from older release cannot invent status',()=>{
 const j=job({start:new Date(now-3600000).toISOString(),end:new Date(now).toISOString(),ticketStatus:undefined});
 const p=parseSchedule({contract:'cos-mhelp-schedule-v1',day:'2026-12-28',readAt:new Date(now-60000).toISOString(),jobs:[j]});
 assert.equal(p.jobs[0].ticketStatus,'unverified');
});
