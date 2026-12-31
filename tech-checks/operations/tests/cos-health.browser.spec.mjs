// COS Health (More > COS Health), 31 Dec 2026. Full compiled app, synthetic answers only: no real sign-in, no real
// job, nothing run and nothing written. NOW is Thu 31 Dec 2026, 12:35 UTC (6:35 AM Central).
import {test,expect} from '@playwright/test';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};
const NOW='2026-12-31T12:35:00.000Z';
const t=(d,h,m,s=0)=>new Date(Date.UTC(2026,11,d,h,m,s)).toISOString();
const J=(id,name,schedule,over={})=>({id,name,schedule,active:true,target:null,lastStart:t(31,12,34,40),lastStatus:'succeeded',lastMessage:null,runs24:1440,failed24:0,maxGapSec:60,runsWindow:2880,...over});
const answer=()=>({generatedAt:NOW,windowHours:48,jobs:[
  J(1,'synthetic-camera-pulse-60s','* * * * *'),
  J(2,'synthetic-investigations','5 seconds',{runs24:17199,failed24:1}),
  J(3,'synthetic-morning-summary','45 12,13 * * *',{lastStart:t(29,13,45),runs24:0}),
  J(4,'synthetic-holiday-apply-newyear','31,35,38,40,50,56 23 31 12 *',{lastStart:null,lastStatus:null,runs24:0,runsWindow:0}),
  J(5,'synthetic-old-email','* * * * *',{active:false,lastStart:null,lastStatus:null,runs24:0,runsWindow:0}),
  J(6,'synthetic-router-pull','7,37 * * * *',{lastStart:t(31,12,7),runs24:48}),
  J(7,'synthetic-health-sweep','0,15,30,45 * * * *',{lastStart:t(31,12,30),runs24:96}),
  J(8,'synthetic-nvr-pictures','* * * * *'),
  J(9,'synthetic-handoff-notify','* * * * *'),
  J(10,'synthetic-unit-down-alert','2-59/5 * * * *',{lastStart:t(31,12,32),runs24:288}),
  J(11,'synthetic-watchful-sync','5-59/15 * * * *',{lastStart:t(31,12,35),runs24:96}),
],replies:{since:t(31,6,35),total:3584,ok:3487,bad:97,groups:[
  {code:'429',say:'{"error":"A check just started. Try again in a few seconds."}',count:54,last:t(31,12,34)},
  {code:'502',say:'{"ok":false,"error":"Synthetic provider code 2082"}',count:43,last:t(31,12,29)}]}});

async function mount(page,{role='owner',data=answer(),status=200}={}){
  const state={errors:[],writes:[],reads:0};
  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/cos-health-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST — NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#cos-health"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const fn=(url.pathname.split('/functions/v1/')[1]||'');
    if(fn==='cos-health'){
      const body=request.postDataJSON();
      if(request.headers().authorization!=='Bearer synthetic-test-only')return route.fulfill({status:401,headers,json:{error:'Sign in to COS to continue.'}});
      // The only request this screen may ever make is a plain read.
      if(JSON.stringify(body)!=='{"action":"read"}'){state.writes.push(fn+':'+JSON.stringify(body));return route.fulfill({status:400,headers,json:{error:'The request could not be read.'}});}
      if(status===403)return route.fulfill({status,headers,json:{error:'COS Health is for COS Owner and IT accounts.'}});
      if(status!==200)return route.fulfill({status,headers,json:status===404?{}:{error:'COS Health is unavailable right now.'}});
      state.reads++;
      return route.fulfill({headers,json:data});
    }
    if(!url.pathname.endsWith('/functions/v1/cos-operations-pages'))return route.abort('blockedbyclient');
    const body=request.postDataJSON();
    if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});
    const data2=body.path==='/api/session'?owner:body.path==='/api/field-map'?{items:[],inventoryItems:[],summary:{fieldUnits:0,mappedUnits:0,unitGps:0,missingGps:0},generatedAt:fresh}:body.path==='/api/unit-camera-status'?snapshot():{};
    return route.fulfill({headers,json:data2});
  });
  await page.clock.setFixedTime(new Date(NOW));
  await page.goto('/cos-health-fixture');
  const app=page.frameLocator('iframe');
  await expect(app.getByRole('region',{name:'COS Health',exact:true})).toBeVisible();
  return {app,state};
}
const fits=async app=>{const g=await app.locator('.ord').evaluate(e=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,r:e.getBoundingClientRect().right}));expect(g.s).toBeLessThanOrEqual(g.w+1);expect(g.r).toBeLessThanOrEqual(g.w+1);};

test('the screen leads with the late job, lists what came back, and opens the rest on a tap',async({page},info)=>{
  const {app,state}=await mount(page);
  const desk=app.getByRole('region',{name:'COS Health',exact:true});
  await expect(desk.locator('.ord-hero h2')).toHaveText('1 automatic job needs a look');
  await expect(desk.locator('.ord-hero')).toContainText('10 jobs are switched on. Together they ran 22,047 times in the last 24 hours.');
  await expect(desk.locator('.ord-facts dd')).toHaveText(['10','1','22,047','97']);
  // What needs a look comes first and is never folded away.
  const groups=desk.locator('.ord-list>li');
  await expect(groups).toHaveCount(5);
  await expect(groups.nth(0)).toHaveAttribute('data-group','look');
  const late=groups.nth(0).locator('.chd-rows>li');
  await expect(late).toHaveCount(1);
  await expect(late.locator('.chd-state')).toHaveText('Late');
  await expect(late.locator('b')).toHaveText('Synthetic morning summary');
  await expect(late.locator('.chd-line')).toHaveText('Was due Wed, Dec 30, 7:45 AM and has not run.');
  // Then what the outside systems answered.
  await expect(groups.nth(1)).toHaveAttribute('data-group','answers');
  await expect(groups.nth(1)).toContainText('3,487 of 3,584 calls answered OK since today 12:35 AM. 97 came back with an error:');
  await expect(groups.nth(1).locator('.chd-rows>li')).toHaveCount(2);
  await expect(groups.nth(1).locator('.chd-rows>li').first()).toContainText('54 times, code 429, last today 6:34 AM');
  // Then the jobs that ran: the first six, the rest one tap away.
  await expect(groups.nth(2)).toHaveAttribute('data-group','ok');
  await expect(groups.nth(2).locator('.chd-rows>li')).toHaveCount(6);
  await groups.nth(2).getByRole('button',{name:'Show all 8'}).click();
  await expect(groups.nth(2).locator('.chd-rows>li')).toHaveCount(8);
  await expect(groups.nth(2).locator('.chd-rows>li[data-job="synthetic-investigations"]')).toContainText('Every 5 seconds');
  await expect(groups.nth(2).locator('.chd-rows>li[data-job="synthetic-investigations"]')).toContainText('17,199 runs in 24 hours, 1 did not start');
  await expect(groups.nth(3)).toHaveAttribute('data-group','waiting');
  await expect(groups.nth(3)).toContainText('Next run today 5:31 PM.');
  await expect(groups.nth(4)).toHaveAttribute('data-group','off');
  await expect(groups.nth(4)).toContainText('Switched off.');
  await fits(app);
  await info.attach('cos-health',{body:await page.screenshot({fullPage:true}),contentType:'image/png'});
  // Read again is a second read and nothing else.
  await desk.getByRole('button',{name:'Read again'}).click();
  await expect.poll(()=>state.reads).toBe(2);
  expect(state.writes).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('a refusal or a server that does not answer says so in plain words',async({page})=>{
  const refused=await mount(page,{status:403});
  const desk=refused.app.getByRole('region',{name:'COS Health',exact:true});
  await expect(desk.locator('.ord-hero h2')).toHaveText('COS Health could not be read');
  await expect(desk.locator('.ord-hero')).toContainText('COS Health is for COS Owner and IT accounts.');
  await expect(desk.locator('.ord-list')).toHaveCount(0);
  expect(refused.state.errors).toEqual([]);
});

test('when every job ran on time the headline says so',async({page})=>{
  const data=answer();
  data.jobs=data.jobs.filter(j=>j.id!==3);
  data.replies={since:t(31,6,35),total:120,ok:120,bad:0,groups:[]};
  const {app,state}=await mount(page,{data});
  const desk=app.getByRole('region',{name:'COS Health',exact:true});
  await expect(desk.locator('.ord-hero h2')).toHaveText('All 8 jobs that were due ran on time');
  await expect(desk.locator('.ord-list>li').first()).toHaveAttribute('data-group','answers');
  await expect(desk.locator('.ord-list>li').first()).toContainText('None came back with an error.');
  await fits(app);
  expect(state.errors).toEqual([]);
});
