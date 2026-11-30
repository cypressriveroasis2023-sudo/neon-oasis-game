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

// IT phone home with the real company theme (which forces every button red): COS look, COS icons, no emoji, no red.
test('IT phone home: every button has its COS icon, none red, no emoji',async({page})=>{
 const {mountTransfers}=await import('./helpers/transfer-fixture.mjs');
 await page.setViewportSize({width:390,height:844});
 const f=await mountTransfers(page,{seedHandoff:true});
 try{
  await page.addStyleTag({url:'/tech-checks/company-host-theme.css'});
  await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
  await page.addScriptTag({type:'module',url:'/tech-checks/ticketfree-returns/host.js'});
  await expect(page.locator('[data-cos-start-here]')).toBeVisible();
  await expect(page.locator('#view-it [data-cos-ticketfree-returns]')).toBeVisible();
  await expect(page.getByRole('button',{name:'Check Out / Hand Off',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Fleet map & troubleshooting',exact:true})).toBeVisible();
  await page.waitForTimeout(300);
  const report=await page.locator('#view-it button:visible').evaluateAll(bs=>bs.map(b=>({t:b.textContent.trim().slice(0,40),icon:!!b.querySelector('.cl-ico svg,.sh-icon svg'),emoji:/\p{Extended_Pictographic}/u.test(b.textContent),bg:getComputedStyle(b).backgroundColor,close:b.classList.contains('sh-close')})));
  expect(report.filter(r=>!r.icon&&!r.close)).toEqual([]);
  expect(report.filter(r=>r.emoji)).toEqual([]);
  expect(report.filter(r=>r.bg==='rgb(200, 16, 46)')).toEqual([]);
  await expect(page.getByRole('button',{name:'Check Out / Hand Off',exact:true})).toHaveCSS('flex-direction','column');
  await expect(page.locator('.tc-transfer')).not.toHaveCSS('background-color','rgb(23, 23, 23)');
  if(process.env.SH_SHOTS)await page.screenshot({path:process.env.SH_SHOTS+'/real-it-home.png',fullPage:true});
  // The guided Next is the gold COS button, not red
  await page.locator('[data-cos-start-here]').getByRole('button',{name:/Check a unit OUT for an install/}).click();
  const next=page.getByRole('button',{name:'Next ›',exact:true});
  await expect(next).toBeVisible();
  expect(await next.evaluate(b=>getComputedStyle(b).backgroundImage)).toContain('gradient');
  if(process.env.SH_SHOTS)await page.screenshot({path:process.env.SH_SHOTS+'/real-it-step.png'});
 }finally{await f.close();}
});

// The board's Tech Check tab sends "open my IT tech checks" to this page: it must switch to Check out / Check in,
// not sit on "Opening your IT tech checks…".
test('IT phone: the board\'s Tech Check tab opens Check out / Check in',async({page})=>{
 const {mountTransfers}=await import('./helpers/transfer-fixture.mjs');
 await page.setViewportSize({width:390,height:844});
 const f=await mountTransfers(page);
 try{
  await expect(page.getByRole('button',{name:'Check Out / Hand Off',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Fleet map & troubleshooting',exact:true}).click();
  await expect(page.locator('#cosITDailyFrame')).toBeAttached();
  await expect(page.getByRole('button',{name:'Check Out / Hand Off',exact:true})).toHaveCount(0);
  await page.evaluate(()=>{const frame=document.getElementById('cosITDailyFrame');dispatchEvent(new MessageEvent('message',{origin:location.origin,source:frame.contentWindow,data:{type:'COS_OPERATIONS_NAVIGATE',route:'it'}}));});
  await expect(page.getByRole('button',{name:'Check Out / Hand Off',exact:true})).toBeVisible();
  await expect(page.locator('#cosITDailyFrame')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Check out / check in',exact:true})).toHaveAttribute('aria-pressed','true');
 }finally{await f.close();}
});
