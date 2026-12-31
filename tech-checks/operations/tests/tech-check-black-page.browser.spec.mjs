// James 31 Dec 2026, phone photos: navy above and below Tech Check when pulled past its ends. The page is black and does not bounce.
import {test,expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';
test('page black, no bounce',async({page},ti)=>{
 await mountServiceBasics(page);
 await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
 await expect(page.locator('[data-cos-start-here]')).toBeVisible();await page.waitForTimeout(700);
 const r=await page.evaluate(()=>({html:getComputedStyle(document.documentElement).backgroundColor,body:getComputedStyle(document.body).backgroundColor,os:getComputedStyle(document.documentElement).overscrollBehaviorY,obs:getComputedStyle(document.body).overscrollBehaviorY,sb:getComputedStyle(document.documentElement).scrollbarWidth}));
 
 expect(r.html).toBe('rgb(0, 0, 0)');expect(r.body).toBe('rgb(0, 0, 0)');expect(r.os).toBe('none');expect(r.sb).toBe('none');
});
