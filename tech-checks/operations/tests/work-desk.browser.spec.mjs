// Jobs and POs (More > Jobs and POs), 23 Dec 2026. Full compiled app, synthetic answers only:
// no real sign-in, no external request, nothing sent to a tech or a vendor.
import {test,expect} from '@playwright/test';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};
const T1='22222222-2222-4222-8222-222222222222',T2='33333333-3333-4333-8333-333333333333';
const J=(o)=>({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',tech_id:T1,tech:'Synthetic IT',title:'Spotter 900 recorder',problem:'No playback since Monday',do_today:'Check the drive',unit:'SPOTTER 900',status:'open',created_at:'2026-12-22T15:00:00Z',closed_at:null,last:null,today:null,missed:false,carried:true,helpOpen:null,...o});
const R=(o)=>({id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',day:'2026-12-23',result:'not_done',did:'Drive is failing',left_text:'Swap the drive',need_manager:true,need_text:'A PO for a drive',help_answered_at:null,help_answer:null,...o});
const P=(o)=>({id:'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',who:'Synthetic Service',vendor:'Home Depot',what:'2x 10 ft conduit for SPOTTER 900',amount_limit:150,unit:'SPOTTER 900',status:'asked',po_number:null,decided_at:null,decision_note:null,created_at:'2026-12-23T15:00:00Z',line:'',...o});

async function mount(page,{role='owner',jobs,pos,inMhelp}={}) {
  const state={errors:[],calls:[],
    jobs:jobs??[J({today:R({}),helpOpen:R({})}),J({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',title:'Helios 900 zone',missed:true,unit:''}),J({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',tech_id:T2,tech:'Other IT',title:'Ranger 900 login',carried:false})],
    pos:pos??[P({}),P({id:'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',who:'Synthetic IT',vendor:'AutoZone',status:'approved',po_number:11399,line:'PO #11399 \u2013 Synthetic IT \u2013 AutoZone \u2013 up to $150.00 \u2013 2x 10 ft conduit for SPOTTER 900'})]};
  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/desk-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST — NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#work-desk"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(url.pathname.endsWith('/functions/v1/cos-work-desk')){
      const b=request.postDataJSON();state.calls.push(b);
      if(b.action==='jobs')return route.fulfill({headers,json:{ok:true,today:'2026-12-23',role:'owner',name:'Synthetic Owner',jobs:state.jobs,techs:[{id:T2,name:'Other IT'},{id:T1,name:'Synthetic IT'}],...(inMhelp?{inMhelp}:{})}});
      if(b.action==='pos')return route.fulfill({headers,json:{ok:true,role:'owner',name:'Synthetic Owner',pos:state.pos}});
      if(b.action==='job_save'){state.jobs=[...state.jobs,J({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',tech_id:b.tech_id,tech:b.tech_id===T1?'Synthetic IT':'Other IT',title:b.title,problem:b.problem,do_today:b.do_today,unit:b.unit,carried:false})];return route.fulfill({headers,json:{ok:true,id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'}});}
      if(b.action==='help_answer'){state.jobs=state.jobs.map(j=>j.helpOpen?.id===b.report_id?{...j,helpOpen:null,today:{...j.today,help_answered_at:'x',help_answer:b.answer}}:j);return route.fulfill({headers,json:{ok:true}});}
      if(b.action==='job_reopen'){state.jobs=state.jobs.map(j=>j.id===b.id?{...j,status:'open',ready:false,closed_at:null,review_note:null,sent_back_note:b.note}:j);return route.fulfill({headers,json:{ok:true}});}
      if(b.action==='job_close'){state.jobs=state.jobs.map(j=>j.id===b.id?{...j,status:'done',ready:false,needs_owner_at:null,closed_at:'2026-12-23T16:00:00Z'}:j);return route.fulfill({headers,json:{ok:true}});}
      if(b.action==='job_send_back'){state.jobs=state.jobs.map(j=>j.id===b.id?{...j,ready:false,sent_back_note:b.note}:j);return route.fulfill({headers,json:{ok:true}});}
      if(b.action==='job_cancel'){state.jobs=state.jobs.map(j=>j.id===b.id?{...j,status:'cancelled',closed_at:'2026-12-23T16:00:00Z'}:j);return route.fulfill({headers,json:{ok:true}});}
      if(b.action==='po_decide'){state.pos=state.pos.map(p=>p.id===b.id?{...p,status:b.approve?'approved':'declined',po_number:b.approve?11400:null,decision_note:b.note||null,line:'PO #11400 \u2013 Synthetic Service \u2013 Home Depot \u2013 up to $150.00 \u2013 2x 10 ft conduit for SPOTTER 900'}:p);return route.fulfill({headers,json:{ok:true,status:b.approve?'approved':'declined',po_number:b.approve?11400:null}});}
      return route.fulfill({status:400,headers,json:{ok:false,error:'not in this test'}});
    }
    if(!url.pathname.endsWith('/functions/v1/cos-operations-pages'))return route.abort('blockedbyclient');
    const body=request.postDataJSON();
    if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});
    const data=body.path==='/api/session'?{...owner,...(role==='it'?{role:'IT',legacyOwner:false,productionOwnerUserId:null}:{})}:body.path==='/api/field-map'?{items:[],inventoryItems:[],summary:{fieldUnits:0,mappedUnits:0,unitGps:0,missingGps:0},generatedAt:fresh}:body.path==='/api/camera-health/summary-v3'?snapshot([]):{items:[]};
    return route.fulfill({headers,json:data});
  });
  await page.clock.setFixedTime(new Date('2026-12-23T15:00:00Z'));
  await page.goto('/desk-fixture');
  const app=page.frameLocator('iframe');
  await expect(app.getByRole('region',{name:'Jobs and POs'})).toBeVisible();
  return {app,state};
}
const fits=async app=>{const g=await app.locator('.wd').evaluate(e=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,r:e.getBoundingClientRect().right}));expect(g.s).toBeLessThanOrEqual(g.w+1);expect(g.r).toBeLessThanOrEqual(g.w+1);};
const writes=state=>state.calls.filter(c=>!['jobs','pos'].includes(c.action));

test('jobs by tech, the help request first, and an answer goes back to the tech',async({page},info)=>{
  const {app,state}=await mount(page);
  const desk=app.getByRole('region',{name:'Jobs and POs'});
  // The tech who needs him is first; inside a tech, the help request, then the job nobody reported on.
  const techs=desk.locator('.wd-tech');
  await expect(techs).toHaveCount(2);
  await expect(techs.first().getByRole('heading',{level:3})).toContainText('Synthetic IT');
  await expect(techs.first().getByRole('heading',{level:3})).toContainText('2 open · 1 need you · 1 not reported');
  const cards=techs.first().locator('[data-job]');
  await expect(cards.nth(0)).toContainText('Needs your help');
  await expect(cards.nth(0)).toContainText('Synthetic IT needs: A PO for a drive');
  await expect(cards.nth(0)).toContainText('Left: Swap the drive');
  await expect(cards.nth(1)).toContainText('No report last workday');
  await expect(desk.getByRole('button',{name:/IT jobs/})).toContainText('1');
  await fits(app);
  await page.screenshot({path:info.outputPath('work-desk-jobs.png'),fullPage:true});
  const send=cards.nth(0).getByRole('button',{name:'Send my answer'});
  await expect(send).toBeDisabled();
  await cards.nth(0).getByLabel('Your answer to Synthetic IT').fill('Ask for the PO in My work, I will approve it');
  await send.click();
  await expect(desk.getByRole('status').filter({hasText:'Answer sent.'})).toBeVisible();
  expect(writes(state)).toEqual([{action:'help_answer',report_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',answer:'Ask for the PO in My work, I will approve it'}]);
  await expect(techs.first().locator('[data-job]').filter({hasText:'Needs your help'})).toHaveCount(0);
  expect(state.errors).toEqual([]);
});

test('Add a job puts it on the tech\u2019s list; taking one off needs two taps',async({page})=>{
  const {app,state}=await mount(page);
  const desk=app.getByRole('region',{name:'Jobs and POs'});
  await desk.getByRole('button',{name:'+ Add a job'}).click();
  const form=desk.getByRole('form',{name:'Add a job'});
  const save=form.getByRole('button',{name:'Put it on the list'});
  await expect(save).toBeDisabled();
  await expect(form).toContainText('Pick the tech.');
  await form.getByLabel('Tech').selectOption({label:'Other IT'});
  await form.getByLabel('Job',{exact:true}).fill('Solar Spotter 900 cam 2 offline');
  await form.getByLabel('Do this today').fill('Check the cable at the camera');
  await expect(form.getByLabel('Do this today')).toHaveAttribute('maxlength','1000');
  await save.click();
  await expect(desk.getByRole('status').filter({hasText:'Added.'})).toBeVisible();
  await expect(desk.locator('.wd-tech').filter({hasText:'Other IT'}).locator('[data-job]')).toHaveCount(2);
  const card=desk.locator('[data-job]').filter({hasText:'Helios 900 zone'});
  await card.getByRole('button',{name:'Take off the list'}).click();
  expect(writes(state).filter(c=>c.action==='job_cancel')).toHaveLength(0);
  await card.getByRole('button',{name:'Tap again to confirm'}).click();
  await expect(desk.getByRole('status').filter({hasText:'Taken off'})).toBeVisible();
  expect(writes(state)).toEqual([{action:'job_save',tech_id:T2,title:'Solar Spotter 900 cam 2 offline',unit:'',problem:'',do_today:'Check the cable at the camera'},{action:'job_cancel',id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'}]);
  expect(state.errors).toEqual([]);
});

test('a PO request is approved in two taps and the number is shown; declining needs a reason',async({page},info)=>{
  const {app,state}=await mount(page,{pos:[P({}),P({id:'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',who:'Synthetic IT',vendor:'Amazon',what:'4x SD cards'})]});
  const desk=app.getByRole('region',{name:'Jobs and POs'});
  await desk.getByRole('button',{name:/PO requests/}).click();
  const first=desk.locator('.wd-list [data-po]').first();
  await expect(first).toContainText('Synthetic Service · Home Depot · up to $150.00');
  await fits(app);
  await page.screenshot({path:info.outputPath('work-desk-pos.png'),fullPage:true});
  await first.getByRole('button',{name:'Approve'}).click();
  expect(writes(state)).toHaveLength(0);
  await first.getByRole('button',{name:'Tap again to confirm'}).click();
  await expect(desk.getByRole('status').filter({hasText:'Approved.'})).toBeVisible();
  await expect(desk.locator('.wd-done')).toContainText('PO #11400 \u2013 Synthetic Service \u2013 Home Depot');
  const second=desk.locator('.wd-list [data-po]').first();
  await second.getByRole('button',{name:'Decline'}).click();
  const no=second.getByRole('button',{name:'Decline'});
  await expect(no).toBeDisabled();
  await second.getByLabel('Why not (the tech sees this)').fill('We have SD cards in the shop');
  await no.click();
  await expect(desk.getByRole('status').filter({hasText:'Declined.'})).toBeVisible();
  expect(writes(state)).toEqual([{action:'po_decide',id:'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',approve:true,note:''},{action:'po_decide',id:'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',approve:false,note:'We have SD cards in the shop'}]);
  await expect(desk.getByText('No PO requests waiting.')).toBeVisible();
  expect(state.errors).toEqual([]);
});

test('a job COS opened says so, and a down unit already ticketed in mHelp is listed without a job',async({page},info)=>{
  const {app}=await mount(page,{jobs:[J({title:'RANGER 900 is down',unit:'RANGER 900',auto:true,carried:false,problem:'Down since Dec 23, 1:33 AM at Synthetic Site. The router is offline too: no power or no cell signal at the unit.',do_today:'Open the unit in COS and tap Check this unit now.',auto_note:'No open mHelp ticket when COS opened this.'})],pos:[],inMhelp:[{unit:'SNIPER 900',customer:'Synthetic Customer',ticket:'#77 (Service)',since:null}]});
  await expect(app.getByText('Opened by COS')).toBeVisible();
  await expect(app.getByText('No open mHelp ticket when COS opened this.')).toBeVisible();
  await expect(app.getByRole('region',{name:'Down units with an mHelp ticket'})).toContainText('SNIPER 900');
  await fits(app);
  if(process.env.SHOT_DIR)await page.screenshot({path:`${process.env.SHOT_DIR}/jobs-${info.project.name}.png`});
});

test('COS asks him only when it cannot settle a job; a job it closed says why and can be opened again',async({page},info)=>{
  const said=R({result:'done',found_text:'Battery was dead',did:'Swapped the battery',left_text:'',need_manager:false,need_text:''}),id=n=>'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa'+n;
  const {app,state}=await mount(page,{pos:[],jobs:[
    J({title:'RANGER 900 is down',unit:'RANGER 900',problem:'',carried:false,auto:true,ready:true,today:said,needs_owner_at:'2026-12-23T18:00:00Z',needs_owner_why:'Synthetic has reported this done twice. COS still shows 1 of 2 cameras off.'}),
    J({id:id(2),title:'SPOTTER 901 is down',unit:'SPOTTER 901',carried:false,ready:true,today:said}),
    J({id:id(3),title:'HELIOS 902 is down',unit:'HELIOS 902',status:'done',closed_at:'2026-12-23T17:00:00Z',last:said,auto_closed:true,review_note:'Closed by COS: the notes are complete, and all 3 cameras have been online since Dec 23, 10:55 AM.'})]});
  await expect(app.getByText('COS needs you',{exact:true})).toHaveCount(1);
  await expect(app.getByText('COS is checking')).toHaveCount(1);
  await expect(app.getByText('COS still shows 1 of 2 cameras off.')).toBeVisible();
  await expect(app.getByRole('button',{name:'Close this job'})).toHaveCount(1);
  await app.getByText('Finished or taken off, last 14 days').click();
  await expect(app.getByText('all 3 cameras have been online since')).toBeVisible();
  await fits(app);
  if(process.env.SHOT_DIR){await app.locator('.wd-tech').first().evaluate(e=>e.scrollIntoView({block:'start'}));await page.screenshot({path:`${process.env.SHOT_DIR}/review-${info.project.name}.png`});}
  await app.getByRole('button',{name:'Open again'}).click();
  await app.getByLabel('What still has to be done').last().fill('Camera 3 is blurry');
  await app.getByRole('button',{name:'Put it back on the list'}).click();
  await expect(app.getByText('Opened again.')).toBeVisible();
  await app.getByRole('button',{name:'Close this job'}).click();
  await app.getByRole('button',{name:'Tap again to confirm'}).click();
  await expect(app.getByText('Closed.',{exact:true})).toBeVisible();
  expect(writes(state).map(c=>c.action)).toEqual(['job_reopen','job_close']);
});
