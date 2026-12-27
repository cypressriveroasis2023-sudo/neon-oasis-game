import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
const ROOT=new URL('../../',import.meta.url);
const TICKET='TEST-HELIOS012-20261226',PREP='e8e70e2f-3381-4f71-a198-7f53ad7ff428',ITEM='7adeb73b-d825-4bc6-aed1-b8e25616fe5b';
const pageSource=await readFile(new URL('index.html',ROOT),'utf8');
const scripts=Object.fromEntries(await Promise.all(['tech-check-rules.js','owner-practice-host.js','owner-practice-host.css'].map(async n=>[n,await readFile(new URL(n,ROOT),'utf8')])));
async function setup(page,mode='valid'){
  await page.route('http://practice.local/**',async route=>{
    const name=new URL(route.request().url()).pathname.slice(1);
    if(name==='operations/dist/resources/company-logo-poster.webp')return route.fulfill({contentType:'image/webp',body:await readFile(new URL(name,ROOT))});
    if(scripts[name])return route.fulfill({contentType:name.endsWith('.css')?'text/css':'application/javascript',body:scripts[name]});
    if(name!=='')return route.abort();
    // Real host and checklist module, isolated authenticated-context fixture. No network calls beyond the three files.
    return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/owner-practice-host.css"></head><body><main id="appView"><article class="ownerTestWorkflowRow"><header><b>MHelpDesk #'+TICKET+'</b></header><div class="ownerTestWorkflowActions"></div></article><article class="ownerTestWorkflowRow"><header><b>MHelpDesk #LIVE-001</b></header><div class="ownerTestWorkflowActions"></div></article></main><script src="/tech-check-rules.js"></script><script>window.mode='+JSON.stringify(mode)+';window.role=mode==="nonowner"?"it":"owner";window.calls=[];const fixture={prep_tickets:[{id:"'+PREP+'",ticket_no:"'+TICKET+'",is_test:mode!=="wrong-ticket"}],prep_items:[{id:"'+ITEM+'",prep_ticket_id:"'+PREP+'",equipment_type:"Helios",purpose:"DELIVERY"}],profiles:[{user_id:"test-it",username:"ittech",full_name:mode==="wrong-persona"?"Another IT":"Test IT",role:"it",active:true,archived_at:null},{user_id:"test-svc",username:"service",full_name:"Test Service",role:"service",active:true,archived_at:null}],job_assignments:[{prep_ticket_id:"'+PREP+'",ticket_no:"'+TICKET+'",assigned_role:"it",assignee_user_id:"test-it",created_from:"owner_test_center"},{prep_ticket_id:"'+PREP+'",ticket_no:"'+TICKET+'",assigned_role:"service",assignee_user_id:"test-svc",created_from:"owner_test_center"}]};window.TechCheckContext={getSession:()=>({user:{id:"owner"}}),getProfile:()=>({user_id:"owner",active:true,role:window.role}),getRole:()=>window.role,getEffectiveRole:()=>window.role,db:{from(table){calls.push(table);const q={select(){return q},eq(){return q},in(){return q},is(){return q},then(res){return Promise.resolve({data:fixture[table],error:null}).then(res)}};return q},rpc(){throw new Error("Production RPC forbidden")},storage:{from(){throw new Error("Storage forbidden")}}}};</script><script type="module" src="/owner-practice-host.js"></script></body></html>'});
  });
  await page.goto('http://practice.local/');
}
const button=page=>page.getByRole('button',{name:'ISOLATED IT → SERVICE PRACTICE'});
async function checkAll(dialog){for(const c of await dialog.getByRole('checkbox').all())await c.check();}
test('scoped owner runs the synthetic practice and every gate holds',async({page})=>{
  expect(pageSource).toContain('./owner-practice-host.js?v=owner-practice-20261227');
  await setup(page);await expect(button(page)).toHaveCount(1);await button(page).click();
  const d=page.getByRole('dialog');await expect(d.getByRole('heading',{name:'IT preparation'})).toBeVisible();await expect(d.getByRole('img',{name:'Cameras Onsite'})).toHaveJSProperty('complete',true);expect(await d.getByRole('img',{name:'Cameras Onsite'}).evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  await d.getByRole('button',{name:'Simulate IT release'}).click();await expect(d.getByRole('status')).toContainText('HOLD');
  await d.getByLabel('Sample unit number (012)').fill('999');await d.getByLabel('Sample internal battery box count (1)').fill('1');await checkAll(d);
  await d.getByRole('button',{name:'Simulate IT release'}).click();await expect(d.getByRole('status')).toContainText('HOLD');
  await d.getByLabel('Sample unit number (012)').fill('012');await d.getByLabel('Synthetic unit photo fixture supplied').uncheck();
  await d.getByRole('button',{name:'Simulate IT release'}).click();await expect(d.getByRole('status')).toContainText('HOLD');
  await d.getByLabel('Synthetic unit photo fixture supplied').check();await d.getByRole('button',{name:'Simulate IT release'}).click();
  await expect(d.getByRole('heading',{name:'Service receipt'})).toBeVisible();await d.getByRole('button',{name:'Simulate Service receipt'}).click();await expect(d.getByRole('status')).toContainText('HOLD');await checkAll(d);await d.getByRole('button',{name:'Simulate Service receipt'}).click();
  await expect(d.getByRole('heading',{name:'Service yard test'})).toBeVisible();await checkAll(d);await d.getByLabel('Alibi visibility verified separately').uncheck();await d.getByRole('button',{name:'Simulate yard approval'}).click();await expect(d.getByRole('status')).toContainText('HOLD');await d.getByLabel('Alibi visibility verified separately').check();await d.getByRole('button',{name:'Simulate yard approval'}).click();
  await expect(d.getByRole('heading',{name:'Service field installation'})).toBeVisible();await d.getByRole('button',{name:'Submit simulated field closeout'}).click();await expect(d.getByRole('status')).toContainText('HOLD');
  for(let i=0;i<13;i++)await d.getByRole('button',{name:'Simulate verified check'}).click();
  await d.getByRole('button',{name:'Submit simulated field closeout'}).click();await expect(d.getByRole('status')).toContainText('HOLD');await checkAll(d);await d.getByRole('button',{name:'Submit simulated field closeout'}).click();await expect(d.getByRole('heading',{name:'Owner review'})).toBeVisible();await checkAll(d);await d.getByRole('button',{name:'Finish practice'}).click();await expect(d.getByRole('heading',{name:'Practice completed'})).toBeVisible();
  expect(await page.evaluate(()=>calls.sort())).toEqual(['job_assignments','prep_items','prep_tickets','profiles']);
  await expect(d).toContainText('No production records changed');
  await d.screenshot({path:test.info().outputPath('owner-practice-complete.png')});
  await page.reload();await expect(page.getByRole('dialog')).toHaveCount(0);await button(page).click();await expect(page.getByRole('heading',{name:'IT preparation'})).toBeVisible();
});
test('non-owner, wrong fixture and wrong test identity are denied',async({page})=>{
  await setup(page,'nonowner');await expect(button(page)).toHaveCount(0);expect(await page.evaluate(()=>calls)).toEqual([]);
  for(const mode of ['wrong-ticket','wrong-persona']){
    await page.unrouteAll();await setup(page,mode);await button(page).click();await expect(page.getByRole('dialog')).toContainText('Practice unavailable');await expect(page.getByRole('button',{name:'Simulate IT release'})).toHaveCount(0);
  }
});
test('leaving verified Owner session closes practice and never writes',async({page})=>{
  await setup(page);await button(page).click();await expect(page.getByRole('heading',{name:'IT preparation'})).toBeVisible();
  await page.evaluate(()=>{window.role='service';window.dispatchEvent(new Event('techcheck:data-refreshed'));});
  await expect(page.getByRole('dialog')).toHaveCount(0);await expect(button(page)).toHaveCount(0);
  expect(await page.evaluate(()=>calls.sort())).toEqual(['job_assignments','prep_items','prep_tickets','profiles']);
});
