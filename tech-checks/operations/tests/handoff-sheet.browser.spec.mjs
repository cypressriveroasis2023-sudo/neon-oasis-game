import {test,expect} from '@playwright/test';
import {mountTransfers} from './helpers/transfer-fixture.mjs';

// The two sides of the handoff sheet, driven through the real phone questions.
// The fixture executes the signed handoff and custody rules in a disposable database.
const photo={name:'unit.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=','base64')};
const SIM='89852350825066019344';
const NOTE_OK='This note is only information — the equipment is ready';
let f;
test.afterEach(async()=>{await f?.close();f=null;});
test.beforeEach(async({page})=>{
  const viewport=page.viewportSize();
  if(!viewport||viewport.width>900)await page.setViewportSize({width:390,height:844});
});
const button=(page,name)=>page.getByRole('button',{name,exact:true});
const next=page=>button(page,'Next').click();
const title=page=>page.locator('.tc-guide-name');
const error=page=>page.locator('[data-transfer-submit-error]');
const stepNumber=text=>Number(/Step (\d+) of/.exec(text||'')?.[1]);
const receiptRows=async()=> (await f.db.query("select snapshot from app_private.techcheck_transfer_events where kind='receipt'")).rows;

async function stockUnit(page,{currentPolicy=false}={}){
  await button(page,'Check Out / Hand Off').click();
  await expect(title(page)).toHaveText('What is this unit for?');
  await expect(button(page,currentPolicy?'New install':'Installation')).toBeVisible();
  if(currentPolicy)await expect(button(page,'Swap a unit')).toBeVisible();
  await button(page,currentPolicy?'Service truck stock':'Truck replenishment').click();
  await next(page);
  await button(page,'Synthetic Service').click();
  await next(page);
  await page.getByLabel('Select equipment',{exact:true}).selectOption('sniper:001');
  await expect(page.locator('.tc-phone-context')).toContainText('Sniper 001');
  await next(page);
}
async function openReceipt(page,purpose='truck_replenishment'){
  f=await mountTransfers(page,{role:'service',seedHandoff:true,handoffPurpose:purpose});
  await expect(page.getByText('Equipment received from IT').first()).toBeVisible();
  await button(page,'Verify equipment received').click();
  await expect(title(page)).toHaveText('Did you get everything IT sent?');
}
// One tap: everything IT sent is here, and the next step comes by itself. The form's own tick is what is saved.
async function asListed(page){
  const at=stepNumber(await page.locator('.tc-guide-count').textContent());
  await expect(page.locator('.tc-list-tiles.g-on').getByRole('button')).toHaveText(['Yes, all here','Something is different or missing']);
  await expect(button(page,'Next')).toBeHidden();
  await button(page,'Yes, all here').click();
  await expect(page.locator('.tc-guide-count')).toHaveText(new RegExp('^Step '+(at+1)+' of '));
  await expect(page.locator('[data-transfer-field="receivedAsListed"]')).toBeChecked();
}
async function serviceChecks(page,{firstProblem=false,checkBlank=false}={}){
  const picks=page.locator('select[data-service-check]');
  const total=await picks.count();
  // what eyes can see: the right unit and no damage. IT's bench list is IT's own.
  expect(total).toBe(2);
  await expect(page.getByText(/Monitoring Center|plugged into 120V/)).toHaveCount(0);
  await expect(picks.first().locator('option')).toHaveText(['Choose Pass or Problem','Pass','Problem']);
  for(let i=0;i<total;i++){
    // the check's own question is the heading; a tap on Pass or Problem answers it and the next step comes by itself
    await expect(title(page)).toHaveText(/\?$/);await expect(title(page)).not.toHaveText('How did this check go?');
    const at=stepNumber(await page.locator('.tc-guide-count').textContent());
    const pass=button(page,'Pass'),problem=button(page,'Problem');
    await expect(pass).toHaveCount(1);await expect(problem).toHaveCount(1);
    await expect(button(page,'Next')).toBeHidden();
    if(i===0&&checkBlank){
      await expect(button(page,'Sign & confirm received')).toBeHidden();
      expect(await receiptRows()).toHaveLength(0);
    }
    const answer=i===0&&firstProblem?problem:pass;
    await answer.click();await expect(page.locator('.tc-guide-count')).toHaveText(new RegExp('^Step '+(at+1)+' of '));
  }
}
async function takePhoto(page){
  await expect(title(page)).toHaveText('Can you photograph this unit?');
  await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);
  await expect(page.locator('.tc-evidence:not(.tc-original-evidence) img').last()).toBeVisible();
  await next(page);
}
async function note(page,text){
  await expect(title(page)).toHaveText('Anything to note?');
  const field=page.getByLabel('Transfer notes',{exact:true});
  if(!await field.isVisible())await page.getByText('Add a note (optional)',{exact:true}).click();
  await field.fill(text);await next(page);
}
async function confirmNote(page,warning){
  await expect(title(page)).toHaveText('Is the equipment ready?');
  await expect(page.locator('[data-note-ready]')).toContainText(warning);
  await next(page);await expect(error(page)).toContainText('Correct the note or confirm');
  await page.getByRole('checkbox',{name:NOTE_OK,exact:true}).check();await next(page);
}
async function reviewSignature(page,name,submit){
  await expect(title(page)).toHaveText('Can you sign for this work?');
  await expect(button(page,submit)).toBeHidden();
  await page.getByRole('radio',{name:'Type signature',exact:true}).check();
  await page.getByRole('textbox',{name:'Type your full name',exact:true}).fill(name);await next(page);
  await expect(title(page)).toHaveText('Ready to submit?');
  await page.getByRole('checkbox',{name:'I confirm this report is accurate',exact:true}).check();
  await expect(button(page,submit)).toBeVisible();
}

test('page 1 (IT): every step on the sheet works as written',async({page})=>{
  f=await mountTransfers(page); // Legacy policy: a SIM actually issued with truck stock can still be recorded.
  await f.db.query("insert into app_private.sim_drawer(sim_number,carrier) values($1,'Smart SIM 2.0')",[SIM]);
  await page.reload();await stockUnit(page);
  await expect(title(page)).toHaveText('Which SIM goes with this unit?');
  await page.getByLabel('Pick a SIM from the drawer 1',{exact:true}).selectOption(SIM);
  await expect(page.locator('[data-transfer-field="simText"]:visible')).toHaveValue(SIM);await next(page);
  await page.getByLabel('Additional parts (one per line: name | quantity) 1',{exact:true}).fill('N/A');await next(page);
  const total=await page.locator('[data-check]').count();expect(total).toBeGreaterThan(3);
  for(let i=0;i<total;i++){
    // the check's own question is the heading; Pass answers it and the next step comes by itself
    await expect(title(page)).toHaveText(/\?$/);await expect(title(page)).not.toHaveText('Does this check pass?');
    const at=stepNumber(await page.locator('.tc-guide-count').textContent());
    const tiles=page.locator('.tc-check-tiles.g-on');await expect(tiles.getByRole('button')).toHaveText(['Pass','Not yet']);
    await expect(button(page,'Next')).toBeHidden();
    if(i===0){
      // a check that does not pass cannot be skipped: Not yet stays on it, and nothing is saved as a handoff
      await tiles.getByRole('button',{name:'Not yet',exact:true}).click();
      await expect(page.locator('.tc-check-hold:visible')).toContainText('Fix it first');
      await expect(button(page,'Next')).toBeHidden();await expect(page.locator('.tc-guide-count')).toHaveText(new RegExp('^Step '+at+' of '));
      expect((await f.db.query('select * from app_private.techcheck_transfers')).rows).toHaveLength(0);
    }
    await tiles.getByRole('button',{name:'Pass',exact:true}).click();await expect(page.locator('.tc-guide-count')).toHaveText(new RegExp('^Step '+(at+1)+' of '));
  }
  await takePhoto(page);await note(page,'Need semitry sim.');
  await confirmNote(page,'Your note says something is still needed');
  const submit='Sign & send handoff';await reviewSignature(page,'Synthetic IT',submit);
  expect((await f.db.query('select * from app_private.techcheck_transfers')).rows).toHaveLength(0);
  await button(page,submit).click();
  await expect(page.getByText('Awaiting Service verification',{exact:true}).first()).toBeVisible();
  expect((await f.db.query('select status,location from app_private.sim_drawer where sim_number=$1',[SIM])).rows[0]).toEqual({status:'in_unit',location:'Sniper 001 → Synthetic Service'});
});

test('page 1 (IT): an empty SIM drawer says to ask James',async({page})=>{
  f=await mountTransfers(page,{checkoutSimPolicy:true});await stockUnit(page,{currentPolicy:true});
  await expect(title(page)).toHaveText('Are any extra parts included?');
  await button(page,'Include a SIM (optional)').click();
  await expect(title(page)).toHaveText('Which SIM goes with this unit?');
  await expect(page.getByLabel('Pick a SIM from the drawer 1',{exact:true}).locator('option').first()).toHaveText('The SIM drawer is empty — ask James to add cards');
});

test('page 2 (Service): received as listed — every step on the sheet works as written',async({page})=>{
  await openReceipt(page);await asListed(page);await serviceChecks(page,{checkBlank:true});
  await expect(title(page)).toHaveText('Anything to note?');await next(page);
  const submit='Sign & confirm received';await reviewSignature(page,'Synthetic Service',submit);
  expect(await receiptRows()).toHaveLength(0);
  await button(page,submit).click();await expect(page.getByText('Received by Service',{exact:true}).first()).toBeVisible();
  expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('accepted');
});

test('page 2 (Service): a Problem needs a note and goes to review; sign once',async({page})=>{
  await openReceipt(page);await asListed(page);await serviceChecks(page,{firstProblem:true});
  await expect(page.getByText('You marked a Problem. Take a photo that shows it.',{exact:true})).toBeVisible();
  await next(page);await expect(error(page)).toContainText('Take the required photo');
  expect(await receiptRows()).toHaveLength(0);
  await takePhoto(page);await next(page);await expect(error(page)).toContainText('Describe the problem');
  await note(page,'Will not power on.');
  const submit='Sign & confirm received';await reviewSignature(page,'Synthetic Service',submit);await button(page,submit).click();
  await expect(page.getByRole('region',{name:'Saved Service receipt'})).toContainText('Receipt saved — needs review');
  await expect(button(page,'Verify equipment received')).toHaveCount(0);
  expect(await receiptRows()).toHaveLength(1);
  expect((await f.db.query('select state from app_private.techcheck_transfers')).rows[0].state).toBe('discrepancy');
});

test('page 2 (Service): note says something is wrong but every check passed',async({page})=>{
  await openReceipt(page);await asListed(page);await serviceChecks(page);await note(page,'Missing the SD card');
  await confirmNote(page,'Your note says something is wrong or missing');expect(await receiptRows()).toHaveLength(0);
  const submit='Sign & confirm received';await reviewSignature(page,'Synthetic Service',submit);await button(page,submit).click();
  await expect(page.getByText('Received by Service',{exact:true}).first()).toBeVisible();
});

test('page 2 (Service): something different or missing — unit type list, photo, did-not-receive',async({page})=>{
  await openReceipt(page);await button(page,'Something is different or missing').click();await next(page);
  await expect(page.getByRole('checkbox',{name:'I did not receive this item',exact:true})).toBeVisible();await next(page);
  const family=page.getByLabel('Unit family / name 1',{exact:true});
  await expect(family.locator('option')).toHaveText(['Choose the unit type','Sniper','Ranger','Spotter','Solar Spotter','Recon 2','Helios','Something else (type it)']);
  await family.selectOption({label:'Sniper'});await next(page);
  await page.getByLabel('Unit number 1',{exact:true}).fill('002');await next(page);
  await page.locator('[data-transfer-field="simText"]:visible').fill('00123456789012345670');await next(page);
  await page.getByLabel('Additional parts (one per line: name | quantity) 1',{exact:true}).fill('N/A');await next(page);
  await serviceChecks(page);await next(page);await expect(error(page)).toContainText('Take the required photo');
  expect(await receiptRows()).toHaveLength(0);
  await takePhoto(page);await next(page);
  const submit='Sign & confirm received';await reviewSignature(page,'Synthetic Service',submit);await button(page,submit).click();
  await expect(page.getByRole('region',{name:'Saved Service receipt'})).toContainText('Receipt saved — needs review');
  const [event]=await receiptRows();expect(event.snapshot.differences.map(d=>d.field)).toContain('unit_tag');
});

test('page 2 (Service): installs use Sign & verify received equipment',async({page})=>{
  await openReceipt(page,'installation');await asListed(page);await serviceChecks(page);await takePhoto(page);await next(page);
  await reviewSignature(page,'Synthetic Service','Sign & verify received equipment');
  expect(await receiptRows()).toHaveLength(0);
});
