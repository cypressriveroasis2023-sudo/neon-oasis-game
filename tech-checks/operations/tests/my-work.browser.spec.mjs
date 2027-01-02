// My work (tech-checks/my-work.html), 23 Dec 2026: a tech's IT jobs and PO requests. The real page and script, with a
// stand-in sign-in and a synthetic cos-work-desk. No real account, no external request, nothing saved anywhere.
import {test,expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
const origin='http://127.0.0.1:4173';
const asset=name=>readFileSync(new URL('../../'+name,import.meta.url));
const J=(o)=>({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',tech_id:'t',title:'Spotter 900 recorder',problem:'No playback since Monday',do_today:'Check the drive and the recorder login',unit:'SPOTTER 900',status:'open',created_at:'2026-12-22T15:00:00Z',closed_at:null,
  last:{id:'r0',job_id:'x',day:'2026-12-22',result:'not_done',did:'Drive is failing',left_text:'Swap the drive',need_manager:true,need_text:'A drive',help_answered_at:'2026-12-22T23:00:00Z',help_answer:'PO approved, pick it up'},today:null,missed:false,carried:true,helpOpen:null,...o});

async function mount(page,{role='it',jobs=[J({}),J({id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',title:'Helios 900 zone',problem:'',unit:'',last:null,carried:false,missed:false})],pos=[],signedIn=true,query=''}={}){
  const state={errors:[],calls:[],jobs,pos};
  page.on('pageerror',e=>state.errors.push(e.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/tc/my-work.html')return route.fulfill({contentType:'text/html',body:asset('my-work.html')});
    if(url.origin===origin&&url.pathname==='/tc/my-work.js')return route.fulfill({contentType:'application/javascript',body:asset('my-work.js')});
    if(url.origin===origin)return route.fulfill({status:404,body:''});
    if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'application/javascript',body:`window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:${signedIn?`{user:{id:'u'},access_token:'synthetic'}`:'null'}}})}})};`});
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(!url.pathname.endsWith('/functions/v1/cos-work-desk'))return route.abort('blockedbyclient');
    const b=request.postDataJSON();state.calls.push(b);
    if(b.action==='pos')return route.fulfill({headers,json:{ok:true,role,name:'Synthetic Tech',pos:state.pos}});
    if(b.action==='jobs')return role==='service'?route.fulfill({status:403,headers,json:{ok:false,error:'IT jobs are for the Owner and IT.'}}):route.fulfill({headers,json:{ok:true,today:'2026-12-23',role,name:'Synthetic Tech',jobs:state.jobs,techs:[]}});
    if(b.action==='job_report'){
      if(b.did.length<3)return route.fulfill({status:400,headers,json:{ok:false,error:'Say what you did today and what happened.'}});
      state.jobs=state.jobs.map(j=>j.id===b.job_id?{...j,status:b.result==='done'?'done':'open',today:{id:'r1',job_id:j.id,day:'2026-12-23',result:b.result,did:b.did,left_text:b.left_text,need_manager:b.need_manager,need_text:b.need_text,help_answered_at:null,help_answer:null}}:j);
      return route.fulfill({headers,json:{ok:true,day:'2026-12-23',closed:b.result==='done'}});}
    if(b.action==='po_ask'){
      if(!/^\d+(\.\d{1,2})?$/.test(String(b.amount_limit)))return route.fulfill({status:400,headers,json:{ok:false,error:'Give the most it will cost, in dollars.'}});
      state.pos=[{id:'p1',asked_by:'u',vendor:b.vendor,what:b.what,amount_limit:Number(b.amount_limit),unit:b.unit,status:'asked',po_number:null,decided_at:null,decision_note:null,created_at:'2026-12-23T15:00:00Z',who:'Synthetic Tech'},...state.pos];
      return route.fulfill({headers,json:{ok:true,id:'p1'}});}
    if(b.action==='po_cancel'){state.pos=state.pos.map(p=>p.id===b.id?{...p,status:'cancelled'}:p);return route.fulfill({headers,json:{ok:true}});}
    return route.fulfill({status:400,headers,json:{ok:false,error:'not in this test'}});
  });
  await page.goto(origin+'/tc/my-work.html'+query);
  return state;
}
const fits=async page=>{const g=await page.evaluate(()=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth}));expect(g.s).toBeLessThanOrEqual(g.w+1);};

test('a tech reports Not done with a help request, and the job stays on the list as sent',async({page},info)=>{
  const state=await mount(page);
  await expect(page.getByRole('heading',{level:1})).toHaveText('2 jobs to report on today');
  const first=page.locator('[data-job]').first();
  // The carried-over job is on top, with yesterday's report, James's answer and what to do today.
  await expect(first).toContainText('Carried over');
  await expect(first).toContainText('Swap the drive');
  await expect(first).toContainText('PO approved, pick it up');
  await expect(first).toContainText('Check the drive and the recorder login');
  await first.getByRole('button',{name:'Report on this job'}).click();
  for(const name of ['Done','Not done']){const box=await first.getByRole('button',{name,exact:true}).boundingBox();expect(box.height).toBeGreaterThanOrEqual(56);}
  await first.getByRole('button',{name:'Not done',exact:true}).click();
  const did=first.getByLabel('What I did today and what happened');
  await expect(did).toHaveAttribute('maxlength','1000');
  await did.fill('x'.repeat(1200));
  await expect(did).toHaveValue('x'.repeat(1000));
  await expect(first).toContainText('1000 / 1000');
  await did.fill('Swapped the drive, recorder still refuses the login');
  await first.getByLabel('What is left').fill('Reset the recorder password');
  // Sending without answering the manager question is stopped on the page.
  await first.getByRole('button',{name:'Send my report'}).click();
  await expect(page.getByRole('status').filter({hasText:'Tap Yes or No on manager help.'})).toBeVisible();
  expect(state.calls.filter(c=>c.action==='job_report')).toHaveLength(0);
  await first.getByRole('button',{name:'Yes, I need help'}).click();
  await first.getByLabel('What do you need from James?').fill('The recorder password');
  await fits(page);
  await page.screenshot({path:info.outputPath('my-work-report.png'),fullPage:true});
  await first.getByRole('button',{name:'Send my report'}).click();
  await expect(page.getByRole('status').filter({hasText:'stays on your list'})).toBeVisible();
  expect(state.calls.filter(c=>c.action==='job_report')).toEqual([{action:'job_report',job_id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',result:'not_done',did:'Swapped the drive, recorder still refuses the login',left_text:'Reset the recorder password',need_manager:true,need_text:'The recorder password'}]);
  await expect(page.getByRole('heading',{level:1})).toHaveText('1 job to report on today');
  await expect(page.locator('[data-job]').last()).toContainText('Reported today');
  await expect(page.locator('[data-job]').last()).toContainText('Asked James: The recorder password');
  expect(state.errors).toEqual([]);
});

test('Done closes a job in two taps and a note',async({page})=>{
  const state=await mount(page,{jobs:[J({last:null,carried:false})]});
  const card=page.locator('[data-job]').first();
  await card.getByRole('button',{name:'Report on this job'}).click();
  await card.getByRole('button',{name:'Done',exact:true}).click();
  await expect(card.getByLabel('What is left')).toHaveCount(0);
  await card.getByLabel('What I did today and what happened').fill('Replaced the drive, playback works');
  await card.getByRole('button',{name:'No, I have it'}).click();
  await card.getByRole('button',{name:'Send my report'}).click();
  await expect(page.getByRole('status').filter({hasText:'This job is finished.'})).toBeVisible();
  await expect(page.getByRole('heading',{level:1})).toHaveText('No jobs on your list');
  expect(state.calls.find(c=>c.action==='job_report').need_manager).toBe(false);
  expect(state.errors).toEqual([]);
});

test('a Service tech asks for a PO and sees the number once it is approved',async({page},info)=>{
  const state=await mount(page,{role:'service',pos:[{id:'p0',asked_by:'u',vendor:'AutoZone',what:'1x battery for truck 2',amount_limit:189.99,unit:'',status:'approved',po_number:11400,decided_at:'2026-12-23T14:00:00Z',decision_note:null,created_at:'2026-12-23T13:00:00Z',who:'Synthetic Tech'}]});
  // Service has no IT jobs: the page opens on POs and never asks for jobs.
  await expect(page.getByRole('button',{name:'My jobs'})).toBeHidden();
  await expect(page.getByText('PO #11400',{exact:true})).toBeVisible();
  await expect(page.locator('[data-po]').first()).toContainText('Write "PO #11400" in the Ramp memo');
  const form=page.getByRole('form',{name:'Ask for a PO'});
  await form.getByLabel('Store').fill('Home Depot');
  await form.getByLabel('What you are buying and what it is for').fill('2x 10 ft conduit for SPOTTER 900');
  await form.getByLabel('Most it will cost ($)').fill('about 40');
  await form.getByRole('button',{name:'Ask James for a PO'}).click();
  await expect(page.getByRole('status').filter({hasText:'most it will cost'})).toBeVisible();
  // What was typed is still there after a refusal.
  await expect(form.getByLabel('Store')).toHaveValue('Home Depot');
  await form.getByLabel('Most it will cost ($)').fill('40');
  await form.getByRole('button',{name:'Ask James for a PO'}).click();
  await expect(page.getByRole('status').filter({hasText:'Do not buy until you have the number'})).toBeVisible();
  await expect(page.locator('[data-po]').first()).toContainText('Waiting for James');
  await fits(page);
  await page.screenshot({path:info.outputPath('my-work-po.png'),fullPage:true});
  await page.locator('[data-po]').first().getByRole('button',{name:'Cancel this request'}).click();
  await expect(page.locator('[data-po]').filter({hasText:'Cancelled'})).toHaveCount(1);
  expect(state.calls.some(c=>c.action==='jobs')).toBe(false);
  expect(state.errors).toEqual([]);
});

test('a link that asks for POs opens an IT tech on the PO form; without it the page opens on his jobs',async({page})=>{
  // My day's "Ask for a PO" button opens my-work.html?tab=pos (1 Jan 2027).
  const state=await mount(page,{query:'?tab=pos'});
  await expect(page.locator('#tabPos')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#tabJobs')).toHaveAttribute('aria-pressed','false');
  await expect(page.locator('#pos')).toBeVisible();await expect(page.locator('#jobs')).toBeHidden();
  await expect(page.getByRole('heading',{name:'My PO requests'})).toBeVisible();
  await page.locator('#tabJobs').click();
  await expect(page.locator('#jobs')).toBeVisible();await expect(page.locator('#pos')).toBeHidden();
  expect(state.errors).toEqual([]);
  const plain=await mount(page,{});
  await expect(page.locator('#tabJobs')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('#jobs')).toBeVisible();await expect(page.locator('#pos')).toBeHidden();
  expect(plain.errors).toEqual([]);
});

test('without a sign-in the page shows nothing and says where to sign in',async({page})=>{
  const state=await mount(page,{signedIn:false});
  await expect(page.getByRole('status')).toHaveText('Sign in to Tech Check first, then open My work again.');
  await expect(page.locator('#work')).toBeHidden();
  expect(state.calls).toEqual([]);
});
