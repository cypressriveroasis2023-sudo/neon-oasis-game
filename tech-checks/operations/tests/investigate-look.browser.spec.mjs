import {test,expect} from '@playwright/test';
import fs from 'node:fs';
import {mountFleet} from './fleet-dashboard-fixtures.mjs';
import {now} from './fixtures/camera-evidence-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

/* Look pictures of the Investigate area (only with SHOT_DIR): every state of the list and of a case,
   at each width. STILLS is a folder of stand-in camera pictures (s1.jpg ... s6.jpg). */
test.skip(!process.env.SHOT_DIR,'look pictures only');

const cameraStatus={contract:'COS_STAR_UNIT_STATUS_V1',units:[],counts:countUnits([]),feed:{provider:'star4live',syncedAt:new Date(now-300000).toISOString(),status:'ok',enabled:true,fresh:true,ageMs:1000},handEditsRead:true,otherSourcesRead:true,canEdit:true,refreshedAt:new Date(now-300000).toISOString(),source:'Star4Live'};
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
const base='https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/cos-investigations/';
const T=min=>new Date(now-min*60000).toISOString();
const day='2026-10-06T';
const run=(host,fn,arg)=>host.evaluate((el,[code,arg])=>(0,eval)('('+code+')')(el.cosBoardRoot,arg),[fn.toString(),arg]);
const ids={need:'1a2b3c4d-1111-4111-8111-111111111111',collect:'2b3c4d5e-2222-4222-8222-222222222222',review:'3c4d5e6f-3333-4333-8333-333333333333',
  ready:'4d5e6f7a-4444-4444-8444-444444444444',queued:'5e6f7a8b-5555-4555-8555-555555555555',approved:'6f7a8b9c-6666-4666-8666-666666666666',
  failed:'7a8b9c0d-7777-4777-8777-777777777777',cancelled:'8b9c0d1e-8888-4888-8888-888888888888'};
const win={begin:Date.parse(day+'10:05:00Z')/1000,end:Date.parse(day+'14:40:00Z')/1000};
const clip=(id,n,cam,at,pic,extra={})=>({id:'e'+n,camera:cam,at:day+at+'Z',seconds:30,caption:'Saved recording',
  url:base+id+'/clip'+n+'.mp4?token=t',still:base+id+'/s'+pic+'.jpg?token=t',...extra});
const rolls=id=>[clip(id,1,'SOLARSPOTTER 007 · SS007_1','10:12:07',1),clip(id,2,'SOLARSPOTTER 007 · SS007_1','10:31:12',3),clip(id,3,'SOLARSPOTTER 007 · SS007_1','10:52:40',1),
  clip(id,4,'SOLARSPOTTER 007 · SS007_2','10:12:31',2),clip(id,5,'SOLARSPOTTER 007 · SS007_2','12:42:38',5),
  clip(id,6,'SPOTTER 101 · SP101_3','11:02:44',4),clip(id,7,'SPOTTER 101 · SP101_3','13:13:49',6)];
const mk=(key,status,title,site,stage,progress,minutes,extra={})=>({id:ids[key],title,site,status,stage,progress,revision:12,
  created_at:T(minutes+240),started_at:T(minutes+22),updated_at:T(minutes),...win,...extra});
const cases={
  need:mk('need','needs_input','Blazer Clay Road · People near the fence','Blazer Clay Road','Confirm the incident location',10,42,
    {question:'No single COS site matches "Blazer". Which property is this: Blazer Clay Road or Blazer Northpark?',
     email:'Site: Blazer\nDate: Tue, Oct 6, 2026 (Central time)\nTime: 1:00 AM to 3:00 AM\nLook for: two people near the east fence'}),
  collect:mk('collect','running','Heritage Plaza · Truck at the gate','Heritage Plaza · 1200 Main St, Houston, TX','Saving evidence · 23 of 50',60,1,{evidence:rolls(ids.collect)}),
  review:mk('review','running','Northpark Yard · Trailer missing','Northpark Yard','Waiting for Vision to review the evidence',85,19,{evidence:rolls(ids.review)}),
  ready:mk('ready','ready','Inteplast Warehouse · Equipment leaves','Rosenberger Construction: Inteplast Warehouse · 7255 Neuhaus St, Houston, Tx, 77061','Vision review ready with coverage gaps',100,65,{
    report:{summary:'A flatbed truck entered through the north gate at 5:12 AM and left with the skid steer at 5:31 AM.\n\nThe truck is a dark flatbed with a red cab. No plate is readable in any angle.',
      confirmed:'The skid steer was parked by the fence at 5:05 AM and is gone by 5:31 AM.',possible:'The same truck appears again on the Neuhaus St side at 6:02 AM.',
      questions:'Who had the gate code that morning?',customer:'A flatbed truck removed the skid steer between 5:12 and 5:31 AM.',
      monitoring:'No alarm was received from this site during the window.',response:'No dispatch. The site was disarmed at 5:00 AM by schedule.',
      coverage:'Two units and three cameras covered the window. SS007_1 has two short gaps.'},
    gaps:['SOLARSPOTTER 007 · SS007_1 at '+day+'11:05:12.000Z — Only part of the hour was recorded (22 of 60 minutes).',
      'SOLARSPOTTER 007 · SS007_1 at '+day+'12:05:12.000Z — Only part of the hour was recorded (31 of 60 minutes).',
      'SPOTTER 101 · SP101_3 at '+day+'13:00:00.000Z — No usable video came back.'],
    timeline:[{at:day+'10:00:00Z',source:'Watchful',text:'Site disarmed by schedule.'},{at:day+'10:12:07Z',source:'Camera',text:'Truck enters by the north gate.'},
      {at:day+'10:31:12Z',source:'Camera',text:'Truck leaves with the skid steer.'}],
    files:{pdf:base+ids.ready+'/report.pdf?token=t',video:base+ids.ready+'/case.mp4?token=t'},
    history:[{revision:8,status:'needs_input',at:T(300)},{revision:4,status:'needs_input',at:T(900)}],
    email:'Site: Inteplast Warehouse\nDate: Tue, Oct 6, 2026 (Central time)\nTime: 5:05 AM to 9:40 AM\nLook for: equipment leaving',
    evidence:[
      clip(ids.ready,1,'SOLARSPOTTER 007 · SS007_1','10:12:07',1,{key:true,event:'ev1',headline:'Flatbed truck enters by the north gate',caption:'Key view · A dark flatbed with a red cab backs up to the fence.',clock:day+'10:12:07Z',offset:4}),
      clip(ids.ready,2,'SOLARSPOTTER 007 · SS007_2','10:12:31',2,{key:true,event:'ev1',caption:'Second angle of the truck and the skid steer.',clock:day+'10:12:31Z',offset:2}),
      clip(ids.ready,3,'SOLARSPOTTER 007 · SS007_1','10:31:12',3,{key:true,event:'ev2',headline:'Skid steer is loaded and the truck leaves',caption:'Key view · The skid steer is driven onto the flatbed.',clock:day+'10:31:12Z',offset:6}),
      clip(ids.ready,4,'SPOTTER 101 · SP101_3','11:02:44',4,{key:true,event:'ev3',headline:'Same truck on the Neuhaus St side',caption:'Key view · A matching truck passes the south camera.',clock:day+'11:02:44Z',offset:3}),
      {id:'p5',camera:'SOLARSPOTTER 007 · SS007_2',at:day+'12:42:38Z',seconds:0,caption:'Key view · The parking spot by the fence is empty.',key:true,event:'ev4',headline:'Spot by the fence is empty',still:base+ids.ready+'/s5.jpg?token=t'},
      clip(ids.ready,6,'SPOTTER 101 · SP101_3','13:13:49',6),
    ]}),
  queued:mk('queued','queued','Cedar Heights · Copper theft','Cedar Heights','Waiting for Vision to review your note',0,7),
  approved:mk('approved','approved','Heritage · Fence cut','Heritage','Approved',100,1500),
  failed:mk('failed','failed','Oak Ridge · Vehicle break-in','Oak Ridge','Collection interrupted',40,320,{question:'The collector repeatedly timed out. Retry this case or narrow the time range.'}),
  cancelled:mk('cancelled','cancelled','Test request','Shop','Cancelled',0,4000),
};
const sites=[{site:'Rosenberger Construction: Inteplast Warehouse · 7255 Neuhaus St, Houston, Tx, 77061',units:['SOLARSPOTTER 007','SPOTTER 101']},{site:'Heritage Plaza · 1200 Main St, Houston, TX',units:['RANGER 004']}];

async function mount(page){
  const {app}=await mountFleet(page,false,{cameraStatus});
  const host=app.locator('.cos-board-host');
  const stills=process.env.STILLS||'';
  await page.route(base+'**',route=>{
    const m=/\/(s\d)\.jpg/.exec(route.request().url());
    if(m && stills && fs.existsSync(stills+'/'+m[1]+'.jpg')) return route.fulfill({headers,contentType:'image/jpeg',body:fs.readFileSync(stills+'/'+m[1]+'.jpg')});
    return route.fulfill({headers,status:404,body:''});
  });
  await page.route(/\/functions\/v1\/cos-investigations(\?|$)/,route=>{
    if(route.request().method()==='OPTIONS') return route.fulfill({status:204,headers});
    const body=route.request().postDataJSON();
    if(body.action==='list') return route.fulfill({headers,json:{cases:Object.values(cases).map(({evidence,report,timeline,gaps,history,email,files,...c})=>c)}});
    if(body.action==='sites') return route.fulfill({headers,json:{sites}});
    const item=Object.values(cases).find(c=>c.id===body.id);
    return item ? route.fulfill({headers,json:{item}}) : route.fulfill({status:404,headers,json:{error:'none'}});
  });
  await expect(host).toBeVisible();
  await run(host,r=>r.ownerDocument.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(()=>run(host,r=>!r.getElementById('tabInvestigations').hidden)).toBe(true);
  await run(host,r=>r.getElementById('tabInvestigations').click());
  await expect.poll(()=>run(host,r=>r.querySelectorAll('#viewInvestigations .iv-case').length)).toBeGreaterThan(3);
  return host;
}
const settle=page=>page.waitForTimeout(350);
async function shot(page,info,name){ await settle(page); await page.screenshot({path:process.env.SHOT_DIR+'/'+name+'-'+info.project.name+'.png'}); }
const into=(host,sel,block='start')=>run(host,(r,[sel,block])=>{const el=r.querySelector('#viewInvestigations '+sel); if(el) el.scrollIntoView({block});return !!el;},[sel,block]);
const open=async(host,key)=>{
  await run(host,(r,id)=>{const b=[...r.querySelectorAll('#viewInvestigations .iv-case')].find(x=>x.textContent.toLowerCase().includes(id.slice(0,8))); b.click();},ids[key]);
  await expect.poll(()=>run(host,r=>!!r.querySelector('#viewInvestigations .iv-body'))).toBe(true);
};
const back=async host=>{
  await run(host,r=>r.querySelector('#viewInvestigations .iv-nav button').click());
  await expect.poll(()=>run(host,r=>r.querySelectorAll('#viewInvestigations .iv-case').length)).toBeGreaterThan(3);
};

test('look pictures: Investigate list and form',async({page},info)=>{
  const host=await mount(page);
  await shot(page,info,'01-list');
  await into(host,'.iv-list');
  await shot(page,info,'02-cases');
  await run(host,r=>{const b=r.querySelector('#viewInvestigations .iv-new');if(b&&b.offsetWidth)b.click();});
  await into(host,'.iv-intake');
  await run(host,r=>{const el=r.getElementById('ivSite');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'inteplast');el.dispatchEvent(new Event('input',{bubbles:true,composed:true}));});
  await expect.poll(()=>run(host,r=>r.querySelectorAll('#viewInvestigations .iv-pick').length)).toBe(1);
  await run(host,r=>r.querySelector('#viewInvestigations .iv-pick').click());
  await shot(page,info,'03-form-picked');
});

test('look pictures: a running case',async({page},info)=>{
  const host=await mount(page);
  await open(host,'collect');
  await shot(page,info,'04-running');
  await into(host,'.iv-sofar');
  await shot(page,info,'05-running-footage');
});

test('look pictures: a case that needs an answer',async({page},info)=>{
  const host=await mount(page);
  await open(host,'need');
  await shot(page,info,'06-needs-answer');
  await into(host,'.iv-review','center');
  await shot(page,info,'06b-answer');
});

test('look pictures: a ready report',async({page},info)=>{
  const host=await mount(page);
  await open(host,'ready');
  await shot(page,info,'07-ready');
  await into(host,'.iv-glance');
  await shot(page,info,'07a-top-buttons');
  await into(host,'.iv-compiled');
  await shot(page,info,'07b-compiled');
  await into(host,'.iv-findings');
  await shot(page,info,'08-ready-findings');
  await into(host,'.iv-views');
  await shot(page,info,'09-ready-timeline');
  await into(host,'.iv-sources');
  await shot(page,info,'10-ready-sources');
  await into(host,'.iv-review');
  await shot(page,info,'11-ready-decision');
});
