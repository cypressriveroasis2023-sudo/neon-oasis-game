// Complete browser workflow with synthetic contacts only; all external requests intercepted.
// Server tests cover real SQL separately. No live phone / invitation / settings.
import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createHandler} from '../../supabase/functions/cos-camera-access-intake/index.ts';
const origin='https://cypressriveroasis2023-sudo.github.io',path='/neon-oasis-game/tech-checks/camera-access-request/',token='a'.repeat(64),hash=createHash('sha256').update(token).digest('hex'),actor='11111111-1111-4111-8111-111111111111';
const root=new URL('../../',import.meta.url);
const fixture=(name)=>readFileSync(new URL(name,root));
const localOrigin=process.env.COS_CAMERA_ACCESS_TEST_ORIGIN||'http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:actor,features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};
async function mount(page){
 let row=null;const calls=[],other=[];
 const handle=createHandler({origin,publicPath:path,token:()=>token,who:async t=>t==='synthetic-only'?actor:null,
 rpc:async(name,a)=>{
 calls.push({name,a});
 if(name.endsWith('_create_v1')){
  if(row||a.p_kind!=='test'||a.p_actor!==actor||a.p_hash!==hash) return null;
  row={id:actor,kind:'test',productId:null,customer:null,address:null,issuedAt:new Date().toISOString(),expiresAt:'2099-01-02T00:00:00Z',revokedAt:null,submittedAt:null,fullName:null,company:null,site:null,email:null,mobile:null,alibiStatus:null,alibiEmail:null,reviewedAt:null,outcome:null,scopeCurrent:false};
  return {id:actor,expiresAt:row.expiresAt};
 }
 if(name.endsWith('_check_v1'))return !!row&&!row.submittedAt&&a.p_hash===hash;
 if(name.endsWith('_submit_v1')){
  if(!row||row.submittedAt||a.p_hash!==hash)return false;
  Object.assign(row,{submittedAt:new Date().toISOString(),fullName:a.p_name,company:a.p_company,site:a.p_site,email:a.p_email,mobile:a.p_mobile,alibiStatus:a.p_alibi_status,alibiEmail:a.p_alibi_email});
  return true;
 }
 if(name.endsWith('_list_v1'))return row?[row]:[];
 if(name.endsWith('_review_v1')) {if(!row?.submittedAt||row.reviewedAt)return false;row.reviewedAt=new Date().toISOString();row.outcome=a.p_outcome;return true;}
 return false;
 }});
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===localOrigin&&url.pathname==='/camera-access-fixture')return route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{display:block;width:100%;height:100vh;border:0}</style><iframe title="COS test application" src="/#text-customers"></iframe><script>addEventListener("message",e=>{const f=document.querySelector("iframe");if(e.origin===location.origin&&e.source===f.contentWindow&&e.data?.type==="COS_OPERATIONS_TOKEN_REQUEST")e.source.postMessage({type:"COS_OPERATIONS_TOKEN_RESPONSE",requestId:e.data.requestId,role:"owner",accessToken:"synthetic-only"},location.origin)})</script>'});
  if(url.origin===localOrigin)return route.continue();
  if(url.origin===origin){
   if(url.pathname===path)return route.fulfill({contentType:'text/html',body:fixture('camera-access-request/index.html')});
   if(url.pathname===path+'request.css')return route.fulfill({contentType:'text/css',body:fixture('camera-access-request/request.css')});
   if(url.pathname===path+'request.js')return route.fulfill({contentType:'application/javascript',body:fixture('camera-access-request/request.js')});
   if(url.pathname===path.replace('request','guide'))return route.fulfill({contentType:'text/html',body:fixture('camera-access-guide/index.html')});
   if(url.pathname===path.replace('request','guide')+'guide.css')return route.fulfill({contentType:'text/css',body:fixture('camera-access-guide/guide.css')});
   if(url.pathname.endsWith('/company-logo-poster.webp'))return route.fulfill({contentType:'image/webp',body:fixture('operations/dist/resources/company-logo-poster.webp')});
  }
  const headers={'access-control-allow-origin':url.pathname.endsWith('/cos-camera-access-intake')?(request.headers().origin||localOrigin):localOrigin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  if(url.pathname.endsWith('/cos-camera-access-intake')){
   // Use the actual edge handler with local fake RPC transport; normalize the test harness origin only.
   const response=await handle(new Request(request.url(),{method:request.method(),headers:{Origin:origin,'Content-Type':'application/json',...(request.headers().authorization?{Authorization:request.headers().authorization}:{})},body:request.postData()}));
   if(request.headers().origin===origin)expect(request.headers().authorization).toBeUndefined();
   return route.fulfill({status:response.status,headers,body:await response.text()});
  }
  if(url.pathname.endsWith('/cos-operations-pages')){
   const b=request.postDataJSON();return route.fulfill({headers,json:b.path==='/api/session'?owner:{}});
  }
  if(url.pathname.endsWith('/cos-tech-text'))return route.fulfill({headers,json:{ok:true,me:'Synthetic Owner',people:[],recent:[]}});
  if(url.pathname.endsWith('/cos-staff-text'))return route.fulfill({headers,json:{ok:false,error:'Fixture has no texting'}});
  if(url.pathname.endsWith('/cos-text-blast'))return route.fulfill({headers,json:{ok:false,error:'Fixture: no sending'}});
  other.push(url.href);return route.abort('blockedbyclient');
 });
 await page.goto(localOrigin+'/camera-access-fixture');
 return {calls,other,frame:page.frameLocator('iframe')};
}
const shots=process.env.CAMERA_ACCESS_SHOTS;
test('Owner generates private test invitation, customer completes form, COS reads submitted request',async({page},info)=>{
 const {frame,calls,other}=await mount(page);
 const area=frame.getByRole('region',{name:'Camera access requests'});
 await expect(area).toBeVisible();
 await area.getByRole('button',{name:'Open camera access requests'}).click();
 await area.getByRole('button',{name:'Prepare app upgrade notice'}).click();
 const upgrade=await area.getByLabel('App upgrade text').inputValue();expect(upgrade.includes('use your existing login')).toBeTruthy();expect(upgrade.includes('/camera-access-guide/')).toBeTruthy();
 await area.getByRole('button',{name:'Close app upgrade notice'}).click();
 await area.getByRole('button',{name:'Review invitation scope'}).click();
 await area.getByRole('button',{name:'Confirm: create private 72-hour link'}).click();
 const message=area.getByLabel('Welcome text');
 await expect(message).toHaveValue(new RegExp(token));
 const sms=await message.inputValue();expect(sms.endsWith('Welcome to Cameras Onsite!')).toBeTruthy();
 const link=sms.match(/https:\/\/\S+/)[0];
 expect(link).toBe(origin+path+'#'+token);
 if(shots)await page.screenshot({path:shots+'/owner-'+info.project.name+'.png',fullPage:false});
 // The public form is an independent top-level document, without authentication or customer roster data.
 await page.goto(link);
 await expect(page.getByRole('heading',{name:"Let's get you connected."})).toBeVisible();
 await expect(page.getByRole('img',{name:'Cameras Onsite'}).first()).toBeVisible();
 await expect(page.getByLabel('Full name')).toBeVisible();
 expect(new URL(page.url()).hash).toBe('');
 expect(await page.locator('img').evaluate(x=>x.naturalWidth)).toBeGreaterThan(1000);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
 await expect(page.locator('input[type=password]')).toHaveCount(0);
 await expect(page.getByText('We will never ask for your password.')).toBeVisible();
 if(shots)await page.screenshot({path:shots+'/public-'+info.project.name+'.png',fullPage:true});
 await page.getByLabel('Full name').fill('Alex Fixture');
 await page.getByLabel('Company',{exact:true}).fill('Example Company');
 await page.getByLabel('Project or site').fill('Example Project');
 await page.getByLabel('Email address',{exact:true}).fill('alex@example.invalid');
 await page.getByLabel('Mobile number').fill('(212) 555-0123');
 await page.getByRole('radio',{name:'Yes I have an account'}).check();
 await expect(page.getByLabel('Alibi account email')).toBeVisible();
 await page.getByLabel('Alibi account email').fill('alibi@example.invalid');
 await page.getByRole('button',{name:'Submit access request'}).click();
 await expect(page.getByRole('heading',{name:'Request received.'})).toBeVisible();
 await expect(page.getByText('Welcome to Cameras Onsite!',{exact:true})).toBeVisible();
 if(shots)await page.screenshot({path:shots+'/success-'+info.project.name+'.png'});
 await page.goto('about:blank');
 await page.goto(link);
 await expect(page.getByText(/This private invitation is not available/)).toBeVisible();
 await expect(page.getByLabel('Full name')).toBeHidden();
 await page.goto(localOrigin+'/camera-access-fixture');
 await frame.getByRole('button',{name:'Open camera access requests'}).click();
 await frame.getByRole('button',{name:'Read saved requests'}).click();
 await expect(frame.getByText('Alex Fixture',{exact:true})).toBeVisible();
 await expect(frame.getByRole('button',{name:'Prepare setup instructions text'})).toHaveCount(0);
 await expect(frame.getByText('alibi@example.invalid',{exact:true})).toBeVisible();
 await expect(frame.getByText('TEST • not a customer',{exact:true})).toBeVisible();
 await frame.getByRole('button',{name:'Mark paperwork reviewed'}).click();
 await frame.getByRole('button',{name:'Confirm reviewed'}).click();
 await expect(frame.getByText('Review status saved; no camera access was created.')).toBeVisible();
 await frame.getByRole('button',{name:'Prepare setup instructions text'}).click();
 const setup=await frame.getByLabel('Setup instructions text').inputValue();
 expect(setup.startsWith('TEST ONLY:')).toBeTruthy();expect(setup.includes('Camera access is not yet confirmed.')).toBeTruthy();expect(setup.endsWith('Welcome to Cameras Onsite!')).toBeTruthy();
 await expect(frame.getByText(/Access readiness requires authorized vendor share readback/)).toBeVisible();
 if(shots)await page.screenshot({path:shots+'/setup-owner-'+info.project.name+'.png'});
 await page.goto(setup.match(/https:\/\/\S+/)[0]);
 await expect(page.getByRole('heading',{name:'Your cameras. Right on your phone.'})).toBeVisible();
 await expect(page.getByRole('img',{name:'Cameras Onsite'}).first()).toBeVisible();
 expect(await page.getByRole('img',{name:'Cameras Onsite'}).first().evaluate(x=>x.naturalWidth)).toBeGreaterThan(1000);
 await expect(page.getByRole('link',{name:'iPhone / iPad App Store ↗'})).toHaveAttribute('href','https://apps.apple.com/us/app/alibi-vigilant-mobile-2/id6737204742');
 await expect(page.getByRole('link',{name:'Android Google Play ↗'})).toHaveAttribute('href','https://play.google.com/store/apps/details?id=com.alibivigilantmobile2.mobile.phone');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
 await expect(page.getByText(/Never send your password or verification code/)).toBeVisible();
 await expect(page.getByRole('heading',{name:'Watch recorded video'})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Open the sign-up screen'})).toBeVisible();
 await expect(page.getByRole('link',{name:/Download or print the setup guide/})).toHaveAttribute('href','Cameras_Onsite_Camera_App_Setup_Guide.pdf');
 if(shots)await page.screenshot({path:shots+'/setup-guide-'+info.project.name+'.png',fullPage:true});
 if(shots&&info.project.name==='mobile-390')await page.pdf({path:shots+'/Cameras_Onsite_Camera_App_Setup_Guide.pdf',preferCSSPageSize:true,printBackground:true});
 expect(calls.filter(c=>c.name.endsWith('_submit_v1'))).toHaveLength(1);
 expect(calls.every(c=>!JSON.stringify(c.a).includes(token))).toBeTruthy();
 expect(other).toEqual([]);
});