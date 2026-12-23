// New install (More > New install), 23 Dec 2026, upgrade 8. Full compiled app, synthetic answers only: no real
// sign-in, no customer. A made-up form in the real form's layout goes through the app's own pdf.js.
import {test,expect} from '@playwright/test';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
import {becklarPdf} from './fixtures/alarm-report-fixtures.mjs';
import {SECRETS,formPdf} from './fixtures/new-install-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const T1='22222222-2222-4222-8222-222222222222',T2='33333333-3333-4333-8333-333333333333';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};
const pdf=(over={})=>({name:'COS Customer Info 3.pdf',mimeType:'application/pdf',buffer:Buffer.from(formPdf(over))});

async function mount(page,{role='owner',saveFails=false,expectRegion=true}={}){
  const state={errors:[],calls:[],other:[]};
  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/new-install-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST — NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#new-install"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(url.pathname.endsWith('/functions/v1/cos-work-desk')){
      const b=request.postDataJSON();state.calls.push(b);
      if(b.action==='jobs')return route.fulfill({headers,json:{ok:true,today:'2026-12-23',role:'owner',name:'Synthetic Owner',jobs:[],techs:[{id:T2,name:'Other IT'},{id:T1,name:'Synthetic IT'}]}});
      if(b.action==='job_save')return saveFails?route.fulfill({status:409,headers,json:{ok:false,error:'That tech is not an active IT account.'}}):route.fulfill({headers,json:{ok:true,id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9'}});
      return route.fulfill({status:400,headers,json:{ok:false,error:'not in this test'}});
    }
    if(!url.pathname.endsWith('/functions/v1/cos-operations-pages')){state.other.push(url.href);return route.abort('blockedbyclient');}
    const body=request.postDataJSON();
    if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});
    const data=body.path==='/api/session'?{...owner,...(role==='it'?{role:'IT',legacyOwner:false,productionOwnerUserId:null}:{})}:body.path==='/api/field-map'?{items:[],inventoryItems:[],summary:{fieldUnits:0,mappedUnits:0,unitGps:0,missingGps:0},generatedAt:fresh}:body.path==='/api/unit-camera-status'?snapshot():{};
    return route.fulfill({headers,json:data});
  });
  await page.clock.setFixedTime(new Date('2026-12-23T16:00:00Z'));
  await page.goto('/new-install-fixture');
  const app=page.frameLocator('iframe');
  if(expectRegion)await expect(app.getByRole('region',{name:'New install',exact:true})).toBeVisible();
  return {app,state};
}
const fits=async app=>{const g=await app.locator('.ord').evaluate(e=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,r:e.getBoundingClientRect().right}));expect(g.s).toBeLessThanOrEqual(g.w+1);expect(g.r).toBeLessThanOrEqual(g.w+1);};
const shot=async(page,info,name)=>{if(process.env.SHOT_DIR)await page.screenshot({path:`${process.env.SHOT_DIR}/${name}-${info.project.name}.png`,fullPage:false});};

test('a signed form is read, its gaps are named, and the prep job goes to the picked tech',async({page},info)=>{
  const {app,state}=await mount(page);
  const tool=app.getByRole('region',{name:'New install',exact:true});
  await expect(tool.locator('.ord-hero h2')).toHaveText('Start a new install');
  await expect(tool.locator('.ord-list')).toHaveCount(0);
  await tool.getByLabel('Choose the signed customer info form').setInputFiles(pdf({'24 Hours':''}));
  await expect(tool.locator('.ord-hero h2')).toHaveText('Synthetic builders \u00b7 Sample landing');
  // Before the job number and unit are in: four things, his own first.
  expect(await tool.locator('[data-section="fix"] .ord-lines b').allTextContents()).toEqual(['Type the mHelp job number from Sumer\u2019s email.','Pick the kind of unit.',
    'No monitoring hours for Saturday - Sunday. Do not program the schedule until they are confirmed.','The company phone number (55-555-0100) is not ten digits.']);
  await expect(tool.getByRole('button',{name:/Put it on/})).toBeDisabled();
  await tool.getByLabel('Paste the subject or first line (optional)').fill('New Install Synthetic/12 Test Street. Please see Job#23999 for an ASAP install. This is a 110-Spotter.');
  await expect(tool.getByLabel('mHelp job number')).toHaveValue('23999');
  await expect(tool.getByLabel('Unit',{exact:true})).toHaveValue('Spotter (110V)');
  await expect(tool.getByRole('checkbox',{name:'ASAP install'})).toBeChecked();
  await expect(tool.locator('.ord-hero')).toContainText('2 things to settle before a tech programs it.');
  await expect(tool.locator('[data-section="site"]')).toContainText('12 Test str Houston, TX 77001');
  expect(await tool.locator('[data-section="responders"] .ord-lines li').allTextContents()).toEqual(['1. Ana Synthetic555-555-0101 \u00b7 ana@synthetic.test','2. Ray Example555-555-0102 \u00b7 555-555-0103 \u00b7 ray@synthetic.test','3. Pat Sample555-555-0100 \u00b7 pat@synthetic.test']);
  await expect(tool.locator('[data-section="hours"] .ord-bad')).toHaveText('Saturday - SundayNot filled in');
  await expect(tool.locator('.nid-title')).toHaveText('Install prep: Synthetic Builders #23999');
  await expect(tool.locator('.nid-do')).toContainText('3. Do NOT program the monitoring schedule yet');
  // No password from the form is anywhere on the page.
  const words=await tool.innerText();
  for(const secret of SECRETS)expect(words).not.toContain(secret);
  await fits(app);await shot(page,info,'new-install');
  await expect(tool.locator('.nid-say')).toHaveText('Pick who gets it.');
  await tool.getByLabel('Who gets it').selectOption({label:'Synthetic IT'});
  await tool.getByRole('button',{name:'Put it on Synthetic IT\u2019s phone'}).click();
  await expect(tool.locator('.nid-say')).toHaveText('On Synthetic IT\u2019s phone now. It is in Jobs and POs.');
  await tool.locator('[data-section="job"]').scrollIntoViewIfNeeded();await shot(page,info,'new-install-job');
  await expect(tool.getByRole('button',{name:/Put it on/})).toBeDisabled();   // one press, one job
  const saves=state.calls.filter(c=>c.action==='job_save');
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({tech_id:T1,title:'Install prep: Synthetic Builders #23999',unit:'Spotter (110V)'});
  expect(saves[0].problem).toContain('New install (ASAP) for Synthetic Builders, Sample Landing.');
  const sent=JSON.stringify(saves[0]);
  for(const private_ of [...SECRETS,'Ana','555-555','@synthetic.test','Gate code'])expect(sent).not.toContain(private_);
  // The file itself went nowhere: only the session, the tech list and the one job left the device.
  expect(state.other).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('the block for the monitoring add is copied without passwords; a clean form says nothing is missing',async({page,context},info)=>{
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});
  const {app,state}=await mount(page);
  const tool=app.getByRole('region',{name:'New install',exact:true});
  await tool.getByLabel('Choose the signed customer info form').setInputFiles(pdf({'55-555-0100':'555-555-0199'}));
  await tool.getByLabel('mHelp job number').fill('24001');
  await tool.getByLabel('Unit',{exact:true}).selectOption('Solar Spotter');
  await tool.getByLabel('How many').selectOption('2');
  await expect(tool.locator('.ord-hero')).toContainText('Nothing is missing on the form.');
  await expect(tool.locator('[data-section="fix"]')).toHaveCount(0);
  await expect(tool.locator('.nid-do')).toContainText('3. Program the monitoring schedule to the hours above.');
  await tool.getByRole('button',{name:'Copy for the monitoring add'}).click();
  await expect(tool.locator('[data-section="responders"] [role=status]')).toHaveText('Copied. Paste it into the monitoring add request. Passwords are not in it.');
  const text=await app.locator('body').evaluate(()=>navigator.clipboard.readText());
  expect(text).toContain('Synthetic Builders (mHelp job 24001)');
  expect(text).toContain('Units: 2 x Solar Spotter');
  expect(text).toContain('Responder 2: Ray Example | 555-555-0102 / 555-555-0103 | ray@synthetic.test');
  for(const secret of SECRETS)expect(text).not.toContain(secret);
  await fits(app);
  expect(state.calls.filter(c=>c.action==='job_save')).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('a wrong file is refused in plain words, and a refused job says why',async({page})=>{
  const {app,state}=await mount(page,{saveFails:true});
  const tool=app.getByRole('region',{name:'New install',exact:true});
  const pick=tool.getByLabel('Choose the signed customer info form');
  await pick.setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('not a pdf '.repeat(40))});
  await expect(tool.getByRole('alert')).toHaveText('That file could not be read. Choose the signed customer info form (a PDF) from the new install email.');
  await pick.setInputFiles({name:'other.pdf',mimeType:'application/pdf',buffer:Buffer.from(becklarPdf([[{x:60,y:500,s:'Some other document'}]]))});
  await expect(tool.getByRole('alert')).toHaveText('This is not a Cameras Onsite customer info form. Choose the signed form from the new install email.');
  await expect(tool.locator('.ord-list')).toHaveCount(0);
  await pick.setInputFiles(pdf());
  await tool.getByLabel('mHelp job number').fill('24002');
  await tool.getByLabel('Unit',{exact:true}).selectOption('Helios');
  await tool.getByLabel('Who gets it').selectOption({label:'Other IT'});
  await tool.getByRole('button',{name:'Put it on Other IT\u2019s phone'}).click();
  await expect(tool.locator('.nid-say')).toHaveText('That tech is not an active IT account.');
  await expect(tool.locator('.nid-say')).toHaveAttribute('data-tone','bad');
  expect(state.errors).toEqual([]);
});

test('an IT sign-in never gets the tool, and nothing is read',async({page})=>{
  const {app,state}=await mount(page,{role:'it',expectRegion:false});
  await page.waitForLoadState('networkidle');
  await expect(app.getByLabel('Choose the signed customer info form')).toHaveCount(0);
  await expect(app.locator('.nid')).toHaveCount(0);
  expect(state.calls).toEqual([]);
});
