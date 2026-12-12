import { test, expect } from '@playwright/test';
import { mountServiceBasics } from './helpers/service-basics-fixture.mjs';

// Hino truck (flatbed with the Donkey forklift): its 14 checks replace the 8 truck checks and the trailer question.
test.beforeEach(async({page})=>{ await page.setViewportSize({width:390,height:844}); await mountServiceBasics(page); });

test('Hino truck: 14 checks, no trailer question, submits through v3',async({page},testInfo)=>{
  const card=page.locator('#wlInspection');
  await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
  await page.getByRole('button',{name:/Start my day/}).click();
  await page.getByRole('dialog').getByRole('button',{name:/Truck and trailer inspection/}).click();
  await expect(card.getByRole('heading',{name:'Which truck are you taking today?',exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('hino-1-which-truck.png')});
  await card.locator('[data-wl-vehicle="hino"]').click();
  await expect(card).toContainText('HINO TRUCK CHECK · 1 OF 14');
  await page.screenshot({path:testInfo.outputPath('hino-2-first-check.png')});
  for(let n=0;n<8;n++) await card.locator('[data-wl-answer="pass"]').click();
  await expect(card.getByRole('heading',{name:'Is the Donkey forklift locked on its mount for travel?',exact:true})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('hino-3-forklift-check.png')});
  await card.locator('[data-wl-answer="fail"]').click();
  await expect(card).toContainText('STOP — FIX THIS BEFORE CONTINUING.');
  await page.screenshot({path:testInfo.outputPath('hino-4-stop.png')});
  for(let n=0;n<6;n++) await card.locator('[data-wl-answer="pass"]').click();
  await expect(card).not.toContainText('TRAILER');
  await expect(card).toContainText('ALL HINO TRUCK CHECKS PASSED');
  await page.screenshot({path:testInfo.outputPath('hino-5-done.png')});
  await card.locator('[data-wl-submit-inspection]').click();
  const calls=await page.evaluate(()=>fixture.calls.filter(c=>c.name.startsWith('submit_morning_check')));
  expect(calls.map(c=>c.name)).toEqual(['submit_morning_check_v3']);
  expect(calls[0].args.p_taking_hino).toBe(true);
  expect(calls[0].args.p_taking_trailer).toBe(false);
  expect(Object.keys(calls[0].args.p_hino_checks)).toHaveLength(14);
  expect(Object.values(calls[0].args.p_hino_checks).every(v=>v===true)).toBe(true);
});

test('Previous on the first Hino check goes back to the truck choice; My truck still uses the old path',async({page})=>{
  const card=page.locator('#wlInspection');
  await page.locator('#wlSvcHome [data-wl-svc="inspect"]').click();
  await card.locator('[data-wl-vehicle="hino"]').click();
  await card.locator('[data-wl-inspect-prev]').click();
  await expect(card).toContainText('WHICH TRUCK ARE YOU TAKING TODAY?');
  await card.locator('[data-wl-vehicle="own"]').click();
  await expect(card).toContainText('TRUCK CHECK · 1 OF 8');
});

test('Home shows the Hino truck and no trailer inspection after a Hino check',async({page},testInfo)=>{
  await page.evaluate(()=>{fixture.morning={truck_checks:{},taking_trailer:false,trailer_checks:null,taking_hino:true};fixture.readiness.inspection_ready=true;});
  await page.evaluate(async()=>{document.getElementById('wlSvcHome').remove();await renderServiceHome();});
  const home=page.locator('#wlSvcHome');
  await expect(home).toContainText('Hino Truck · Completed Today');
  await expect(home).toContainText('Hino Truck Today (its own trailer)');
  await page.screenshot({path:testInfo.outputPath('hino-6-home.png'),fullPage:true});
});
