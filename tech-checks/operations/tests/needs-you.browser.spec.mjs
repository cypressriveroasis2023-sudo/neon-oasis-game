// Needs you (More > Needs you), 23 Dec 2026. Full compiled app, synthetic answers only:
// no real sign-in, no external request, nothing sent or changed.
import {test,expect} from '@playwright/test';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};
const H=(o)=>({label:'mlk_day_2027',name:'Martin Luther King Jr. Day',holiday_date:'2027-01-18',start_local:'2027-01-17T18:00:00',end_local:'2027-01-19T07:00:00',send_on:'2026-12-28',reminder_on:'2027-01-11',answer_by:'2027-01-13',
  status:'planned',legacy:false,cameras_on:true,prepared_at:'2026-12-22T12:00:00Z',notified_ready_at:null,approved_by:null,approved_at:null,sent_at:null,reminded_at:null,apply_report_at:null,restore_report_at:null,window_text:'x',notes:null,
  counts:{sites:84,sent:0,left_out:5,answered:0,waiting:84,closed:0,normal:0,own_times:0},...o});
const C=(o)=>({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',title:'Synthetic gate case',revision:2,status:'needs_input',stage:'Waiting',progress:40,created_at:'2026-12-23T10:00:00Z',updated_at:'2026-12-23T11:00:00Z',question:'Which gate?',...o});

async function mount(page,{watch=undefined,replies=undefined,role='owner',cases=[C({}),C({id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',title:'Synthetic yard case',status:'ready',question:undefined})],holidays=[H({})],fix={contract:'COS_FIX_LIST_V1',mhelpHolds:[{productId:'5',unitNumber:'SYNTHETIC 900',category:'Spotter',placement:'FIELD',customer:'Synthetic'}],recent:[]},casesStatus=200,ownerOnly=true,desk={jobs:[{id:'j1',tech_id:'t',tech:'Synthetic IT',title:'Spotter 900 recorder',problem:'',do_today:'x',unit:'',status:'open',created_at:'2026-12-22T15:00:00Z',closed_at:null,last:null,today:null,missed:false,carried:true,helpOpen:{id:'r1',day:'2026-12-23',result:'not_done',did:'d',left_text:'l',need_manager:true,need_text:'The recorder password',help_answered_at:null,help_answer:null}}],pos:[]}}={}) {
  const state={errors:[],writes:[]};
  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/needs-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST — NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#needs-you"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const fn=url.pathname.split('/functions/v1/')[1]||'';
    if(fn==='cos-site-watch'){
      const body=request.postDataJSON();
      if(!watch)return route.fulfill({status:404,headers,json:{error:'not there'}});
      if(body.action==='set'){state.writes.push(fn+':'+body.key+':'+body.status+':'+body.reason);watch.sites=watch.sites.map(s=>s.key===body.key?{...s,state:'off'}:s);}
      return route.fulfill({headers,json:{ok:true,canSet:true,...watch}});
    }
    if(fn==='cos-text-blast'){
      const body=request.postDataJSON();
      if(body.action==='setup')return route.fulfill({status:503,headers,json:{error:'Synthetic: not read'}});   // the Text customers screen opening: a read
      if(body.action!=='replies'){state.writes.push(fn+':'+body.action);return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});}
      return replies===undefined?route.fulfill({status:400,headers,json:{error:'The request could not be read.'}}):replies===null?route.fulfill({status:503,headers,json:{error:'down'}}):route.fulfill({headers,json:{ok:true,replies}});
    }
    if(['holiday-cal','cos-investigations','cos-fix-list','cos-work-desk'].includes(fn)){
      const body=request.postDataJSON();
      // This screen only reads. Any other action is a failure of the test.
      // Opening the Holiday calendar from a card reads that holiday's detail: also a read.
      if(fn==='holiday-cal'&&body.action==='detail')return route.fulfill({headers,json:{ok:true,holiday:holidays.find(h=>h.label===body.label),sites:[]}});
      if(!['list','read','jobs','pos'].includes(body.action)){state.writes.push(fn+':'+body.action);return route.fulfill({status:400,headers,json:{ok:false,error:'Synthetic writes prohibited'}});}
      if(fn==='holiday-cal')return route.fulfill({headers,json:{ok:true,today:'2026-12-23',holidays}});
      if(fn==='cos-work-desk')return route.fulfill({headers,json:body.action==='jobs'?{ok:true,today:'2026-12-23',role:'owner',jobs:desk.jobs,techs:[]}:{ok:true,role:'owner',pos:desk.pos}});
      if(fn==='cos-investigations')return route.fulfill({status:casesStatus,headers,json:casesStatus===200?{cases}:{error:'down'}});
      return route.fulfill({headers,json:fix});
    }
    if(!url.pathname.endsWith('/functions/v1/cos-operations-pages'))return route.abort('blockedbyclient');
    const body=request.postDataJSON();
    if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});
    const data=body.path==='/api/session'?{...owner,...(role==='it'?{role:'IT',legacyOwner:false,productionOwnerUserId:null}:{})}:body.path==='/api/field-map'?{items:[],inventoryItems:[],summary:{fieldUnits:0,mappedUnits:0,unitGps:0,missingGps:0},generatedAt:fresh}:body.path==='/api/camera-health/summary-v3'?snapshot([]):{items:[]};
    return route.fulfill({headers,json:data});
  });
  await page.clock.setFixedTime(new Date('2026-12-23T15:00:00Z'));
  await page.goto('/needs-fixture');
  const app=page.frameLocator('iframe');
  if(ownerOnly)await expect(app.getByRole('region',{name:'Needs you'})).toBeVisible();
  return {app,state};
}
const fits=async app=>{const g=await app.locator('.nyd').evaluate(e=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,r:e.getBoundingClientRect().right}));expect(g.s).toBeLessThanOrEqual(g.w+1);expect(g.r).toBeLessThanOrEqual(g.w+1);};

test('one list, most urgent first, and a source that was not read is named',async({page},info)=>{
  const {app,state}=await mount(page);
  const list=app.getByRole('region',{name:'Needs you'});
  await expect(list.getByRole('heading',{level:2})).toHaveText('4 things need you');
  const cards=list.locator('.nyd-card');
  await expect(cards).toHaveCount(5);
  // A tech's help request (Jobs and POs) comes first.
  await expect(cards.nth(0)).toContainText('Synthetic IT needs your help');
  await expect(cards.nth(0)).toContainText('The recorder password');
  await expect(cards.nth(1)).toContainText('Investigation needs your answer');
  await expect(cards.nth(1)).toContainText('Which gate?');
  await expect(cards.nth(2)).toContainText('Report ready for your approval');
  await expect(cards.nth(3)).toContainText('Martin Luther King Jr. Day: customer emails wait for your OK');
  await expect(cards.nth(4)).toContainText('1 unit held on the Fix list');
  for(let i=0;i<5;i++)await expect(cards.nth(i).locator('.nyd-todo')).toContainText('Do:');
  // The board has not drawn in this test, so its down units are not claimed to be none.
  await expect(list.getByRole('alert')).toContainText('Could not read: Fleet board');
  // Buttons are big enough to tap on a phone.
  const box=await cards.nth(0).getByRole('button').boundingBox();
  expect(box.height).toBeGreaterThanOrEqual(44);
  await fits(app);
  await page.screenshot({path:info.outputPath('needs-you.png'),fullPage:true});
  expect(state.writes).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('a card opens the tool that settles it, and a failed read is never "nothing waiting"',async({page})=>{
  const {app,state}=await mount(page,{casesStatus:500,holidays:[H({})],fix:{contract:'COS_FIX_LIST_V1',mhelpHolds:[],recent:[]},desk:{jobs:[],pos:[]}});
  const list=app.getByRole('region',{name:'Needs you'});
  await expect(list.getByRole('heading',{level:2})).toHaveText('1 thing needs you');
  await expect(list.getByRole('alert')).toContainText('Investigations');
  await list.getByRole('button',{name:/Open the Holiday calendar/}).click();
  await expect(app.getByRole('region',{name:'Holiday calendar'})).toBeVisible();
  expect(state.writes).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('an IT sign-in gets no list',async({page})=>{
  const {app,state}=await mount(page,{role:'it',ownerOnly:false});
  await page.waitForLoadState('networkidle');
  await expect(app.locator('.nyd-card')).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test('a text reply COS could not handle is a card that opens Text customers',async({page},info)=>{
  const fx=await import('./fixtures/text-blast-fixtures.mjs');
  const {app,state}=await mount(page,{replies:fx.replies(),cases:[],holidays:[],fix:{contract:'COS_FIX_LIST_V1',mhelpHolds:[],recent:[]},desk:{jobs:[],pos:[]}});
  const list=app.getByRole('region',{name:'Needs you'});
  await expect(list.getByRole('heading',{level:2})).toHaveText('2 things need you');
  const cards=list.locator('.nyd-card[data-kind="reply"]');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Text reply from Ana Synthetic \u00b7 ends 0101');
  await expect(cards.nth(0)).toContainText('\u201cWe close at noon Friday\u201d \u00b7 Memorial Day \u00b7 Sample Landing');
  await expect(cards.nth(0).locator('.nyd-todo')).toContainText('Read it in Text customers, Replies, then tap Done.');
  await fits(app);
  await page.screenshot({path:info.outputPath('needs-you-replies.png'),fullPage:true});
  await cards.nth(0).getByRole('button',{name:/Open Text customers/}).click();
  await expect(app.getByRole('region',{name:'Text customers',exact:true})).toBeVisible();
  expect(state.writes).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('reply reading that could not be read is named; a server without it is not',async({page})=>{
  const down=await mount(page,{replies:null,cases:[],holidays:[],fix:{contract:'COS_FIX_LIST_V1',mhelpHolds:[],recent:[]},desk:{jobs:[],pos:[]}});
  await expect(down.app.getByRole('region',{name:'Needs you'}).getByRole('alert')).toContainText('Text replies');
  const none=await mount(page,{cases:[],holidays:[],fix:{contract:'COS_FIX_LIST_V1',mhelpHolds:[],recent:[]},desk:{jobs:[],pos:[]}});
  await expect(none.app.getByRole('region',{name:'Needs you'}).getByRole('alert')).not.toContainText('Text replies');
});

test('a site nobody is watching comes first, and the Owner can say it is not monitored, with a reason',async({page},info)=>{
  const S=o=>({name:'Synthetic High School',units:['Spotter 900'],state:'bad',code:'testmode',problem:'In Watchful but in Test',todo:'Finish the test and put the site back on Auto in Watchful.',reason:'',changedBy:'Synthetic Tech',changedAt:'2026-12-09T18:42:00Z',since:'2026-12-23T12:00:00Z',...o});
  const {app,state}=await mount(page,{watch:{okAt:'2026-12-23T14:00:00Z',sites:[S({key:'a'}),S({key:'b',name:'Synthetic Yard',state:'ask',code:'missing',problem:'Not in Watchful',todo:'Is this site monitored?',changedAt:null,changedBy:''}),S({key:'c',state:'ok'})]}});
  const cards=app.locator('.nyd-card[data-kind=watch]');
  await expect(cards).toHaveCount(2);
  await expect(app.locator('.nyd-card').first()).toContainText('Nobody is watching Synthetic High School');
  await expect(cards.nth(0)).toContainText('Since Dec 9 (13 days), changed by Synthetic Tech');
  await expect(cards.nth(1).getByRole('button',{name:'Yes, it should be monitored'})).toBeVisible();
  await cards.nth(1).getByRole('button',{name:'Not monitored…'}).click();
  const save=cards.nth(1).getByRole('button',{name:'Save: not monitored'});
  await expect(save).toBeDisabled();
  await cards.nth(1).getByRole('textbox').fill('Customer paused it, Synthetic');
  await fits(app);
  if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/watch-'+info.project.name+'.png'});
  await save.click();
  await expect(cards).toHaveCount(1);
  expect(state.writes).toEqual(['cos-site-watch:b:not_monitored:Customer paused it, Synthetic']);
  expect(state.errors).toEqual([]);
});
