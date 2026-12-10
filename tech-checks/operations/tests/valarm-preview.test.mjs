import test from 'node:test';
import assert from 'node:assert/strict';
import {parseValarm,previewWatchfulByUnit} from '../src/valarmPreview.ts';
const ids=[1,2,3,4,5,6].map(i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0'));
const [a,b,cam,u,v,w]=ids;
const receivedAt=Date.parse('2026-12-09T04:20:00Z');
const header=(name,value)=>({name,value});
const mail={mailbox:'valarm@camerasonsite.com',id:'preview',receivedAt,headers:[
 header('From','Watchful <noreply@watchful.cloud>'),header('Date','Wed, 9 Dec 2026 04:20:00 GMT'),
 header('Subject','Watchful — Sample'),header('Authentication-Results','mx.google.com; dkim=pass header.i=@watchful.cloud; dmarc=pass header.from=watchful.cloud')
],text:''};
const event=(device,route,transition,time)=>`Same label https://v2.watchful.co.nz/devices/${device}/${route} ${transition}\n\n${time} -06:00`;
const body=(...rows)=>['DEVICE HEALTH UPDATE','Every device:','Example site',...rows,'Open Watchful portal https://v2.watchful.co.nz'].join('\n\n');
const mixed={...mail,text:body(event(a,'edit','Degraded → Unhealthy + 2 cameras','21:43:03'),event(b,'edit','Unhealthy → Healthy','22:10:02'),event(a,`camera/${cam}`,'Unhealthy → Healthy','22:12:00'))};
const bindings=[{device:a,unitId:u},{device:b,unitId:v},{device:a,camera:cam,unitId:u,channelLabel:'Camera 2'}];
test('parses exact mixed batch rows; midnight UTC uses sender offset',()=>{
 const es=parseValarm(mixed);
 assert.deepEqual(es.map(x=>[x.device,x.camera,x.state,new Date(x.occurredAt).toISOString()]),[
 [a,undefined,'failing','2026-12-09T03:43:03.000Z'],[b,undefined,'recovered','2026-12-09T04:10:02.000Z'],[a,cam,'recovered','2026-12-09T04:12:00.000Z']]);
});
test('no mailbox, sender authentication, direct Watchful URLs or fresh issuance means no preview',()=>{
 for(const m of [{...mixed,mailbox:'other@example.com'},{...mixed,headers:mail.headers.slice(0,3)},{...mixed,headers:mail.headers.map(h=>h.name==='Subject'?header('Subject','[DRY RUN] Watchful — Sample'):h)},{...mixed,text:mixed.text.replaceAll('v2.watchful.co.nz/devices/','example.net/devices/')},{...mixed,receivedAt:receivedAt+86_400_000}]) assert.deepEqual(parseValarm(m),[]);
});
test('distinct recorder and camera levels, reject duplicates in bindings, withhold ties and silence',()=>{
 const es=parseValarm(mixed);
 const map=previewWatchfulByUnit([...es,...es],bindings,receivedAt);
 assert.deepEqual(map[u].map(x=>[x.label,x.state]),[['Camera 2','recovered'],['Recorder','failing']]);
 assert.equal(map[v][0].state,'recovered');
 assert.equal(map[w],undefined);
 const conflicted=previewWatchfulByUnit([...es,{...es[1],state:'failing'}],[...bindings,{device:a,unitId:w}],receivedAt);
 assert.deepEqual(conflicted[u].map(x=>x.label),['Camera 2']);
 assert.equal(conflicted[w],undefined);
 assert.equal(conflicted[v],undefined);
});
test('latest event time wins regardless of delivery order; camera recovery does not roll up',()=>{
 const es=parseValarm(mixed);
 const recovery={...es[0],state:'recovered',occurredAt:es[0].occurredAt+1000};
 assert.equal(previewWatchfulByUnit([recovery,...es],bindings,receivedAt)[u].find(x=>x.label==='Recorder').state,'recovered');
 assert.equal(previewWatchfulByUnit(es.filter(e=>e.camera),bindings,receivedAt)[u].length,1);
});
test('board bridge uses unique exact Product ID and foregrounds a separate unresolved alert',async()=>{
 const {valarmByProduct,summarizeValarm}=await import('../src/valarmPreview.ts');
 const notices=previewWatchfulByUnit(parseValarm(mixed),bindings,receivedAt);
 const row={id:u,productId:'1234567',placement:'FIELD'};
 assert.equal(summarizeValarm(valarmByProduct({items:[row]},notices).get(row.productId)).headline,'Failure reported');
 assert.equal(valarmByProduct({items:[row,{...row,id:v}]},notices).size,0);
 assert.equal(valarmByProduct({items:[{...row,placement:'SHOP'}]},notices).size,0);
 assert.equal(valarmByProduct({items:[{...row,productId:undefined,unitNumber:'Same label'}]},notices).size,0);
});


const groupedLine=(device,route,time)=>`Example label https://v2.watchful.co.nz/devices/${device}/${route}\r\n\r\n${time} -06:00`;
const groupedHeading='Back to healthy (2)';
const groupedIntro='These recovered on their own and need no action — listed so a device that is quietly flapping is still visible.';
const groupedTransition='Every device: Unhealthy → Healthy';
const groupedSite='Example site (2)';
const groupedRows=[groupedLine(a,'edit','22:10:02'),groupedLine(a,`camera/${cam}`,'22:12:00')];
const groupedBody=(section)=>['DEVICE HEALTH UPDATE','Cameras On Site › Example site',
 'All 2 devices that failed are back to healthy, and nothing needs attention. Recorded 22:10–22:12 -06:00.',
 ...section,'Open Watchful portal https://v2.watchful.co.nz','This is an automated email from Watchful. Please do not reply.'].join('\r\n\r\n');
const grouped=[groupedHeading,groupedIntro,groupedTransition,groupedSite,...groupedRows];
const groupedMail=(section=grouped)=>({...mail,text:groupedBody(section)});

test('parses actual grouped recovery shape with CRLF, exact scope and separate per-row timestamps',()=>{
 const parsed=parseValarm(groupedMail());
 assert.deepEqual(parsed.map(x=>[x.messageId,x.device,x.camera,x.state,new Date(x.occurredAt).toISOString()]),[
   ['preview',a,undefined,'recovered','2026-12-09T04:10:02.000Z'],
   ['preview',a,cam,'recovered','2026-12-09T04:12:00.000Z']]);
 const byUnit=previewWatchfulByUnit([...parseValarm(mixed),...parsed],bindings,receivedAt);
 assert.equal(byUnit[u].find(x=>x.label==='Recorder').state,'recovered');
 assert.equal(byUnit[u].find(x=>x.label==='Camera 2').state,'recovered');
 assert.deepEqual(previewWatchfulByUnit(parsed,bindings,receivedAt)[v],undefined);
});

test('contains grouped recovery between boundaries and retains independent explicit failures',()=>{
 const singleSites=[groupedHeading,groupedIntro,groupedTransition,'Example one (1)',groupedRows[0],
 'Example two (1)',groupedRows[1],'NVRs offline (1)','Other site (1)',event(b,'edit','Healthy → Unhealthy','22:14:00'),
 groupedLine(b,'edit','22:15:00')];
 const parsed=parseValarm(groupedMail(singleSites));
 assert.deepEqual(parsed.map(x=>[x.device,x.camera,x.state]),[
   [a,undefined,'recovered'],[a,cam,'recovered'],[b,undefined,'failing']]);
});

test('withholds the complete group when orphaned, ambiguous, malformed, unexpected or stale',()=>{
 const dups=[groupedRows[0],groupedLine(a,'edit','22:12:00')];
 const cases=[
   [groupedIntro,groupedTransition,groupedSite,...groupedRows],
   [groupedHeading,groupedIntro,groupedSite,...groupedRows],
   [groupedHeading,groupedIntro,'Every device: Degraded → Healthy',groupedSite,...groupedRows],
   [groupedHeading,groupedIntro,groupedTransition,groupedTransition,groupedSite,...groupedRows],
   [groupedHeading,groupedIntro,groupedTransition,'Example site (1)',...groupedRows],
   [groupedHeading,groupedIntro,groupedTransition,groupedSite,groupedRows[0]],
   [groupedHeading,groupedIntro,groupedTransition,groupedSite,...groupedRows,groupedLine(b,'edit','22:15:00')],
   [groupedHeading,groupedIntro,groupedTransition,groupedSite,...dups],
   [groupedHeading,groupedIntro,groupedTransition,groupedSite,groupedRows[0],groupedRows[1].replace('22:12:00','not a timestamp')],
   [groupedHeading,groupedIntro,groupedTransition,groupedSite,groupedRows[0],groupedRows[1].replace('22:12:00','15:12:00')],
   [groupedHeading,groupedIntro,groupedTransition,groupedSite,groupedRows[0],groupedRows[1].replace('v2.watchful.co.nz','v2.watchful.co.nz.example.net')],
   [groupedHeading,groupedIntro,groupedTransition,groupedSite,groupedRows[0],event(b,'edit','Unhealthy → Healthy','22:12:00')],
   ['Back to healthy (101)',groupedIntro,groupedTransition,'Example site (101)',...Array.from({length:101},(_,i)=>groupedLine('00000000-0000-4000-8000-'+String(i).padStart(12,'0'),'edit','22:12:00'))]
 ];
 for (const [i,section] of cases.entries()) assert.deepEqual(parseValarm(groupedMail(section)),[],`case ${i}`);
});

test('grouped recovery cannot bypass direct mailbox, dry-run, or freshness checks',()=>{
 const m=groupedMail();
 assert.deepEqual(parseValarm({...m,mailbox:'forwarded@example.com'}),[]);
 assert.deepEqual(parseValarm({...m,headers:m.headers.map(h=>h.name==='Subject'?header('Subject','[DRY RUN] Watchful — Sample'):h)}),[]);
 assert.deepEqual(parseValarm({...m,receivedAt:receivedAt+86_400_000}),[]);
});
