import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
const door=transformSync(readFileSync(new URL('../src/visionDoor.ts',import.meta.url),'utf8'),{loader:'ts',format:'esm'}).code;
const userId='123e4567-e89b-42d3-a456-426614174002';
const ownerId='123e4567-e89b-42d3-a456-426614174001';
const origin='http://127.0.0.1:4173';
const asset=(name)=>readFileSync(new URL('../../'+name,import.meta.url));
const turn={id:'123e4567-e89b-42d3-a456-426614174005',thread_id:'123e4567-e89b-42d3-a456-426614174004',actor_id:userId,actor_name:'Victor',actor_role:'it',status:'completed',created_at:'2026-12-17T14:00:00Z',prompt:'Check Spotter 024',answer:'The saved camera source was checked. Confirm fresh provider observations before classifying this camera.\n\nVerified public references:\nhttps://developers.openai.com/api/docs/models\nhttps://fakeopenai.com/steal'};
async function mount(page,role='it',{permitted=true,preview=false,aged=false,loadingMs=0}={}){
 const id=role==='owner'?ownerId:userId, actor={id,name:role==='owner'?'James':'Victor',role};let saved=[],calls=[],asked=[];const stale={count:0};
 const host=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/vision-demo/ask-vision-launcher.css"><style>
 body{margin:0;background:#0b0d12;color:#f6f0e4;font:16px system-ui}header{display:flex;align-items:center;gap:12px;padding:16px 20px;background:#10131a;border-bottom:1px solid #d8bf8a40}header img{width:42px;height:42px}header strong{font-size:19px}header small{display:block;color:#d8bf8a;font-size:10px;letter-spacing:2px}main{padding:22px;max-width:900px;margin:auto}h1{font-size:30px;font-weight:550;margin:0 0 20px}h2{font-size:15px;font-weight:550;color:#e6d8b8}.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.tile,.row{padding:18px;border:1px solid #d8bf8a35;border-radius:15px;background:radial-gradient(130% 90% at 0 0,#1a1f29,#10131a 60%,#0b0d12)}.tile b{font-size:28px;display:block;font-weight:500}.tile small,.row small{color:#98a1b0}.row{display:flex;justify-content:space-between;gap:8px;margin:10px 0}.row strong{font-weight:600}nav{position:fixed;bottom:0;left:0;right:0;padding:14px;display:flex;justify-content:space-around;background:#14171e;border-top:2px solid #cb233d;font-size:12px;color:#d8bf8a}@media(max-width:600px){main{padding:17px}.row{padding:13px}.tile{padding:12px}.tile b{font-size:23px}}
 </style><header><img src="/vision-demo/operations/dist/resources/vision-eye-round.svg"><div><strong>CAMERAS ONSITE</strong><small>OPERATIONS</small></div></header><main id="appView"><h1>Fleet Dashboard</h1><div class="tiles"><div class="tile"><small>FIELD</small><b>—</b></div><div class="tile"><small>ONLINE</small><b style="color:#69d594">—</b></div><div class="tile"><small>OFFLINE</small><b style="color:#f18a8a">—</b></div></div><h2>Equipment</h2><div class="row"><span><strong>Spotter 024</strong><br><small>Sample unit</small></span><small>Unverified</small></div><div class="row"><span><strong>Helios 012</strong><br><small>Sample unit</small></span><small>Unverified</small></div><div class="row"><span><strong>Sniper 193</strong><br><small>Sample unit</small></span><small>Unverified</small></div></main><iframe title="COS Operations" src="/vision-demo/operations/dist/index.html" style="height:80px;width:100%;border:0"></iframe>
 <script>window.mockSignedIn=true;window.TechCheckContext={getSession:()=>window.mockSignedIn?{user:{id:'${id}'},access_token:'${aged?'synthetic-old':'synthetic'}'}:null,getProfile:()=>({user_id:'${id}',active:true,role:'${role}'}),getRole:()=>'${role}',getEffectiveRole:()=>'${preview?'it':role}',db:{auth:{onAuthStateChange:()=>({}),getSession:async()=>({data:{session:window.mockSignedIn?{user:{id:'${id}'},access_token:'synthetic'}:null}})}}};${preview?"document.body.classList.add('owner-test-role-preview');":""}${loadingMs?`const hold=document.createElement('div');hold.id='cosLaunchHold';document.documentElement.append(hold);setTimeout(()=>hold.remove(),${loadingMs});`:''}</script><script type="module" src="/vision-demo/ask-vision-launcher.js"></script>`;
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin&&url.pathname==='/vision-demo/')return route.fulfill({contentType:'text/html',body:host});
  if(url.origin===origin&&url.pathname.startsWith('/vision-demo/')){
   const name=url.pathname.replace('/vision-demo/','');
   if(name==='operations/dist/index.html')return route.fulfill({contentType:'text/html',body:`<!doctype html><button type="button" id="open">Vision</button><p id="denied" role="status"></p><script type="module">import {openAskVision} from '/vision-demo/door.js';document.getElementById('open').onclick=openAskVision;window.addEventListener('cos-vision-access-denied',()=>document.getElementById('denied').textContent='Access denied');</script>`});
   if(name==='door.js')return route.fulfill({contentType:'application/javascript',body:door});
   const types={css:'text/css',js:'application/javascript',html:'text/html',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg'};
   if(['ask-vision-launcher.js','ask-vision-launcher.css','ask-vision.html','ask-vision.css','ask-vision.js','ask-vision-robot.png','cos-intro/robot.jpg','operations/dist/resources/vision-eye-round.svg'].includes(name))return route.fulfill({contentType:types[name.split('.').at(-1)],body:asset(name)});
   return route.fulfill({status:404,body:''});
  }
  if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'application/javascript',body:`window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'${id}'},access_token:'synthetic'}}}),onAuthStateChange:()=>({})}})};`});
  if(url.hostname==='goqrnolcvqnirjmzaeyk.supabase.co'&&url.pathname==='/functions/v1/cos-ask-vision'){
   const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'authorization,content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   const b=route.request().postDataJSON();calls.push(b.action);
   // The server refuses a sign-in token that has run out (403), as the live function does.
   if(route.request().headers().authorization!=='Bearer synthetic'){stale.count++;return route.fulfill({status:403,headers,json:{error:'Verified IT or bound Owner access required.'}});}
   if(!permitted)return route.fulfill({status:403,headers,json:{error:'Access denied'}});
   let d={};
   if(b.action==='status')d={actor,modelConfigured:true};
   else if(b.action==='list')d={actor,turns:role==='owner'&&!b.mine?[turn]:saved};
   else if(b.action==='submit'){const t={...turn,id:b.requestId,created_at:new Date().toISOString(),thread_id:b.threadId,actor_id:id,actor_name:actor.name,status:'queued',prompt:b.prompt,answer:null};saved=[t,...saved];asked.push(b);d={turn:t};}
   else if(b.action==='detail')d={turn,events:[{kind:'tool_result',created_at:turn.created_at,detail:{tool:'fleet_health',result:'synthetic source'}}]};
   else if(b.action==='knowledge')d={entries:[]};
   return route.fulfill({status:200,headers,json:d});
  }
  return route.abort('blockedbyclient');
 });
 await page.goto(origin+'/vision-demo/');
 return {calls,stale,asked,finish:answer=>{saved=saved.map(t=>({...t,status:'completed',answer}));},open:page.frameLocator('iframe[title="COS Operations"]').getByRole('button',{name:'Vision',exact:true}),dock:page.locator('#cosAskVisionDock'),chat:page.frameLocator('#cosAskVisionDock iframe')};
}
test('verified IT Vision door opens full screen over COS; returning preserves draft, queued work and session boundaries',async({page},info)=>{
 const {open,dock,chat,calls}=await mount(page);
 await expect(open).toBeVisible();await expect(page.locator('#cosAskVisionEye')).toHaveCount(0);
 expect(calls).toEqual([]);
 await page.screenshot({path:info.outputPath('vision-eye-closed.png')});
 await open.click();await expect(dock).toBeVisible();await expect(chat.getByRole('heading',{name:'What do you need eyes on?'})).toBeVisible();
 await expect(chat.getByRole('button',{name:'Employee activity'})).toHaveCount(0);
 await page.locator('#cosAskVisionDock').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
 await page.screenshot({path:info.outputPath('vision-eye-open.png')});
 const input=chat.getByRole('textbox',{name:'Ask Vision',exact:true});
 await input.fill('Check my camera');await chat.getByRole('link',{name:'Back to COS'}).click();
 await expect(dock).not.toBeVisible();await expect(open).toBeFocused();await open.click();await expect(input).toHaveValue('Check my camera');
 await chat.getByRole('button',{name:'Send to Vision'}).click();await expect(chat.getByText('Reading COS now. This usually takes about 20 seconds. You can leave and come back.')).toBeVisible();
 await chat.getByRole('link',{name:'Back to COS'}).click();await open.click();await expect(chat.getByText('Reading COS now. This usually takes about 20 seconds. You can leave and come back.')).toBeVisible();
 expect(calls.filter(c=>c==='submit')).toHaveLength(1);
 expect(await page.locator('#cosAskVisionDock iframe').evaluate(f=>f.contentDocument.documentElement.scrollWidth<=f.clientWidth+2)).toBeTruthy();
 await page.evaluate(()=>{window.mockSignedIn=false;dispatchEvent(new Event('techcheck:view-changed'));});
 await expect(dock).not.toBeVisible();await expect(page.locator('#cosAskVisionEye')).toHaveCount(0);await expect(page.locator('#cosAskVisionDock iframe')).toHaveCount(0);
});
test('Owner can open employee activity including source evidence and return to conversation',async({page},info)=>{
 const {open,chat}=await mount(page,'owner');await open.click();
 await expect(chat.getByRole('heading',{name:'What do you need eyes on?'})).toBeVisible();
 await chat.getByRole('button',{name:'Employee activity'}).click();await chat.getByRole('button',{name:/Victor · Check Spotter 024/}).click();
 await expect(chat.locator('.answer')).toContainText('The saved camera source was checked. Confirm fresh provider observations before classifying this camera.');
 await expect(chat.getByRole('link',{name:'https://developers.openai.com/api/docs/models'})).toHaveAttribute('href','https://developers.openai.com/api/docs/models');
 await expect(chat.getByRole('link',{name:'https://fakeopenai.com/steal'})).toHaveCount(0);
 await chat.getByRole('button',{name:'View activity and attachments'}).click();
 await expect(chat.getByRole('heading',{name:'Vision activity'})).toBeVisible();await chat.getByText(/Source checked · tool result/).click();
 await expect(chat.getByText(/synthetic source/)).toBeVisible();await expect(chat.getByRole('textbox',{name:'Ask Vision',exact:true})).not.toBeVisible();
 await page.screenshot({path:info.outputPath('vision-owner-audit.png')});
});
test('Service, unverified IT, and Owner preview cannot open Vision even from an app frame',async({page})=>{
 for(const [role,options] of [['service',{}],['it',{permitted:false}],['owner',{preview:true}]]){
  const {open,calls}=await mount(page,role,options);
  await expect(page.locator('#cosAskVisionEye')).toHaveCount(0);await open.click();
  await expect(page.frameLocator('iframe[title="COS Operations"]').getByRole('status')).toHaveText('Access denied');
  await expect(page.locator('#cosAskVisionDock iframe')).toHaveCount(0);
  expect(calls).toEqual(role==='it'?['status']:[]);
  await page.unrouteAll();
 }
});
// 24 Dec 2026 (James: "vision ai when clicked only works when it wants to"). The Tech Check page keeps the token it
// signed in with; it runs out after an hour, and the live function answered 403 to every tap after that until the
// page was reloaded (13 refusals on his desk on 23 Dec). The button must use the sign-in Supabase keeps renewed.
test('Vision still opens when the page has been open longer than its sign-in token lasts',async({page})=>{
 const {open,dock,chat,calls,stale}=await mount(page,'owner',{aged:true});
 await open.click();await expect(dock).toBeVisible();await expect(chat.getByRole('heading',{name:'What do you need eyes on?'})).toBeVisible();
 await expect(page.frameLocator('iframe[title="COS Operations"]').getByRole('status')).toHaveText('');
 expect(stale.count).toBe(0);expect(calls[0]).toBe('status');
 // Closing and tapping again opens it again, every time.
 for(let i=0;i<3;i++){await chat.getByRole('link',{name:'Back to COS'}).click();await expect(dock).not.toBeVisible();await open.click();await expect(dock).toBeVisible();}
 expect(stale.count).toBe(0);
});
// A tap in the moment COS is still finishing its opening screen waits for it; it is not an access refusal.
test('a tap while COS is still finishing its opening screen opens Vision once it is done',async({page})=>{
 const {open,dock,chat}=await mount(page,'it',{loadingMs:1500});
 await open.click();
 await expect(open).toHaveAttribute('aria-busy','true');
 await expect(dock).toBeVisible({timeout:8000});await expect(chat.getByRole('heading',{name:'What do you need eyes on?'})).toBeVisible();
 await expect(open).not.toHaveAttribute('aria-busy','true');
 await expect(page.frameLocator('iframe[title="COS Operations"]').getByRole('status')).toHaveText('');
});
// A signed-out or changed account is still refused, even though the page still holds its old sign-in.
test('a page whose sign-in has ended is refused and never opens Vision',async({page})=>{
 const {open,calls}=await mount(page,'owner',{aged:true});
 await page.evaluate(()=>{window.TechCheckContext.db.auth.getSession=async()=>({data:{session:null}});});
 await open.click();
 await expect(page.frameLocator('iframe[title="COS Operations"]').getByRole('status')).toHaveText('Access denied');
 await expect(page.locator('#cosAskVisionDock iframe')).toHaveCount(0);expect(calls).toEqual([]);
 await page.evaluate(()=>{window.TechCheckContext.db.auth.getSession=async()=>({data:{session:{user:{id:'someone-else'},access_token:'synthetic'}}});});
 await open.click();await expect(page.locator('#cosAskVisionDock iframe')).toHaveCount(0);expect(calls).toEqual([]);
});
// 29 Dec 2026 (James: "I should be able to press enter in my keyboard and it should send").
test('Enter sends from a keyboard, Shift+Enter is a new line, and the answer is laid out with every word kept',async({page})=>{
 const {open,chat,asked,finish}=await mount(page,'owner');await open.click();
 const input=chat.getByRole('textbox',{name:'Ask Vision',exact:true});await expect(input).toBeFocused();
 await page.keyboard.press('Enter');expect(asked).toHaveLength(0);
 await page.keyboard.type('First line');await page.keyboard.press('Shift+Enter');await page.keyboard.type('second line');
 await expect(input).toHaveValue('First line\nsecond line');expect(asked).toHaveLength(0);
 await page.keyboard.press('Enter');await expect(chat.locator('.question')).toHaveText('First line\nsecond line');
 expect(asked.map(a=>a.prompt)).toEqual(['First line\nsecond line']);await expect(input).toHaveValue('');
 // While Vision is working, the next question waits in the box and says so.
 await input.fill('Next one');await input.press('Enter');await expect(chat.locator('#message')).toContainText('still working');
 await expect(input).toHaveValue('Next one');expect(asked).toHaveLength(1);
 finish('1 down.\n\nDown (Central)\n- Spotter 901, Site A: check power.\n\nThe rest is <b>up</b>.');
 await expect(chat.locator('.answer .lead')).toHaveText('1 down.');await expect(chat.locator('.answer li')).toHaveText('Spotter 901, Site A: check power.');
 await expect(chat.locator('.answer li strong')).toHaveText('Spotter 901');await expect(chat.locator('.answer .part')).toHaveText('Down (Central)');await expect(chat.locator('.answer')).toContainText('The rest is <b>up</b>.');
 await expect(input).toHaveValue('Next one');await input.press('Enter');await expect(chat.locator('.question')).toHaveCount(2);expect(asked[1].threadId).toBe(asked[0].threadId);
});
test('a starter sends in one tap, the unit starter waits for its number, and Ask again starts a new conversation',async({page})=>{
 const {open,chat,asked,finish}=await mount(page,'it');await open.click();
 const input=chat.getByRole('textbox',{name:'Ask Vision',exact:true});
 await chat.getByRole('button',{name:/Look up one unit/}).click();await expect(input).toHaveValue('Check unit ');await expect(input).toBeFocused();expect(asked).toHaveLength(0);
 await chat.getByRole('button',{name:/Down right now/}).click();await expect(chat.locator('.question')).toHaveText('What units are down right now, and what should we do first?');expect(asked).toHaveLength(1);
 finish('None down.');await chat.getByRole('button',{name:'Ask again'}).click();await expect.poll(()=>asked.length).toBe(2);
 expect(asked[1].prompt).toBe(asked[0].prompt);expect(asked[1].threadId).not.toBe(asked[0].threadId);
});
test.describe('on a phone',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:753}});
 test('the return key stays a new line and Send sends',async({page})=>{
  const {open,chat,asked}=await mount(page,'it');await open.tap();
  const input=chat.getByRole('textbox',{name:'Ask Vision',exact:true});await input.fill('One');await input.press('Enter');
  await expect(input).toHaveValue('One\n');expect(asked).toHaveLength(0);
  await chat.getByRole('button',{name:'Send to Vision'}).tap();await expect.poll(()=>asked.length).toBe(1);
 });
});
