// Text customers (More > Text customers), 23 Dec 2026, upgrade 6. Full compiled app, synthetic answers only: no real
// sign-in, no Dialpad, no Watchful, no customer. Nothing is texted to anyone.
import {test,expect} from '@playwright/test';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
import {H,U,people,setup} from './fixtures/text-blast-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};

async function mount(page,{role='owner',over={},sendStatus=200,expectRegion=true,more={}}={}){
  const state={errors:[],calls:[],other:[],off:new Set([H('b')])};
  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/text-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST - NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#text-customers"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(url.pathname.endsWith('/functions/v1/cos-text-blast')){
      const b=request.postDataJSON();state.calls.push(b);
      if(request.headers().authorization!=='Bearer synthetic-test-only')return route.fulfill({status:401,headers,json:{error:'Sign in to COS to continue.'}});
      const optouts=()=>[...state.off].map(h=>({hash:h,last4:h===H('b')?'0102':h===H('d')?'0104':'0142',label:h===H('b')?'Ray Example \u00b7 Sample Landing':'Typed in',reason:'Asked to be taken off',by:'Synthetic Owner',at:'2026-12-20T16:00:00Z'}));
      if(b.action==='setup')return route.fulfill({headers,json:setup({optouts:optouts(),...over})});
      if(b.action==='contacts'){const all={...people(),...more},out={};for(const s of b.sites)if(all[s])out[s]=all[s].map(p=>({...p,off:!!p.hash&&state.off.has(p.hash)}));return route.fulfill({headers,json:{ok:true,contacts:out}});}
      if(b.action==='optout'){const h=b.hash||H('f');b.on?state.off.add(h):state.off.delete(h);return route.fulfill({headers,json:{ok:true,hash:h,off:b.on,optouts:optouts()}});}
      if(b.action==='test')return route.fulfill({headers,json:over.testAnswer??{ok:true,test:{state:'sent',last4:'0199'}}});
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
