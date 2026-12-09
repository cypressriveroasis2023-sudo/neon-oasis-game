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
