import { openWorkspace } from './navigation-helper.mjs';
import { primaryNav, expectApprovedAreas, openApprovedMore, dismissApprovedMore, openCheckManagement } from './approved-shell-acceptance.mjs';
import { test, expect } from '@playwright/test';
const origin='http://127.0.0.1:4173';
const edge='https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-operations-pages';
// Auth tokens and records are synthetic. Every non-local network request is blocked or intercepted.
async function mount(page,{role='owner',failJobs=false}={}){
 const requests=[];
 await page.route('**/*',async route=>{
  const url=route.request().url();
  if(url===origin+'/vision-test')return route.fulfill({contentType:'text/html',body:`<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{border:0;width:100%;height:100vh}</style></head><body><iframe title="Native Vision" src="/?theme=vision#today"></iframe><script>addEventListener('message',e=>{if(e.origin===location.origin&&e.data.type==='COS_OPERATIONS_TOKEN_REQUEST')e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,accessToken:'synthetic-only',role:'${role}'},location.origin)});</script></body></html>`});
  if(url.startsWith(origin+'/'))return route.continue();
  if(url!==edge)return route.abort('blockedbyclient');
  const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
  const request=route.request().postDataJSON();requests.push(request);
  if(request.method!=='GET')throw Error('Unexpected write in read-only shell test');
  if(failJobs&&request.path==='/api/jobs')return route.fulfill({status:503,headers,contentType:'application/json',body:JSON.stringify({error:'Fixture unavailable'})});
  const data=request.path==='/api/routers'?{ items: [], source: 'camera_health', gpsAvailable: false, generatedAt: new Date().toISOString() }:request.path==='/api/session'?{authorized:true,name:'Fixture owner',role:'Owner'}:request.path==='/api/jobs'?{items:[{id:'11111111-1111-4111-8111-111111111111',jobNumber:'FIX-101',customer:'Fixture customer',site:'Fixture site',status:'unscheduled'}]}:request.path==='/api/quotes'?{items:[{id:'quote-fixture',status:'pending approval'}]}:{items:[]};
  return route.fulfill({headers,contentType:'application/json',body:JSON.stringify(data)});
 });
 await page.goto(origin+'/vision-test');return {frame:page.frameLocator('iframe'),requests};
}
test('old VISION links open only the approved workspace and keep native navigation working',async({page},testInfo)=>{
 const {frame,requests}=await mount(page);
 await expect(frame.getByText('OPERATIONS CONNECTED',{exact:true})).toBeVisible();
 await expect(frame.getByRole('heading',{name:'Company overview',exact:true})).toBeVisible();
 await expect(frame.getByRole('region',{name:'Daily workspace'})).toHaveCount(0);
 await expect(frame.getByRole('button',{name:/Use (classic|Vision) layout/i})).toHaveCount(0);
 await expect(frame.locator('.vision-header,.vision-shell')).toHaveCount(0);
 expect(await frame.locator('body').evaluate(()=>new URLSearchParams(location.search).has('theme'))).toBe(false);
 const expectedHash={Team:'#team',Equipment:'#equipment',Today:'#today'};
 for(const [name,hash] of Object.entries(expectedHash)){
  await openWorkspace(frame,name);
  expect(await frame.locator('body').evaluate(()=>location.hash)).toBe(hash);
  const size=await frame.locator('body').evaluate(()=>({width:innerWidth,content:document.documentElement.scrollWidth}));
  expect(size.content).toBeLessThanOrEqual(size.width);
 }
 const nav=await expectApprovedAreas(frame);
 const selected=nav.locator('button.cos-approved-selected');
 await expect(selected).toHaveCount(1);
 await expect(selected).toHaveText('More');
 // 11 Dec 2026 ("One look everywhere", 4b4f22f): the selected tab is no longer a red block; it is white with its own
 // coloured border and a glowing icon tile. Only the selected tab carries that border.
 await expect(selected).toHaveCSS('color','rgb(255, 255, 255)');
 const selectedBorder=await selected.evaluate(button=>getComputedStyle(button).borderTopColor);
 const borders=await nav.locator('button:not(.cos-approved-selected)').evaluateAll(buttons=>buttons.map(button=>getComputedStyle(button).borderTopColor));
 expect(borders.every(color=>color!==selectedBorder)).toBe(true);
 const backgrounds=await nav.locator('button:not(.cos-approved-selected)').evaluateAll(buttons=>buttons.map(button=>getComputedStyle(button).backgroundColor));
 expect(backgrounds.every(color=>color!=='rgb(200, 13, 36)')).toBe(true);
 const opened=await openApprovedMore(frame);await dismissApprovedMore(frame,opened);
 await frame.locator('.company-utility-bar').screenshot({path:testInfo.outputPath('approved-header.png')});
 expect(requests.every(r=>r.method==='GET')).toBeTruthy();
});
test('missing data remains unavailable in the single workspace',async({page})=>{
 const {frame,requests}=await mount(page,{failJobs:true});
 await expect(frame.getByRole('heading',{name:'Company overview',exact:true})).toBeVisible();
 await expect(frame.getByText('Jobs could not be loaded. Retry before relying on this view.')).toHaveCount(0);
 expect(requests.some(item=>item.path==='/api/jobs')).toBe(false);
});
test('technician token cannot unlock owner Operations through an old VISION link',async({page})=>{
 const {frame,requests}=await mount(page,{role:'service'});
 await expect(frame.getByRole('heading',{name:'Operations access needs attention'})).toBeVisible();
 expect(requests).toHaveLength(0);
});
