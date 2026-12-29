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
 await expect(list).toBeHidden();
 // Big tiles (James, 17 Dec 2026): four squares, two across, a big glowing icon centred over the words
 const job=panel.getByRole('button',{name:/Receive a unit/});
 await expect(job).toHaveCSS('text-align','center');
 await expect(job).not.toHaveCSS('background-color','rgb(200, 16, 46)');
 const tiles=await panel.locator('.sh-tile').evaluateAll(bs=>bs.map(b=>{const r=b.getBoundingClientRect(),i=b.querySelector('.cl-ico').getBoundingClientRect(),t=getComputedStyle(b.querySelector('strong'));return {key:b.dataset.shTile,w:r.width,h:r.height,icon:i.width,title:parseFloat(t.fontSize)};}));
 expect(tiles.map(t=>t.key)).toEqual(['day','get','truck','more']);
 for(const t of tiles){expect(t.h).toBeGreaterThanOrEqual(170);expect(t.icon).toBeGreaterThanOrEqual(72);expect(t.title).toBeGreaterThanOrEqual(18);}
 for(const t of tiles)expect(Math.abs(t.w-tiles[0].w)).toBeLessThan(2);
 expect(tiles[0].w).toBeLessThan(200); // two across on a 390 phone
 // the older buttons for the same jobs step aside (the tiles press them), and My truck's count shows on its tile
 await expect(page.locator('#wlSvcHome [data-cos-my-truck]')).toBeHidden();
 await expect(page.locator('#wlSvcHome [data-cos-ticketfree-returns]')).toBeHidden();
 // COS look: every button on the Service home has its own COS icon and no emoji is left in any button's words
 await page.waitForTimeout(300);
 const report=await page.locator('#wlSvcHome button:visible').evaluateAll(bs=>bs.map(b=>({t:b.textContent.trim().slice(0,40),icon:!!b.querySelector('.cl-ico svg'),emoji:/\p{Extended_Pictographic}/u.test(b.textContent)})));
 expect(report.filter(r=>!r.icon)).toEqual([]);
 expect(report.filter(r=>r.emoji)).toEqual([]);
 await expect(list.locator('button.wl-service-action-pill').first()).not.toHaveCSS('background-color','rgb(200, 16, 46)');
 if(process.env.SH_SHOTS)await page.screenshot({path:process.env.SH_SHOTS+'/real-service-home.png',fullPage:true});
});

// Service phone home (24 Dec 2026): the tiles are the home. A one-role account (the app marks #appView.singleRoleView for
// anyone who is not the Owner) gets one slim line on top, so all four tiles are on the first screen without scrolling.
test('Service phone home: one slim line on top and all four tiles on the first screen',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await mountServiceBasics(page);
 await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
 const panel=page.locator('[data-cos-start-here]');await expect(panel).toBeVisible();
 const top=page.locator('#appView>.mobileTop');
 // the Owner (several role tabs) keeps the full top
 const full=(await top.boundingBox()).height;
 await expect(top.locator('.hero')).toBeVisible();
 // a Service tech: the app marks the one-role view
 await page.evaluate(()=>document.getElementById('appView').classList.add('singleRoleView'));
 await expect(top.locator('.hero')).toBeHidden();await expect(top.locator('.tabs.mainRoleTabs')).toBeHidden();
 await expect(top.locator('#syncStatus')).toBeHidden();
 await expect(top.locator('#whoName')).toBeVisible();
 for(const name of ['Refresh','Sign Out']){const b=top.getByRole('button',{name,exact:true});await expect(b).toBeVisible();expect((await b.boundingBox()).x+(await b.boundingBox()).width).toBeLessThanOrEqual(390);}
 const slim=(await top.boundingBox()).height;expect(slim).toBeLessThan(80);expect(slim).toBeLessThan(full/2);
 // Before the daily checks (James, 27 Dec 2026: a walk through when a tech logs in) the guide is the first thing on the screen;
 // once both checks are done it is one line and all four tiles are on the first screen.
 const guide=panel.locator('[data-sh-today]');
 await expect(guide.getByRole('button',{name:/Next: Inspect your truck/})).toBeVisible();
 expect((await guide.boundingBox()).y).toBeLessThan((await panel.locator('.sh-tile').first().boundingBox()).y);
 await page.evaluate(()=>{for(const b of document.querySelectorAll('#wlSvcHome [data-wl-svc="inspect"], #wlSvcHome [data-wl-service-truck-inventory]'))b.classList.add('complete');});
 await expect(guide).toContainText('Daily checks done today');
 const tiles=await panel.locator('.sh-tile').evaluateAll(bs=>bs.map(b=>Math.round(b.getBoundingClientRect().bottom)));
 expect(tiles).toHaveLength(4);for(const bottom of tiles)expect(bottom).toBeLessThanOrEqual(844);
 // Offline is never hidden: the line says so
 await page.evaluate(()=>document.body.classList.add('offlineMode'));
 await expect(top.locator('#syncStatus')).toBeVisible();
 await page.evaluate(()=>document.body.classList.remove('offlineMode'));
 if(process.env.SH_SHOTS)await page.screenshot({path:process.env.SH_SHOTS+'/real-service-home-slim.png'});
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
  // the tiles are the way in: the older buttons for the same jobs are out of sight, the handoff list stays
  const board=page.locator('[data-cos-start-here]');
  for(const name of [/Check out a unit/,/Check in a return/,/My handoffs/])await expect(board.getByRole('button',{name})).toBeVisible();
  await expect(page.locator('#view-it [data-cos-ticketfree-returns]')).toBeHidden();
  await expect(page.getByRole('button',{name:'Check Out / Hand Off',exact:true})).toBeHidden();
  await expect(page.getByRole('heading',{name:'Handoffs and returns'})).toBeHidden();
  // the seeded handoff has not been signed for: the tile says so with a number
  await expect(board.locator('[data-sh-tile="waiting"] .sh-badge')).toHaveText('1');
  await expect(board.locator('[data-sh-tile="waiting"]')).toContainText('1 not signed yet');
  // only the tiles: the old view buttons and the empty handoff box are out of sight; Fleet map is in More tools
  await expect(page.locator('#cosITDailyHost .cos-it-handoff-actions')).toBeHidden();
  await expect(page.locator('#cosITDailyHost .tc-transfer')).toBeHidden();
  await page.waitForTimeout(300);
  const report=await page.locator('#view-it button:visible').evaluateAll(bs=>bs.map(b=>({t:b.textContent.trim().slice(0,40),icon:!!b.querySelector('.cl-ico svg,.sh-icon svg'),emoji:/\p{Extended_Pictographic}/u.test(b.textContent),bg:getComputedStyle(b).backgroundColor,close:b.classList.contains('sh-close')})));
  expect(report.filter(r=>!r.icon&&!r.close)).toEqual([]);
  expect(report.filter(r=>r.emoji)).toEqual([]);
  expect(report.filter(r=>r.bg==='rgb(200, 16, 46)')).toEqual([]);
  await expect(board.getByRole('button',{name:/Check out a unit/})).toHaveCSS('flex-direction','column');
  expect(await board.locator('.sh-tile').evaluateAll(bs=>bs.map(b=>b.dataset.shTile))).toEqual(['out','in','waiting','more']);
  await expect(page.locator('.tc-transfer')).not.toHaveCSS('background-color','rgb(23, 23, 23)');
  if(process.env.SH_SHOTS)await page.screenshot({path:process.env.SH_SHOTS+'/real-it-home.png',fullPage:true});
  await board.getByRole('button',{name:/More tools/}).click();
  await expect(page.getByRole('button',{name:/Fleet map & troubleshooting/})).toBeVisible();
  if(process.env.SH_SHOTS)await page.screenshot({path:process.env.SH_SHOTS+'/real-it-more.png'});
  await page.locator('.sh-sheet .sh-close').click();
  // The guided Next is the gold COS button, not red
  await page.locator('[data-cos-start-here]').getByRole('button',{name:/Check out a unit/}).click();
  const next=page.getByRole('button',{name:'Next',exact:true});
  await expect(next).toBeVisible();
  expect(await next.evaluate(b=>getComputedStyle(b).backgroundImage)).toContain('gradient');
  if(process.env.SH_SHOTS)await page.screenshot({path:process.env.SH_SHOTS+'/real-it-step.png'});
  // Step 1 is two big answer tiles side by side; one tap answers it and goes on to step 2 by itself
  const opts=page.locator('.tc-phone-options.g-on button');
  await expect(opts).toHaveCount(2);
  const boxes=await opts.evaluateAll(bs=>bs.map(b=>{const r=b.getBoundingClientRect();return {x:r.x,y:r.y,h:r.height};}));
  expect(Math.abs(boxes[0].y-boxes[1].y)).toBeLessThan(2);expect(boxes[0].h).toBeGreaterThanOrEqual(110);
  const stepName=page.locator('.tc-guide-name');const first=await stepName.textContent();
  await opts.first().click();
  await expect(stepName).not.toHaveText(first);
  if(process.env.SH_SHOTS)await page.screenshot({path:process.env.SH_SHOTS+'/real-it-step2.png'});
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

// IT's Shelf tab on its COS (James, 29 Dec 2026): New install or Swap from the shelf asks this page for IT's own desk.
test('IT phone: a job started from the Shelf tab on COS brings up Check out / Check in',async({page})=>{
 const {mountTransfers}=await import('./helpers/transfer-fixture.mjs');
 await page.setViewportSize({width:390,height:844});
 const f=await mountTransfers(page);
 try{
  await page.getByRole('button',{name:'Fleet map & troubleshooting',exact:true}).click();
  await expect(page.locator('#cosITDailyFrame')).toBeAttached();
  await page.evaluate(()=>dispatchEvent(new CustomEvent('cos:it-open-desk')));
  await expect(page.getByRole('button',{name:'Check Out / Hand Off',exact:true})).toBeVisible();
  await expect(page.locator('#cosITDailyFrame')).toHaveCount(0);
  await expect(page.locator('#cosITDailyHost .tc-transfer')).toBeAttached();
 }finally{await f.close();}
});
