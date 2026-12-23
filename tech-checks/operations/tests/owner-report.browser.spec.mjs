// Owner report (More > Owner report), 23 Dec 2026. Full compiled app, synthetic answers only:
// no real sign-in, no external request, nothing sent or changed. The file is made in the browser and read back here.
import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};
const J=(o)=>({id:'j1',tech_id:'t',tech:'Synthetic IT',title:'Synthetic recorder login',problem:'',do_today:'Fix it',unit:'',status:'open',created_at:'2026-12-21T15:00:00Z',closed_at:null,last:null,today:null,missed:false,carried:false,helpOpen:null,...o});
const P=(o)=>({id:'p1',who:'Synthetic Service',vendor:'Synthetic Depot',what:'Sand',amount_limit:40,unit:'',status:'approved',po_number:90001,decided_at:'2026-12-22T15:00:00Z',decision_note:null,created_at:'2026-12-22T14:00:00Z',line:'',...o});
const CAM=(o)=>({id:1,unit:'SYNTHETIC 903',camera:'SYNTHETIC 903 Cam 1',placement:'FIELD',customer:'Synthetic Homes',verdict:'green',reason:'Recorded all day.',todo:null,recordedS:86400,totalMb:500000,freeMb:1000,recorder:false,daysHeld:9,...o});
const sd={day:'2026-12-22',checkedAt:'2026-12-23T13:00:00Z',counts:{green:1,red:1},mailed:true,cameras:[CAM({}),CAM({id:2,unit:'SYNTHETIC 904',camera:'SYNTHETIC 904 Cam 2',verdict:'red',reason:'Nothing was recorded.',recordedS:0})]};
const routers={routers:[{unit:'SYNTHETIC 905',serial:'synthetic-1',port:8080,nightDrops:3}],unmatched:[],units:[],restartShopOnly:false};

async function mount(page,{role='owner',sdStatus=200,expectRegion=true}={}){
  const state={errors:[],writes:[]};
  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/owner-report-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST — NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#owner-report"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const fn=(url.pathname.split('/functions/v1/')[1]||'');
    if(['cos-investigations','cos-work-desk','cos-sd-check','cos-router-details'].includes(fn)){
      const body=request.postDataJSON();
      // This screen only reads. Any other action is a failure of the test.
      if(!['list','read','jobs','pos'].includes(body.action)){state.writes.push(fn+':'+body.action);return route.fulfill({status:400,headers,json:{ok:false,error:'Synthetic writes prohibited'}});}
      if(fn==='cos-work-desk')return route.fulfill({headers,json:body.action==='jobs'?{ok:true,today:'2026-12-23',role:'owner',jobs:[J({status:'done',closed_at:'2026-12-22T20:00:00Z',last:{id:'r',day:'2026-12-22',result:'done',did:'Reset the recorder password.',left_text:'',need_manager:false,need_text:'',help_answered_at:null,help_answer:null}})],techs:[]}:{ok:true,role:'owner',pos:[P({})]}});
      if(fn==='cos-investigations')return route.fulfill({headers,json:{cases:[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',title:'Synthetic gate case',revision:2,status:'ready',stage:'Done',progress:100,created_at:'2026-12-22T10:00:00Z',updated_at:'2026-12-23T11:00:00Z'}]}});
      if(fn==='cos-sd-check')return route.fulfill({status:sdStatus,headers,json:sdStatus===200?sd:{error:'down'}});
      return route.fulfill({headers,json:routers});
    }
    if(!url.pathname.endsWith('/functions/v1/cos-operations-pages'))return route.abort('blockedbyclient');
    const body=request.postDataJSON();
    if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});
    const data=body.path==='/api/session'?{...owner,...(role==='it'?{role:'IT',legacyOwner:false,productionOwnerUserId:null}:{})}:body.path==='/api/field-map'?{items:[],inventoryItems:[],summary:{fieldUnits:0,mappedUnits:0,unitGps:0,missingGps:0},generatedAt:fresh}:body.path==='/api/camera-health/summary-v3'?snapshot([]):{items:[]};
    return route.fulfill({headers,json:data});
  });
  await page.clock.setFixedTime(new Date('2026-12-23T15:00:00Z'));
  await page.goto('/owner-report-fixture');
  const app=page.frameLocator('iframe');
  if(expectRegion)await expect(app.getByRole('region',{name:'Owner report'})).toBeVisible();
  return {app,state};
}
const fits=async app=>{const g=await app.locator('.ord').evaluate(e=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,r:e.getBoundingClientRect().right}));expect(g.s).toBeLessThanOrEqual(g.w+1);expect(g.r).toBeLessThanOrEqual(g.w+1);};

test('the week is shown for review, then one tap makes the PDF with the notes in it',async({page},info)=>{
  const {app,state}=await mount(page);
  const report=app.getByRole('region',{name:'Owner report'});
  await expect(report.locator('.ord-week')).toHaveText('Week of Dec 17 to Dec 23, 2026');
  // The board has not drawn in this test: its count is left out and named, never printed as zero.
  await expect(report.getByRole('alert')).toContainText('Fleet board count');
  await expect(report.locator('.ord-card')).toHaveCount(5);
  await expect(report.locator('[data-section="repeat"]')).toContainText('SYNTHETIC 905 · dropped overnight 3 of the last 7 nights');
  await expect(report.locator('[data-section="sd"]')).toContainText('SYNTHETIC 904');
  await expect(report.locator('[data-section="jobs"]')).toContainText('Finished · Synthetic IT · Synthetic recorder login');
  await expect(report.locator('[data-section="pos"]')).toContainText('PO #90001 · Synthetic Service · Synthetic Depot · up to $40.00');
  await expect(report.locator('[data-section="cases"]')).toContainText('Synthetic gate case · Ready for approval');
  await expect(report.locator('.ord-hero')).toContainText('1 IT job finished, 1 PO approved (up to $40.00)');
  const notes=report.getByRole('textbox',{name:/Your notes for the owner/});
  await notes.fill('Synthetic manager note.');
  await expect(report.locator('.ord-count')).toContainText('23 of 1000');
  const go=report.getByRole('button',{name:/^(Get|Save) the report$/});
  expect((await go.boundingBox()).height).toBeGreaterThanOrEqual(48);
  await fits(app);
  await page.screenshot({path:info.outputPath('owner-report.png'),fullPage:true});
  const download=page.waitForEvent('download');
  await go.click();
  const file=await download;
  expect(file.suggestedFilename()).toBe('COS weekly report - 2026-12-17 to 2026-12-23.pdf');
  const raw=readFileSync(await file.path()).toString('latin1');
  expect(raw.startsWith('%PDF-1.4')).toBe(true);
  for(const want of ['WEEKLY OPERATIONS REPORT','FROM THE MANAGER','Synthetic manager note.','REPEAT PROBLEM UNITS','PURCHASE ORDERS THIS WEEK','Prepared by Synthetic Owner'])expect(raw).toContain(want);
  expect(raw).not.toContain('FLEET RIGHT NOW');
  await expect(report.getByRole('link',{name:/Open COS weekly report/})).toBeVisible();
  await expect(report.getByRole('button',{name:/it again$/})).toBeVisible();
  // Changing the notes clears the made file, so an old file is never offered as the current one.
  await notes.fill('Changed.');
  await expect(report.getByRole('link',{name:/Open COS weekly report/})).toHaveCount(0);
  expect(state.writes).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('a source that fails is named and left out of the screen and the file',async({page})=>{
  const {app,state}=await mount(page,{sdStatus:500});
  const report=app.getByRole('region',{name:'Owner report'});
  await expect(report.getByRole('alert')).toContainText('SD card check');
  await expect(report.locator('[data-section="sd"]')).toHaveCount(0);
  await expect(report.locator('.ord-card')).toHaveCount(4);
  expect(state.writes).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('an IT sign-in gets no report',async({page})=>{
  const {app,state}=await mount(page,{role:'it',expectRegion:false});
  await page.waitForLoadState('networkidle');
  await expect(app.locator('.ord-card')).toHaveCount(0);
  await expect(app.getByRole('button',{name:/the report$/})).toHaveCount(0);
  expect(state.writes).toEqual([]);
});
