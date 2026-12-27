import {test,expect} from '@playwright/test';
import {mountDesktopTransferForm,IT,SERVICE,passServiceChecks} from './helpers/transfer-fixture.mjs';

// Isolated synthetic rehearsal. All RPCs use the PGlite fixture, not COS/Supabase.
// Photographic and signature fields are explicit test fixtures, no physical proof.
const ticket='TEST-HELIOS-BROWSER';
const key='practice:helios-900';
const photo={name:'TEST-ONLY-synthetic-Helios.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=','base64')};
async function sign(page,name){
 await page.getByRole('radio',{name:'Type signature',exact:true}).check();
 await page.getByRole('textbox',{name:'Type your full name',exact:true}).fill(name);
 await page.getByRole('checkbox',{name:'I confirm this report is accurate',exact:true}).check();
}
async function syntheticActor(page,role,actor){
 await page.evaluate(async ({role,actor})=>{
   window.practiceDispose?.();document.querySelector('#practice-desk')?.remove();
   document.querySelector('#appView').hidden=true;
   fixture.role=role;fixture.actor=actor;
   const root=document.createElement('section');root.id='practice-desk';document.body.append(root);
   const {mountTransferDesk}=await import('/tech-checks/transfers/desk.js');
   window.practiceDispose=mountTransferDesk(root,TechCheckContext,{role});
 },{role,actor});
}
test('Helios 900 (synthetic) installation handoff practice: IT prep, Service signed acceptance and IT return (synthetic only)',async({page},info)=>{
 const f=await mountDesktopTransferForm(page);
 try {
  await page.evaluate(ticket=>{const banner=document.createElement('header');banner.textContent='TEST ONLY — '+ticket+' — SYNTHETIC EVIDENCE, NOT REAL EQUIPMENT';banner.style.cssText='padding:12px;background:#6b1221;color:white;font: bold 17px Arial;';document.body.prepend(banner);},ticket);
  await f.db.exec("insert into equipment_master values('practice:helios-900','900','Helios','Helios','Helios','Helios 900 (synthetic)','shop',now())");
  await page.getByRole('button',{name:'Reload handoffs',exact:true}).click();
  await page.getByRole('button',{name:'Check Out / Hand Off',exact:true}).click();
  await page.getByLabel('What is this equipment for?',{exact:true}).selectOption('installation');
  await page.getByLabel('Receiving Service technician').selectOption(SERVICE);
  await page.getByLabel('Select equipment').selectOption(key);
  await page.getByRole('button',{name:'Add unit to handoff'}).click();
  await expect(page.getByLabel('Unit number 1',{exact:true})).toHaveValue('900');
  await expect(page.getByText('Required installation package: 1 Helios battery box',{exact:true})).toBeVisible();
  await page.getByLabel('Batteries / battery boxes on this unit 1',{exact:true}).fill('1');
  await page.getByLabel('Additional parts (one per line: name | quantity) 1',{exact:true}).fill('N/A');
  await page.getByLabel('Transfer notes',{exact:true}).fill(ticket+' — isolated synthetic test only');
  await sign(page,'Synthetic IT');
  await page.getByRole('button',{name:'Sign & send handoff',exact:true}).click();
  await expect(page.locator('.tc-submit-error')).toContainText('Finish the required equipment check');
  for(const check of await page.locator('fieldset input[type=checkbox]').all())await check.check();
  await sign(page,'Synthetic IT');
  await page.getByRole('button',{name:'Sign & send handoff',exact:true}).click();
  await expect(page.locator('.tc-submit-error')).toContainText('required equipment photo');
  await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);
  await expect(page.locator('.tc-evidence img')).toBeVisible();
  await sign(page,'Synthetic IT');
  await page.getByRole('button',{name:'Sign & send handoff',exact:true}).click();
  await expect(page.getByText('Awaiting Service verification',{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath('TEST-ONLY-Helios-900-IT-released.png'),fullPage:true});
  let events=(await f.db.query("select kind,actor_id,snapshot from app_private.techcheck_transfer_events order by signed_at")).rows;
  expect(events).toHaveLength(1);expect(events[0].kind).toBe('checkout');expect(events[0].actor_id).toBe(IT);
  expect(events[0].snapshot.actual[0].equipment_key).toBe(key);
  expect(events[0].snapshot.actual[0].battery_configuration).toBe('helios_battery_box');
  await syntheticActor(page,'service',SERVICE);
  const svc=page.locator('#practice-desk');
  await svc.getByRole('button',{name:'Verify equipment received',exact:true}).click();
  await svc.getByRole('checkbox',{name:'I received this equipment as listed',exact:true}).check();
  await passServiceChecks(page);
  await svc.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);
  await expect(svc.locator('.tc-evidence img').last()).toBeVisible();
  await svc.getByLabel('Transfer notes',{exact:true}).fill(ticket+' — isolated synthetic receipt');
  await sign(svc,'Synthetic Service');
  await svc.getByRole('button',{name:'Sign & verify received equipment',exact:true}).click();
  await expect(svc.getByText('Received by Service',{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath('TEST-ONLY-Helios-900-Service-received.png'),fullPage:true});
  events=(await f.db.query("select kind,actor_id,snapshot from app_private.techcheck_transfer_events order by signed_at")).rows;
  expect(events).toHaveLength(2);expect(events[1].kind).toBe('receipt');expect(events[1].actor_id).toBe(SERVICE);
  expect(events[1].snapshot.checks[key]).toEqual({number_matches:true,no_damage:true});
  await syntheticActor(page,'it',IT);
  const it=page.locator('#practice-desk');
  await it.getByRole('button',{name:'Check in this handoff',exact:true}).click();
  await sign(it,'Synthetic IT');
  await it.getByRole('button',{name:'Sign & record return',exact:true}).click();
  await expect(it.locator('.tc-submit-error')).toContainText('Complete Does the unit look OK');
  for(const choice of await it.locator('select.tc-two-select').all())await choice.selectOption('true');
  await it.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);
  await expect(it.locator('.tc-evidence img').last()).toBeVisible();
  await it.getByLabel('Transfer notes',{exact:true}).fill(ticket+' — isolated synthetic return');
  await sign(it,'Synthetic IT');
  await it.getByRole('button',{name:'Sign & record return',exact:true}).click();
  await expect(it.getByText('Returned — inventory review required',{exact:true})).toBeVisible();
  await page.screenshot({path:info.outputPath('TEST-ONLY-Helios-900-returned-review.png'),fullPage:true});
  const [transfer]=(await f.db.query('select state,revision,manifest from app_private.techcheck_transfers')).rows;
  expect(transfer.state).toBe('returned_review');expect(transfer.manifest[0].equipment_key).toBe(key);
  expect((await f.db.query('select kind from app_private.techcheck_transfer_events order by signed_at')).rows.map(x=>x.kind)).toEqual(['checkout','receipt','return']);
  expect((await f.db.query('select tracker_state from equipment_master where equipment_key=$1',[key])).rows[0].tracker_state).toBe('shop');
  expect(f.errors).toEqual([]);expect(f.unexpected).toEqual([]);
 } finally {await f.close();}
});
