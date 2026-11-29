import {test,expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';
// On the real Service home (its own styles force every button red and the button list is two columns),
// the start screen sits above the list at full width and keeps the COS look.
test('start screen on the real Service home: full width, COS look',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await mountServiceBasics(page);
 await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
 const panel=page.locator('[data-cos-start-here]');await expect(panel).toBeVisible();
 const list=page.locator('#wlSvcHome .wl-service-action-list');
 expect(await panel.evaluate(e=>e.nextElementSibling?.classList.contains('wl-service-action-list'))).toBe(true);
 const [p,l]=[await panel.boundingBox(),await list.boundingBox()];
 expect(Math.abs(p.width-l.width)).toBeLessThan(2);
 const job=panel.getByRole('button',{name:/Sign for a unit IT gave me/});
 await expect(job).toHaveCSS('background-color','rgb(20, 25, 34)');
 await expect(job).toHaveCSS('text-align','left');
 // COS look: every button on the Service home has its own COS icon and no emoji is left in any button's words
 await page.waitForTimeout(300);
 const report=await page.locator('#wlSvcHome button:visible').evaluateAll(bs=>bs.map(b=>({t:b.textContent.trim().slice(0,40),icon:!!b.querySelector('.cl-ico svg'),emoji:/\p{Extended_Pictographic}/u.test(b.textContent)})));
 expect(report.filter(r=>!r.icon)).toEqual([]);
 expect(report.filter(r=>r.emoji)).toEqual([]);
 await expect(list.locator('button.wl-service-action-pill').first()).not.toHaveCSS('background-color','rgb(200, 16, 46)');
 if(process.env.SH_SHOTS)await page.screenshot({path:process.env.SH_SHOTS+'/real-service-home.png',fullPage:true});
});
