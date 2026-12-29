// Holiday calendar (More > Holiday calendar), 20 Dec 2026. Full compiled app, synthetic answers only:
// no real sign-in, no external request, nothing sent to a customer.
import {test,expect} from '@playwright/test';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};
const counts=(o={})=>({sites:84,sent:0,left_out:5,answered:0,waiting:84,closed:0,normal:0,own_times:0,...o});
const H=(o)=>({label:'memorial_day_2027',name:'Memorial Day',holiday_date:'2027-05-31',start_local:'2027-05-30T18:00:00',end_local:'2027-06-01T07:00:00',send_on:'2027-05-10',reminder_on:'2027-05-24',answer_by:'2027-05-26',
  status:'planned',legacy:false,cameras_on:true,prepared_at:null,notified_ready_at:null,approved_by:null,approved_at:null,sent_at:null,reminded_at:null,apply_report_at:null,restore_report_at:null,window_text:'Sun May 30, 6:00 PM through Tue Jun 1, 7:00 AM',notes:null,counts:counts(),...o});

async function mount(page,{holidays,role='owner',legacySites=null,calendarSites=null,coverage=null,approveNote=''}={}) {
  const state={errors:[],cal:[],camsOn:false,checks:0,putback:{},stage:0};
  page.on('pageerror',error=>state.errors.push(error.message));
  let list=holidays??[
    H({label:'christmas_newyear_2026',name:'Christmas and New Year',holiday_date:'2026-12-25',start_local:'2026-12-24T18:00:00',end_local:'2027-01-02T07:00:00',send_on:'2026-12-10',reminder_on:'2026-12-18',answer_by:'2026-12-18',status:'approved',legacy:true,sent_at:'x',counts:counts({sites:91,sent:91,answered:43,waiting:48,closed:24,normal:19,own_times:8})}),
    H({label:'mlk_day_2027',name:'Martin Luther King Jr. Day',holiday_date:'2027-01-18',start_local:'2027-01-17T18:00:00',end_local:'2027-01-19T07:00:00',send_on:'2026-12-28',reminder_on:'2027-01-11',answer_by:'2027-01-13',prepared_at:'2026-12-26T12:00:00Z'}),
  ];
  const sites=calendarSites??[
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
        // A practice run: one test site, moved along a step at a time by the test.
        if(h?.practice){const g=state.stage,P='Helios 012 - COS Shop Test';
          const site={site:P,status:g>=1?'sent':'ready',contacts:['owner@example.com'],sent_at:g>=1?'2026-12-20T18:01:00Z':null,note:null,units:['HELIOS 012'],texted:g>=1?1:null,
            answer:g>=2?{choice:'closed',text:'Closed for the holiday window',by:'Synthetic Owner',email:null,at:'2026-12-20T18:04:00Z'}:null,own:null,
            watchful:g>=2?{action:'added',at:'2026-12-20T18:05:00Z'}:null,cameras:g>=3?{total:3,on:3,back:g>=4?3:0}:null};
          return route.fulfill({headers,json:{ok:true,holiday:h,sites:[site],cameras:{on:true,some:true,switches:[]},check:null,putbacks:{}}});}
        const shownSites=(h?.legacy?(legacySites??[]):sites).map(x=>state.putback[x.site]?{...x,answer:{...x.answer,choice:'normal',text:'Put back to normal in COS'}}:x);
        return route.fulfill({headers,json:{ok:true,holiday:h,sites:shownSites,cameras,check,putbacks,coverage}});}
      if(body.action==='putback'){state.putback[body.site]=1;return route.fulfill({headers,json:{ok:true,units:1}});}
      if(body.action==='cameras'){state.camsOn=body.on;return route.fulfill({headers,json:{ok:true,on:body.on}});}
      if(body.action==='check'){state.checks=1;return route.fulfill({headers,json:{ok:true,started:3}});}
      if(body.action==='save'){list=[...list,H({label:'memorial_day_2027',name:body.name,holiday_date:body.holiday_date,start_local:body.start_local,end_local:body.end_local,send_on:body.send_on,reminder_on:body.reminder_on,answer_by:body.answer_by,channel:body.channel,counts:counts({sites:0,waiting:0,left_out:0})})];return route.fulfill({headers,json:{ok:true,label:'memorial_day_2027'}});}
      if(body.action==='practice_start'){list=[...list,H({label:'practice_dec_20_12_00_pm_2026',name:'Practice Dec 20, 12:00 PM',practice:true,channel:'text',holiday_date:'2026-12-20',start_local:'2026-12-20T12:30:00',end_local:'2026-12-20T13:15:00',
        send_on:'2026-12-20',reminder_on:'2026-12-20',answer_by:'2026-12-20',prepared_at:'2026-12-20T18:00:00Z',window_text:'Sun Dec 20, 12:30 PM through Sun Dec 20, 1:15 PM',counts:counts({sites:1,waiting:1,left_out:0})})];
        return route.fulfill({headers,json:{ok:true,label:'practice_dec_20_12_00_pm_2026',site:'Helios 012 - COS Shop Test',unit:'HELIOS 012'}});}
      if(body.action==='practice_step'){state.stage+=1;const g=state.stage;
        list=list.map(h=>h.practice?{...h,apply_report_at:g>=3?'x':null,restore_report_at:g>=4?'x':null,status:g>=5?'done':h.status}:h);
        return route.fulfill({headers,json:{ok:true,steps:['watchful'],note:'COS set the answer in Watchful. Camera and Watchful answers show here in a minute.'}});}
      if(body.action==='cancel'){list=list.map(h=>h.label===body.label?{...h,status:'cancelled'}:h);return route.fulfill({headers,json:{ok:true}});}
      if(body.action==='approve'&&list.find(h=>h.label===body.label)?.practice){state.stage=1;list=list.map(h=>h.label===body.label?{...h,status:'approved',approved_at:'x',sent_at:'2026-12-20T18:01:00Z'}:h);
        return route.fulfill({headers,json:{ok:true,approved:true,practice:true,sent:1,left:0,note:'The practice text is on its way to your phone. Open its link and pick Closed.'}});}
      if(body.action==='approve'){list=list.map(h=>h.label===body.label?{...h,status:'approved',approved_at:'x'}:h);return route.fulfill({headers,json:{ok:true,approved:true,sends_on:'2026-12-28',...(approveNote?{note:approveNote}:{})}});}
      if(body.action==='test')return route.fulfill({headers,json:{ok:true,sent:1,left:0,text:true}});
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

test('Add a holiday offers every national holiday, asks by text unless told email, and fills in the standard dates',async({page},info)=>{
  const {app,state}=await mount(page);
  await app.getByRole('button',{name:'+ Add a holiday'}).click();
  const form=app.getByRole('form',{name:'Add a holiday'});
  await form.getByRole('button',{name:/^Memorial Day/}).click();
  await expect(form.getByLabel('Holiday')).toHaveValue('Memorial Day');
  await expect(form.getByLabel('Date')).toHaveValue('2027-05-31');
  await expect(form.getByLabel('From')).toHaveValue('2027-05-30T18:00');
  await expect(form.getByLabel('Until')).toHaveValue('2027-06-01T07:00');
  // James, 23 Dec 2026: "a huge list of all the national holidays and then I can pick one".
  const picks=await form.locator('.hcal-picks button').allTextContents();
  expect(picks.length).toBeGreaterThanOrEqual(14);
  for(const name of ['Presidents\u2019 Day'.replace('\u2019',"'"),'Juneteenth','Independence Day','Veterans Day','Thanksgiving','Day after Thanksgiving','Christmas Eve'])expect(picks.some(p=>p.startsWith(name)),name).toBe(true);
  // A new holiday asks by text; Email is one tap away and changes the wording back.
  await expect(form.getByRole('radio',{name:'Text message'})).toBeChecked();
  await expect(form.getByLabel('Form text')).toHaveValue('2027-05-10');
  await form.getByRole('radio',{name:'Email'}).check();
  await expect(form.getByLabel('Form email')).toHaveValue('2027-05-10');
  await form.getByRole('radio',{name:'Text message'}).check();
  await expect(form).toContainText('A site with no cell number gets the email instead.');
  await expect(form.getByLabel('Reminder')).toHaveValue('2027-05-24');
  await expect(form.getByLabel('Last day to answer')).toHaveValue('2027-05-26');
  await fits(app);
  await page.screenshot({path:info.outputPath('holiday-add.png'),fullPage:true});
  await form.screenshot({path:info.outputPath('holiday-add-form.png')});
  await form.getByRole('button',{name:'Save'}).click();
  await expect(app.getByRole('status').filter({hasText:'Memorial Day is on the calendar'})).toBeVisible();
  const saved=state.cal.find(c=>c.action==='save');
  expect(saved).toMatchObject({name:'Memorial Day',holiday_date:'2027-05-31',start_local:'2027-05-30T18:00:00',end_local:'2027-06-01T07:00:00',send_on:'2027-05-10',answer_by:'2027-05-26',channel:'text'});
  expect(state.errors).toEqual([]);
});

// James, 23 Dec 2026: "I wanna do SMS blasts instead of emails for the holidays ... campaign the same way we're doing emails".
const textHoliday=()=>[H({label:'memorial_day_2027',channel:'text',prepared_at:'2027-05-08T12:00:00Z',send_on:'2026-12-20',counts:counts({sites:2,waiting:2,left_out:1})})];
const textSites=[
  {site:'Harvey Cleary Viridian Data Center',status:'sent',contacts:['a@example.com'],sent_at:'2026-12-20T15:00:00Z',note:null,units:['SOLARSPOTTER 014'],answer:null,own:null,watchful:null,cameras:null,texted:2},
  {site:'AT&T - Mansard St.',status:'ready',contacts:[],sent_at:null,note:null,units:['SNIPER 317'],answer:null,own:null,watchful:null,cameras:null,texted:null},
];
test('a holiday that asks by text says texts everywhere, sends a test text, and shows who was texted',async({page},info)=>{
  const {app,state}=await mount(page,{holidays:textHoliday(),calendarSites:textSites,approveNote:'Texts go out 8 AM to 9 PM Central. They start at 8 AM.'});
  const card=app.locator('.hcal-card').first();
  await expect(card.locator('.hcal-steps li').first()).toContainText('Form text');
  await expect(card.locator('.hcal-steps')).toContainText('Last day to answer');
  await expect(card.getByRole('button',{name:'Send me a test email'})).toHaveCount(0);
  await card.getByRole('button',{name:'Send me a test text'}).click();
  await expect(app.getByRole('status').filter({hasText:'A test text is on its way to your phone. Its link saves nothing.'})).toBeVisible();
  expect(state.cal.filter(c=>c.action==='test')).toEqual([{action:'test',label:'memorial_day_2027',reminder:false}]);
  await card.locator('.hcal-sites summary').first().click();
  await expect(card.locator('.hcal-site-more').first()).toContainText('Texted: 2 people on this site\u2019s phone list');
  await fits(app);
  await page.screenshot({path:info.outputPath('holiday-text.png'),fullPage:true});
  await card.screenshot({path:info.outputPath('holiday-text-card.png')});
  // Approve: two taps, the button says text, and what the server says about timing is shown as it is.
  await card.getByRole('button',{name:'Approve and send'}).click();
  await card.getByRole('button',{name:'Tap again to text 2 sites now'}).click();
  await expect(app.getByRole('status').filter({hasText:'Approved. Texts go out 8 AM to 9 PM Central. They start at 8 AM.'})).toBeVisible();
  expect(state.cal.filter(c=>c.action==='approve')).toEqual([{action:'approve',label:'memorial_day_2027'}]);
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
  // The press reaches the server a moment after the tap: wait for it instead of reading at once.
  await expect.poll(()=>state.cal.filter(c=>c.action==='putback')).toEqual([{action:'putback',label:'christmas_newyear_2026',site:'Harvey Cleary Viridian Data Center'}]);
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

test('a practice run: one test site, the Owner\u2019s phone, the lab unit, step by step, and no customer list',async({page},info)=>{
  const {app,state}=await mount(page);
  const cal=app.getByRole('region',{name:'Holiday calendar'});
  await expect(cal.locator('.hcal-list li')).toHaveCount(2);
  await cal.getByRole('button',{name:'Run a practice'}).click();
  await expect.poll(()=>state.cal.some(b=>b.action==='practice_start')).toBe(true);
  const card=cal.locator('.hcal-card').first();
  await expect(card.locator('.hcal-chip').first()).toHaveText('Practice');
  await expect(card.getByRole('note',{name:'Practice run'})).toContainText('Helios 012 - COS Shop Test');
  await expect(card.getByRole('note',{name:'Practice run'})).toContainText('No customer is contacted');
  const rows=card.locator('.hcal-plist li');
  await expect(rows).toHaveCount(7);
  await expect(card.locator('.hcal-plist li.done')).toHaveCount(0);
  // It is not a holiday: no customer buttons, and nothing has been sent.
  await expect(card.getByRole('button',{name:'Approve and send'})).toHaveCount(0);
  await expect(card.getByRole('button',{name:/Send me a test/})).toHaveCount(0);
  await expect(card.getByRole('button',{name:'Change dates'})).toHaveCount(0);
  await expect(cal.getByRole('button',{name:'Open the practice'})).toBeVisible();
  expect(state.cal.some(b=>b.action==='approve')).toBe(false);
  await fits(app);
  await page.screenshot({path:info.outputPath('practice-ready.png'),fullPage:true});
  // Two taps start it: the text goes to the Owner's phone.
  await card.getByRole('button',{name:'Start the practice'}).click();
  expect(state.cal.some(b=>b.action==='approve')).toBe(false);
  await card.getByRole('button',{name:'Tap again to text my phone'}).click();
  await expect(cal.locator('.hcal-note').filter({hasText:'practice text is on its way'})).toBeVisible();
  await expect(card.locator('.hcal-chip').first()).toHaveText('Practice running');
  await expect(rows.nth(0)).toHaveClass(/done/);
  await expect(rows.nth(1)).toHaveClass(/now/);
  await expect(rows.nth(1)).toContainText('pick Closed');
  await expect(card.getByRole('button',{name:'Cancel practice'})).toHaveCount(0);
  // What the press did is said right under the buttons (on a phone the note at the top is off the screen), with a
  // moving bar while COS waits for the answers.
  const prog=card.getByRole('status',{name:'Practice progress'});
  await expect(prog.locator('b')).toHaveText('The practice text is on its way to your phone. Open its link and pick Closed.');
  await expect(prog).toHaveAttribute('data-state','waiting');
  await expect(prog.locator('.hcal-bar')).toBeVisible();
  await expect(prog).toContainText('Waiting for Watchful and the cameras to answer');
  await expect(prog.locator('small')).toContainText('You pressed at');
  // Run the next step now, three times: answered and Watchful, cameras on, cameras back.
  const step=card.getByRole('button',{name:'Run the next step now'});
  await step.click();
  await expect(prog.locator('b')).toHaveText('COS set the answer in Watchful. Camera and Watchful answers show here in a minute.');
  await expect(rows.nth(2)).toHaveClass(/done/);
  await expect(rows.nth(2)).toContainText('Holiday entry added');
  {const b=await prog.boundingBox(),w=await page.evaluate(()=>innerWidth);expect(b.x+b.width).toBeLessThanOrEqual(w+1);}
  await expect(rows.nth(3)).toHaveClass(/now/);
  await step.click();
  await expect(rows.nth(3)).toContainText('3 of 3 cameras switched');
  await expect(rows.nth(4)).toHaveClass(/now/);
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath('practice-running.png'),fullPage:true});
  await card.screenshot({path:info.outputPath('practice-running-card.png')});
  await step.click();
  await expect(rows.nth(4)).toContainText('3 of 3 cameras back');
  await expect(rows.nth(5)).toHaveClass(/done/);
  await step.click();
  await expect(card.locator('.hcal-chip').first()).toHaveText('Practice done');
  await expect(card.locator('.hcal-plist li.done')).toHaveCount(7);
  await expect(card.getByRole('button',{name:'Run the next step now'})).toHaveCount(0);
  // The practice never reached a customer call, and the month still shows only real holidays.
  expect(state.cal.filter(b=>['save','test','putback','cameras'].includes(b.action))).toEqual([]);
  await expect(cal.getByRole('button',{name:'Run a practice'})).toBeVisible();
  await fits(app);
  expect(state.errors).toEqual([]);
});

test('active holiday reconciles all target channels and opens the exact exception',async({page},info)=>{
  const w={start:'2026-12-24T18:00:00',end:'2026-12-26T07:00:00'},at='2026-12-24T23:31:00Z';
  const evidence=(unit,fail)=>({phase:'active',window:w,watchful:{matched:true,at:'2026-12-23T19:26:00Z',reason:'Exact calendar readback'},complete:true,unknown:[],manual:[],targets:[1,2,3,4].map(channel=>({key:unit+':'+channel,unit,name:unit+' · camera '+channel,channel,state:channel===fail?'attention':'verified',reason:channel===fail?'Signal timed out':'Readback saved',verified_at:at,restored_at:null}))});
  const s=(site,unit,fail)=>({site,status:'sent',contacts:[],sent_at:at,note:null,units:[unit],answer:{choice:'closed_christmas',text:'Closed Christmas',by:'Synthetic',at},own:null,watchful:{action:'kept',at},cameras:{total:4,on:4,back:0},coverage:evidence(unit,fail)});
  const legacySites=[s('ACE Spring','SPOTTER 232',0),s('Atlas','SPOTTER 268',3)];
  const coverage={expected:8,verified:7,attention:1,pending:0,restored:0,unknownUnits:0,manualUnits:0,sitesComplete:1,sitesNotComplete:1,source_complete:true};
  const {app,state}=await mount(page,{legacySites,coverage});
  await app.getByRole('button',{name:/Christmas and New Year/}).first().click();
  const card=app.locator('.hcal-card').first();
  await expect(card.locator('.hcal-coverage')).toContainText('7 + 1 + 0 + 0 = 8 known channels.');
  // The tiles open every camera in their group; the problem list is open first.
  const tiles=card.getByRole('group',{name:'Schedule counts'});
  await expect(tiles.getByRole('button',{name:/Needs attention/})).toHaveAttribute('aria-pressed','true');
  await expect(card.locator('ul[aria-label="Needs attention"] > li')).toHaveCount(1);
  await expect(card.locator('ul[aria-label="Needs attention"] > li')).toContainText(['SPOTTER 268 · camera 3']);
  await tiles.getByRole('button',{name:/Verified matching/}).click();
  await expect(card.locator('ul[aria-label="Verified matching"] > li')).toHaveCount(7);
  await expect(card.locator('ul[aria-label="Verified matching"] > li').first()).toContainText('Thu Dec 24, 5:31 PM CT');
  await card.locator('.hcal-coverage').screenshot({path:info.outputPath('schedule-tiles.png')});
  await tiles.getByRole('button',{name:/Verified matching/}).click();
  await expect(card.locator('ul[aria-label="Verified matching"]')).toHaveCount(0);
  const ace=card.locator('.hcal-sites li').filter({hasText:'ACE Spring'});
  await ace.locator('summary').click();
  await expect(ace.getByText('✓ CAMERAS CHANGED & VERIFIED')).toBeVisible();
  await expect(ace.getByText('✓ MATCHES WATCHFUL HOLIDAY WINDOW')).toBeVisible();
  await expect(ace.getByText('Watchful read: Wed Dec 23, 1:26 PM')).toBeVisible();
  await expect(ace.getByText('Camera readback: Thu Dec 24, 5:31 PM CT')).toHaveCount(4);
  await card.getByRole('button',{name:'Atlas · 1 channel needs attention'}).click();
  const atlas=card.locator('.hcal-sites li').filter({hasText:'Atlas'});
  await expect(atlas.getByText('VERIFICATION INCOMPLETE')).toBeVisible();
  await expect(atlas.getByText('Needs attention · Signal timed out')).toBeVisible();
  await expect(atlas.locator('details')).toHaveAttribute('open','');
  await expect(atlas.getByText('✓ CAMERAS CHANGED & VERIFIED')).toHaveCount(0);
  await fits(app);
  await page.screenshot({path:info.outputPath('holiday-verification.png'),fullPage:true});
  expect(state.cal.every(c=>['list','detail'].includes(c.action))).toBe(true);
  expect(state.errors).toEqual([]);
});
