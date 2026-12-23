// Alarm report (More > Alarm report), 23 Dec 2026, upgrade 5. Full compiled app, synthetic answers only: no real
// sign-in, no Watchful, no Gmail, nothing sent. The Becklar PDF is a made-up file read by the app's own pdf.js, and
// the report file is made in the browser and read back here.
import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {snapshot,fresh} from './fixtures/camera-evidence-fixtures.mjs';
import {BEGIN,END,S1,S2,alerts,becklarPdf,schedules} from './fixtures/alarm-report-fixtures.mjs';
const origin='http://127.0.0.1:4173';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,unitTracker:true,vrmRead:true,fleetPlacementEdit:false,fieldLocationVerification:false}};
const MIKE='mike@camerasonsite.com', ME='owner@camerasonsite.com';
const pdfBytes=Buffer.from(becklarPdf());
const GIS=`window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken(){window.__asked=(window.__asked||[]).concat([{scope:o.scope,hint:o.hint,client:o.client_id}]);setTimeout(()=>o.callback({access_token:'synthetic-google'}),0)}})}}};`;

async function mount(page,{role='owner',watchful=true,canSend=true,sends=[],expectRegion=true}={}){
  const state={errors:[],writes:[],reads:[],sent:[],gmail:[],contacts:[]};
  page.on('pageerror',error=>state.errors.push(error.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/alarm-report-fixture')return route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}header{height:24px;font:12px/24px sans-serif;background:#fff;color:#111;text-align:center}iframe{display:block;width:100%;height:calc(100vh - 24px);border:0}</style></head><body><header>SYNTHETIC TEST — NOT LIVE OPERATIONS</header><iframe title="COS test application" src="/#alarm-report"></iframe><script>addEventListener('message',e=>{const f=document.querySelector('iframe');if(e.origin!==location.origin||e.source!==f.contentWindow||e.data?.type!=='COS_OPERATIONS_TOKEN_REQUEST')return;e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,role:'${role}',accessToken:'synthetic-test-only'},location.origin)})</script></body></html>`});
    if(url.origin===origin)return route.continue();
    if(url.href==='https://accounts.google.com/gsi/client')return route.fulfill({contentType:'application/javascript',body:GIS});
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(url.hostname==='gmail.googleapis.com'){
      // Reads only, with the popup's token, and never the COS sign-in.
      if(request.method()!=='GET'||request.headers().authorization!=='Bearer synthetic-google'){state.writes.push('gmail:'+request.method());return route.fulfill({status:403,headers,json:{}});}
      state.gmail.push(url.pathname.replace('/gmail/v1/users/me/','')+(url.searchParams.get('q')?'?q='+url.searchParams.get('q'):''));
      if(url.pathname.endsWith('/messages'))return route.fulfill({headers,json:{messages:[{id:'1a2b3c4d5e6f7a8b'},{id:'0000000000000001'}]}});
      if(url.pathname.endsWith('/attachments/att-1'))return route.fulfill({headers,json:{size:pdfBytes.length,data:pdfBytes.toString('base64url')}});
      return route.fulfill({headers,json:{id:'1a2b3c4d5e6f7a8b',internalDate:'1798031740000',payload:{headers:[{name:'From',value:'Becklar Reports <reports@agmonitoring.com>'}],parts:[{mimeType:'text/plain',body:{size:10}},{filename:'Detailed Activity.PDF',mimeType:'application/pdf',body:{attachmentId:'att-1'}}]}}});
    }
    const fn=(url.pathname.split('/functions/v1/')[1]||'');
    if(fn==='cos-alarm-report'){
      const body=request.postDataJSON();
      if(request.headers().authorization!=='Bearer synthetic-test-only')return route.fulfill({status:401,headers,json:{ok:false,error:'Sign in to COS to continue.'}});
      if(role!=='owner')return route.fulfill({status:403,headers,json:{ok:false,error:'The alarm report is for the Owner.'}});
      if(body.action==='read'){state.reads.push([body.begin,body.end]);return route.fulfill({headers,json:{ok:true,window:{begin:body.begin,end:body.end},
        watchful:watchful?{alerts,complete:true,note:''}:null,watchfulError:watchful?undefined:'Watchful answered 502',schedules:watchful?schedules:null,schedulesReadAt:'2026-12-23T06:59:15Z',
        mail:{to:MIKE,bcc:ME,from:ME,closing:'Thank you,\n\nSynthetic Owner\nOperations Manager',canSend},google:{client:'synthetic-client.apps.googleusercontent.com',email:ME},sends}});}
      if(body.action==='contacts'){state.contacts.push(body.sites);return route.fulfill({headers,json:{ok:true,contacts:{[S1]:[{name:'Ana Synthetic',phone:'555-0100'}],[S2]:[]}}});}
      if(body.action==='send'){state.sent.push(body);return route.fulfill({headers,json:{ok:true,state:'sent',to:MIKE,bcc:ME,sent_at:'2026-12-23T16:02:00Z'}});}
      state.writes.push(fn+':'+body.action);return route.fulfill({status:400,headers,json:{ok:false,error:'Unknown action.'}});
    }
    if(!url.pathname.endsWith('/functions/v1/cos-operations-pages'))return route.abort('blockedbyclient');
    const body=request.postDataJSON();
    if(body.method!=='GET')return route.fulfill({status:400,headers,json:{error:'Synthetic writes prohibited'}});
    const data=body.path==='/api/session'?{...owner,...(role==='it'?{role:'IT',legacyOwner:false,productionOwnerUserId:null}:{})}:body.path==='/api/field-map'?{items:[],inventoryItems:[],summary:{fieldUnits:0,mappedUnits:0,unitGps:0,missingGps:0},generatedAt:fresh}:body.path==='/api/camera-health/summary-v3'?snapshot([]):{items:[]};
    return route.fulfill({headers,json:data});
  });
  await page.clock.setFixedTime(new Date('2026-12-23T16:00:00Z'));
  await page.goto('/alarm-report-fixture');
  const app=page.frameLocator('iframe');
  if(expectRegion)await expect(app.getByRole('region',{name:'Alarm report'})).toBeVisible();
  return {app,state};
}
const fits=async app=>{const g=await app.locator('.ord').evaluate(e=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,r:e.getBoundingClientRect().right}));expect(g.s).toBeLessThanOrEqual(g.w+1);expect(g.r).toBeLessThanOrEqual(g.w+1);};

test('Watchful opens the report, the Becklar file from Gmail fills it in, and Mike\u2019s copy takes two taps',async({page},info)=>{
  const {app,state}=await mount(page);
  const report=app.getByRole('region',{name:'Alarm report'});
  await expect(report.locator('.ord-week')).toHaveText('Last 24 hours · Tue, Dec 22 7:00 AM to Wed, Dec 23 7:00 AM Central');
  await expect(report.locator('.ord-hero h2')).toHaveText('10 Watchful alerts, 7 handled by a person, 2 never closed.');
  expect(state.reads[0]).toEqual([BEGIN/1000,END/1000]);
  await expect(report.locator('[data-source="watchful"]')).toContainText('10 alerts read. Armed hours for 2 sites');
  await expect(report.getByRole('alert')).toContainText('the Becklar activity file');
  await expect(report.locator('[data-section="loss"]')).toHaveCount(0);

  await report.getByRole('button',{name:'Get it from my Gmail',exact:true}).click();
  await expect(report.locator('[data-source="becklar"]')).toContainText('Read on this device: 2 sites, 20 lines');
  // One read-only Google ask, three Gmail reads, and the search is for Becklar's own report email.
  expect(await page.frames()[1].evaluate(()=>window.__asked)).toEqual([{scope:'https://www.googleapis.com/auth/gmail.readonly',hint:ME,client:'synthetic-client.apps.googleusercontent.com'}]);
  expect(state.gmail).toEqual(['messages?q=from:reports@agmonitoring.com subject:"Daily Activity" has:attachment newer_than:4d','messages/1a2b3c4d5e6f7a8b','messages/1a2b3c4d5e6f7a8b/attachments/att-1']);
  await expect(report.locator('.ord-hero h2')).toHaveText('10 Watchful alerts, 7 reached a Becklar operator, 2 never closed.');
  await expect(report.getByRole('alert')).toHaveCount(0);
  await expect(report.locator('[data-section="people"]')).toContainText('Employees / workers: 2 (50%)');
  await expect(report.locator('[data-section="people"]')).toContainText('First 3 hrs after arming: 1 (25%)');
  await expect(report.locator('[data-section="sites"]')).toContainText('3 · Synthetic Yard');
  await expect(report.locator('[data-section="sites"]')).toContainText('CALL: Ana Synthetic 555-0100');
  await expect(report.locator('[data-section="sites"]')).toContainText('CALL: not listed in Watchful, see the Stages call list');
  expect(state.contacts.at(-1)).toEqual([S1,S2]);
  await expect(report.locator('[data-section="police"]')).toContainText('Synthetic Depot · police dispatched Tue, Dec 22 11:04 PM');
  await expect(report.locator('[data-section="open"]')).toContainText('Synthetic Test Site: 2');
  await expect(report.locator('[data-section="loss"]')).toContainText('Synthetic Yard: 1');
  await expect(report).not.toContainText('4471');
  await expect(report).not.toContainText('Keyholder');

  const mail=report.getByRole('region',{name:'Mike\u2019s copy'});
  await expect(mail).toContainText(MIKE); await expect(mail).toContainText(ME+' (you)'); await expect(mail).toContainText('COS_Manager_Report_24hr_2026-12-23.pdf');
  await expect(mail.getByRole('textbox',{name:'Subject'})).toHaveValue('Alarm report - last 24 hours - Wednesday 23 December');
  const text=mail.getByRole('textbox',{name:/^Message/});
  await expect(text).toHaveValue(/^Mike,\n\nAttached is the alarm report for the last 24 hours \(Tuesday 7:00 AM to Wednesday 7:00 AM\)\.\n\n\* 10 Watchful alerts, 7 reached a Becklar operator, 2 were never closed in Watchful\./);
  await expect(mail.locator('.ard-sign')).toHaveText('Thank you,\n\nSynthetic Owner\nOperations Manager');
  await text.fill((await text.inputValue())+'\n* Synthetic note from the manager.');
  await fits(app);
  await page.screenshot({path:info.outputPath('alarm-report.png'),fullPage:true});
  // Pictures of the whole screen for review, only when asked for (SHOT_DIR).
  if(process.env.SHOT_DIR){const v=page.viewportSize();await page.setViewportSize({width:v.width,height:5200});await page.screenshot({path:process.env.SHOT_DIR+'/alarm-report-'+info.project.name+'.png'});await page.setViewportSize(v);}
  const send=mail.getByRole('button',{name:'Send Mike his copy',exact:true});
  expect((await send.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await send.click();
  expect(state.sent).toEqual([]);                                  // the first tap only asks
  await expect(mail.getByRole('button',{name:'Not yet'})).toBeVisible();
  await mail.getByRole('button',{name:'Yes, send it to Mike now',exact:true}).click();
  await expect(mail).toContainText('Sent to '+MIKE+' at 10:02 AM, with a copy to you.');
  expect(state.sent).toHaveLength(1);
  const m=state.sent[0];
  expect(Object.keys(m).sort()).toEqual(['action','again','begin','body','end','pdf_b64','pdf_name','request_id','subject']);
  expect([m.begin,m.end,m.again,m.subject,m.pdf_name]).toEqual([BEGIN/1000,END/1000,false,'Alarm report - last 24 hours - Wednesday 23 December','COS_Manager_Report_24hr_2026-12-23.pdf']);
  expect(m.request_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(m.body.startsWith('Mike,\n\nAttached is the alarm report')).toBe(true); expect(m.body.endsWith('* Synthetic note from the manager.')).toBe(true); expect(m.body).not.toMatch(/thank you/i);
  const sentPdf=Buffer.from(m.pdf_b64,'base64').toString('latin1');
  expect(sentPdf.startsWith('%PDF-1.4')).toBe(true); expect(sentPdf).toContain('MANAGER REPORT'); expect(sentPdf).toContain('Prepared by Synthetic Owner');
  // It is now on record for this day: a second send has to be asked for.
  await expect(mail.getByRole('button',{name:'Send it again',exact:true})).toBeVisible();
  expect(state.writes).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('a picked file is read on the device by pdf.js, a wrong file is refused, and the report saves as a PDF',async({page})=>{
  const {app,state}=await mount(page);
  const report=app.getByRole('region',{name:'Alarm report'});
  const pick=report.getByLabel('Choose the Becklar Detailed Activity PDF');
  await pick.setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('not a pdf '.repeat(40))});
  await expect(report.locator('[data-source="becklar"]')).toContainText('Not read. That file is not a PDF.');
  await pick.setInputFiles({name:'other.pdf',mimeType:'application/pdf',buffer:Buffer.from(becklarPdf([[{x:60,y:500,s:'Some other document'}]]))});
  await expect(report.locator('[data-source="becklar"]')).toContainText('Not read. This is not a Becklar Detailed Activity report.');
  await expect(report.locator('.ord-hero h2')).toHaveText('10 Watchful alerts, 7 handled by a person, 2 never closed.');
  await pick.setInputFiles({name:'Detailed Activity.PDF',mimeType:'application/pdf',buffer:pdfBytes});
  await expect(report.locator('[data-source="becklar"]')).toContainText('Read on this device: 2 sites, 20 lines, Tue, Dec 22 7:00 AM to Wed, Dec 23 7:00 AM Central.');
  await expect(report.locator('.ord-hero h2')).toHaveText('10 Watchful alerts, 7 reached a Becklar operator, 2 never closed.');
  await expect(report.locator('[data-section="police"]')).toContainText('person seen loitering, called rp and dispatched police / police on site, all clear');
  expect(state.gmail).toEqual([]);
  const go=report.getByRole('button',{name:/^(Get|Save) the report$/});
  expect((await go.boundingBox()).height).toBeGreaterThanOrEqual(48);
  const download=page.waitForEvent('download');
  await go.click();
  const file=await download;
  expect(file.suggestedFilename()).toBe('COS_Manager_Report_24hr_2026-12-23.pdf');
  const raw=readFileSync(await file.path()).toString('latin1');
  expect(raw.startsWith('%PDF-1.4')).toBe(true);
  for(const want of ['MANAGER REPORT','FALSE ALARMS CAUSED BY PEOPLE WHO BELONG ON SITE','POLICE DISPATCH AND OUTCOME','CAMERA VIDEO LOSS SIGNALS','HOW THIS WAS COUNTED'])expect(raw).toContain(want);
  expect(raw).not.toMatch(/4471|Keyholder/);
  await expect(report.getByRole('link',{name:/Open COS_Manager_Report_24hr_2026-12-23\.pdf/})).toBeVisible();
  await fits(app);
  // Saving the file sends nothing, and the Becklar file never leaves the device.
  expect(state.sent).toEqual([]);
  expect(state.writes).toEqual([]);
  expect(state.errors).toEqual([]);
});

test('Watchful down is named, not counted as zero, and a report already sent asks before a second one',async({page})=>{
  const {app,state}=await mount(page,{watchful:false,sends:[{window_begin:new Date(BEGIN).toISOString(),window_end:new Date(END).toISOString(),state:'sent',to:MIKE,by:'Synthetic Owner',at:'2026-12-23T14:10:00Z'}]});
  const report=app.getByRole('region',{name:'Alarm report'});
  await expect(report.locator('[data-source="watchful"]')).toContainText('Could not be read. Watchful answered 502');
  await expect(report.locator('.ord-hero h2')).toHaveText('The alarm numbers could not be read.');
  await expect(report.getByRole('alert')).toContainText('Watchful alerts; armed hours; the Becklar activity file');
  await expect(report.locator('[data-section="numbers"] .ord-facts')).toHaveCount(0);
  const mail=report.getByRole('region',{name:'Mike\u2019s copy'});
  // With nothing read there is nothing to send or save.
  await expect(mail.getByRole('button',{name:'Send it again',exact:true})).toBeDisabled();
  await expect(report.getByRole('button',{name:/^(Get|Save) the report$/})).toBeDisabled();
  await report.getByLabel('Choose the Becklar Detailed Activity PDF').setInputFiles({name:'Detailed Activity.PDF',mimeType:'application/pdf',buffer:pdfBytes});
  await expect(report.locator('.ord-hero h2')).toHaveText('7 alarm signals reached Becklar, 7 operator closings.');
  await expect(report.locator('[data-section="open"]')).toHaveCount(0);
  await expect(mail).toContainText('This report already went to Mike (Wed 8:10 AM, Synthetic Owner). Sending again sends a second email.');
  await mail.getByRole('button',{name:'Send it again',exact:true}).click();
  await mail.getByRole('button',{name:'Yes, send it to Mike now',exact:true}).click();
  await expect(mail).toContainText('Sent to '+MIKE);
  expect(state.sent).toHaveLength(1); expect(state.sent[0].again).toBe(true);
  expect(state.sent[0].body).toContain('* Not in this report: Watchful alerts, armed hours.');
  expect(state.errors).toEqual([]);
});

test('a sign-in that cannot send is told so, and an IT sign-in gets no report',async({page})=>{
  const a=await mount(page,{canSend:false});
  const mail=a.app.getByRole('region',{name:'Mike\u2019s copy'});
  await expect(mail).toContainText('This sign-in cannot send Mike\u2019s copy. Get the file below and send it yourself.');
  await expect(mail.getByRole('button',{name:'Send Mike his copy',exact:true})).toBeDisabled();
  const b=await mount(page,{role:'it',expectRegion:false});
  await page.waitForLoadState('networkidle');
  await expect(b.app.locator('.ord-card')).toHaveCount(0);
  await expect(b.app.getByRole('button',{name:/the report$/})).toHaveCount(0);
  expect(b.state.sent).toEqual([]);
});
