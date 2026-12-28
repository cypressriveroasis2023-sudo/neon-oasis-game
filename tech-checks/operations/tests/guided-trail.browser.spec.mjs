import {test,expect} from '@playwright/test';
import {mountTransfers,SERVICE,OTHER} from './helpers/transfer-fixture.mjs';
// The guided trail: a big tile -> one step per screen -> signed, against the real handoff rules.
const photo={name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=','base64')};
let f;test.afterEach(async()=>{await f?.close();f=null;});
const shots=process.env.SH_SHOTS||'';let n=0;
const snap=async(page,name)=>{if(shots)await page.screenshot({path:`${shots}/${String(++n).padStart(2,'0')}-${name}.png`});};
const startHere=page=>page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
const step=page=>page.locator('.tc-guide-count');
const next=page=>page.getByRole('button',{name:'Next',exact:true});
const said=page=>page.locator('[data-transfer-submit-error]');
// One tap per check: the question is the heading, a tap on Pass answers it and the next step comes by itself (no Next to press).
async function passChecks(page,count){
 for(let i=0;i<count;i++){
  const at=Number(/Step (\d+) of/.exec(await step(page).textContent())[1]);
  const pass=page.locator('.tc-check-tiles.g-on').getByRole('button',{name:'Pass',exact:true});await expect(pass).toHaveCount(1);
  await expect(next(page)).toBeHidden();
  await pass.click();await expect(step(page)).toHaveText(new RegExp('^Step '+(at+1)+' of '));
 }
}
async function phoneSign(page,name){await page.getByRole('radio',{name:'Type signature',exact:true}).check();await page.getByRole('textbox',{name:'Type your full name',exact:true}).fill(name);await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Ready to submit?');await page.getByRole('checkbox',{name:'I confirm this report is accurate',exact:true}).check();}

test('IT: Check a unit OUT for an install, one step per screen, to signed and sent',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page);await startHere(page);
 const panel=page.locator('[data-cos-start-here]');
 await expect(panel.getByRole('heading',{name:'What do you need to do?'})).toBeVisible();
 for(const name of [/Check out a unit/,/Check in a return/,/My handoffs/])await expect(panel.getByRole('button',{name})).toBeVisible();
 await snap(page,'it-start');
 await panel.getByRole('button',{name:/Check out a unit/}).click();
 await expect(panel).toBeHidden();
 await expect(step(page)).toHaveText(/Step 1 of \d+/);
 await expect(page.locator('.tc-guide-name')).toHaveText('What is this unit for?');
 await expect(page.getByLabel('Receiving Service technician')).toBeHidden();
 // the question gets the top of the screen: the job's name is one small line with Save and exit beside it
 const desk=await page.locator('.tc-transfer').boundingBox(),title=await page.locator('.tc-transfer>h1').boundingBox(),leave=await page.getByRole('button',{name:'Save and exit',exact:true}).boundingBox(),card=await page.locator('.tc-guide').boundingBox();
 await expect(page.locator('.tc-transfer>h1')).toHaveText('Check Out / Hand Off');
 expect(title.height).toBeLessThan(40);expect(Math.abs((leave.y+leave.height/2)-(title.y+title.height/2))).toBeLessThan(24);
 expect(leave.x).toBeGreaterThan(title.x+title.width-4);expect(card.y-desk.y).toBeLessThan(90);
 await page.getByRole('button',{name:'Installation',exact:true}).click();
 await next(page).click();await next(page).click();await expect(said(page)).toContainText('Answer this question');
 await page.getByRole('button',{name:'Synthetic Service',exact:true}).click();await next(page).click();
 await page.getByLabel('Search equipment',{exact:true}).fill('001');await page.getByLabel('Select equipment').selectOption('sniper:001');
 await expect(page.locator('.tc-phone-context')).toContainText('Sniper 001');await next(page).click();
 await expect(page.getByRole('button',{name:'Show everything on one page'})).toHaveCount(0);
 await page.locator('[data-transfer-field="simText"]:visible').fill('00123456789012345670');await next(page).click();
 await page.getByLabel('Batteries / battery boxes on this unit 1',{exact:true}).fill('2');await next(page).click();
 await page.getByLabel('Additional parts (one per line: name | quantity) 1',{exact:true}).fill('SD card | 1');await next(page).click();
 const checks=await page.locator('[data-check]').count();expect(checks).toBeGreaterThan(1);
 // the check's own question is the heading, with how many are left; there is no box to tick and no Next to hunt for
 await expect(page.locator('.tc-guide-name')).toContainText('power on correctly?');
 await expect(page.locator('.tc-phone-context')).toHaveText('Sniper 001 · check 1 of '+checks);
 const tiles=page.locator('.tc-check-tiles.g-on');
 await expect(tiles.getByRole('button')).toHaveText(['Pass','Not yet']);await expect(next(page)).toBeHidden();
 // Not yet keeps the tech on this check and says what to do; nothing is lost
 const first=await step(page).textContent();
 await tiles.getByRole('button',{name:'Not yet',exact:true}).click();
 await expect(tiles.getByRole('button',{name:'Not yet',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('.tc-check-hold:visible')).toContainText('Fix it first');
 await page.waitForTimeout(500);await expect(step(page)).toHaveText(first);await expect(next(page)).toBeHidden();
 await snap(page,'it-check-not-yet');
 await passChecks(page,checks);
 // going back to a check already answered offers Next, and Pass is still lit
 await page.getByRole('button',{name:'Back',exact:true}).click();
 await expect(page.locator('.tc-check-tiles.g-on').getByRole('button',{name:'Pass',exact:true})).toHaveAttribute('aria-pressed','true');
 await expect(page.locator('.tc-phone-context')).toHaveText('Sniper 001 · check '+checks+' of '+checks);
 await next(page).click();
 await next(page).click();await expect(said(page)).toContainText('Take the required photo');
 await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img')).toBeVisible();
 await next(page).click();await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Can you sign for this work?');
 await expect(page.getByRole('button',{name:'Sign & send handoff',exact:true})).toBeHidden();
 await phoneSign(page,'Synthetic IT');await snap(page,'it-confirm');
 await page.getByRole('button',{name:'Sign & send handoff',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Awaiting Service verification'})).toBeVisible();
 await expect(panel).toBeVisible();
 const rows=(await f.db.query('select state,purpose,service_actor from app_private.techcheck_transfers')).rows;
 expect(rows).toEqual([{state:'awaiting_service',purpose:'installation',service_actor:SERVICE}]);
 expect(f.errors).toEqual([]);
});

test('IT: truck stock skips SIM and restarting a selected unit preserves the other unit',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{checkoutSimPolicy:true});await startHere(page);
 await page.locator('[data-cos-start-here]').getByRole('button',{name:/Check out a unit/}).click();
 await page.getByRole('button',{name:'Service truck stock',exact:true}).click();
 await next(page).click();await page.getByRole('button',{name:'Synthetic Service',exact:true}).click();await next(page).click();
 await page.getByLabel('Select equipment').selectOption('ranger:002');await page.getByLabel('Select equipment').selectOption('sniper:001');
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Are any extra parts included?');
 await page.getByRole('button',{name:'Include a SIM (optional)'}).click();await expect(page.locator('[data-transfer-field="simText"]:visible')).toHaveCount(1);await next(page).click();
 await page.getByLabel('Additional parts (one per line: name | quantity) 1',{exact:true}).fill('Spare fuse | 1');
 await expect(page.getByRole('button',{name:'Show everything on one page'})).toHaveCount(0);
 await next(page).click();
 const checks=await page.locator('fieldset[data-gf="u0"] [data-check]').count();
 await passChecks(page,checks);
 await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img').first()).toBeVisible();await next(page).click();
 await expect(page.locator('.tc-phone-context')).toHaveText('Sniper 001');
 await page.getByRole('button',{name:'Start over',exact:true}).click();await expect(page.getByRole('heading',{name:'Start over on Sniper 001?'})).toBeVisible();
 await page.getByRole('button',{name:'Yes, start over'}).click();await expect(page.locator('.tc-phone-context')).toHaveText('Selected: Ranger 002');
 await page.getByRole('button',{name:'Save and exit',exact:true}).click();await page.reload();await startHere(page);await page.getByRole('button',{name:/Check out a unit/}).click();
 await expect(page.locator('.tc-phone-context')).toHaveText('Selected: Ranger 002');
 await next(page).click();await next(page).click();await expect(page.locator('[data-transfer-field="partsText"]:visible')).toHaveValue('Spare fuse | 1');
 const saved=await page.evaluate(async()=>{
  const {deviceDraft}=await import('/tech-checks/transfers/client.js'),d=await deviceDraft(fixture.actor+':checkout:new');
  return {keys:d.photos.map(p=>p.equipment_key),bytes:d.photos.map(p=>p.blob.size),units:d.items.map(i=>i.equipment_key)};
 });
 expect(saved.units).toEqual(['ranger:002']);expect(saved.keys).toEqual(['ranger:002']);expect(saved.bytes[0]).toBeGreaterThan(0);
 expect((await f.db.query('select count(*)::int n from app_private.techcheck_transfers')).rows[0].n).toBe(0);

});

test('Service can find a newly assigned handoff from an empty receipt screen', async ({page})=>{
 await page.setViewportSize({width:390,height:844});
 f=await mountTransfers(page,{role:'service',seedHandoff:true,serviceActor:OTHER});
 await expect(page.getByRole('heading',{name:'Equipment received from IT',exact:true})).toBeVisible();
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('techcheck:start-job',{detail:{kind:'receipt'}})));
 await expect(page.getByRole('heading',{name:'Nothing from IT is waiting for you'})).toBeVisible();
 // Make the fixture's signed checkout available to the technician after the empty read.
 await f.db.query('update app_private.techcheck_transfers set service_actor=$1 where id=$2',[SERVICE,f.handoff.transfer_id]);
 await page.getByRole('button',{name:'Check for new handoffs',exact:true}).click();
 await expect(page.locator('.tc-guide-name')).toHaveText('Did you get everything IT sent?');
 await expect(page.locator('.tc-expected').first()).toContainText('Sniper 001');
 expect((await f.db.query('select state from app_private.techcheck_transfers where id=$1',[f.handoff.transfer_id])).rows[0].state).toBe('awaiting_service');
});

test('Service: Sign for a unit IT gave me, step by step; an install then leads straight to the Watchful setup check',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{role:'service',seedHandoff:true});
 await page.evaluate(()=>{const home=document.createElement('div');home.id='wlSvcHome';home.innerHTML='<div class="wl-service-action-list"><button data-wl-service-truck-inventory>Truck Inventory</button></div>';document.getElementById('view-svc').prepend(home);
  window.watchfulAsked=[];addEventListener('techcheck:watchful-start',e=>watchfulAsked.push(e.detail.find));});
 await startHere(page);
 const panel=page.locator('[data-cos-start-here]');
 for(const name of [/Start my day/,/Receive a unit/,/Move or return a unit/])await expect(panel.getByRole('button',{name})).toBeVisible();
 // IT handed this tech one unit: the tile shows the number and says what it is waiting for
 await expect(panel.locator('[data-sh-tile="get"] .sh-badge')).toHaveText('1');
 await expect(panel.locator('[data-sh-tile="get"]')).toContainText('1 waiting for you to sign');
 await snap(page,'svc-start');
 await panel.getByRole('button',{name:/Receive a unit/}).click();
 // an install is seven steps for Service: the list, two things to look at, the photo, a note, the signature and a last look
 await expect(step(page)).toHaveText('Step 1 of 7');
 await expect(page.locator('.tc-guide-name')).toHaveText('Did you get everything IT sent?');
 await expect(page.locator('.tc-expected').first()).toContainText('00123456789012345670');
 const list=page.locator('.tc-list-tiles.g-on');
 await expect(list.getByRole('button')).toHaveText(['Yes, all here','Something is different or missing']);
 await expect(next(page)).toBeHidden();await expect(page.getByRole('checkbox',{name:'I received this equipment as listed',exact:true})).not.toBeChecked();
 await list.getByRole('button',{name:'Yes, all here',exact:true}).click();
 await expect(step(page)).toHaveText('Step 2 of 7');
 // what eyes can see, in the words a tech already knows from a truck-to-truck move; IT's bench list is not asked again
 await expect(page.locator('select[data-service-check]')).toHaveCount(2);
 await expect(page.locator('.tc-guide-name')).toHaveText('Does the unit say Sniper 001?');
 await expect(page.locator('.tc-check-tiles.g-on').getByRole('button')).toHaveText(['Pass','Problem']);
 await passChecks(page,1);await expect(page.locator('.tc-guide-name')).toHaveText('Is it free of damage?');await passChecks(page,1);
 await expect(page.getByText(/Monitoring Center|plugged into 120V/)).toHaveCount(0);
 await expect(page.locator('.tc-guide-name')).toHaveText('Can you photograph this unit?');
 await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img').last()).toBeVisible();
 await next(page).click();await next(page).click();await phoneSign(page,'Synthetic Service');
 await page.getByRole('button',{name:'Sign & verify received equipment'}).click();
 await expect(page.getByText('Received by Service',{exact:true}).first()).toBeVisible();
 await expect(page.getByRole('status').or(page.getByRole('alert')).filter({hasText:'Next: at the site'})).toBeVisible();
 const go=page.getByRole('button',{name:'Set up Sniper 001 at the site (Watchful setup)'});await expect(go).toBeVisible();await snap(page,'svc-received-next');
 await go.click();expect(await page.evaluate(()=>watchfulAsked)).toEqual(['Sniper 001']);
 expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('accepted');
 // the saved receipt carries IT's own list, battery count included, and records no difference
 const saved=(await f.db.query("select snapshot from app_private.techcheck_transfer_events where kind='receipt'")).rows[0].snapshot;
 expect(saved.actual[0]).toMatchObject({family:'Sniper',unit_tag:'001',sims:['00123456789012345670'],battery_count:2});expect(saved.differences||[]).toHaveLength(0);
 expect(saved.checks['sniper:001']).toEqual({number_matches:true,no_damage:true});
 expect(f.errors).toEqual([]);
});

// Alonzo, 28 Dec 2026: "Can you sign for this work?" had nothing to sign on. The receipt sits in the same card as the truck
// stock count, and the count's one-question-at-a-time rule hid the receipt's signature too. The count is always there on a phone.
test('Service: the signature and the last tick show on a receipt while the truck stock count is on the same card',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{role:'service',seedHandoff:true});
 await page.evaluate(async()=>{const home=document.createElement('div');home.id='wlSvcHome';home.innerHTML='<div class="wl-service-action-list"><button data-wl-service-truck-inventory>Truck Inventory</button></div>';document.getElementById('view-svc').prepend(home);
  const {createDailySignoff,newSignature}=await import('/tech-checks/service-signoff-ui.js');
  const card=document.getElementById('wlSvcTruckInventory'),evidence=document.createElement('section');evidence.className='cos-daily-evidence';evidence.dataset.reportId='count';
  evidence.innerHTML='<fieldset><input type="file" multiple aria-label="Extra photos"></fieldset>';evidence.append(createDailySignoff({state:newSignature(),actorName:'Synthetic Service',onChange(){},isBusy:()=>false}));
  const save=document.createElement('button');save.dataset.wlSaveTruckInventory='';save.textContent='Complete & Send to Ops Manager';card.append(evidence,save);});
 await startHere(page);
 await expect(page.locator('#wlSvcTruckInventory[data-sh-daily]')).toBeAttached();
 await page.locator('[data-cos-start-here]').getByRole('button',{name:/Receive a unit/}).click();
 await page.locator('.tc-list-tiles.g-on').getByRole('button',{name:'Yes, all here',exact:true}).click();
 await expect(step(page)).toHaveText('Step 2 of 7');await passChecks(page,2);
 await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img').last()).toBeVisible();
 await next(page).click();await next(page).click();
 await expect(page.locator('.tc-guide-name')).toHaveText('Can you sign for this work?');
 const form=page.locator('form.tc-phone-guide'),pad=form.locator('.cos-signature-canvas');
 await expect(pad).toBeVisible();await expect(form.getByRole('radio',{name:'Type signature',exact:true})).toBeVisible();
 await snap(page,'svc-sign');
 await pad.scrollIntoViewIfNeeded();const box=await pad.boundingBox();await page.mouse.move(box.x+30,box.y+90);await page.mouse.down();await page.mouse.move(box.x+150,box.y+50,{steps:6});await page.mouse.move(box.x+240,box.y+120,{steps:6});await page.mouse.up();
 await next(page).click();await expect(page.locator('.tc-guide-name')).toHaveText('Ready to submit?');
 await form.getByRole('checkbox',{name:'I confirm this report is accurate',exact:true}).check();
 await page.getByRole('button',{name:'Sign & verify received equipment'}).click();
 await expect(page.getByText('Received by Service',{exact:true}).first()).toBeVisible();
 expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('accepted');
 expect(f.errors).toEqual([]);
});

test('Where is a unit? shows the last step of a handed-over unit',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{seedHandoff:true});await startHere(page);
 await page.getByRole('button',{name:'More tools'}).click();
 await page.getByRole('button',{name:/Find a unit/}).click();
 await page.getByRole('searchbox',{name:'Unit number'}).fill('001');
 const card=page.locator('.sh-unit').filter({hasText:'Sniper 001'});
 await expect(card).toContainText('Now: Checked out by');await expect(card).toContainText('waiting for them to check it and sign');
 await snap(page,'where-is-it');
});

test('IT cancels a handoff that went to the wrong tech: a reason and a signature, then the unit is free again',async({page})=>{
 await page.setViewportSize({width:390,height:844});f=await mountTransfers(page,{seedHandoff:true});await startHere(page);
 const board=page.locator('[data-cos-start-here]');
 await expect(board.locator('[data-sh-tile="waiting"] .sh-badge')).toHaveText('1');
 await board.getByRole('button',{name:/My handoffs/}).click();
 const card=page.locator('.tc-card').filter({hasText:'Sniper 001'});
 await expect(card.getByText('Awaiting Service verification',{exact:true})).toBeVisible();
 await card.getByRole('button',{name:'Cancel this handoff',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Cancel this handoff'})).toBeVisible();
 await expect(page.locator('.tc-expected')).toContainText('Sniper 001');
 await expect(board).toBeHidden();
 await next(page).click();await expect(said(page)).toContainText('Answer this question');
 expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('awaiting_service');
 await page.getByLabel('Why are you cancelling?',{exact:true}).fill('Sent to the wrong tech');
 await next(page).click();await phoneSign(page,'Synthetic IT');await snap(page,'it-cancel');
 await page.getByRole('button',{name:'Sign & cancel handoff',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Handoff cancelled'})).toBeVisible();
 await expect(page.locator('.tc-card').filter({hasText:'Sniper 001'}).getByText('Cancelled — history retained',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Cancel this handoff',exact:true})).toHaveCount(0);
 // the record is kept, the hold is gone, and nothing is left waiting
 expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('cancelled');
 expect((await f.db.query("select count(*)::int n from app_private.techcheck_transfer_events where kind='cancel' and snapshot->>'notes'='Sent to the wrong tech'")).rows[0].n).toBe(1);
 expect((await f.db.query('select count(*)::int n from app_private.techcheck_transfer_reservations')).rows[0].n).toBe(0);
 await page.getByRole('button',{name:'Back to Tech Check',exact:true}).click();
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
 const tick=page.getByRole('checkbox',{name:'I received this equipment as listed',exact:true}),yes=page.getByRole('button',{name:'Yes, all here',exact:true});
 await expect(yes).toBeVisible();await expect(tick).toHaveCount(1);await expect(page.getByLabel('Equipment photo 1',{exact:true})).toHaveCount(1);
 await page.getByRole('button',{name:'Something is different or missing',exact:true}).click();
 await expect(tick).toHaveCount(0);await expect(yes).toHaveCount(0);
 for(const name of ['Unit number 1','Exact SIM numbers (one per line; blank only when none) 1','Batteries / battery boxes on this unit 1','Additional parts (one per line: name | quantity) 1'])await expect(page.getByLabel(name,{exact:true})).toHaveValue('');
 await next(page).click();await expect(page.getByLabel('I did not receive this item',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Back',exact:true}).click();await page.getByRole('button',{name:'Receive this equipment as listed',exact:true}).click();
 await expect(yes).toBeVisible();await expect(yes).toHaveAttribute('aria-pressed','false');await expect(tick).not.toBeChecked();
 // nothing goes on until the list is answered
 await expect(next(page)).toBeHidden();
 expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('awaiting_service');
});

for(const withSim of [false,true])test('phone swap '+(withSim?'with':'without')+' SIM is saved to the signed handoff',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 f=await mountTransfers(page,{checkoutSimPolicy:true});
 await page.getByRole('button',{name:'Check Out / Hand Off',exact:true}).click();
 await page.getByRole('button',{name:'Swap a unit',exact:true}).click();await next(page).click();
 await page.getByRole('button',{name:'Synthetic Service',exact:true}).click();await next(page).click();
 await page.getByLabel('Select equipment').selectOption('sniper:001');await next(page).click();
 await next(page).click();await expect(said(page)).toContainText('Answer this question');
 await page.getByRole('button',{name:withSim?'Yes — a SIM is included':'No — no SIM is included',exact:true}).click();await next(page).click();
 const sim=page.locator('[data-transfer-field="simText"]:visible');
 if(withSim){
  await next(page).click();await expect(said(page)).toContainText('Enter the SIM number');await sim.fill('00123456789012345670');await next(page).click();
 }else await expect(sim).toHaveCount(0);
 await page.getByLabel('Batteries / battery boxes on this unit 1').fill('2');await next(page).click();await next(page).click();
 const count=await page.locator('[data-check]').count();expect(count).toBeGreaterThan(1);
 await passChecks(page,count);
 await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img')).toBeVisible();
 await next(page).click();await next(page).click();await phoneSign(page,'Synthetic IT');
 if(!withSim)await page.evaluate(()=>{fixture.loseResponse=true;});
 await page.getByRole('button',{name:'Sign & send handoff',exact:true}).click();
 if(!withSim){
  await expect(page.getByRole('button',{name:'Retry same submission'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Start over',exact:true})).toHaveCount(0);
  await page.reload();await page.getByRole('button',{name:'Check Out / Hand Off',exact:true}).click();
  await page.getByRole('button',{name:'Retry same submission'}).click();
 }
 await expect(page.getByRole('status').filter({hasText:'Awaiting Service verification'})).toBeVisible();
 const events=(await f.db.query("select snapshot from app_private.techcheck_transfer_events where kind='checkout'")).rows;
 expect(events).toHaveLength(1);expect(events[0].snapshot.checks._checkout_intent).toBe('swap');
 expect(events[0].snapshot.checks['sniper:001'].sim_included).toBe(withSim);
 expect(events[0].snapshot.actual[0].sims).toEqual(withSim?['00123456789012345670']:[]);
 expect(f.errors).toEqual([]);
});

test('IT inspects a returned truck unit one check at a time and signs the intake',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 f=await mountTransfers(page,{seedHandoff:true,handoffPurpose:'truck_replenishment'});
 const {id,revision,manifest}= (await f.db.query('select id,revision,manifest from app_private.techcheck_transfers')).rows[0];
 const {checks}= (await f.db.query("select snapshot->'checks' checks from app_private.techcheck_transfer_events where kind='checkout'")).rows[0];
 const args={p_request_id:crypto.randomUUID(),p_transfer_id:id,p_kind:'receipt',p_expected_revision:revision,p_service_actor:SERVICE,p_items:manifest,p_checks:checks,p_signature:{method:'typed',name:'Synthetic Service',confirmed:true},p_photos:[],p_notes:'',p_purpose:'truck_replenishment'};
 await f.run(SERVICE,'select submit_techcheck_transfer_v2('+Object.keys(args).map((key,i)=>key+' => $'+(i+1)).join(',')+')',Object.values(args));
 await page.getByRole('button',{name:'Reload handoffs',exact:true}).click();
 await page.getByRole('button',{name:'Check In / Return',exact:true}).click();await page.getByRole('button',{name:/Synthetic Service.*Sniper 001/}).click();
 await expect(page.locator('.tc-guide-name')).toHaveText('Is this the unit you are checking in?');await next(page).click();
 const count=await page.locator('[data-check]').count();expect(count).toBeGreaterThan(1);
 // each condition is a plain question with the same two answers Service has
 await expect(page.locator('.tc-guide-name')).toHaveText('Does the unit look OK? No damage?');
 await expect(page.locator('.tc-check-tiles.g-on').getByRole('button')).toHaveText(['Pass','Problem']);
 await passChecks(page,count);
 await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img')).toBeVisible();await next(page).click();
 await next(page).click();await phoneSign(page,'Synthetic IT');await page.getByRole('button',{name:'Sign & record return',exact:true}).click();
 await expect.poll(async()=>(await f.db.query("select count(*)::int n from app_private.techcheck_transfer_events where kind='return'")).rows[0].n).toBe(1);
 expect(f.errors).toEqual([]);
});
