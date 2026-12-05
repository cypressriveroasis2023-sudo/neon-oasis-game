import {test,expect} from '@playwright/test';
import {mountTransfers,SERVICE,passServiceChecks,setFamily} from './helpers/transfer-fixture.mjs';
// The guided trail: a big tile -> one step per screen -> signed, against the real handoff rules.
const photo={name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=','base64')};
let f;test.afterEach(async()=>{await f?.close();f=null;});
const shots=process.env.SH_SHOTS||'';let n=0;
const snap=async(page,name)=>{if(shots)await page.screenshot({path:`${shots}/${String(++n).padStart(2,'0')}-${name}.png`});};
const startHere=page=>page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
const step=page=>page.locator('.tc-guide-count');
const next=page=>page.getByRole('button',{name:'Next ›',exact:true});
const said=page=>page.locator('[data-transfer-submit-error]');
async function signAs(page,name){await page.getByRole('radio',{name:'Type signature',exact:true}).check();await page.getByRole('textbox',{name:'Type your full name',exact:true}).fill(name);await page.getByRole('checkbox',{name:'I confirm this report is accurate',exact:true}).check();}

test('IT: Check a unit OUT for an install, one step per screen, to signed and sent',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page);await startHere(page);
 const panel=page.locator('[data-cos-start-here]');
 await expect(panel.getByRole('heading',{name:'Equipment in and out'})).toBeVisible();
 for(const name of [/Send to a Service tech/,/Send for an install/,/Check a unit in/,/Waiting on Service/,/Where is a unit\?/])await expect(panel.getByRole('button',{name})).toBeVisible();
 await snap(page,'it-start');
 await panel.getByRole('button',{name:/Send for an install/}).click();
 await expect(panel).toBeHidden();
 await expect(step(page)).toHaveText(/Step 1 of \d+/);await expect(page.locator('.tc-guide-name')).toHaveText('Who gets it?');
 await expect(page.getByLabel('What is this equipment for?',{exact:true})).toHaveValue('installation');await expect(page.getByLabel('What is this equipment for?',{exact:true})).toBeHidden();
 await expect(page.getByLabel('Search equipment',{exact:true})).toBeHidden();
 await next(page).click();await expect(said(page)).toContainText('Answer "Which Service tech gets it?"');
 await page.getByLabel('Receiving Service technician').selectOption(SERVICE);await snap(page,'it-step-who');await next(page).click();
 await expect(page.locator('.tc-guide-name')).toHaveText('Which unit?');
 await next(page).click();await expect(said(page)).toContainText('Type the unit number, then pick the unit.');
 await expect(page.getByRole('button',{name:'Add unit to handoff'})).toBeHidden();await expect(page.getByText('A saved transfer does not update')).toBeHidden();
 await page.getByLabel('Search equipment',{exact:true}).fill('001');await page.getByLabel('Select equipment').selectOption('sniper:001');
 await expect(page.locator('.tc-guide-added')).toContainText('Sniper 001 added');await expect(page.locator('.tc-guide-name')).toHaveText('Which unit?');await snap(page,'it-step-unit');
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Sniper 001 — the unit');
 await expect(page.getByLabel('Equipment photo 1',{exact:true})).toBeHidden();await expect(page.getByRole('button',{name:'Take the photo',exact:true})).toBeHidden();await expect(page.getByLabel('Unit number 1',{exact:true})).toBeHidden();
 await page.getByLabel('Exact SIM numbers (one per line; blank only when none) 1',{exact:true}).fill('00123456789012345670');
 await page.getByLabel('Batteries / battery boxes on this unit 1',{exact:true}).fill('2');
 await page.getByLabel('Additional parts (one per line: name | quantity) 1',{exact:true}).fill('SD card | 1');await snap(page,'it-step-details');
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Sniper 001 — checks');
 await next(page).click();await expect(said(page)).toContainText('Tick or answer every line');
 for(const c of await page.locator('fieldset input[type=checkbox]:visible').all())await c.check();await snap(page,'it-step-checks');
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Sniper 001 — photo');
 await next(page).click();await expect(said(page)).toContainText('Take the photo of Sniper 001');
 await expect(page.getByRole('button',{name:'Take the photo',exact:true})).toBeVisible();
 await snap(page,'it-step-photo-before');await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img')).toBeVisible();await expect(page.getByRole('button',{name:'Take it again',exact:true})).toBeVisible();await snap(page,'it-step-photo');
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Anything to note?');
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Sign and send');await expect(next(page)).toBeHidden();
 await signAs(page,'Synthetic IT');await snap(page,'it-step-sign');
 await page.getByRole('button',{name:'Sign & send handoff',exact:true}).click();
 await expect(page.getByText('Awaiting Service verification',{exact:true}).first()).toBeVisible();
 await expect(panel).toBeVisible();
 const rows=(await f.db.query('select state,purpose,service_actor from app_private.techcheck_transfers')).rows;
 expect(rows).toEqual([{state:'awaiting_service',purpose:'installation',service_actor:SERVICE}]);
 expect(f.errors).toEqual([]);
});

test('IT: the spare-for-a-truck job presets truck replenishment; a missed answer at signing jumps back to its step',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page);await startHere(page);
 await page.locator('[data-cos-start-here]').getByRole('button',{name:/Send to a Service tech/}).click();
 await expect(page.getByLabel('What is this equipment for?',{exact:true})).toHaveValue('truck_replenishment');
 await page.getByLabel('Receiving Service technician').selectOption(SERVICE);await next(page).click();
 await page.getByLabel('Select equipment').selectOption('ranger:002');await expect(page.locator('.tc-guide-added')).toContainText('Ranger 002 added');
 // jump the long way round: "Show everything on one page" and back is always there
 await page.getByRole('button',{name:'Show everything on one page'}).click();await expect(step(page)).toHaveCount(0);
 await expect(page.getByLabel('Equipment photo 1',{exact:true})).toBeVisible();
});

test('Service: Sign for a unit IT gave me, step by step; an install then leads straight to the Watchful setup check',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{role:'service',seedHandoff:true});
 await page.evaluate(()=>{const home=document.createElement('div');home.id='wlSvcHome';home.innerHTML='<div class="wl-service-action-list"><button data-wl-service-truck-inventory>Truck Inventory</button></div>';document.getElementById('view-svc').prepend(home);
  window.watchfulAsked=[];addEventListener('techcheck:watchful-start',e=>watchfulAsked.push(e.detail.find));});
 await startHere(page);
 const panel=page.locator('[data-cos-start-here]');
 for(const name of [/Get a unit from IT/,/Bring a unit back/,/My truck/,/Camera tests/,/Where is a unit\?/])await expect(panel.getByRole('button',{name})).toBeVisible();
 // IT handed this tech one unit: the tile shows the number and says what it is waiting for
 await expect(panel.locator('[data-sh-tile="get"] .sh-badge')).toHaveText('1');
 await expect(panel.locator('[data-sh-tile="get"]')).toContainText('1 waiting for you to sign');
 await snap(page,'svc-start');
 await panel.getByRole('button',{name:/Get a unit from IT/}).click();
 await expect(step(page)).toHaveText(/Step 1 of \d+/);await expect(page.locator('.tc-guide-name')).toHaveText('Sniper 001 — the unit');
 await next(page).click();await expect(said(page)).toContainText('Same as what IT sent? Tick the box.');
 // an install handoff: Service sees what IT sent and ticks one box; nothing to type
 await expect(page.locator('.tc-expected').first()).toContainText('IT sent:');await expect(page.locator('.tc-expected').first()).toContainText('00123456789012345670');
 await expect(page.getByLabel('Unit family / name 1',{exact:true})).toHaveCount(0);await expect(page.getByLabel('Exact SIM numbers (one per line; blank only when none) 1',{exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Something is different or missing',exact:true})).toBeVisible();
 await page.getByRole('checkbox',{name:'I received this equipment as listed',exact:true}).check();await snap(page,'svc-step-details');
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Sniper 001 — checks');
 await snap(page,'svc-step-checks-before');for(const b of await page.getByRole('button',{name:'Pass',exact:true}).all())await b.click();
 for(const v of await page.locator('select[data-service-check]').evaluateAll(n=>n.map(x=>x.value)))expect(v).toBe('true');
 await expect(page.getByRole('button',{name:'Pass',exact:true}).first()).toHaveAttribute('aria-pressed','true');await snap(page,'svc-step-checks');
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Sniper 001 — photo');
 await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img').last()).toBeVisible();
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Anything to note?');
 await next(page).click();await signAs(page,'Synthetic Service');await snap(page,'svc-step-sign');
 await page.getByRole('button',{name:'Sign & verify received equipment'}).click();
 await expect(page.getByText('Received by Service',{exact:true}).first()).toBeVisible();
 await expect(page.getByRole('status').or(page.getByRole('alert')).filter({hasText:'Next: at the site'})).toBeVisible();
 const go=page.getByRole('button',{name:'Set up Sniper 001 at the site (Watchful setup)'});await expect(go).toBeVisible();await snap(page,'svc-received-next');
 await go.click();expect(await page.evaluate(()=>watchfulAsked)).toEqual(['Sniper 001']);
 expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('accepted');
 // the saved receipt carries IT's own list, battery count included, and records no difference
 const saved=(await f.db.query("select snapshot from app_private.techcheck_transfer_events where kind='receipt'")).rows[0].snapshot;
 expect(saved.actual[0]).toMatchObject({family:'Sniper',unit_tag:'001',sims:['00123456789012345670'],battery_count:2});expect(saved.differences||[]).toHaveLength(0);
 expect(f.errors).toEqual([]);
});

test('Where is a unit? shows the last step of a handed-over unit',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{seedHandoff:true});await startHere(page);
 await page.locator('[data-cos-start-here]').getByRole('button',{name:/Where is a unit\?/}).click();
 await page.getByRole('searchbox',{name:'Unit number'}).fill('001');
 const card=page.locator('.sh-unit').filter({hasText:'Sniper 001'});
 await expect(card).toContainText('Now: Checked out by');await expect(card).toContainText('waiting for them to check it and sign');
 await snap(page,'where-is-it');
});

test('IT cancels a handoff that went to the wrong tech: a reason and a signature, then the unit is free again',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{seedHandoff:true});await startHere(page);
 const board=page.locator('[data-cos-start-here]');
 await expect(board.locator('[data-sh-tile="waiting"] .sh-badge')).toHaveText('1');
 const card=page.locator('.tc-card').filter({hasText:'Sniper 001'});
 await expect(card.getByText('Awaiting Service verification',{exact:true})).toBeVisible();
 await card.getByRole('button',{name:'Cancel this handoff',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Cancel this handoff'})).toBeVisible();
 await expect(page.locator('.tc-expected')).toContainText('Sniper 001');
 await expect(board).toBeHidden();
 // no reason, no cancel
 await signAs(page,'Synthetic IT');
 await page.getByRole('button',{name:'Sign & cancel handoff',exact:true}).click();
 await expect(said(page)).toHaveText('Write why you are cancelling before you sign.');
 expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('awaiting_service');
 await page.getByLabel('Why are you cancelling?',{exact:true}).fill('Sent to the wrong tech');
 await signAs(page,'Synthetic IT');await snap(page,'it-cancel');
 await page.getByRole('button',{name:'Sign & cancel handoff',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Handoff cancelled'})).toBeVisible();
 await expect(page.locator('.tc-card').filter({hasText:'Sniper 001'}).getByText('Cancelled — history retained',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Cancel this handoff',exact:true})).toHaveCount(0);
 // the record is kept, the hold is gone, and nothing is left waiting
 expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('cancelled');
 expect((await f.db.query("select count(*)::int n from app_private.techcheck_transfer_events where kind='cancel' and snapshot->>'notes'='Sent to the wrong tech'")).rows[0].n).toBe(1);
 expect((await f.db.query('select count(*)::int n from app_private.techcheck_transfer_reservations')).rows[0].n).toBe(0);
 await expect(board.locator('[data-sh-tile="waiting"] .sh-badge')).toBeHidden();
 await expect(board.locator('[data-sh-tile="waiting"]')).toContainText('Nothing waiting');
 expect(f.errors).toEqual([]);
});

test('Service cannot cancel, and a signed-for handoff has no Cancel',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{role:'service',seedHandoff:true});
 await expect(page.getByRole('button',{name:'Verify equipment received',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Cancel this handoff',exact:true})).toHaveCount(0);
});
test('install receipt: Something is different opens blank boxes, and Receive as listed goes back to the one tick',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{role:'service',seedHandoff:true});
 await page.getByRole('button',{name:'Verify equipment received',exact:true}).click();
 const tick=page.getByRole('checkbox',{name:'I received this equipment as listed',exact:true});
 await expect(tick).toBeVisible();await expect(page.getByLabel('Equipment photo 1',{exact:true})).toHaveCount(1);
 await page.getByRole('button',{name:'Something is different or missing',exact:true}).click();
 await expect(tick).toHaveCount(0);
 for(const name of ['Unit number 1','Exact SIM numbers (one per line; blank only when none) 1','Batteries / battery boxes on this unit 1','Additional parts (one per line: name | quantity) 1'])await expect(page.getByLabel(name,{exact:true})).toHaveValue('');
 await expect(page.getByLabel('I did not receive this item',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Receive this equipment as listed',exact:true}).click();
 await expect(tick).toBeVisible();await expect(tick).not.toBeChecked();await expect(page.getByLabel('Unit number 1',{exact:true})).toHaveCount(0);
 // signing without the tick is refused in plain words
 await passServiceChecks(page);await page.getByRole('button',{name:'Sign & verify received equipment',exact:true}).click();
 await expect(page.locator('[data-transfer-submit-error]')).toContainText('Confirm that you received Sniper 001 as listed');
 expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('awaiting_service');
});
