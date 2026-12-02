import {test,expect} from '@playwright/test';
import {mountTransfers,IT,SERVICE} from './helpers/transfer-fixture.mjs';

for(const [width,purpose] of [[390,'truck_replenishment'],[1280,'installation']]){
 test('same-number checkout and recovered Ranger at '+width,async({page})=>{
  await page.setViewportSize({width,height:844});
  const f=await mountTransfers(page);
  try{
   for(const family of ['Ranger','Spotter'])await f.db.query('insert into equipment_master values($1,$2,$3,$3,$3,$4,\'shop\',now())',[family.toLowerCase()+':023','023',family,family+' 023']);
   await page.reload();
   const open=async()=>{
    if(width>600)await page.frameLocator('#cosITDailyFrame').getByRole('button',{name:'Tech Check',exact:true}).click();
    await page.getByRole('button',{name:'Check Out / Hand Off',exact:true}).click();
   };
   await open();await page.getByLabel('What is this equipment for?').selectOption(purpose);
   await page.getByLabel('Receiving Service technician').selectOption(SERVICE);
   for(const family of ['Ranger','Spotter']){
    await page.getByLabel('Select equipment').selectOption(family.toLowerCase()+':023');
    await page.getByRole('button',{name:'Add unit to handoff'}).click();
   }
   const ranger=page.locator('fieldset').filter({has:page.getByText('Ranger 023',{exact:true})});
   const spotter=page.locator('fieldset').filter({has:page.getByText('Spotter 023',{exact:true})});
   await expect(spotter.getByRole('checkbox',{name:/programmed.*Alibi/i})).toHaveCount(1);
   const key=IT+':checkout:new';
   const savedId=await page.evaluate(async key=>{
    const {deviceDraft}=await import('/tech-checks/transfers/client.js');const d=await deviceDraft(key);
    d.items[0].workflow_type='Spotter';d.items[0].checks={power_ok:true,unit_programmed_ok:true};
    d.items[1].checks={power_ok:true};d.signature.confirmed=true;d.notes='keep fixture notes';
    d.guided=true;d.gstep='u0-checks';await deviceDraft(key,d);return d.id;
   },key);
   await page.reload();await open();
   await expect(page.getByText(/saved checklist did not match/)).toBeVisible();
   await page.getByLabel('Unit family / name 1',{exact:true}).fill('Spotter');
   if(purpose==='installation')await page.getByLabel('Batteries / battery boxes on this unit 1').fill('1');
   await page.getByRole('button',{name:'Next ›',exact:true}).click();
   await expect(page.getByRole('alert')).toContainText('You selected Ranger 023');
   await page.getByLabel('Unit family / name 1',{exact:true}).fill('Ranger');
   await page.getByRole('button',{name:'Next ›',exact:true}).click();
   await expect(page.locator('.tc-guide-name')).toHaveText('Ranger 023 — checks');
   await expect(ranger.getByRole('checkbox',{name:/MPPT/i}).first()).toBeVisible();
   await expect(ranger.getByRole('checkbox',{name:/programmed.*Alibi/i})).toHaveCount(0);
   await expect(ranger.getByRole('checkbox',{checked:true})).toHaveCount(0);
   const d=await page.evaluate(async key=>(await import('/tech-checks/transfers/client.js')).deviceDraft(key),key);
   expect(d.id).toBe(savedId);expect(d.notes).toBe('keep fixture notes');expect(d.items[1].checks.power_ok).toBe(true);expect(d.signature.confirmed).toBe(false);
   await page.evaluate(async key=>{
    const {deviceDraft}=await import('/tech-checks/transfers/client.js');const d=await deviceDraft(key);
    d.items[0].workflow_type='Spotter';d.request={p_request_id:d.id};await deviceDraft(key,d);
   },key);
   await page.reload();await open();
   await expect(page.getByRole('heading',{name:'Verify this handoff before retrying'})).toBeVisible();
   await expect(page.getByRole('button',{name:'Retry same submission'})).toHaveCount(0);
   expect((await f.db.query('select count(*)::int n from app_private.techcheck_transfer_events')).rows[0].n).toBe(0);
  }finally{await f.close();}
 });
}
