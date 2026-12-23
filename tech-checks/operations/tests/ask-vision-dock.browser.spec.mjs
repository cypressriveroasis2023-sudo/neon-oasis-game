import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const userId='123e4567-e89b-42d3-a456-426614174002';
const ownerId='123e4567-e89b-42d3-a456-426614174001';
const origin='http://127.0.0.1:4173';
const asset=(name)=>readFileSync(new URL('../../'+name,import.meta.url));
// Exercise the approved Dec 18 launcher handoff with the real navigation
// helper and host module, in a synthetic, fully intercepted COS session.
const door=ts.transpileModule(readFileSync(new URL('../src/visionDoor.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const fakeBoard=`<!doctype html><button id="vision">Vision</button><div id="boardState">Fleet remains open</div><output id="reply"></output><script type="module">
 import {openAskVision} from './vision-door.js';
 document.getElementById('vision').onclick=openAskVision;
 window.addEventListener('message',e=>{if(e.source===parent&&e.origin===location.origin&&e.data?.type==='COS_ASK_VISION_OPENED')document.getElementById('reply').textContent=String(e.data.ok)});
 </script>`;
const turn={id:'123e4567-e89b-42d3-a456-426614174005',thread_id:'123e4567-e89b-42d3-a456-426614174004',actor_id:userId,actor_name:'Victor',actor_role:'it',status:'completed',created_at:'2026-12-17T14:00:00Z',prompt:'Check Spotter 024',answer:'The saved camera source was checked. Confirm fresh provider observations before classifying this camera.\n\nVerified public references:\nhttps://developers.openai.com/api/docs/models\nhttps://fakeopenai.com/steal'};
async function mount(page,role='it',{permitted=true,preview=false}={}){
 const id=role==='owner'?ownerId:userId, actor={id,name:role==='owner'?'James':'Victor',role};let saved=[],calls=[],callSources=[];
 const host=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/vision-demo/ask-vision-launcher.css"><style>
 body{margin:0;background:#0b0d12;color:#f6f0e4;font:16px system-ui}header{display:flex;align-items:center;gap:12px;padding:16px 20px;background:#10131a;border-bottom:1px solid #d8bf8a40}header img{width:42px;height:42px}header strong{font-size:19px}header small{display:block;color:#d8bf8a;font-size:10px;letter-spacing:2px}main{padding:22px;max-width:900px;margin:auto}h1{font-size:30px;font-weight:550;margin:0 0 20px}h2{font-size:15px;font-weight:550;color:#e6d8b8}.tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.tile,.row{padding:18px;border:1px solid #d8bf8a35;border-radius:15px;background:radial-gradient(130% 90% at 0 0,#1a1f29,#10131a 60%,#0b0d12)}.tile b{font-size:28px;display:block;font-weight:500}.tile small,.row small{color:#98a1b0}.row{display:flex;justify-content:space-between;gap:8px;margin:10px 0}.row strong{font-weight:600}nav{position:fixed;bottom:0;left:0;right:0;padding:14px;display:flex;justify-content:space-around;background:#14171e;border-top:2px solid #cb233d;font-size:12px;color:#d8bf8a}@media(max-width:600px){main{padding:17px}.row{padding:13px}.tile{padding:12px}.tile b{font-size:23px}}
 </style><header><img src="/vision-demo/operations/dist/resources/vision-eye-round.svg"><div><strong>CAMERAS ONSITE</strong><small>OPERATIONS</small></div></header><main id="appView"><h1>Fleet Dashboard</h1><div class="tiles"><div class="tile"><small>FIELD</small><b>—</b></div><div class="tile"><small>ONLINE</small><b style="color:#69d594">—</b></div><div class="tile"><small>OFFLINE</small><b style="color:#f18a8a">—</b></div></div><h2>Equipment</h2><div class="row"><span><strong>Spotter 024</strong><br><small>Sample unit</small></span><small>Unverified</small></div><div class="row"><span><strong>Helios 012</strong><br><small>Sample unit</small></span><small>Unverified</small></div><div class="row"><span><strong>Sniper 193</strong><br><small>Sample unit</small></span><small>Unverified</small></div></main><iframe id="cosFixtureBoard" title="COS Operations" src="/vision-demo/operations/dist/index.html"></iframe><nav>Fleet <span>Boards</span> <span>Tech Check</span> <span>More</span></nav>
 <script>window.mockSignedIn=true;window.TechCheckContext={getSession:()=>window.mockSignedIn?{user:{id:'${id}'},access_token:'synthetic'}:null,getProfile:()=>({user_id:'${id}',active:true,role:'${role}'}),getRole:()=>'${role}',getEffectiveRole:()=>'${preview?'it':role}',db:{auth:{onAuthStateChange:()=>({})}}};${preview?"document.body.classList.add('owner-test-role-preview');":""}</script><script type="module" src="/vision-demo/ask-vision-launcher.js"></script>`;
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin===origin&&url.pathname==='/vision-demo/')return route.fulfill({contentType:'text/html',body:host});
  if(url.origin===origin&&url.pathname.startsWith('/vision-demo/')){
   const name=url.pathname.replace('/vision-demo/','');
   if(name==='operations/dist/index.html')return route.fulfill({contentType:'text/html',body:fakeBoard});
   if(name==='operations/dist/vision-door.js')return route.fulfill({contentType:'application/javascript',body:door});
   const types={css:'text/css',js:'application/javascript',html:'text/html',svg:'image/svg+xml',png:'image/png'};
   if(['ask-vision-launcher.js','ask-vision-launcher.css','ask-vision.html','ask-vision.css','ask-vision.js','ask-vision-robot.png','operations/dist/resources/vision-eye-round.svg'].includes(name))return route.fulfill({contentType:types[name.split('.').at(-1)],body:asset(name)});
   return route.fulfill({status:404,body:''});
  }
  if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'application/javascript',body:`window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'${id}'},access_token:'synthetic'}}}),onAuthStateChange:()=>({})}})};`});
  if(url.hostname==='goqrnolcvqnirjmzaeyk.supabase.co'&&url.pathname==='/functions/v1/cos-ask-vision'){
   const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'authorization,content-type'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   const b=route.request().postDataJSON();calls.push(b.action);callSources.push({action:b.action,frame:new URL(route.request().frame().url()).pathname});
   if(!permitted||role==='service')return route.fulfill({status:403,headers,json:{error:'Access denied'}});
   let d={};
   if(b.action==='status')d={actor,modelConfigured:true};
   else if(b.action==='list')d={actor,turns:role==='owner'&&!b.mine?[turn]:saved};
   else if(b.action==='submit'){const t={...turn,thread_id:b.threadId,actor_id:id,actor_name:actor.name,status:'queued',prompt:b.prompt,answer:null};saved=[t];d={turn:t};}
   else if(b.action==='detail')d={turn,events:[{kind:'tool_result',created_at:turn.created_at,detail:{tool:'fleet_health',result:'synthetic source'}}]};
   else if(b.action==='knowledge')d={entries:[]};
   return route.fulfill({status:200,headers,json:d});
  }
  return route.abort('blockedbyclient');
 });
 await page.goto(origin+'/vision-demo/');
 const board=page.frameLocator('#cosFixtureBoard');
 return {calls,callSources,board,open:board.getByRole('button',{name:'Vision',exact:true}),dock:page.locator('#cosAskVisionDock'),chat:page.frameLocator('#cosAskVisionDock iframe')};
}
test('verified IT Vision opens full screen over the current app; return preserves draft, queued work and session boundaries',async({page},info)=>{
 const {open,dock,chat,calls,board}=await mount(page);
 await expect(open).toBeVisible();
 await expect(page.locator('#cosAskVisionEye')).toHaveCount(0);
 await expect(board.locator('#boardState')).toHaveText('Fleet remains open');
 await board.locator('#boardState').evaluate(n=>n.dataset.retained='yes');
 await page.screenshot({path:info.outputPath('vision-eye-closed.png')});
 await open.focus();await expect(open).toBeFocused();await open.press('Enter');await expect(dock).toBeVisible();await expect(dock).toHaveClass(/cos-vision-full/);await expect(chat.getByRole('heading',{name:'What are we working on?'})).toBeVisible();
 await expect(chat.getByRole('button',{name:'Employee activity'})).toHaveCount(0);
 await page.locator('#cosAskVisionDock').evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
 await page.screenshot({path:info.outputPath('vision-eye-open.png')});
 const input=chat.getByRole('textbox',{name:'Ask Vision',exact:true});
 await input.fill('Check my camera');
 // Exercise the exact accessible return control with a keyboard, then test
 // the same link using a pointer after the queued request below.
 await chat.getByRole('link',{name:'Back to COS'}).press('Enter');
 await expect(dock).not.toBeVisible();await expect(board.locator('#boardState')).toHaveAttribute('data-retained','yes');await expect(open).toBeVisible();await expect(open).toBeFocused();await open.click();await expect(input).toHaveValue('Check my camera');
 await chat.getByRole('button',{name:'Send to Vision'}).click();await expect(chat.getByText('Processing in the background. You can return later.')).toBeVisible();
 await chat.getByRole('link',{name:'Back to COS'}).click();await open.click();await expect(chat.getByText('Processing in the background. You can return later.')).toBeVisible();
 expect(calls.filter(c=>c==='submit')).toHaveLength(1);
 expect(await page.locator('#cosAskVisionDock iframe').evaluate(f=>f.contentDocument.documentElement.scrollWidth<=f.clientWidth+2)).toBeTruthy();
 await page.evaluate(()=>{window.mockSignedIn=false;dispatchEvent(new Event('techcheck:view-changed'));});
 await expect(dock).not.toBeVisible();await expect(page.locator('#cosAskVisionEye')).toHaveCount(0);await expect(page.locator('#cosAskVisionDock iframe')).toHaveCount(0);
});
test('Owner can open employee activity including source evidence and return to conversation',async({page},info)=>{
 const {open,chat}=await mount(page,'owner');await open.click();
 await expect(chat.getByRole('heading',{name:'What are we working on?'})).toBeVisible();
 await chat.getByRole('button',{name:'Employee activity'}).click();await chat.getByRole('button',{name:/Victor · Check Spotter 024/}).click();
 await expect(chat.locator('.answer')).toContainText('The saved camera source was checked. Confirm fresh provider observations before classifying this camera.');
 await expect(chat.getByRole('link',{name:'https://developers.openai.com/api/docs/models'})).toHaveAttribute('href','https://developers.openai.com/api/docs/models');
 await expect(chat.getByRole('link',{name:'https://fakeopenai.com/steal'})).toHaveCount(0);
 await chat.getByRole('button',{name:'View activity and attachments'}).click();
 await expect(chat.getByRole('heading',{name:'Vision activity'})).toBeVisible();await chat.getByText(/Source checked · tool result/).click();
 await expect(chat.getByText(/synthetic source/)).toBeVisible();await expect(chat.getByRole('textbox',{name:'Ask Vision',exact:true})).not.toBeVisible();
 await page.screenshot({path:info.outputPath('vision-owner-audit.png')});
});
test('Service and Owner preview cannot open the host Vision workspace; server-denied IT sees no private workspace',async({page})=>{
 for(const [role,options] of [['service',{}],['owner',{preview:true}]]){
  const {board,dock,calls}=await mount(page,role,options);
  // Send from the actual COS fixture frame, not the parent; the host must
  // explicitly deny the handshake rather than merely being absent.
  await board.locator('#vision').evaluate(()=>parent.postMessage({type:'COS_ASK_VISION_OPEN'},location.origin));
  await expect(board.locator('#reply')).toHaveText('false');
  await expect(page.locator('#cosAskVisionEye')).toHaveCount(0);
  await expect(dock).not.toBeVisible();
  await expect(page.locator('#cosAskVisionDock iframe')).toHaveCount(0);
  expect(calls).toEqual([]);
  await page.unrouteAll();
 }
 const {open,chat,calls,callSources}=await mount(page,'it',{permitted:false});
 // The host's pageshow verifies the account once, independently of the full
 // workspace's own server verification. Neither may read any private data.
 await expect.poll(()=>callSources.slice()).toEqual([{action:'status',frame:'/vision-demo/'}]);
 await open.click();
 await expect(chat.locator('#gate')).toContainText('Your COS access could not be verified');
 await expect(chat.getByRole('textbox',{name:'Ask Vision',exact:true})).not.toBeVisible();
 await expect(chat.getByRole('button',{name:'Employee activity'})).not.toBeVisible();
 await expect(page.locator('#cosAskVisionEye')).toHaveCount(0);
 expect(calls).toEqual(['status','status']);
 expect(callSources).toEqual([{action:'status',frame:'/vision-demo/'},{action:'status',frame:'/vision-demo/ask-vision.html'}]);
});
