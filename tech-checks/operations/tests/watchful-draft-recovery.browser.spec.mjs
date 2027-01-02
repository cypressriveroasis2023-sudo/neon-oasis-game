import {test, expect} from '@playwright/test';
import {start} from './watchful-setup-e2e/server.mjs';

const open = async (page, server, who, down=false) => {
 await page.goto(server.url+'/?as='+who+(down?'&nobackend':''));
 await page.waitForFunction(()=>window.harnessReady);
 if (down) await page.evaluate(()=>window.dispatchEvent(new CustomEvent('techcheck:watchful-start')));
 else await page.getByRole('button',{name:/Watchful setup check/}).click();
 return page.locator('dialog.ws-dialog');
};
const get = (d, label) => d.getByRole('button',{name:label,exact:true});

test('Watchful wizard restores unsubmitted site and ticket after refresh, scoped to the original Service account', async ({page})=>{
 const srv=await start();
 try{
  let d=await open(page,srv,'josh');
  await get(d,'Start camera test').click();
  await d.getByLabel('Unit number').fill('236');
  await d.getByRole('button',{name:/Spotter 236HD/}).click();
  await d.getByRole('button',{name:/Spotter \(NVR trailer\).*COS says/}).click();
  await d.getByLabel('Site name').fill('Draft-only site');
  await get(d,'Next').click();
  await d.getByRole('button',{name:/^Install/}).click();
  await d.getByLabel('mHelp ticket number').fill('12345');
  await get(d,'Close').click();
  d=await open(page,srv,'teddy');
  await expect(get(d,'Review and sign off')).toBeVisible();
  await expect(get(d,'Discard setup draft')).toHaveCount(0);
  d=await open(page,srv,'josh');
  await expect(get(d,'Review and sign off')).toHaveCount(0);
  await get(d,'Resume my job').click();
  await expect(d.getByLabel('mHelp ticket number')).toHaveValue('12345');
  await get(d,'Back').click();
  await get(d,'Back').click();
  await expect(d.getByLabel('Site name')).toHaveValue('Draft-only site');
  await get(d,'Close').click();
  d=await open(page,srv,'josh');
  await get(d,'Discard setup draft').click();
  await get(d,'Discard draft').click();
  await expect(get(d,'Start camera test')).toBeVisible();
  await expect(d.getByText('No checks open right now.')).toBeVisible();
 }finally{await srv.close();}
});

test('Watchful Start Here requires the check service and retries without offering a broken Start button',async({page})=>{
 const srv=await start();
 try{
  let failing=true;
  await page.route(srv.url+'/rpc/ws_signal_jobs_v1',route=>failing ? route.fulfill({json:{error:{message:'Could not find the function in schema cache'}}}) : route.continue());
  await page.goto(srv.url+'/?as=josh');
  await page.waitForFunction(()=>window.harnessReady);
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('techcheck:watchful-start')));
  const d=page.locator('dialog.ws-dialog');
  await expect(get(d,'Try again')).toBeVisible();
  await expect(get(d,'Start camera test')).toHaveCount(0);
  await expect(d.getByRole('alert')).not.toContainText('schema cache');
  failing=false;
  await get(d,'Try again').click();
  await expect(get(d,'Start camera test')).toBeVisible();
 }finally{await srv.close();}
});

test('Watchful keeps the model evidence for a saved job when Service reopens it',async({page})=>{
 const srv=await start();
 try{
  let d=await open(page,srv,'josh');
  await get(d,'Start camera test').click();
  await d.getByLabel('Unit number').fill('236');
  await d.getByRole('button',{name:/Spotter 236HD/}).click();
  await d.getByRole('button',{name:/Spotter \(NVR trailer\).*COS says/}).click();
  await get(d,'Next').click();
  await d.getByRole('button',{name:/^Install/}).click();
  await d.getByLabel('mHelp ticket number').fill('12345');
  await get(d,'Start the job').click();
  await d.getByRole('button',{name:/Yes, the label says ALI-NR040F-1/}).click();
  await d.getByLabel('Camera 1 name in Watchful').fill('Draft camera name');
  await get(d,'Pick the model').first().click();
  await get(d,'ALI-FB21-A').click();
  await get(d,'Close').click();
  d=await open(page,srv,'josh');
  await expect(get(d,'Discard setup draft')).toHaveCount(0);
  await get(d,'Resume my job').click();
  await get(d,'Open Spotter 236HD').click();
  await expect(d.getByLabel('Camera 1 name in Watchful')).toHaveValue('Draft camera name');
  await expect(d.getByText(/Model: ALI-FB21-A/)).toBeVisible();
 }finally{await srv.close();}
});

test('Service has just one setup checklist entry, and the live camera test beside it, when Start Here is present',async({page})=>{
 const srv=await start();
 try {
  await page.goto(srv.url+'/?as=josh');
  await page.waitForFunction(()=>window.harnessReady);
  await page.addScriptTag({type:'module',url:srv.url+'/start-here/host.js'});
  const home=page.locator('[data-cos-start-here]');
  let entry=home;
  if(page.viewportSize().width<=900){
    await expect(home.getByRole('button',{name:/^Camera setup checklist/})).toHaveCount(0);
    await home.getByRole('button',{name:'More tools'}).click();
    entry=page.getByRole('dialog');
  }
  const cameraTests=entry.getByRole('button',{name:/^Camera setup checklist/});
  await expect(cameraTests).toHaveCount(1);
  await expect(entry.getByRole('button',{name:/^Camera test /})).toHaveCount(1);
  await expect(page.locator('[data-cos-watchful-setup]')).toHaveCount(0);
  await cameraTests.click();
  const d=page.locator('dialog.ws-dialog');
  await expect(get(d,'Start camera test')).toBeVisible();
  await expect(get(d,'Resume my job')).toBeVisible();
  await expect(get(d,'Daily Signal Check')).toHaveCount(0);
 }finally{await srv.close();}
});
