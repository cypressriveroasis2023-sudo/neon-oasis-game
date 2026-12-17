import {test, expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';

const photo = {name:'inventory.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGOUM/JmwAaYsIoOWgkAfr0Aq1lxSPMAAAAASUVORK5CYII=','base64')};

test('Service phone completes a signed morning from its tile, one inventory answer or photo at a time', async ({page}) => {
  test.setTimeout(90000);
  await page.setViewportSize({width:390,height:844});
  await mountServiceBasics(page);
  await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
  const panel = page.locator('[data-sh-phone]');
  await expect(panel.locator('.sh-tiles button:visible')).toHaveCount(4);
  await panel.getByRole('button',{name:/Start my day/}).click();
  await page.getByRole('dialog').getByRole('button',{name:/Truck and trailer inspection/}).click();
  await page.locator('#wlInspection [data-wl-vehicle="own"]').click();
  for(let i=0;i<8;i++) await page.locator('#wlInspection [data-wl-answer="pass"]').click();
  await page.locator('[data-wl-trailer="no"]').click();
  await page.locator('[data-wl-submit-inspection]').click();
  const card = page.locator('#wlSvcTruckInventory');
  const next = card.getByRole('button',{name:'Next',exact:true});
  const back = card.getByRole('button',{name:'Back',exact:true});
  const number = card.getByRole('textbox',{name:'Sniper unit number',exact:true});
  await expect(number).toBeVisible();
  await expect(card.getByRole('textbox',{name:'Ranger unit number',exact:true})).toBeHidden();
  await next.click(); await expect(card.locator('.sh-daily-feedback')).toContainText('Enter the number');
  await number.fill('001'); await next.click();
  await expect(card.locator('[data-daily-photo]:visible')).toHaveCount(1);
  await back.click(); await expect(number).toHaveValue('001'); await next.click();
  const minimums = {wlTruckReconQty:'25',wlTruckAgmQty:'4',wlTruckLiTimeQty:'2',wlTruck35AhQty:'4'};
  for(let i=0;i<40;i++){
    if(await card.locator('.cos-daily-signoff').isVisible()) break;
    const entry = card.locator('[data-wl-truck-unit-entry]:visible');
    const sim = card.locator('[data-wl-truck-sim-entry]:visible');
    const battery = card.locator('.wl-truck-stock-grid input:visible');
    const image = card.locator('[data-daily-photo]:visible');
    if(await entry.count()) await entry.fill('0'+(i+2));
    else if(await sim.count()) await sim.fill('0012345678901234567'+await sim.getAttribute('data-wl-truck-sim-entry'));
    else if(await battery.count()) await battery.fill(minimums[await battery.getAttribute('id')]);
    else if(await image.count() && !(await image.getAttribute('data-daily-photo')).endsWith(':2')) {
      await image.setInputFiles(photo);
      await expect(image.locator('..').locator('img')).toBeVisible();
    }
    await next.click();
  }
  await card.getByRole('radio',{name:'Type signature',exact:true}).check();
  await card.getByRole('textbox',{name:'Type your full name',exact:true}).fill('Synthetic Service');
  await next.click();
  await card.getByRole('checkbox',{name:'I confirm this report is accurate',exact:true}).check();
  await card.getByRole('button',{name:'Complete & Send to Ops Manager'}).click();
  await expect(panel).toBeVisible();
  const saved=await page.evaluate(()=>fixture.calls.filter(c=>c.name==='complete_service_daily_report_v4'));
  expect(saved).toHaveLength(1);expect(saved[0].args.p_photos).toHaveLength(18);
  // the Start my day tile says so, and Completed is behind More tools (James, 17 Dec 2026: only the big tiles)
  await expect(panel.locator('[data-sh-tile="day"]')).toContainText('Done today');
  await panel.getByRole('button',{name:/More tools/}).click();
  await page.getByRole('dialog').getByRole('button',{name:/Completed/}).click();
  await expect(page.getByRole('dialog')).toContainText('Daily truck check');
});

test('Service safety inspection has one accessible question per phone screen and preserves safety stops and Back',async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await mountServiceBasics(page);
  await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
  await page.getByRole('button',{name:/Start my day/}).click();
  await page.getByRole('dialog').getByRole('button',{name:/Truck and trailer inspection/}).click();
  const card=page.locator('#wlInspection');
  const visibleQuestion=async text=>{
    const heading=card.getByRole('heading',{name:text,exact:true});
    await expect(heading).toBeVisible();
    await expect(heading).toHaveCSS('text-transform','none');
    await expect(card.getByRole('heading')).toHaveCount(1);
    await expect(card.locator('.wl-head h2')).toBeHidden();
    await expect(card.locator('.qtext')).toBeHidden();
    await expect(card.getByRole('group',{name:text,exact:true}).getByRole('button')).toHaveCount(2);
  };
  await card.locator('[data-wl-vehicle="own"]').click();
  await visibleQuestion('Do you have enough fuel for today’s route?');
  await expect(card.locator('.kicker')).toHaveText('TRUCK CHECK · 1 OF 8');
  await card.locator('[data-wl-answer="fail"]').click();
  await expect(card.locator('.wl-stop')).toContainText('STOP — FIX THIS BEFORE CONTINUING.');
  await visibleQuestion('Do you have enough fuel for today’s route?');
  await card.locator('[data-wl-answer="pass"]').click();
  await visibleQuestion('Do the truck tires look safe and properly inflated?');
  await expect(card.locator('.kicker')).toHaveText('TRUCK CHECK · 2 OF 8');
  await card.locator('[data-wl-inspect-prev]').click();
  await visibleQuestion('Do you have enough fuel for today’s route?');
  await page.setViewportSize({width:1024,height:900});
  await expect(card.locator('.sh-inspection-question')).toHaveCount(0);
  await expect(card.locator('.wl-head h2')).toBeVisible();
  await expect(card.locator('.qtext')).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await visibleQuestion('Do you have enough fuel for today’s route?');
  for(let i=0;i<8;i++) await card.locator('[data-wl-answer="pass"]').click();
  await visibleQuestion('Are you taking a trailer today?');
  await card.locator('[data-wl-trailer="yes"]').click();
  await visibleQuestion('Do the trailer tires look safe and properly inflated?');
  await expect(card.locator('.kicker')).toHaveText('TRAILER CHECK · 1 OF 7');
  for(let i=0;i<7;i++) await card.locator('[data-wl-answer="pass"]').click();
  await expect(card.locator('[data-wl-submit-inspection]')).toBeVisible();
});

for (const action of ['remain', 'back', 'sign out']) test('Receive a unit follows the native asynchronous card and desk redraw when the technician chooses to '+action, async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await mountServiceBasics(page);
  await page.evaluate(()=>{
    const nativeRpc=window.TechCheckContext.db.rpc;
    const readiness={version:1,actor_id:fixture.actor,role:'service',ready:true,enabled:true,
      dependencies:{read:true,submit:true,privateEvidence:true},release:{reports:true,receiptLink:true,custody:true}};
    window.receiptJobs=0;
    window.addEventListener('techcheck:start-job',event=>{if(event.detail?.kind==='receipt')window.receiptJobs++;});
    window.TechCheckContext.db.rpc=async(name,args)=>{
      if(name==='techcheck_transfer_readiness_v1')return {data:readiness};
      if(name==='techcheck_transfer_context_v1')return {data:{version:1,purpose_version:2,role:'service',technicians:[],equipment:[],transfers:[]}};
      if(name==='techcheck_checkout_sim_policy_v1')return {data:1};
      if(name==='service_departure_readiness_v1'&&window.holdInventory){
        await new Promise(resolve=>{window.finishInventory=resolve;});
      }
      return nativeRpc(name,args);
    };
    // The native authenticated launcher can finish on a later turn. Wait at that boundary,
    // then run the unchanged Service inventory renderer, which replaces its loading DOM.
    const launch=document.querySelector('#wlSvcHome [data-wl-service-truck-inventory]');
    launch.addEventListener('click',function delay(event){
      event.stopImmediatePropagation();launch.removeEventListener('click',delay,true);
      window.openInventory=()=>{window.holdInventory=true;void window.showServiceTruckInventoryCheck();};
    },{capture:true});
  });
  await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
  await page.getByRole('button',{name:/Receive a unit/}).click();
  await expect(page.locator('#wlSvcTruckInventory')).toHaveCount(0);
  await page.evaluate(()=>window.openInventory());
  const empty=page.getByRole('heading',{name:'Nothing from IT is waiting for you'});
  await expect(empty).toBeVisible();
  if(action==='back')await page.getByRole('button',{name:'Back to Tech Check'}).click();
  if(action==='sign out')await page.evaluate(()=>window.logout());
  await page.evaluate(()=>{window.holdInventory=false;window.finishInventory();});
  if(action==='remain'){
    await expect.poll(()=>page.evaluate(()=>window.receiptJobs)).toBe(2);
    await expect(empty).toBeVisible();
    await expect(page.getByRole('button',{name:'Back to Tech Check'})).toHaveCount(1);
  }else{
    if(action==='back')await expect(page.getByRole('button',{name:/Receive a unit/})).toBeVisible();
    await expect(page.locator('#wlSvcTruckInventory[data-sh-receiving]')).toHaveCount(0);
    await expect(empty).toBeHidden();
    expect(await page.evaluate(()=>window.receiptJobs)).toBe(1);
  }
});
