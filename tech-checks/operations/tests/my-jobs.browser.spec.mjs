// My jobs (tech-checks/my-jobs.html), 1 Jan 2027: a Service tech's pick-up in COS, one step at a time. The real page
// and script, a stand-in sign-in, and the function's own rules (cos-field-jobs/jobs.ts) over an in-memory store, so
// what the page sends is judged by the real server code. Synthetic people, tickets and units; nothing leaves the test.
import {test,expect} from '@playwright/test';
import {readFileSync,mkdirSync} from 'node:fs';
import {world,walk,TECH,OWNER,MON} from '../../supabase/functions/cos-field-jobs/fake_world.mjs';
const origin='http://127.0.0.1:4173',SHOTS=process.env.SHOT_DIR||'';
const asset=name=>readFileSync(new URL('../../'+name,import.meta.url));
const PIC=new URL('./fixtures/site-pic.jpg',import.meta.url).pathname;

export async function mount(page,{on=[TECH.id],routeFails=false,day,before}={}){
  const w=world({on,routeFails,...(day?{day}:{})}),state={errors:[],calls:[],pos:[],w,now:MON};
  if(before)await before(w);
  page.on('pageerror',e=>state.errors.push(e.message));
  await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/tc/my-jobs.html')return route.fulfill({contentType:'text/html',body:asset('my-jobs.html')});
    if(url.origin===origin&&url.pathname==='/tc/my-jobs.js')return route.fulfill({contentType:'application/javascript',body:asset('my-jobs.js')});
    if(url.origin===origin&&url.pathname.endsWith('/cos-wordmark.webp'))return route.fulfill({contentType:'image/webp',body:asset('operations/public/resources/cos-wordmark.webp')});
    if(url.origin===origin)return route.fulfill({status:404,body:''});
    if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'application/javascript',body:`window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'u'},access_token:'synthetic'}}})}})};`});
    const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    const b=request.postDataJSON();
    // The work desk's PO requests: kept in the test, with the two rules the page leans on.
    if(url.pathname.endsWith('/functions/v1/cos-work-desk')){
      if(b.action==='pos')return route.fulfill({headers,json:{ok:true,role:'service',name:TECH.name,pos:state.pos}});
      if(b.action==='po_ask'){
        if(!/^\d{1,6}(\.\d{1,2})?$/.test(String(b.amount_limit)))return route.fulfill({status:400,headers,json:{ok:false,error:'Give the most it will cost, in dollars.'}});
        state.pos.push({id:'p'+state.pos.length,vendor:b.vendor,what:b.what,amount_limit:Number(b.amount_limit),unit:b.unit,status:'asked',po_number:null,decision_note:null});
        return route.fulfill({headers,json:{ok:true,id:'p'}});}
      return route.fulfill({status:400,headers,json:{ok:false,error:'Unknown action.'}});}
    if(!url.pathname.endsWith('/functions/v1/cos-field-jobs'))return route.abort('blockedbyclient');
    state.calls.push(b.action);
    state.now+=7*60000; // each save is a few minutes after the last, so the times on the screens differ
    const r=await w.call(TECH,b,state.now);
    return route.fulfill({status:r.status,headers,json:r.body});
  });
  await page.goto(origin+'/tc/my-jobs.html');
  return state;
}
const shot=async(page,name,testInfo)=>{if(!SHOTS||testInfo.project.name!=='phone')return;mkdirSync(SHOTS,{recursive:true});await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:`${SHOTS}/${name}.png`,fullPage:true});};
const snap=async page=>{await page.locator('#cam').setInputFiles(PIC);};
const photos=(page,n)=>expect(page.locator('.shot')).toHaveCount(n);

test('a tech who is not switched on is told his jobs are still in mHelp',async({page})=>{
  const s=await mount(page,{on:[]});
  await expect(page.getByText('Your jobs are still in mHelp.')).toBeVisible();
  await expect(page.locator('[data-job]')).toHaveCount(0);
  expect(s.w.t.routeCalls).toBe(0);
  expect(s.errors).toEqual([]);
});

test('a pick-up, step by step: every piece documented, one step skipped with a reason, sent to James',async({page},testInfo)=>{
  const s=await mount(page);
  // The day: one pick-up in COS, the other stops named as still in mHelp.
  await expect(page.locator('[data-job]')).toHaveCount(1);
  await expect(page.locator('.card',{has:page.locator('[data-job]')}).locator('h3')).toHaveText('Pick-up: Synthetic Water Plant');
  await expect(page.locator('.card.gray',{hasText:'Still in mHelp'})).toHaveCount(2);
  await expect(page.locator('.card.gray').nth(1)).toContainText('ON HOLD, do not go');
  await page.locator('[data-job]').click();

  // What this job is, what he is taking, where, and how it goes.
  await expect(page.getByText('You are picking it up and bringing it back to the shop.')).toBeVisible();
  await expect(page.locator('.box b',{hasText:'Spotter 901'})).toBeVisible();
  await expect(page.locator('.box b',{hasText:'SOLAR STAND 902'})).toBeVisible();
  await expect(page.getByRole('link',{name:'Open map'})).toHaveAttribute('href',/maps\.google\.com\/\?q=100\+Example\+Rd/);
  await expect(page.locator('.stay')).toHaveText('Do not leave the site until all 7 steps are in. James cannot close the ticket without every one.');
  await shot(page,'2-what-this-job-is',testInfo);
  await page.getByRole('button',{name:'I\u2019m here'}).click();

  // Step 1: three before photos, and no way on with fewer.
  await expect(page.locator('.stepno')).toHaveText('STEP 1 OF 7');
  await expect(page.locator('.stay')).toHaveText('Do not leave the site. 7 of 7 steps are still open.');
  await expect(page.getByRole('button',{name:'Next step'})).toHaveCount(0);
  for(let i=1;i<=3;i++){await snap(page);await photos(page,i);}
  await shot(page,'3-step-photos',testInfo);
  await page.getByRole('button',{name:'Next step'}).click();

  // Step 2: the unit. Plate photo, its number, what he did with it, its shape.
  await expect(page.locator('.title')).toHaveText('Spotter 901');
  await snap(page);await photos(page,1);
  await page.getByRole('button',{name:'Took it'}).click();
  await page.getByLabel('Number on the plate').fill('901');
  await page.getByRole('button',{name:'Save and go on'}).click();
  await expect(page.locator('#msg')).toHaveText('Tap Good or Damaged.');
  await page.getByRole('button',{name:'Good'}).click();
  await shot(page,'4-step-unit',testInfo);
  await page.getByRole('button',{name:'Save and go on'}).click();

  // Step 3: the stand stays, which needs his words.
  await expect(page.locator('.title')).toHaveText('SOLAR STAND 902');
  await page.getByRole('button',{name:'Left it here'}).click();
  await page.getByRole('button',{name:'Save and go on'}).click();
  await expect(page.locator('#msg')).toContainText('Say why');
  await page.getByLabel('Why? James reads this.').fill('Customer keeps the stand for the new unit');
  await page.getByRole('button',{name:'Save and go on'}).click();

  // Step 4: the loose parts. Every line needs a number, zero included.
  await expect(page.locator('.title')).toHaveText('Panels, batteries and the rest');
  await page.getByRole('button',{name:'More solar panels'}).click();await page.getByRole('button',{name:'More solar panels'}).click();
  await page.getByRole('button',{name:'More batteries'}).click();await page.getByRole('button',{name:'More batteries'}).click();
  await page.getByRole('button',{name:'More power cords'}).click();
  await page.getByRole('button',{name:'Save and go on'}).click();
  await expect(page.locator('#msg')).toHaveText('Tap a number for poles, even if it is zero.');
  await page.getByRole('button',{name:'Fewer poles'}).click();
  await expect(page.getByLabel('Poles count')).toHaveText('0');
  await snap(page);await photos(page,1);
  await shot(page,'5-step-parts',testInfo);
  await page.getByRole('button',{name:'Save and go on'}).click();

  // Step 5: loaded. Step 6: he cannot take the cleared-site photo, and says why.
  await expect(page.locator('.title')).toHaveText('Loaded on the truck');
  await snap(page);await photos(page,1);await snap(page);await photos(page,2);
  await page.getByRole('button',{name:'Next step'}).click();
  await expect(page.locator('.title')).toHaveText('Photo of the cleared site');
  await page.getByRole('button',{name:'I can\u2019t do this step'}).click();
  const sheet=page.getByRole('dialog',{name:'Why can\u2019t you do this step?'});
  await sheet.getByRole('button',{name:'Skip with this reason'}).click();
  await expect(page.locator('#msg')).toHaveText('Pick a reason.');
  await sheet.getByRole('button',{name:'Customer won\u2019t allow it'}).click();
  await sheet.getByLabel('Tell James what happened').fill('Customer locked the gate before I could take it.');
  await shot(page,'6-cant-do-this-step',testInfo);
  await sheet.getByRole('button',{name:'Skip with this reason'}).click();

  // Step 7: Victor. Then every step at a glance, and Send.
  await expect(page.locator('.title')).toHaveText('Call Victor');
  await page.getByRole('button',{name:'Victor said OK'}).click();
  await expect(page.locator('.steps li')).toHaveCount(7);
  await expect(page.locator('.steps li.skipped')).toHaveCount(1);
  await expect(page.getByText('Every step is in. Send it to James before you drive off.')).toBeVisible();
  await page.getByLabel('Anything James should know? (optional)').fill('Unit was unplugged by the fence.');
  await shot(page,'7-all-steps',testInfo);
  await page.getByRole('button',{name:'Send to James'}).click();
  await expect(page.locator('.title')).toHaveText('Stop 1 is done');
  await expect(page.locator('.sums')).toContainText('6 of 7');
  await expect(page.getByText('Left on site: SOLAR STAND 902')).toBeVisible();
  await expect(page.getByText('Spotter 901, 2 solar panels, 2 batteries, 1 power cord')).toBeVisible();
  await shot(page,'8-done',testInfo);

  // What the server holds is what the screens said.
  const job=(await s.w.call(OWNER,{action:'list'},s.now)).body.jobs[0];
  expect(job.status).toBe('review');
  expect(job.verdict).toBe('6 of 7 are in. 1 was skipped.');
  expect(job.techNote).toBe('Unit was unplugged by the fence.');
  expect(s.w.t.saved).toHaveLength(7);
  expect(s.errors).toEqual([]);
  // Nothing scrolls sideways at this width.
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
});

test('My day: what is not closed, the shop checks, what to sign for, his jobs, what to bring back, and asking on a ticket',async({page},testInfo)=>{
  const day={inspection:null,stock:'2027-01-04T12:52:00Z',take_in:[{what:'Spotter 950',from:'Synthetic IT',at:'2027-01-04T12:40:00Z',why:'truck_replenishment'}],returned:[{family:'Ranger',tag:'015',at:'2027-01-03T20:00:00Z',state:'waiting_it'}]};
  // Friday's pick-up came back from James; today's is not started.
  const before=async w=>{const {id}=await walk(w,{start:MON-3*86400000});await w.call(OWNER,{action:'send_back',id,note:'Retake the ID plate photo. It is blurry.'},MON-2*86400000);};
  const s=await mount(page,{day,before});
  await expect(page.locator('.ban h1')).toContainText(', Alex.');
  await expect(page.locator('.ban p')).toHaveText('6 things to do today. 1 job is not closed.');
  const tiles=await page.locator('.tile').evaluateAll(l=>l.map(x=>x.textContent));
  expect(tiles).toEqual(['6All','2Do today','1Take in','2Bring back','1Not closed','1Done']);
  // In order: what is not closed comes first.
  expect(await page.locator('h2.grp').evaluateAll(l=>l.map(x=>x.dataset.group))).toEqual(['notclosed','shop','takein','jobs','back']);
  const open=page.locator('.card.red');
  await expect(open).toContainText('James sent it back');
  await expect(open).toContainText('James says: "Retake the ID plate photo. It is blurry."');
  await expect(page.locator('.card',{hasText:'Truck and trailer inspection'}).locator('.pill')).toHaveText('To do');
  await expect(page.locator('.card',{hasText:'Truck stock check'}).locator('.pill')).toHaveText('Done 6:52 AM');
  await expect(page.locator('.card',{hasText:'Spotter 950'})).toContainText('From Synthetic IT · sent 6:40 AM · for your truck');
  await expect(page.locator('.card',{hasText:'Ranger 015'}).locator('.pill')).toHaveText('Waiting on Victor');
  await expect(page.locator('.card',{hasText:'From the Synthetic Water Plant pick-up'}).first().locator('.pill')).toHaveText('Still with you');
  await shot(page,'0-my-day',testInfo);

  // On a ticket he can ask for a PO, and the request stays on that job.
  const job=page.locator('.card',{has:page.locator('.pill',{hasText:'Not started'})});
  await job.getByRole('button',{name:'Ask for something'}).click();
  const sheet=page.getByRole('dialog',{name:'Ask for something'});
  await shot(page,'0-ask',testInfo);
  await sheet.getByRole('button',{name:'A PO to buy something'}).click();
  await sheet.getByLabel('Where are you buying it?').fill('Home Depot');
  await sheet.getByLabel('What are you buying, and what for?').fill('2 ratchet straps for the stand');
  await sheet.getByLabel('The most it will cost ($)').fill('$60');
  await sheet.getByRole('button',{name:'Ask James for the PO'}).click();
  await expect(sheet).toHaveCount(0);
  await expect(job.locator('.asked')).toHaveText('PO asked, waiting on James: Home Depot, up to $60.00');
  expect(s.pos[0].unit).toBe('#90001 Synthetic Water Plant');
  // And for help from James, which only he can answer.
  await job.getByRole('button',{name:'Ask for something'}).click();
  await sheet.getByRole('button',{name:'Help from James'}).click();
  await sheet.getByRole('button',{name:'Send it'}).click();
  await expect(page.locator('#msg')).toHaveText('Write what you need from James.');
  await sheet.getByLabel('What do you need from James?').fill('Gate is locked and nobody answers.');
  await sheet.getByRole('button',{name:'Send it'}).click();
  await expect(job.locator('.asked').first()).toContainText('Gate is locked and nobody answers.');
  const id=s.w.t.jobs.find(j=>j.day==='2027-01-04').id,ask=s.w.t.asks[0].id;
  await s.w.call(OWNER,{action:'ask_answer',id,ask,answer:'Call the site super.'},s.now);
  await page.getByRole('button',{name:'Read again'}).click();
  await expect(job.locator('.asked.got')).toHaveText('James answered: Call the site super.');
  expect(s.errors).toEqual([]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
});
