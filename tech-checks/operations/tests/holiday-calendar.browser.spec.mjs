// Holiday calendar (More > Holiday calendar), 20 Dec 2026. Full compiled app, synthetic answers only:
// no real sign-in, no external request, nothing sent to a customer.
import {test,expect} from '@playwright/test';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};
const counts=(o={})=>({sites:84,sent:0,left_out:5,answered:0,waiting:84,closed:0,normal:0,own_times:0,...o});
const H=(o)=>({label:'memorial_day_2027',name:'Memorial Day',holiday_date:'2027-05-31',start_local:'2027-05-30T18:00:00',end_local:'2027-06-01T07:00:00',send_on:'2027-05-10',reminder_on:'2027-05-24',answer_by:'2027-05-26',
  status:'planned',legacy:false,cameras_on:true,prepared_at:null,notified_ready_at:null,approved_by:null,approved_at:null,sent_at:null,reminded_at:null,apply_report_at:null,restore_report_at:null,window_text:'Sun May 30, 6:00 PM through Tue Jun 1, 7:00 AM',notes:null,counts:counts(),...o});

async function mount(page,{holidays,role='owner',legacySites=null,native=null}={}) {
  const state={errors:[],cal:[],native:[],camsOn:false,checks:0,putback:{}};
  page.on('pageerror',error=>state.errors.push(error.message));
  let list=holidays??[
    H({label:'christmas_newyear_2026',name:'Christmas and New Year',holiday_date:'2026-12-25',start_local:'2026-12-24T18:00:00',end_local:'2027-01-02T07:00:00',send_on:'2026-12-10',reminder_on:'2026-12-18',answer_by:'2026-12-18',status:'approved',legacy:true,sent_at:'x',counts:counts({sites:91,sent:91,answered:43,waiting:48,closed:24,normal:19,own_times:8})}),
    H({label:'mlk_day_2027',name:'Martin Luther King Jr. Day',holiday_date:'2027-01-18',start_local:'2027-01-17T18:00:00',end_local:'2027-01-19T07:00:00',send_on:'2026-12-28',reminder_on:'2027-01-11',answer_by:'2027-01-13',prepared_at:'2026-12-26T12:00:00Z'}),
  ];
  const sites=[
    {site:'Harvey Cleary Viridian Data Center',status:'ready',contacts:['a@example.com','b@example.com'],sent_at:null,note:null,units:['SOLARSPOTTER 014'],answer:null,own:null,watchful:null,cameras:null},
    {site:'AT&T - Mansard St.',status:'ready',contacts:['c@example.com'],sent_at:null,note:'SNIPER 168 is back in the shop',units:['SNIPER 317'],answer:null,own:null,watchful:null,cameras:null},
    {site:'RAC Material',status:'removed',contacts:['d@example.com'],sent_at:null,note:'its units are no longer at this site',units:[],answer:null,own:null,watchful:null,cameras:null},
  ];
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/holiday-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST — NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#holidays"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(url.pathname.endsWith('/functions/v1/holiday-native-preflight')){
      const body=request.postDataJSON();state.native.push(body);
      if(!native)return route.fulfill({status:404,headers,json:{error:'Not deployed'}});
      const result=await native(body,state);return route.fulfill({headers,status:result.status??200,json:result.json});
    }
    if(url.pathname.endsWith('/functions/v1/holiday-cal')){
      const body=request.postDataJSON();state.cal.push(body);
      if(body.action==='list')return route.fulfill({headers,json:{ok:true,today:'2026-12-20',holidays:list}});
      if(body.action==='detail'){const h=list.find(x=>x.label===body.label);
        const cameras=h?.legacy?{on:state.camsOn,some:state.camsOn,switches:[{what:'Christmas: 24-hour monitoring on',when:'Thu Dec 24, 5:31 PM',retry:'tries again every hour until 11:05 PM'},{what:'Christmas: back to normal',when:'Sat Dec 26, 7:05 AM',retry:'tries again every hour until 2:05 PM'}]}:{on:true,some:true,switches:[]};
        const done={at:'2026-12-20T18:00:00Z',by:'owner',pending:false,runs:2,expected:2,totals:{ok:1,warn:0,bad:1,info:0,later:1},other:[],
          sites:{'Harvey Cleary Viridian Data Center':{mark:'later',lines:['🕑 SOLARSPOTTER 014: own times, checked and switched at its own start and end']},'AT&T - Mansard St.':{mark:'bad',lines:['❌ SNIPER 317: login failed','✅ Watchful: holiday event is on the calendar']},'RAC Material':{mark:'ok',lines:['✅ No change: keeps its normal schedule']}}};
        const check=state.checks===0?null:state.checks===1?{...done,pending:true,totals:{ok:0,warn:0,bad:0,info:0,later:0},sites:{}}:done;
        if(state.checks===1)state.checks=2;
        // Put back to normal now: the first read after the press is pending, the next has the answers.
        const putbacks={};
        for(const [site,n] of Object.entries(state.putback)){putbacks[site]=n===1?{at:'2026-12-20T18:05:00Z',by:'owner@example.com',previous:'closed_christmas',pending:true,mark:'info',lines:[]}
          :{at:'2026-12-20T18:05:00Z',by:'owner@example.com',previous:'closed_christmas',pending:false,mark:'ok',lines:['✅ SOLARSPOTTER 014: put back to its normal schedule','✅ Watchful: holiday event removed, normal schedule']};state.putback[site]=2;}
        const shownSites=(h?.legacy?(legacySites??[]):sites).map(x=>state.putback[x.site]?{...x,answer:{...x.answer,choice:'normal',text:'Put back to normal in COS'}}:x);
        return route.fulfill({headers,json:{ok:true,holiday:h,sites:shownSites,cameras,check,putbacks}});}
      if(body.action==='putback'){state.putback[body.site]=1;return route.fulfill({headers,json:{ok:true,units:1}});}
      if(body.action==='cameras'){state.camsOn=body.on;return route.fulfill({headers,json:{ok:true,on:body.on}});}
      if(body.action==='check'){state.checks=1;return route.fulfill({headers,json:{ok:true,started:3}});}
      if(body.action==='save'){list=[...list,H({label:'memorial_day_2027',name:body.name,holiday_date:body.holiday_date,start_local:body.start_local,end_local:body.end_local,send_on:body.send_on,reminder_on:body.reminder_on,answer_by:body.answer_by,counts:counts({sites:0,waiting:0,left_out:0})})];return route.fulfill({headers,json:{ok:true,label:'memorial_day_2027'}});}
      if(body.action==='approve'){list=list.map(h=>h.label===body.label?{...h,status:'approved',approved_at:'x'}:h);return route.fulfill({headers,json:{ok:true,approved:true,sends_on:'2026-12-28'}});}
      return route.fulfill({status:400,headers,json:{ok:false,error:'not in this test'}});
    }
    if(!url.pathname.endsWith('/functions/v1/cos-operations-pages'))return route.abort('blockedbyclient');
    const body=request.postDataJSON();
    if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});
    const data=body.path==='/api/session'?{...owner,...(role==='it'?{role:'IT',legacyOwner:false,productionOwnerUserId:null}:{})}:body.path==='/api/field-map'?{items:[],inventoryItems:[],summary:{fieldUnits:0,mappedUnits:0,unitGps:0,missingGps:0},generatedAt:fresh}:body.path==='/api/camera-health/summary-v3'?snapshot([]):{items:[]};
    return route.fulfill({headers,json:data});
  });
  await page.clock.setFixedTime(new Date('2026-12-20T18:00:00Z'));
  await page.goto('/holiday-fixture');
  const app=page.frameLocator('iframe');
  await expect(app.getByRole('region',{name:'Holiday calendar'})).toBeVisible();
  return {app,state};
}
const fits=async app=>{const g=await app.locator('.hcal').evaluate(e=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,r:e.getBoundingClientRect().right}));expect(g.s).toBeLessThanOrEqual(g.w+1);expect(g.r).toBeLessThanOrEqual(g.w+1);};

test('opens on the next holiday that needs James, with Christmas shown as running',async({page},info)=>{
  const {app,state}=await mount(page);
  const cal=app.getByRole('region',{name:'Holiday calendar'});
  await expect(cal.locator('.hcal-list li')).toHaveCount(2);
  await expect(cal.locator('.hcal-list li').first()).toContainText('Running');
  await app.getByRole('button',{name:/Martin Luther King Jr\. Day/}).first().click();
  const card=cal.locator('.hcal-card').first();
  await expect(card).toContainText('Needs your OK');
  await expect(card.getByRole('button',{name:'Approve and send'})).toBeVisible();
  await expect(card.locator('.hcal-sites li')).toHaveCount(3);
  await expect(card.locator('.hcal-sites li').nth(2)).toContainText('Left out');
  await fits(app);
  await page.screenshot({path:info.outputPath('holiday-calendar.png'),fullPage:true});
  expect(state.errors).toEqual([]);
});

test('Approve and send takes two taps and says when the emails go',async({page})=>{
  const {app,state}=await mount(page);
  await app.getByRole('button',{name:/Martin Luther King Jr\. Day/}).first().click();
  const go=app.locator('.hcal-card').getByRole('button',{name:'Approve and send'});
  await go.click();
  expect(state.cal.filter(c=>c.action==='approve')).toHaveLength(0);
  await app.locator('.hcal-card').getByRole('button',{name:/Tap again/}).click();
  await expect(app.getByRole('status').filter({hasText:'Approved'})).toBeVisible();
  expect(state.cal.filter(c=>c.action==='approve')).toEqual([{action:'approve',label:'mlk_day_2027'}]);
  await expect(app.locator('.hcal-card').first()).toContainText('Approved');
});

test('Add a holiday fills in the standard times and email dates',async({page},info)=>{
  const {app,state}=await mount(page);
  await app.getByRole('button',{name:'+ Add a holiday'}).click();
  const form=app.getByRole('form',{name:'Add a holiday'});
  await form.getByRole('button',{name:/^Memorial Day/}).click();
  await expect(form.getByLabel('Holiday')).toHaveValue('Memorial Day');
  await expect(form.getByLabel('Date')).toHaveValue('2027-05-31');
  await expect(form.getByLabel('From')).toHaveValue('2027-05-30T18:00');
  await expect(form.getByLabel('Until')).toHaveValue('2027-06-01T07:00');
  await expect(form.getByLabel('Form email')).toHaveValue('2027-05-10');
  await expect(form.getByLabel('Reminder')).toHaveValue('2027-05-24');
  await expect(form.getByLabel('Answers due')).toHaveValue('2027-05-26');
  await fits(app);
  await page.screenshot({path:info.outputPath('holiday-add.png'),fullPage:true});
  await form.getByRole('button',{name:'Save'}).click();
  await expect(app.getByRole('status').filter({hasText:'Memorial Day is on the calendar'})).toBeVisible();
  const saved=state.cal.find(c=>c.action==='save');
  expect(saved).toMatchObject({name:'Memorial Day',holiday_date:'2027-05-31',start_local:'2027-05-30T18:00:00',end_local:'2027-06-01T07:00:00',send_on:'2027-05-10'});
  expect(state.errors).toEqual([]);
});

// IT accounts open COS in the Fleet-only shell, which has no Holiday calendar; the server also refuses IT any change.

test('a day inside Christmas or too soon cannot be saved, and every box fits the form',async({page},info)=>{
  const {app,state}=await mount(page);
  await app.getByRole('button',{name:'+ Add a holiday'}).click();
  const form=app.getByRole('form',{name:'Add a holiday'});
  await form.getByLabel('Holiday').fill('Christmas Eve');
  await form.getByLabel('Date').fill('2026-12-24');
  await expect(form.getByRole('alert')).toContainText('Too soon');
  await expect(form.getByRole('button',{name:'Save'})).toBeDisabled();
  await form.getByLabel('Date').fill('2026-12-31');
  await expect(form.getByRole('alert')).toContainText('overlap Christmas and New Year');
  await expect(form.getByRole('button',{name:'Save'})).toBeDisabled();
  const spill=await form.evaluate(f=>{const r=f.getBoundingClientRect();return [...f.querySelectorAll('input')].filter(i=>{const b=i.getBoundingClientRect();return b.right>r.right+1||b.left<r.left-1;}).length;});
  expect(spill).toBe(0);
  await form.screenshot({path:info.outputPath('holiday-guard.png')});
  expect(state.cal.filter(c=>c.action==='save')).toHaveLength(0);
  expect(state.errors).toEqual([]);
});

test('quick picks leave out Christmas and New Year while the Christmas jobs run',async({page})=>{
  const {app}=await mount(page);
  await expect(app.locator('.hcal-suggest')).not.toContainText("New Year's Day");
  await app.getByRole('button',{name:'+ Add a holiday'}).click();
  const picks=app.getByRole('form',{name:'Add a holiday'}).locator('.hcal-picks');
  await expect(picks).toContainText('Presidents');
  await expect(picks).not.toContainText("New Year's Day");
  await expect(picks).not.toContainText('Fri Dec 25');
});

test('Christmas: camera changes turn on with two taps, and Check now shows each site',async({page},info)=>{
  const legacySites=[
    {site:'Harvey Cleary Viridian Data Center',status:'sent',contacts:['a@example.com'],sent_at:'x',note:null,units:['SOLARSPOTTER 014'],answer:{choice:'closed_christmas',text:'Closed',by:'A',email:null,at:'x'},own:null,watchful:null,cameras:null},
    {site:'AT&T - Mansard St.',status:'sent',contacts:['c@example.com'],sent_at:'x',note:null,units:['SNIPER 317'],answer:{choice:'closed_christmas',text:'Closed',by:'B',email:null,at:'x'},own:null,watchful:null,cameras:null},
    {site:'RAC Material',status:'sent',contacts:['d@example.com'],sent_at:'x',note:null,units:[],answer:{choice:'normal',text:'No change',by:'C',email:null,at:'x'},own:null,watchful:null,cameras:null},
  ];
  const {app,state}=await mount(page,{legacySites});
  await app.getByRole('button',{name:/Christmas and New Year/}).first().click();
  const panel=app.getByRole('region',{name:'Holiday calendar'}).locator('[aria-label="Camera changes"]');
  await expect(panel).toContainText('Off');
  await expect(panel).toContainText('Thu Dec 24, 5:31 PM');
  await expect(app.locator('.hcal-right .hcal-card').first()).toContainText('Needs your OK');
  await app.locator('.hcal-right .hcal-head').first().scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('christmas-before.png')});
  await panel.getByRole('button',{name:'Turn on camera changes'}).click();
  expect(state.cal.filter(c=>c.action==='cameras')).toHaveLength(0);
  await panel.getByRole('button',{name:'Tap again to turn on'}).click();
  await expect(app.getByRole('status').filter({hasText:'Camera changes are on'})).toBeVisible();
  expect(state.cal.filter(c=>c.action==='cameras')).toEqual([{action:'cameras',label:'christmas_newyear_2026',on:true}]);
  await expect(panel).toContainText('On');
  await expect(panel.getByRole('button',{name:'Stop camera changes'})).toBeVisible();
  await panel.getByRole('button',{name:'Check now'}).click();
  const res=app.getByRole('status',{name:'Check results'});
  await expect(res).toContainText('1 problem',{timeout:20000});
  await expect(res).toContainText('AT&T - Mansard St.');
  await expect(res).toContainText('SNIPER 317: login failed');
  expect(state.cal.filter(c=>c.action==='check')).toEqual([{action:'check',label:'christmas_newyear_2026'}]);
  await expect(app.locator('.hcal-sites .hcal-mark.bad')).toHaveCount(1);
  await expect(app.locator('.hcal-sites .hcal-mark.later')).toHaveCount(1);
  await expect(res).toContainText('1 at their own time or by hand');
  await fits(app);
  await page.screenshot({path:info.outputPath('holiday-christmas-controls.png'),fullPage:true});
  await app.locator('.hcal-sites').first().scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('christmas-after.png')});
  expect(state.errors).toEqual([]);
});


test('Christmas: a site that is open after all is put back to normal with two taps',async({page},info)=>{
  const legacySites=[
    {site:'Harvey Cleary Viridian Data Center',status:'sent',contacts:['a@example.com'],sent_at:'x',note:null,units:['SOLARSPOTTER 014'],answer:{choice:'closed_christmas',text:'Closed Christmas',by:'A',email:null,at:'x'},own:null,watchful:null,cameras:null},
    {site:'RAC Material',status:'sent',contacts:['d@example.com'],sent_at:'x',note:null,units:[],answer:{choice:'normal',text:'No change',by:'C',email:null,at:'x'},own:null,watchful:null,cameras:null},
  ];
  const {app,state}=await mount(page,{legacySites});
  await app.getByRole('button',{name:/Christmas and New Year/}).first().click();
  const harvey=app.locator('.hcal-sites li').filter({hasText:'Harvey Cleary'});
  const rac=app.locator('.hcal-sites li').filter({hasText:'RAC Material'});
  await harvey.locator('summary').click();await rac.locator('summary').click();
  await expect(rac.getByRole('button',{name:/Put back/})).toHaveCount(0);
  await harvey.getByRole('button',{name:'Put back to normal now'}).click();
  expect(state.cal.filter(c=>c.action==='putback')).toHaveLength(0);
  await expect(harvey).toContainText('cameras go back to their normal schedule now');
  await harvey.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('putback-armed.png')});
  await harvey.getByRole('button',{name:'Tap again to put it back now'}).click();
  expect(state.cal.filter(c=>c.action==='putback')).toEqual([{action:'putback',label:'christmas_newyear_2026',site:'Harvey Cleary Viridian Data Center'}]);
  await expect(app.getByRole('status').filter({hasText:'is going back to normal now'})).toBeVisible();
  await expect(harvey).toContainText('Put back',{timeout:5000});
  await expect(harvey).toContainText('SOLARSPOTTER 014: put back to its normal schedule',{timeout:20000});
  await expect(harvey).toContainText('Watchful: holiday event removed');
  await expect(harvey.locator('.hcal-mark.ok')).toHaveCount(1);
  await expect(harvey.getByRole('button',{name:/Put back/})).toHaveCount(0);
  await fits(app);
  await harvey.scrollIntoViewIfNeeded();await page.screenshot({path:info.outputPath('putback-done.png')});
  expect(state.errors).toEqual([]);
});


// The verified workflow uses only synthetic server receipts; no external connections.
const nativeSites=[{site:'Fixture Site',status:'sent',contacts:[],sent_at:'x',note:null,units:['SOLARSPOTTER 014'],answer:{choice:'closed_christmas',text:'Closed',by:'A',email:null,at:'x'},own:null,watchful:null,cameras:null}];
const nw={start:Date.parse('2026-12-24T00:00:00Z'),end:Date.parse('2026-12-26T13:00:00Z'),zone:'America/Chicago',eventId:'synthetic-event',project:'00000000-0000-4000-8000-000000000001'};
const week=Object.fromEntries(Array.from({length:7},(_,i)=>[i,['00:00:00-23:59:59']]));
const ids=[183,184];
const sscope=(o={})=>({unit:'SOLARSPOTTER 014',product:'2233381',site:'Fixture Site',hold_reason:null,cameras:ids.map((camera,i)=>({camera,name:'Camera '+(i+1),model:'Fixture Alibi',eligible:true})),runs:[],release_enabled:false,restore_ready:false,observed_at:'2026-12-20T18:00:00Z',...o});
const rid=id=>'00000000-0000-4000-8000-000000000'+id;
const receipt=(camera,o={})=>({preview_id:rid(camera),digest:String(camera===183?'a':'b').repeat(64),unit:'SOLARSPOTTER 014',product:'2233381',camera,site:'Fixture Site',expires_at:'2026-12-20T18:15:00Z',window:nw,normal:week,holiday:week,warnings:['sound','light'],status:'preview_only',watchfulMode:'Auto',...o});
const run=(camera,phase,o={})=>({run_id:rid(camera+100),camera,product:'2233381',site:'Fixture Site',phase,window:nw,approved_at:'2026-12-20T18:00:00Z',checked_at:null,current_binding:true,updated_at:'2026-12-20T18:00:00Z',attempted:[],applied:[],restored:[],apply_error:false,restore_error_count:0,last_result:null,...o});
const openNative=async app=>{await app.getByRole('button',{name:/Christmas and New Year/}).first().click();const p=app.getByRole('region',{name:'Verified holiday camera approval'});await p.getByLabel('Verified holiday unit').selectOption('SOLARSPOTTER 014');await p.getByRole('button',{name:'Read exact unit & status'}).click();return p};
test('native release disabled: exact unit roster and every read-only preview visible, no approval',async({page},info)=>{
 const {app,state}=await mount(page,{legacySites:nativeSites,native:b=>({json:b.action==='scope'?sscope():receipt(b.camera)})});
 const p=await openNative(app);await expect(p).toContainText('Product 2233381');await expect(p).toContainText('Native release disabled');
 await p.getByRole('button',{name:'Preview all monitoring cameras'}).click();await expect(p).toContainText('2/2 exact preview receipts');
 await expect(p).toContainText('Watchful · verified existing Armed event');await expect(p).toContainText('Camera 1 · ID 183');
 await expect(p.getByRole('button',{name:'Approve exact unit & queue'})).toBeDisabled();
 expect(state.native).toEqual([{action:'scope',unit:'SOLARSPOTTER 014'},...ids.map(camera=>({action:'preview',unit:'SOLARSPOTTER 014',product:'2233381',camera,phase:'apply_christmas'}))]);
 await fits(app);await p.screenshot({path:info.outputPath('holiday-native-preview.png')});expect(state.errors).toEqual([]);
});
test('missing, mismatched or expired camera receipt holds approval even when release ready',async({page})=>{
 const {app,state}=await mount(page,{legacySites:nativeSites,native:b=>b.action==='scope'?{json:sscope({release_enabled:true,restore_ready:true})}:b.camera===184?{status:409,json:{why:'camera baseline differs'}}:{json:receipt(183,{expires_at:'2026-12-20T17:59:00Z'})}});
 const p=await openNative(app);await p.getByRole('button',{name:'Preview all monitoring cameras'}).click();
 await expect(p).toContainText('camera baseline differs');await expect(p).toContainText('1/2 exact preview receipts');await expect(p.getByRole('button',{name:'Approve exact unit & queue'})).toBeDisabled();expect(state.native.filter(x=>x.action==='approve')).toHaveLength(0);
});
test('explicit owner approval sends only the complete receipt list; fresh ledger distinguishes queued and restored after error',async({page},info)=>{
 let approved=false;
 const {app,state}=await mount(page,{legacySites:nativeSites,native:b=>{
  if(b.action==='scope')return {json:sscope({release_enabled:true,restore_ready:true,observed_at:approved?'2026-12-24T00:01:00Z':'2026-12-20T18:00:00Z',runs:approved?[run(183,'ready'),run(184,'restored',{checked_at:'2026-12-24T00:00:30Z',attempted:['intrusionPlan','intrusionLink'],applied:['intrusionPlan','intrusionLink'],restored:['intrusionPlan','intrusionLink'],apply_error:true})]:[]})};
  if(b.action==='preview')return {json:receipt(b.camera)};
  approved=true;return {json:{status:'queued_not_applied',unit:'SOLARSPOTTER 014',product:'2233381',camera_ids:ids,run_ids:ids.map(id=>rid(id+100)),window:nw,approved_at:'2026-12-20T18:00:00Z'}};
 }});
 const p=await openNative(app);await p.getByRole('button',{name:'Preview all monitoring cameras'}).click();await expect(p).toContainText('2/2 exact preview receipts');
 const approve=p.getByRole('button',{name:'Approve exact unit & queue'});await expect(approve).toBeDisabled();
 await p.getByRole('checkbox').check();await expect(approve).toBeEnabled();await approve.click();
 await expect(p).toContainText('Complete unit queue recorded');await expect(p).toContainText('Queued · not applied');await expect(p).toContainText('Restored · apply failed');
 expect(state.native.filter(x=>x.action==='approve')).toEqual([{action:'approve',confirm:true,receipts:ids.map(camera=>({preview_id:receipt(camera).preview_id,digest:receipt(camera).digest}))}]);
 await expect(p.getByRole('button',{name:'Preview all monitoring cameras'})).toBeDisabled();await fits(app);await p.screenshot({path:info.outputPath('holiday-native-status.png')});
});
test('lost queue reply never reports success or retries, and incomplete readback is not green',async({page})=>{
 let requested=false;
 const {app,state}=await mount(page,{legacySites:nativeSites,native:b=>{
  if(b.action==='scope')return {json:sscope({release_enabled:true,restore_ready:true,runs:requested?[run(183,'active',{checked_at:null,applied:['intrusionPlan']}),run(184,'needs_attention',{restore_error_count:1,attempted:['intrusionPlan']})]:[]})};
  if(b.action==='preview')return {json:receipt(b.camera)};
  requested=true;return {status:502,json:{error:'response lost'}};
 }});
 const p=await openNative(app);await p.getByRole('button',{name:'Preview all monitoring cameras'}).click();await expect(p).toContainText('2/2 exact preview receipts');
 await p.getByRole('checkbox').check();await p.getByRole('button',{name:'Approve exact unit & queue'}).click();
 await expect(p).toContainText('Approval was not confirmed');await expect(p.getByText('Needs attention · outcome not confirmed',{exact:true})).toHaveCount(2);
 await expect(p.getByRole('button',{name:'Approve exact unit & queue'})).toBeDisabled();expect(state.native.filter(x=>x.action==='approve')).toHaveLength(1);
});
