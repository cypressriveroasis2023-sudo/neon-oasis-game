import {test,expect} from '@playwright/test';
import {mountFleet} from './fleet-dashboard-fixtures.mjs';

for (const it of [true,false]) test(`${it?'IT':'Owner'} sidebar stays still during Fleet refresh`,async({page},info)=>{
  const {app,state}=await mountFleet(page,it,{advancingClock:true,...(it?{productionTechnicianUserId:'00000000-0000-4000-8000-000000000010'}:{})});
  const mobile=page.viewportSize().width<=700;
  const sidebar=app.locator('.operations-sidebar');
  if(mobile){
    await expect(sidebar).toBeHidden();
    const logo=app.locator('.company-mobile-brand .cos-company-logo');
    await expect(logo).toHaveAttribute('data-eye-ready','true');
    await expect(logo).toHaveAttribute('data-motion-paused','false');
    await expect(app.getByRole('navigation',{name:'Mobile Operations navigation'})).toBeVisible();
    return;
  }
  await expect(sidebar).toBeVisible();
  const logo=sidebar.locator('.company-brand .cos-company-logo');
  await expect(logo).toHaveAttribute('data-eye-ready','true');
  await expect(logo).toHaveAttribute('data-motion-paused','true');
  expect(await sidebar.evaluate(el=>getComputedStyle(el).contain)).toContain('paint');
  expect(await sidebar.evaluate(el=>getComputedStyle(el).scrollbarGutter)).toBe('stable');
  const snapshot=()=>sidebar.evaluate(el=>({box:el.getBoundingClientRect().toJSON(),scrollTop:el.scrollTop,children:[...el.querySelectorAll('.operations-area-nav button,.company-brand,.company-sidebar-footer')].map(x=>x.getBoundingClientRect().toJSON()),logo:el.querySelector('canvas').toDataURL()}));
  if(it){
    const vision=sidebar.getByRole('button',{name:'Vision',exact:true});
    await expect(vision).toBeVisible();
    await expect(vision.locator('svg')).toHaveCSS('width','20px');
    await expect(vision.locator('svg')).toHaveCSS('height','20px');
  }
  await app.locator('body').evaluate(()=>document.fonts.ready);
  const before=await snapshot();
  await page.clock.runFor(35000);
  expect(await snapshot()).toEqual(before);
  expect(state.calls.every(call=>call.method==='GET')).toBe(true);
  expect(state.errors).toEqual([]);
  await sidebar.screenshot({path:info.outputPath('stable-sidebar.png')});
});
