// Text customers (More > Text customers), 23 Dec 2026, upgrade 6. Full compiled app, synthetic answers only: no real
// sign-in, no Dialpad, no Watchful, no customer. Nothing is texted to anyone.
import {test,expect} from '@playwright/test';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
import {H,U,people,replies,reply,setup} from './fixtures/text-blast-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};

async function mount(page,{role='owner',over={},sendStatus=200,expectRegion=true,more={}}={}){
  const state={errors:[],calls:[],staff:[],staffReplies:[],staffEnrolled:over.staffEnrolled??false,other:[],off:new Set([H('b')]),replies:over.replies?structuredClone(over.replies):null};
  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/text-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST - NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#text-customers"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(url.pathname.endsWith('/functions/v1/cos-staff-text')){
      const b=request.postDataJSON();state.staff.push(b);
      const data={ok:true,ready:!over.staffTestMode,officeReady:true,replyReady:true,testMode:!!over.staffTestMode,testReady:!!over.staffTestMode,intakeEnabled:!!over.staffIntake,intakeReady:!!over.staffIntake,quiet:false,recipients:[{key:'sample_tech',name:'Sample Technician',last4:'0123',...(over.staffIntake?{enrolled:state.staffEnrolled}:{})}],recent:[]};
      if(b.action==='setup')return route.fulfill({headers,json:data});
      if(b.action==='inbox')return route.fulfill({headers,json:{ok:true,replies:state.staffReplies}});
      if(b.action==='enroll'){state.staffEnrolled=true;return route.fulfill({headers,json:{ok:true,enrolled:true}});}
      if(b.action==='review_case'){const row=state.staffReplies.find(r=>r.id===b.event);if(row){row.reviews??=[];row.reviews.unshift({id:row.reviews.length+1,actor:'11111111-1111-4111-8111-111111111111',created_at:'2026-12-23T17:00:00Z',status:b.status,record_kind:b.kind,record_ref:b.reference,note:b.note});}return route.fulfill({headers,json:{ok:true,saved:!!row}});}

      if(b.action==='handled'){const row=state.staffReplies.find(r=>r.id===b.event);if(row)row.handled_at='2026-12-23T17:00:00Z';return route.fulfill({headers,json:{ok:true,handled:!!row}});}
      if(b.action==='test_welcome')return route.fulfill({headers,json:{...data,result:{state:'sent'}}});
      if(b.action==='send')return route.fulfill({headers,json:{...data,result:{state:'unknown'},recent:[{id:b.request,name:'Sample Technician',last4:'0123',kind:b.kind,reference:b.reference,state:'unknown',at:'2026-12-23T16:00:00Z'}]}});
      return route.abort('blockedbyclient');
    }
    if(url.pathname.endsWith('/functions/v1/cos-tech-text')){
      const b=request.postDataJSON();state.techText=(state.techText||[]).concat([b]);
      if(b.action==='people')return route.fulfill({headers,json:{ok:true,me:'Synthetic Owner',ownerText:!!over.ownerText,ownersNeedingPhone:over.ownerText&&!state.ownerEnrolled?[{id:'44444444-4444-4444-8444-444444444444',name:'Other Owner Fixture'}]:[],people:[{id:'22222222-2222-4222-8222-222222222222',name:'Victor Fixture',role:'it',last4:'0237'},{id:'33333333-3333-4333-8333-333333333333',name:'Josh Fixture',role:'service',last4:'7781'},...(over.ownerText&&state.ownerEnrolled?[{id:'44444444-4444-4444-8444-444444444444',name:'Other Owner Fixture',role:'owner',last4:'0119'}]:[])],recent:[]}});
      if(b.action==='enroll_owner'){state.ownerEnrolled=true;return route.fulfill({headers,json:{ok:true,saved:true,last4:b.phone.slice(-4)}});}
      return route.fulfill({headers,json:{ok:true,results:b.to.map(id=>({name:id==='33333333-3333-4333-8333-333333333333'?'Josh Fixture':id==='44444444-4444-4444-8444-444444444444'?'Other Owner Fixture':'Victor Fixture',sent:true}))}});
    }
    if(url.pathname.endsWith('/functions/v1/cos-text-blast')){
      const b=request.postDataJSON();state.calls.push(b);
      if(request.headers().authorization!=='Bearer synthetic-test-only')return route.fulfill({status:401,headers,json:{error:'Sign in to COS to continue.'}});
      const optouts=()=>[...state.off].map(h=>({hash:h,last4:h===H('b')?'0102':h===H('d')?'0104':'0142',label:h===H('b')?'Ray Example \u00b7 Sample Landing':'Typed in',reason:'Asked to be taken off',by:'Synthetic Owner',at:'2026-12-20T16:00:00Z'}));
      if(b.action==='setup')return route.fulfill({headers,json:setup({optouts:optouts(),...over})});
      if(b.action==='contacts'){const all={...people(),...more},out={};for(const s of b.sites)if(all[s])out[s]=all[s].map(p=>({...p,off:!!p.hash&&state.off.has(p.hash)}));return route.fulfill({headers,json:{ok:true,contacts:out}});}
      if(b.action==='optout'){const h=b.hash||H('f');b.on?state.off.add(h):state.off.delete(h);return route.fulfill({headers,json:{ok:true,hash:h,off:b.on,optouts:optouts()}});}
      if(b.action==='test')return route.fulfill({headers,json:over.testAnswer??{ok:true,test:{state:'sent',last4:'0199'}}});
      // Text replies: the stand-in keeps one list, so Done and on/off read back what they changed.
      if(['replies','reply_done','replies_on','replies_off'].includes(b.action)){
        if(!state.replies)return route.fulfill({status:400,headers,json:{error:'The request could not be read.'}});
        if(b.action==='replies_on'&&over.onError)return route.fulfill({status:409,headers,json:{error:over.onError}});
        if(b.action==='reply_done'){const i=state.replies.open.findIndex(r=>r.id===b.id);if(i>=0){const [r]=state.replies.open.splice(i,1);state.replies.done.unshift({...r,handled_at:'2026-12-23T16:00:00Z',handled_by:'Synthetic Owner'});}}
        if(b.action==='replies_on')state.replies.settings={...state.replies.settings,enabled:true,on_at:'2026-12-23T16:00:00Z',on_by:'Synthetic Owner',proven_at:null,last_event_at:null};
        if(b.action==='replies_off')state.replies.settings={...state.replies.settings,enabled:false,on_at:null,proven_at:null};
        return route.fulfill({headers,json:{ok:true,replies:state.replies}});
      }
      if(b.action==='send'){
        if(sendStatus!==200)return route.fulfill({status:sendStatus,headers,json:{error:'Texts go out 8 AM to 9 PM Central only. Nothing was sent.'}});
        const all={...people(),...more},names={[U(1)]:'Sample Landing',[U(2)]:'Sample Tower',[U(3)]:'Test Yard'};
        const results=b.picks.flatMap(p=>p.hashes.map(h=>{const who=all[p.site].find(x=>x.hash===h);return {site:p.site,siteName:names[p.site],name:who.name,last4:who.last4,state:h===H('d')?'failed':'sent',...(h===H('d')?{error:'Dialpad answered 400: number cannot receive texts'}:{})};}));
        return route.fulfill({headers,json:{ok:true,results,recent:{today:4,cap:300,sends:[{id:b.request,at:'2026-12-23T16:00:00Z',by:'Synthetic Owner',template:b.template,sent:1,failed:1,unknown:0,sites:2}]}}});
      }
      return route.fulfill({status:400,headers,json:{error:'Unknown action.'}});
    }
    if(!url.pathname.endsWith('/functions/v1/cos-operations-pages')){state.other.push(url.href);return route.abort('blockedbyclient');}
    const body=request.postDataJSON();
    if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});
    const data=body.path==='/api/session'?{...owner,...(role==='it'?{role:'IT',legacyOwner:false,productionOwnerUserId:null}:{})}:body.path==='/api/field-map'?{items:[],inventoryItems:[],summary:{fieldUnits:0,mappedUnits:0,unitGps:0,missingGps:0},generatedAt:fresh}:body.path==='/api/unit-camera-status'?snapshot():{};
    return route.fulfill({headers,json:data});
  });
  await page.clock.setFixedTime(new Date('2026-12-23T16:00:00Z'));
  await page.goto('/text-fixture');
  const app=page.frameLocator('iframe');
  if(expectRegion)await expect(app.getByRole('region',{name:'Text customers',exact:true})).toBeVisible();
  return {app,state};
}
const fits=async app=>{const g=await app.locator('.ord').evaluate(e=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,r:e.getBoundingClientRect().right}));expect(g.s).toBeLessThanOrEqual(g.w+1);expect(g.r).toBeLessThanOrEqual(g.w+1);};
const shot=async(page,info,name)=>{if(process.env.SHOT_DIR)await page.screenshot({path:`${process.env.SHOT_DIR}/${name}-${info.project.name}.png`,fullPage:false});};

test('a message, two sites and a two-tap send: one text per person, nobody off the list',async({page},info)=>{
  const {app,state}=await mount(page);
  const tool=app.getByRole('region',{name:'Text customers',exact:true});
  await expect(tool.locator('.ord-hero')).toContainText('Dialpad is connected. 3 of 300 texts used today.');
  const go=tool.locator('.tbd-go');
  await expect(go).toBeDisabled();
  await expect(tool.locator('.tbd-say')).toHaveText('Pick a message.');
  // A standard message with a blank in it cannot go until the blank is filled.
  await tool.getByRole('button',{name:'Holiday',exact:true}).click();
  await expect(tool.locator('[data-section="message"] .ord-problem')).toHaveText('Replace the words in [BRACKETS] first.');
  await tool.getByRole('button',{name:'Tech on the way',exact:true}).click();
  await expect(tool.getByLabel('What they will read')).toHaveText('Cameras Onsite: a technician is on the way to your site today. Reply STOP to opt out.');
  await expect(tool.locator('.tbd-say')).toHaveText('Pick a site and at least one person.');
  // Sites come from the search; their people are read as each is picked.
  await tool.getByLabel('Find a site').fill('sample');
  await expect(tool.getByLabel('Matching sites').getByRole('button')).toHaveText(['Sample Landing','Sample Tower']);
  await tool.getByRole('button',{name:'Sample Landing',exact:true}).click();
  const first=tool.locator(`[data-site="${U(1)}"]`);
  await expect(first.locator('.tbd-people li')).toHaveCount(3);
  await expect(first.getByRole('checkbox',{name:/Ana Synthetic/})).toBeChecked();
  await expect(first.getByRole('checkbox',{name:/Ray Example/})).toBeDisabled();       // off the list
  await expect(first.locator('li[data-off] small')).toHaveText('Off the list');
  await expect(first.getByRole('checkbox',{name:/Front Desk/})).toBeDisabled();        // no number a text can reach
  await expect(tool.getByLabel('What they will read')).toHaveText('Cameras Onsite: a technician is on the way to Sample Landing today. Reply STOP to opt out.');
  await tool.getByLabel('Find a site').fill('tower');
  await tool.getByRole('button',{name:'Sample Tower',exact:true}).click();
  await expect(tool.locator(`[data-site="${U(2)}"] .tbd-people li`)).toHaveCount(2);
  // Ana is at both sites: two people, not three.
  await expect(tool.locator('.ord-hero h2')).toHaveText('2 people at 2 sites');
  await expect(tool.locator('.tbd-say')).toHaveText('Pick the number to send from.');
  await tool.getByLabel('Send from').selectOption('+17135550100');
  await fits(app);await shot(page,info,'text-customers');
  await expect(go).toHaveText('Send 2 texts');
  await go.click();
  await expect(go).toHaveText('Tap again to text 2 people');
  expect(state.calls.filter(c=>c.action==='send')).toEqual([]);          // one tap sends nothing
  await go.click();
  await expect(tool.locator('.tbd-say')).toHaveText('1 sent, 1 not sent. Change the message or the people to send again.');
  await expect(go).toBeDisabled();   // a finished send is not sent again by a stray tap
  const sends=state.calls.filter(c=>c.action==='send');
  expect(sends).toHaveLength(1);
  expect(sends[0]).toMatchObject({from:'+17135550100',template:'tech_on_way',text:'Cameras Onsite: a technician is on the way to {site} today.',picks:[{site:U(1),hashes:[H('a')]},{site:U(2),hashes:[H('d')]}]});
  // The request names a site and a person. No customer phone number leaves the screen.
  expect(JSON.stringify(sends[0])).not.toMatch(/555-01|5550101|5550104/);
  expect(await tool.locator('.tbd-results li').allTextContents()).toEqual(['Ana Synthetic \u00b7 ends 0101Sample Landing \u00b7 Sent','Dee Sample \u00b7 ends 0104Sample Tower \u00b7 Not sent: Dialpad answered 400: number cannot receive texts']);
  await expect(tool.locator('[data-section="recent"] .ord-lines li').first()).toContainText('Tech on the way \u00b7 1 sent, 1 not sent');
  await tool.locator('[data-section="send"]').scrollIntoViewIfNeeded();await fits(app);await shot(page,info,'text-customers-sent');
  expect(state.other).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('taking someone off the list unticks them at once, and they can be put back',async({page})=>{
  const {app,state}=await mount(page);
  const tool=app.getByRole('region',{name:'Text customers',exact:true});
  await tool.getByRole('button',{name:'Unit down',exact:true}).click();
  await tool.getByLabel('Find a site').fill('tower');
  await tool.getByRole('button',{name:'Sample Tower',exact:true}).click();
  const site=tool.locator(`[data-site="${U(2)}"]`);
  await expect(tool.locator('.ord-hero h2')).toHaveText('2 people at 1 site');
  await site.locator('li',{hasText:'Dee Sample'}).getByRole('button',{name:'Take off the list'}).click();
  await expect(site.getByRole('checkbox',{name:/Dee Sample/})).toBeDisabled();
  await expect(tool.locator('.ord-hero h2')).toHaveText('1 person at 1 site');
  await expect(tool.locator('[data-section="off"] h3')).toHaveText('Off the list 2');
  expect(state.calls.find(c=>c.action==='optout')).toMatchObject({on:true,hash:H('d'),last4:'0104',label:'Dee Sample \u00b7 Sample Tower'});
  await site.locator('li',{hasText:'Dee Sample'}).getByRole('button',{name:'Put back'}).click();
  await expect(site.getByRole('checkbox',{name:/Dee Sample/})).toBeEnabled();
  await expect(site.getByRole('checkbox',{name:/Dee Sample/})).not.toBeChecked();   // put back, but not ticked for him
  // A number typed in goes on the list too.
  const add=tool.locator('[data-section="off"]');
  await expect(add.getByRole('button',{name:'Take off the list'})).toBeDisabled();
  await add.getByLabel('Number to take off the list').fill('713-555-0142');
  await add.getByRole('button',{name:'Take off the list'}).click();
  await expect(add.getByRole('status')).toHaveText('Off the list.');
  expect(state.calls.filter(c=>c.action==='optout').at(-1)).toMatchObject({on:true,phone:'713-555-0142'});
  expect(state.calls.filter(c=>c.action==='send')).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('no Dialpad key, quiet hours or a refused send: the screen says so and nothing goes',async({page})=>{
  const a=await mount(page,{over:{dialpad:{ready:false,numbers:[],error:'The Dialpad key is not on COS yet (Tech Check secret DIALPAD_API_KEY).'}}});
  const tool=a.app.getByRole('region',{name:'Text customers',exact:true});
  await expect(tool.locator('.ord-hero')).toContainText('The Dialpad key is not on COS yet');
  await tool.getByRole('button',{name:'Tech on the way',exact:true}).click();
  await expect(tool.locator('.tbd-go')).toBeDisabled();
  await expect(tool.getByLabel('Send from')).toBeDisabled();
  const b=await mount(page,{over:{quiet:true}});
  const quiet=b.app.getByRole('region',{name:'Text customers',exact:true});
  await expect(quiet.locator('.ord-hero .ord-problem')).toHaveText('Texts go out 8 AM to 9 PM Central only.');
  await expect(quiet.locator('.tbd-go')).toBeDisabled();
  const c=await mount(page,{sendStatus:409});
  const late=c.app.getByRole('region',{name:'Text customers',exact:true});
  await late.getByRole('button',{name:'Tech on the way',exact:true}).click();
  await late.getByLabel('Find a site').fill('landing');
  await late.getByRole('button',{name:'Sample Landing',exact:true}).click();
  await late.getByLabel('Send from').selectOption('+17135550100');
  await late.locator('.tbd-go').click();await late.locator('.tbd-go').click();
  await expect(late.locator('.tbd-say')).toHaveText('Texts go out 8 AM to 9 PM Central only. Nothing was sent.');
  await expect(late.locator('.tbd-say')).toHaveAttribute('data-tone','bad');
  await expect(late.locator('.tbd-results')).toHaveCount(0);
});

test('an IT sign-in never gets the tool, and nothing is read',async({page})=>{
  const {app,state}=await mount(page,{role:'it',expectRegion:false});
  await page.waitForLoadState('networkidle');
  await expect(app.locator('.tbd')).toHaveCount(0);
  expect(state.calls).toEqual([]);
});

test('a test goes to the Owner\u2019s own phone: one tap, no site, and the request names no number to send to',async({page},info)=>{
  const {app,state}=await mount(page);
  const tool=app.getByRole('region',{name:'Text customers',exact:true});
  const button=tool.getByRole('button',{name:'Send a test to my phone (ends 0199)'});
  await expect(button).toBeDisabled();
  await expect(tool.locator('.tbd-test-say')).toHaveText('Pick a message first.');
  await tool.getByRole('button',{name:'Tech on the way',exact:true}).click();
  await expect(tool.locator('.tbd-test-say')).toHaveText('Pick the number to send from.');
  await tool.getByLabel('Send from').selectOption('+17135550100');
  await expect(tool.locator('.tbd-test-say')).toHaveText('Only your phone gets it. No customer is texted.');
  await button.click();
  await expect(tool.locator('.tbd-test-say')).toHaveText('Test sent to your phone (ends 0199). It should arrive in under a minute.');
  const tests=state.calls.filter(c=>c.action==='test');
  expect(tests).toEqual([{action:'test',from:'+17135550100',text:'Cameras Onsite: a technician is on the way to {site} today.'}]);
  expect(state.calls.filter(c=>c.action==='send')).toEqual([]);          // no customer send
  await expect(tool.locator('.tbd-go')).toBeDisabled();                   // and the customer send still waits for a site
  await tool.locator('[data-section="send"]').scrollIntoViewIfNeeded();await fits(app);await shot(page,info,'text-customers-test');
  expect(state.errors).toEqual([]);
});

test('no test number on COS: no test button; a refused test says why',async({page})=>{
  const a=await mount(page,{over:{test:null}});
  await expect(a.app.getByRole('region',{name:'Text customers',exact:true}).locator('.tbd-test')).toHaveCount(0);
  const b=await mount(page,{over:{testAnswer:{ok:true,test:{state:'failed',last4:'0199',error:'Dialpad answered 400: number cannot receive texts'}}}});
  const tool=b.app.getByRole('region',{name:'Text customers',exact:true});
  await tool.getByRole('button',{name:'Unit down',exact:true}).click();
  await tool.getByLabel('Send from').selectOption('+17135550100');
  await tool.getByRole('button',{name:/Send a test to my phone/}).click();
  await expect(tool.locator('.tbd-test-say')).toHaveText('Test not sent: Dialpad answered 400: number cannot receive texts');
  await expect(tool.locator('.tbd-test-say')).toHaveAttribute('data-tone','bad');
});

test('people from the Stages call list sit beside Watchful\u2019s, each tagged, and a send still names no number',async({page},info)=>{
  const more={[U(3)]:[{name:'Wes Watchful',phone:'(713) 555-0105',last4:'0105',hash:H('e'),off:false,source:'Watchful'},{name:'Stacy Stages',phone:'(832) 555-0106',last4:'0106',hash:H('c'),off:false,source:'Stages'}]};
  const {app,state}=await mount(page,{more,over:{stages:{people:193,sites:87,at:'2026-12-23T15:40:00Z'}}});
  const tool=app.getByRole('region',{name:'Text customers',exact:true});
  await expect(tool.locator('[data-section="sites"] .ord-note').last()).toHaveText('The people come from each site\u2019s Watchful contacts and its Stages call list (193 people at 87 sites, cell numbers only, loaded Wed 9:40 AM). Up to 25 sites a send.');
  await expect(tool.locator('.ord-quiet').last()).toHaveText('COS keeps the Stages call list (names and cell numbers) so it can text those people. It keeps no message text, and a send is logged only as who sent which standard message, to a number\u2019s last four digits, and when.');
  await tool.getByRole('button',{name:'Tech on the way',exact:true}).click();
  await tool.getByLabel('Find a site').fill('test yard');
  await tool.getByRole('button',{name:'Test Yard',exact:true}).click();
  const site=tool.locator(`[data-site="${U(3)}"]`);
  await expect(site.locator('.tbd-people li')).toHaveCount(2);
  expect(await site.locator('.tbd-src').evaluateAll(els=>els.map(e=>[e.dataset.src,e.textContent]))).toEqual([['Watchful','Watchful'],['Stages','Stages']]);
  await expect(site.getByRole('checkbox',{name:/Stacy Stages/})).toBeChecked();
  await tool.getByLabel('Send from').selectOption('+17135550100');
  const go=tool.locator('.tbd-go');
  await go.click();await go.click();
  await expect(tool.locator('.tbd-say')).toContainText('2 sent.');
  const sent=state.calls.find(c=>c.action==='send');
  expect(sent.picks).toEqual([{site:U(3),hashes:[H('e'),H('c')]}]);
  expect(JSON.stringify(sent)).not.toMatch(/555-01|\+1\d{10}.*\+1\d{10}/);   // only the sending number is a number
  await site.scrollIntoViewIfNeeded();await fits(app);await shot(page,info,'text-customers-stages');
  expect(state.errors).toEqual([]);
});

test('with no Stages list on COS the screen claims none, and an empty site says so plainly',async({page})=>{
  const {app}=await mount(page);
  const tool=app.getByRole('region',{name:'Text customers',exact:true});
  await expect(tool.locator('[data-section="sites"] .ord-note').last()).toHaveText('The people come from each site\u2019s Watchful contacts. Up to 25 sites a send.');
  await expect(tool.locator('.ord-quiet').last()).toHaveText('COS keeps no phone number and no message text: only who sent which standard message, to a number\u2019s last four digits, and when.');
  await tool.getByLabel('Find a site').fill('empty');
  await tool.getByRole('button',{name:'Empty Lot',exact:true}).click();
  await expect(tool.locator(`[data-site="${U(4)}"] .ord-note`)).toHaveText('Nobody is on file for this site, in Watchful or in Stages.');
});

// ---- Text replies (24 Dec 2026)
test('replies that need the Owner come first, in the customer\u2019s own words, and Done moves one to handled',async({page},info)=>{
  const {app,state}=await mount(page,{over:{replies:replies()}});
  const tool=app.getByRole('region',{name:'Text customers',exact:true});
  await expect(tool.locator('.tbd-waiting')).toHaveText('2 replies need you. They are under Replies below.');
  const card=tool.locator('[data-section="replies"]');
  await expect(card.getByRole('heading',{level:3})).toHaveText('Replies 2');
  await expect(card.locator('.tbd-rstatus')).toHaveAttribute('data-tone','ok');
  await expect(card.locator('.tbd-rstatus')).toContainText('A customer asked about one site can reply 1 (closed) or 2 (no change) by the last day to answer');
  await expect(card.locator('.tbd-rstatus')).toContainText('COS reads only replies to the office line, from numbers it has texted.');
  const rows=card.locator('.tbd-rlist>li');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('.tbd-rhead b')).toHaveText('Ana Synthetic \u00b7 ends 0101');
  await expect(rows.nth(0).locator('.tbd-rwords')).toHaveText('We close at noon Friday');
  await expect(rows.nth(0).locator('.tbd-rdid')).toHaveText('Could not be read. COS could not read this as 1 (closed) or 2 (no change).');
  await expect(rows.nth(0).locator('.ord-note')).toHaveText('Memorial Day \u00b7 Sample Landing');
  await expect(rows.nth(1).locator('.tbd-rhead b')).toHaveText('Number ending 0177');
  // Handled ones are folded away: an answer COS saved and a STOP it honoured.
  await expect(card.locator('.tbd-rdone summary')).toHaveText('Handled, last 30 days (2)');
  await card.locator('.tbd-rdone summary').click();
  await expect(card.locator('.tbd-rdone li').nth(0)).toContainText('Dee Sample \u00b7 ends 0104: \u201c1\u201d');
  await expect(card.locator('.tbd-rdone li').nth(0)).toContainText('Saved: Closed, 24-hour monitoring. COS texted back what it saved. Memorial Day \u00b7 Sample Tower.');
  await expect(card.locator('.tbd-rdone li').nth(1)).toContainText('Taken off the list. COS will not text this number again.');
  // The screen says what COS keeps now, and who adds a STOP.
  await expect(tool.locator('.tbd-keeps')).toHaveText('While reply reading is on, COS keeps the words of each reply for 30 days, with the number\u2019s last four digits, so you can read the ones it could not handle.');
  await expect(tool.locator('[data-section="off"] .ord-note').first()).toHaveText('These people are never texted from COS. A person who replies STOP is added here by COS; add anyone who asks another way.');
  const done=rows.nth(0).getByRole('button',{name:'Done with the reply from Ana Synthetic \u00b7 ends 0101'});
  expect((await done.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await card.scrollIntoViewIfNeeded();await fits(app);await shot(page,info,'text-replies');
  await done.click();
  await expect(rows).toHaveCount(1);
  await expect(card.getByRole('heading',{level:3})).toHaveText('Replies 1');
  await expect(tool.locator('.tbd-waiting')).toHaveText('1 reply needs you. They are under Replies below.');
  await expect(card.locator('.tbd-rdone summary')).toHaveText('Handled, last 30 days (3)');
  expect(state.calls.filter(c=>c.action==='reply_done')).toEqual([{action:'reply_done',id:1}]);
  // Reading a reply texts nobody and changes no list.
  expect(state.calls.some(c=>['send','test','optout','replies_on','replies_off'].includes(c.action))).toBe(false);
  expect(state.errors).toEqual([]);
});

test('reply reading is off until the Owner turns it on with two taps, and it does not claim to work before a reply arrives',async({page},info)=>{
  const {app,state}=await mount(page,{over:{replies:replies({settings:{enabled:false,on_at:null,proven_at:null,last_event_at:null,open:0},open:[],done:[]})}});
  const tool=app.getByRole('region',{name:'Text customers',exact:true}),card=tool.locator('[data-section="replies"]');
  await expect(card.locator('.tbd-rstatus')).toHaveText('Reply reading is off. COS does not see what customers text back, so add anyone who asks to stop by hand.');
  await expect(tool.locator('.tbd-keeps')).toHaveCount(0);
  await expect(tool.locator('.tbd-waiting')).toHaveCount(0);
  await expect(tool.locator('[data-section="off"] .ord-note').first()).toHaveText('These people are never texted from COS. COS cannot read replies, so add anyone who asks to stop.');
  const turn=card.locator('.tbd-rturn');
  await expect(turn).toHaveText('Turn reply reading on');
  await turn.click();
  await expect(turn).toHaveText('Tap again to turn it on');
  expect(state.calls.some(c=>c.action==='replies_on')).toBe(false);   // one tap sets nothing up at Dialpad
  await turn.click();
  await expect(turn).toHaveText('Turn reply reading off');
  expect(state.calls.filter(c=>c.action==='replies_on')).toEqual([{action:'replies_on'}]);
  await expect(card.locator('.tbd-rstatus')).toHaveAttribute('data-tone','warn');
  await expect(card.locator('.tbd-rstatus')).toHaveText('Reply reading is on, but no reply has arrived yet. Until one does, customers are not told they can answer by text. Run a practice and answer its text with 1.');
  await expect(card).toContainText('No reply is waiting for you.');
  await card.scrollIntoViewIfNeeded();await fits(app);await shot(page,info,'text-replies-on');
  // Off again takes two taps too.
  await turn.click();await expect(turn).toHaveText('Tap again to turn it off');await turn.click();
  await expect(card.locator('.tbd-rstatus')).toContainText('Reply reading is off.');
  expect(state.calls.filter(c=>c.action==='replies_off')).toHaveLength(1);
  expect(state.errors).toEqual([]);
});

test('Dialpad refusing the set-up is said in its own words, and replies without words say what to fix',async({page})=>{
  const one=await mount(page,{over:{replies:replies({settings:{enabled:false,proven_at:null,open:0},open:[],done:[]}),onError:'Dialpad answered 403 when asked for the webhook: missing scope'}});
  const card=one.app.locator('[data-section="replies"]'),turn=card.locator('.tbd-rturn');
  await turn.click();await turn.click();
  await expect(card.getByRole('status').last()).toHaveText('Dialpad answered 403 when asked for the webhook: missing scope');
  await expect(turn).toHaveText('Turn reply reading on');
  const two=await mount(page,{over:{replies:replies({settings:{proven_at:null,wordless_at:'2026-12-23T15:00:00Z',open:1},open:[reply({kind:'wordless',words:null,person:'',result:'Dialpad sent this reply without its words.'})],done:[]})}});
  const c2=two.app.locator('[data-section="replies"]');
  await expect(c2.locator('.tbd-rstatus')).toContainText('Dialpad is sending replies without their words. Make the Dialpad key with Message content export ticked');
  await expect(c2.locator('.tbd-rnone')).toHaveText('No words arrived.');
});

test('a server without reply reading shows no Replies section at all',async({page})=>{
  const {app,state}=await mount(page);
  const tool=app.getByRole('region',{name:'Text customers',exact:true});
  await expect(tool.locator('[data-section="send"]')).toBeVisible();
  await expect(tool.locator('[data-section="replies"]')).toHaveCount(0);
  await expect(tool.locator('[data-section="off"] .ord-note').first()).toHaveText('These people are never texted from COS. COS cannot read replies, so add anyone who asks to stop.');
  expect(state.calls.map(c=>c.action)).toEqual(['setup']);
});

test('staff reminder uses separate owner-only route, shows preview, requires confirmation and holds ambiguous delivery',async({page})=>{
 const {app,state}=await mount(page);
 const panel=app.getByRole('region',{name:'Staff reminders'});
 expect(state.staff).toHaveLength(0);
 await panel.getByRole('button',{name:'Open staff reminders'}).click();
 await panel.getByLabel('Assigned technician').selectOption('sample_tech');
 await panel.getByLabel('Record type').selectOption('swap');
 await panel.getByLabel('Record number').fill('23456');
 await panel.getByLabel('What needs to be completed').fill('Add equipment plate photos');
 await expect(panel.getByLabel('Staff text preview')).toContainText('Swap job 23456');
 await panel.getByRole('button',{name:'Send staff reminder'}).click();
 expect(state.staff.filter(c=>c.action==='send')).toHaveLength(0);
 await panel.getByRole('button',{name:'Confirm text to Sample Technician'}).click();
 await expect(panel.locator('.tbd-say')).toHaveText('Uncertain — do not resend');
 await expect(panel.getByRole('button',{name:'Send staff reminder'})).toBeDisabled();
 expect(state.staff.filter(c=>c.action==='send')).toHaveLength(1);
 expect(state.calls.filter(c=>c.action==='send')).toHaveLength(0);
 await fits(app);
 expect(state.errors).toEqual([]);
});

test('staff reply is private evidence; exact matched record and unmatched replies stay distinct',async({page})=>{
 const {app,state}=await mount(page);
 state.staffReplies=[{id:'sample-reply-1',name:'Sample Technician',last4:'0123',kind:'swap',reference:'23456',state:'threaded',body:'Added plate photos',received_at:'2026-12-23T16:00:00Z',handled_at:null},{id:'sample-reply-2',name:'Sample Technician',last4:'0123',kind:null,reference:null,state:'unthreaded',body:'Done',received_at:'2026-12-23T16:01:00Z',handled_at:null},{id:'sample-new-1',name:'Sample Technician',last4:'0123',kind:null,reference:null,state:'new_request',body:'Need a PO',received_at:'2026-12-23T16:02:00Z',handled_at:null},{id:'sample-new-2',name:'Sample Technician',last4:'0123',kind:null,reference:null,state:'new_request',body:'DONE',received_at:'2026-12-23T16:03:00Z',handled_at:null}];
 const panel=app.getByRole('region',{name:'Staff reminders'});await panel.getByRole('button',{name:'Open staff reminders'}).click();
 const row=panel.locator('.staff-text-audit li').filter({hasText:'Added plate photos'});
 await expect(row).toContainText('Swap job 23456');await expect(panel.locator('.staff-text-audit li').filter({hasText:'Unthreaded'})).toContainText('Needs exact record review');await expect(panel.locator('.staff-text-audit li').filter({hasText:'Need a PO'})).toContainText('New unlinked request');await expect(panel.locator('.staff-text-audit li').filter({hasText:'Staff-reported DONE'})).toContainText('context not verified');
 await row.getByRole('button',{name:'Mark reviewed'}).click();await expect(row).toContainText('Reviewed');
 expect(state.staff.filter(c=>c.action==='handled')).toEqual([{action:'handled',event:'sample-reply-1'}]);expect(state.calls.filter(c=>c.action==='send')).toEqual([]);
 await fits(app);expect(state.errors).toEqual([]);
});

test('private intake enrollment sends no text and unlinked PO question needs a reviewed disposition',async({page})=>{
 const {app,state}=await mount(page,{over:{staffIntake:true,staffEnrolled:false}});
 state.staffReplies=[{id:'fresh-po',name:'Sample Technician',last4:'0123',kind:null,reference:null,state:'new_request',body:'Need a PO for parts',received_at:'2026-12-23T16:02:00Z',handled_at:null,reviews:[]}];
 const panel=app.getByRole('region',{name:'Staff reminders'});await panel.getByRole('button',{name:'Open staff reminders'}).click();await panel.getByLabel('Assigned technician').selectOption('sample_tech');
 await panel.getByRole('button',{name:'Verify staff intake enrollment'}).click();expect(state.staff.filter(c=>c.action==='enroll')).toEqual([]);
 await panel.getByRole('button',{name:'Confirm enrollment for Sample Technician · ends 0123'}).click();await expect(panel.locator('.tbd-say')).toContainText('No text sent');
 expect(state.staff.filter(c=>c.action==='enroll')).toEqual([{action:'enroll',staff:'sample_tech'}]);
 const row=panel.locator('.staff-text-audit li').filter({hasText:'Need a PO for parts'});await expect(row).toContainText('New unlinked request');await expect(row.getByRole('button',{name:'Mark reviewed'})).toBeDisabled();
 await row.getByRole('button',{name:'Add reviewed disposition'}).click();await row.getByLabel('Review status').selectOption('blocked');await row.getByLabel('Verified record type').selectOption('po');await row.getByLabel('Verified record reference').fill('PO123');await row.getByLabel('Verified action or blocker').fill('Awaiting verified vendor quote');
 await row.getByRole('button',{name:'Save reviewed disposition'}).click();await expect(row).toContainText('Awaiting verified vendor quote');await expect(row).toContainText('Blocked · PO PO123');
 await row.getByRole('button',{name:'Mark reviewed'}).click();await expect(row).toContainText('Reviewed');
 expect(state.staff.filter(c=>c.action==='review_case')).toHaveLength(1);expect(state.staff.find(c=>c.action==='review_case')).toMatchObject({event:'fresh-po',status:'blocked',kind:'po',reference:'PO123',note:'Awaiting verified vendor quote'});
 expect(state.staff.filter(c=>c.action==='send')).toEqual([]);expect(state.calls.filter(c=>c.action==='send')).toEqual([]);expect(state.errors).toEqual([]);
 await fits(app);
});

test('owner-only test welcome requires a separate confirmation and keeps ordinary staff send disabled',async({page})=>{
 const {app,state}=await mount(page,{over:{staffIntake:true,staffEnrolled:true,staffTestMode:true}});
 const panel=app.getByRole('region',{name:'Staff reminders'});await panel.getByRole('button',{name:'Open staff reminders'}).click();
 await expect(panel.getByLabel('Owner test welcome preview')).toContainText('Cameras Onsite Support Contact: TEST ONLY.');
 await expect(panel.getByRole('button',{name:'Send staff reminder'})).toBeDisabled();
 await panel.getByRole('button',{name:'Send owner-only test welcome'}).click();expect(state.staff.filter(c=>c.action==='test_welcome')).toEqual([]);
 await panel.getByRole('button',{name:'Confirm owner-only test welcome'}).click();await expect(panel.locator('.tbd-say')).toHaveText('Accepted by Dialpad');
 const calls=state.staff.filter(c=>c.action==='test_welcome');expect(calls).toHaveLength(1);expect(Object.keys(calls[0]).sort()).toEqual(['action','request']);expect(state.staff.filter(c=>c.action==='send')).toEqual([]);expect(state.calls.filter(c=>c.action==='send')).toEqual([]);expect(state.errors).toEqual([]);
 await fits(app);
});

test('Text customers lists the techs COS can text and opens the Text a tech sheet',async({page})=>{
 const {app,state}=await mount(page);
 const card=app.getByRole('region',{name:'Text your techs'});
 await expect(card.getByRole('button',{name:/^Text Victor Fixture/})).toBeVisible();
 await expect(card.getByRole('button',{name:/^Text Josh Fixture/})).toBeVisible();
 await card.getByRole('button',{name:/^Text Victor Fixture/}).click();
 const sheet=app.getByRole('dialog');
 await expect(sheet.locator('.ttx-person[aria-pressed=true]')).toContainText('Victor Fixture');
 await sheet.getByLabel('Message',{exact:true}).fill('Please call the office when you can.');
 await sheet.getByRole('button',{name:/^Send/}).click();
 await expect(sheet).toContainText('Texted Victor Fixture.');
 expect(state.techText.filter(c=>c.action==='send')).toEqual([{action:'send',to:['22222222-2222-4222-8222-222222222222'],text:'Please call the office when you can.'}]);
 await fits(app);
 expect(state.errors).toEqual([]);
});


test('direct tech texts accept longer ticket follow-ups without clipping; segment and character limits stop oversized sends', async ({page})=>{
  const {app,state}=await mount(page);
  const card=app.getByRole('region',{name:'Text your techs'});
  await card.getByRole('button',{name:/^Text Josh Fixture/}).click();
  const sheet=app.getByRole('dialog',{name:'Text a tech'});
  const field=sheet.getByLabel('Message',{exact:true}), send=sheet.getByRole('button',{name:'Send text'});
  await expect(sheet.locator('.ttx-person[aria-pressed=true]')).toContainText('Josh Fixture');
  const long='Please upload photos and confirm completed service notes.\n'.repeat(21).trim();
  expect(long.length).toBeGreaterThan(1000);
  await field.fill(long);
  await expect(field).toHaveValue(long);
  await expect(sheet.locator('.ttx-count')).toContainText('of 1500 characters');
  await expect(sheet.locator('.ttx-count')).toContainText('of 10 estimated SMS segments');
  await expect(send).toBeEnabled();
  const oversized='x'.repeat(1510);
  await field.fill(oversized);
  await expect(field).toHaveValue(oversized);
  await expect(send).toBeDisabled();
  await expect(sheet.locator('.ttx-count')).toContainText('Keep the complete text to 1500 characters');
  await field.fill('🙂'.repeat(320));
  await expect(field).toHaveValue('🙂'.repeat(320));
  await expect(send).toBeDisabled();
  await expect(sheet.locator('.ttx-count')).toContainText('more than 10 SMS segments');
  expect(state.techText.filter(c=>c.action==='send')).toEqual([]);
  await field.fill(long);
  await expect(send).toBeEnabled();
  await send.click();
  await expect(sheet).toContainText('Texted Josh Fixture.');
  expect(state.techText.filter(c=>c.action==='send')).toEqual([{action:'send',to:['33333333-3333-4333-8333-333333333333'],text:long}]);
  expect(state.staff.filter(c=>c.action==='send')).toEqual([]);
  expect(state.calls.filter(c=>c.action==='send')).toEqual([]);
  expect(state.errors).toEqual([]);
});


test('Owner can enroll another eligible Owner without sending, then explicitly text that exact recipient',async({page})=>{
 const {app,state}=await mount(page,{over:{ownerText:true}});
 const card=app.getByRole('region',{name:'Text your techs'});
 await expect(card.getByRole('heading',{name:'Text your techs and Owners'})).toBeVisible();
 await expect(card.getByRole('button',{name:/^Text Other Owner Fixture/})).toHaveCount(0);
 await card.getByLabel('Owner to enroll').selectOption('44444444-4444-4444-8444-444444444444');
 await card.getByLabel('Confirmed cell number').fill('(212) 555-0119');
 await card.getByRole('button',{name:'Review enrollment'}).click();
 await expect(card.getByRole('group',{name:'Review Owner enrollment'})).toContainText('ending 0119 for Other Owner Fixture');
 expect(state.techText.filter(c=>c.action==='enroll_owner')).toEqual([]);
 await card.getByRole('button',{name:'Confirm save number'}).click();
 await expect(card.getByRole('status')).toContainText('No text was sent.');
 expect(state.techText.filter(c=>c.action==='enroll_owner')).toEqual([{action:'enroll_owner',to:'44444444-4444-4444-8444-444444444444',phone:'+12125550119'}]);
 expect(state.techText.filter(c=>c.action==='send')).toEqual([]);
 await card.getByRole('button',{name:/^Text Other Owner Fixture/}).click();
 const sheet=app.getByRole('dialog',{name:'Text an Owner'});
 await expect(sheet.locator('.ttx-person[aria-pressed=true]')).toContainText('Other Owner Fixture');
 await expect(sheet.locator('.ttx-person[aria-pressed=true]')).toContainText('Owner · ends 0119');
 await sheet.getByLabel('Message',{exact:true}).fill('Welcome to COS. This is a synthetic test.');
 await sheet.getByRole('button',{name:'Send text'}).click();
 await expect(sheet).toContainText('Texted Other Owner Fixture.');
 expect(state.techText.filter(c=>c.action==='send')).toEqual([{action:'send',to:['44444444-4444-4444-8444-444444444444'],text:'Welcome to COS. This is a synthetic test.'}]);
 expect(state.staff.filter(c=>c.action==='send')).toEqual([]);
 expect(state.calls.filter(c=>c.action==='send')).toEqual([]);
 expect(state.errors).toEqual([]);
});
