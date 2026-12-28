import {test,expect} from '@playwright/test';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';
const returnPhoto={name:'unit.jpg',mimeType:'image/jpeg',buffer:Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAwAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDiqKKK8A/WwooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAP/9k=','base64')};
// A return now needs at least one photo, from Service and from IT.
async function addPhoto(page){const before=await page.getByText(/photo\(s\) in this draft/).first().textContent().catch(()=>'');await page.getByLabel('Add equipment photos',{exact:true}).setInputFiles(returnPhoto);await expect(page.getByText(/[1-8] photo\(s\) in this draft/).first()).toBeVisible().catch(async e=>{const said=await page.locator('.cos-ticketfree-status').allTextContents().catch(()=>[]);throw new Error('Photo was not added. Page said: '+JSON.stringify(said)+'\n'+e.message);});}
async function setup(page){
 await mountServiceBasics(page);
 await page.evaluate(()=>{
  const db=TechCheckContext.db,original=db.rpc;
  window.returnFixture={calls:[],returns:[],receipts:{},loseOnce:false,failRead:false,hold:false,truck:[
   {family:'Ranger',unit_tag:'002',equipment_key:'ranger:002',status:'assigned'},
   {family:'Sniper',unit_tag:'001',equipment_key:null,status:'assigned'},
   {family:'Solar Spotter',unit_tag:'005',equipment_key:'solar_spotter:005',status:'assigned'},
   {family:'Spotter',unit_tag:'003',equipment_key:null,status:'assigned'}]};
  db.rpc=async(name,args={})=>{
   const f=returnFixture;if(name==='cos_verified_fleet_capabilities_v1')return {data:{fleetRead:false}};
   if(!name.includes('ticketfree'))return original(name,args);f.calls.push({name,args:structuredClone(args)});
   if(name==='techcheck_ticketfree_context_v1'){
    if(f.hold)await new Promise(resolve=>f.release=resolve);if(f.failRead)return {error:{code:'P0001',message:'Saved return queue unavailable.'}};
    return {data:{version:1,actor_id:fixture.actor,role:fixture.role,pending_count:f.returns.filter(r=>r.state==='waiting_it').length,truck:structuredClone(f.truck),
     equipment:[...Array.from({length:140},(_,n)=>({family:'Recon',unit_tag:String(n).padStart(3,'0'),name:'Recon '+String(n).padStart(3,'0'),equipment_key:'recon:'+n})),
      {family:'Sniper',unit_tag:'176',name:'Sniper 176',equipment_key:'sniper:176'},
      {family:'Spotter',unit_tag:'257HDC2',name:'Spotter 257HDC2',equipment_key:'spotter:257HDC2'},
      {family:'Ranger',unit_tag:'002',name:'Ranger 002',equipment_key:'ranger:002'},
      {family:'Solar Spotter',unit_tag:'005',name:'Solar Spotter 005',equipment_key:'solar_spotter:005'}].map(e=>({...e,name:f.names?.[e.equipment_key]||e.name})),returns:structuredClone(f.returns)}};
   }
   if(name==='submit_techcheck_ticketfree_return_batch_v1'){
    for(const i of args.p_items)if(!f.receipts[i.request_id]){
     const key=i.returned_key,truck=f.truck.find(t=>key?t.equipment_key===key:t.family===i.unlinked_family&&t.unit_tag===i.unlinked_tag);
     const family=truck?.family||i.unlinked_family||(key.startsWith('sniper:')?'Sniper':'Spotter'),tag=truck?.unit_tag||i.unlinked_tag||key.split(':')[1];
     f.returns.push({id:i.request_id,service_tech_name:'Synthetic Service',family,unit_tag:tag,returned_key:key,identity_state:key?'matched':'needs_review',used_key:i.used_key,used_family:'Ranger',used_tag:'002',source_mode:i.used_key?'swap':truck?'truck_return':'field_return',notes:i.notes,photos:i.photos,state:'waiting_it',revision:1,submitted_at:new Date().toISOString()});
     f.receipts[i.request_id]={request_id:i.request_id,return_id:i.request_id,state:'waiting_it',revision:1};
     if(truck)truck.status='used_restock_due';if(i.used_key){const u=f.truck.find(t=>t.equipment_key===i.used_key);if(u)u.status='used_restock_due';}
    }
    if(f.loseOnce){f.loseOnce=false;return {error:{message:'Connection lost after saving'}};}
    return {data:{version:1,results:args.p_items.map(i=>f.receipts[i.request_id])}};
   }
   if(name.startsWith('receive_techcheck_ticketfree_')){
    const r=f.returns.find(r=>r.id===args.p_return_id);r.state=args.p_disposition==='review'?'identity_review':args.p_disposition==='ready'?'checked_in':'repair';r.revision=2;r.received_at=new Date().toISOString();r.it_tech_name='Synthetic IT';r.intake_notes=args.p_notes;
    return {data:{request_id:args.p_request_id,return_id:r.id,state:r.state,revision:2}};
   }
   throw new Error('Unexpected ticket-free call '+name);
  };
 });
 await expect(page.locator('[data-cos-ticketfree-returns]')).toHaveCount(1);
}
async function open(page){await page.getByRole('button',{name:'Equipment swaps & returns',exact:true}).click();await expect(page.getByRole('heading',{name:'What are you doing?'})).toBeVisible();}
async function chooseUsed(page,name='Ranger 002',index=0){await page.getByRole('button',{name:/^I installed from my truck:/}).nth(index).click();await page.getByRole('button',{name:'Select '+name,exact:true}).click();}
async function chooseReturn(page,name='Spotter 257HDC2',index=0){await page.getByRole('button',{name:/^I am bringing back:/}).nth(index).click();await page.getByRole('searchbox',{name:'Search equipment'}).fill(name);await page.getByRole('button',{name:'Select '+name,exact:true}).click();}
async function swap(page){await open(page);await page.getByRole('button',{name:'Swap equipment',exact:true}).click();await chooseUsed(page);await chooseReturn(page);}
async function pickup(page){await open(page);await page.getByRole('button',{name:'Pick up equipment',exact:true}).click();await chooseReturn(page);}
async function asIT(page){await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();await page.evaluate(async()=>{setIdentity('it');show('it');await import('/tech-checks/it-daily-host.js');});await page.getByRole('button',{name:/Returned by Service.*Check In/}).click();}
// One set of words with the handoff desk: each condition is a plain question, answered Pass or Problem.
const checks=['Does the unit look OK? No damage?','Are the mounts and accessories all there?','Are the batteries OK?','Are the SD cards OK?','Do the camera and electronics work?','Does it power on and run?'];
async function intake(page,disposition='ready'){for(const label of checks)await page.getByRole('combobox',{name:label,exact:true}).selectOption('true');await page.getByRole('checkbox',{name:'I have physically received and verified this unit.'}).check();await page.getByRole('combobox',{name:'Inventory destination'}).selectOption(disposition);}
const writes=()=>returnFixture.calls.filter(c=>c.name==='submit_techcheck_ticketfree_return_batch_v1');

// Preserve the existing full-width contracts as well as the phone-specific tests below.
test.describe('Full-width equipment returns',()=>{
test.use({viewport:{width:1024,height:900}});
test('approved Service home has two big choices and a quiet unused return, with no inventory grid or filters',async({page},info)=>{
 await setup(page);await open(page);
 for(const name of ['Swap equipment','Pick up equipment']){const b=page.getByRole('button',{name,exact:true});await expect(b).toBeVisible();expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(150);}
 await expect(page.getByRole('button',{name:'Return unused equipment',exact:true})).toBeVisible();
 await expect(page.getByRole('searchbox')).toHaveCount(0);await expect(page.getByRole('checkbox')).toHaveCount(0);await expect(page.getByRole('group',{name:'Equipment family'})).toHaveCount(0);
 expect(await page.evaluate(writes)).toHaveLength(0);await page.screenshot({path:info.outputPath('approved-service-home.png'),fullPage:true});
});

test('approved swap form pairs two large selections and IT receives one clear receipt card',async({page},info)=>{
 await setup(page);await swap(page);
 await expect(page.getByRole('heading',{name:'Record a swap'})).toBeVisible();await expect(page.getByText('Ranger 002 leaves truck stock',{exact:true})).toBeVisible();
 await expect(page.getByLabel('Notes',{exact:true})).not.toBeVisible();expect(await page.evaluate(writes)).toHaveLength(0);
 await page.screenshot({path:info.outputPath('approved-swap-form.png'),fullPage:true});
 await addPhoto(page);await page.getByRole('button',{name:'Save swap',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
 expect(await page.evaluate(()=>returnFixture.returns[0].used_key)).toBe('ranger:002');expect(await page.evaluate(()=>returnFixture.truck.find(t=>t.equipment_key==='ranger:002').status)).toBe('used_restock_due');
 await asIT(page);await expect(page.getByRole('heading',{name:'Equipment coming back'})).toBeVisible();await expect(page.getByText('Return from swap',{exact:true})).toBeVisible();await expect(page.getByText('Installed: Ranger 002',{exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Receive & inspect',exact:true})).toHaveCount(1);await page.screenshot({path:info.outputPath('approved-it-return-card.png'),fullPage:true});
 await page.getByRole('button',{name:'Receive & inspect',exact:true}).click();await addPhoto(page);await page.getByRole('button',{name:'Complete IT check-in'}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('physically received');
 await intake(page);await addPhoto(page);await page.getByRole('button',{name:'Complete IT check-in'}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('Checked in — Ready inventory');
});

test('pickup uses one unit selection and never consumes truck stock',async({page})=>{
 await setup(page);await pickup(page);await expect(page.getByRole('button',{name:/^I installed from my truck:/})).toHaveCount(0);
 await addPhoto(page);await page.getByRole('button',{name:'Save pickup',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
 expect(await page.evaluate(()=>returnFixture.truck.every(t=>t.status==='assigned'))).toBe(true);expect(await page.evaluate(()=>returnFixture.returns[0].source_mode)).toBe('field_return');
 await asIT(page);await expect(page.getByText('Pickup from site',{exact:true})).toBeVisible();
});

test('unused return keeps all four truck entries returnable, including unmatched IDs',async({page})=>{
 await setup(page);await open(page);await page.getByRole('button',{name:'Return unused equipment',exact:true}).click();
 for(const name of ['Ranger 002','Sniper 001','Solar Spotter 005','Spotter 003'])await expect(page.getByRole('checkbox',{name:'Return '+name,exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'Select all truck equipment'}).click();await addPhoto(page);await page.getByRole('button',{name:'Save return',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('4 unit(s) sent');
 const calls=await page.evaluate(writes);expect(calls).toHaveLength(1);expect(calls[0].args.p_items).toHaveLength(4);expect(calls[0].args).not.toHaveProperty('p_ticket_no');
 await asIT(page);await expect(page.getByRole('button',{name:'Receive & inspect',exact:true})).toHaveCount(4);
});

test('unit chooser searches all families beyond row 100 and preserves exact suffix identities',async({page})=>{
 await setup(page);await open(page);await page.getByRole('button',{name:'Pick up equipment',exact:true}).click();await page.getByRole('button',{name:/^I am bringing back:/}).click();
 await expect(page.getByText('1–12 of 142',{exact:true})).toBeVisible();await page.getByRole('searchbox',{name:'Search equipment'}).fill('257HDC2');await expect(page.getByRole('button',{name:'Select Spotter 257HDC2',exact:true})).toBeVisible();
 await page.getByRole('searchbox').fill('Sniper 176');await page.getByRole('button',{name:'Select Sniper 176',exact:true}).click();await expect(page.getByRole('button',{name:'I am bringing back: Sniper 176',exact:true})).toBeVisible();
});

test('saving a swap without its installed unit is explicit and performs no write',async({page})=>{
 await setup(page);await open(page);await page.getByRole('button',{name:'Swap equipment',exact:true}).click();await chooseReturn(page);
 await addPhoto(page);await page.getByRole('button',{name:'Save swap',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('Select the equipment used from your truck');expect(await page.evaluate(writes)).toHaveLength(0);
 await chooseUsed(page);await addPhoto(page);await page.getByRole('button',{name:'Save swap',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
});

test('installed choice is own truck only, holds unknown IDs, and removes used stock after save',async({page})=>{
 await setup(page);await open(page);await page.getByRole('button',{name:'Swap equipment',exact:true}).click();await page.getByRole('button',{name:/^I installed from my truck:/}).click();
 await expect(page.getByRole('button',{name:'Select Sniper 001',exact:true})).toBeDisabled();await expect(page.getByRole('button',{name:'Select Sniper 176',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Select Ranger 002',exact:true}).click();await chooseReturn(page);await addPhoto(page);await page.getByRole('button',{name:'Save swap',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
 await page.getByRole('button',{name:'Swap equipment',exact:true}).click();await page.getByRole('button',{name:/^I installed from my truck:/}).click();await expect(page.getByRole('button',{name:'Select Ranger 002',exact:true})).toHaveCount(0);
});

test('multiple pickups remain one atomic batch with individual IT receipts',async({page})=>{
 await setup(page);await pickup(page);await page.getByText('Notes & more',{exact:true}).click();await page.getByRole('button',{name:'Add another unit',exact:true}).click();await page.getByRole('searchbox').fill('Sniper 176');await page.getByRole('button',{name:'Select Sniper 176',exact:true}).click();
 await addPhoto(page);await page.getByRole('button',{name:'Save pickup',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('2 unit(s) sent');expect(await page.evaluate(writes)).toHaveLength(1);expect(await page.evaluate(()=>returnFixture.truck.every(t=>t.status==='assigned'))).toBe(true);
});

test('multiple swaps pair different truck units and never reuse one replacement',async({page})=>{
 await setup(page);await swap(page);await page.getByText('Notes & more',{exact:true}).click();await page.getByRole('button',{name:'Add another swap',exact:true}).click();await page.getByRole('searchbox').fill('Sniper 176');await page.getByRole('button',{name:'Select Sniper 176',exact:true}).click();
 await page.getByRole('button',{name:/^I installed from my truck:/}).nth(1).click();await expect(page.getByRole('button',{name:'Select Ranger 002',exact:true})).toBeDisabled();await page.getByRole('button',{name:'Select Solar Spotter 005',exact:true}).click();
 await addPhoto(page);await page.getByRole('button',{name:'Save swap',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('2 unit(s) sent');expect(await page.evaluate(()=>returnFixture.returns.map(r=>r.used_key))).toEqual(['ranger:002','solar_spotter:005']);
});

test('unmatched truck equipment goes to IT identity review and never silently becomes Ready',async({page})=>{
 await setup(page);await open(page);await page.getByRole('button',{name:'Return unused equipment',exact:true}).click();await page.getByRole('checkbox',{name:'Return Sniper 001',exact:true}).check();await addPhoto(page);await page.getByRole('button',{name:'Save return',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
 await asIT(page);await page.getByRole('button',{name:'Receive & inspect',exact:true}).click();await expect(page.getByRole('combobox',{name:'Inventory destination'}).locator('option')).toHaveCount(1);await intake(page,'review');await addPhoto(page);await page.getByRole('button',{name:'Complete IT check-in'}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('Received — Unit ID review');
});

test('failed inspection remains repair-held and requires an explanation',async({page})=>{
 await setup(page);await pickup(page);await addPhoto(page);await page.getByRole('button',{name:'Save pickup',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');await asIT(page);await page.getByRole('button',{name:'Receive & inspect',exact:true}).click();await intake(page);
 await page.getByRole('combobox',{name:checks[5],exact:true}).selectOption('false');await addPhoto(page);await page.getByRole('button',{name:'Complete IT check-in'}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('must go to repair');await page.getByRole('combobox',{name:'Inventory destination'}).selectOption('repair');await addPhoto(page);await page.getByRole('button',{name:'Complete IT check-in'}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('Describe');await page.getByLabel('Notes',{exact:true}).fill('Power failure');await addPhoto(page);await page.getByRole('button',{name:'Complete IT check-in'}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('Needs repair');
});

test('lost save response retains original IDs and retries from the simple screen once',async({page})=>{
 await setup(page);await swap(page);await page.evaluate(()=>returnFixture.loseOnce=true);await addPhoto(page);await page.getByRole('button',{name:'Save swap',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('same request is retained');await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
 await page.getByRole('button',{name:'Equipment swaps & returns',exact:true}).click();await expect(page.getByRole('heading',{name:'Verify saved return'})).toBeVisible();await expect(page.getByRole('button',{name:/^Start over/})).toHaveCount(0);await page.getByRole('button',{name:'Retry saved returns',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
 const calls=await page.evaluate(writes);expect(calls).toHaveLength(2);expect(calls[0].args).toEqual(calls[1].args);expect(await page.evaluate(()=>returnFixture.returns.length)).toBe(1);
});

test('logout ignores late account reads and closes private selections',async({page})=>{
 await setup(page);await page.evaluate(()=>returnFixture.hold=true);await page.getByRole('button',{name:'Equipment swaps & returns',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('Loading');await page.evaluate(()=>{logout();returnFixture.release();});await expect(page.locator('dialog')).toHaveCount(0);
});

test('errors stay explicit and the approved choices and swap form fit 320px',async({page},info)=>{
 await page.setViewportSize({width:320,height:740});await setup(page);await page.evaluate(()=>returnFixture.failRead=true);await page.getByRole('button',{name:'Equipment swaps & returns',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('unavailable');await page.evaluate(()=>returnFixture.failRead=false);await page.getByRole('dialog').getByRole('button',{name:'Refresh',exact:true}).click();
 await expect(page.getByRole('heading',{name:'What are you doing?'})).toBeVisible();await page.getByRole('button',{name:'Swap equipment',exact:true}).click();await page.getByRole('button',{name:'Select Ranger 002'}).click();await page.getByRole('searchbox').fill('257HDC2');await page.getByRole('button',{name:'Select Spotter 257HDC2'}).click();
 const m=await page.getByRole('dialog').evaluate(d=>({width:d.getBoundingClientRect().width,viewport:innerWidth,scroll:d.scrollWidth,client:d.clientWidth}));expect(m.width).toBeLessThanOrEqual(m.viewport);expect(m.scroll).toBeLessThanOrEqual(m.client+1);await page.screenshot({path:info.outputPath('approved-swap-320.png'),fullPage:true});
});

test('an existing mixed return draft survives the simpler layout without changing its IDs or pairings',async({page})=>{
 await setup(page);await page.evaluate(async()=>{
  const {deviceDraft}=await import('/tech-checks/transfers/client.js');
  await deviceDraft('ticketfree:submit:'+fixture.actor,{kind:'submit',id:crypto.randomUUID(),tab:'site',notes:'Retained before redesign',photos:[],request:null,items:[
   {id:'11111111-1111-4111-8111-111111111111',source:'site',equipment_key:'sniper:176',family:'Sniper',unit_tag:'176',usedKey:'ranger:002',reason:'swap'},
   {id:'22222222-2222-4222-8222-222222222222',source:'site',equipment_key:'spotter:257HDC2',family:'Spotter',unit_tag:'257HDC2',usedKey:'',reason:'pickup'}]});
 });
 await page.getByRole('button',{name:'Equipment swaps & returns',exact:true}).click();await expect(page.getByRole('heading',{name:'Review returns'})).toBeVisible();expect(await page.evaluate(writes)).toHaveLength(0);
 await addPhoto(page);await page.getByRole('button',{name:'Save return',exact:true}).click();await expect(page.locator('.cos-ticketfree-status')).toContainText('2 unit(s) sent');
 const calls=await page.evaluate(writes);expect(calls[0].args.p_items.map(i=>i.request_id)).toEqual(['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222']);expect(calls[0].args.p_items.map(i=>i.used_key)).toEqual(['ranger:002',null]);expect(calls[0].args.p_items.every(i=>i.notes==='Retained before redesign')).toBe(true);
});

test('a return needs at least one photo from Service, and IT needs one at check-in',async({page})=>{
 await setup(page);await pickup(page);
 await expect(page.getByText('Photos (required — at least one of what you are bringing back)')).toBeVisible();
 await page.getByRole('button',{name:'Save pickup',exact:true}).click();
 await expect(page.locator('.cos-ticketfree-status')).toContainText('Take at least one photo of the equipment you are bringing back');
 expect(await page.evaluate(writes)).toHaveLength(0);
 await addPhoto(page);await page.getByRole('button',{name:'Save pickup',exact:true}).click();
 await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
 await asIT(page);await page.getByRole('button',{name:'Receive & inspect',exact:true}).click();await intake(page);
 await expect(page.getByText('Photos (required — at least one of the unit as it arrived)')).toBeVisible();
 await page.getByRole('button',{name:'Complete IT check-in'}).click();
 await expect(page.locator('.cos-ticketfree-status')).toContainText('Take at least one photo of the unit as it arrived');
 expect(await page.evaluate(()=>returnFixture.calls.filter(c=>c.name.startsWith('receive_')).length)).toBe(0);
 await addPhoto(page);await page.getByRole('button',{name:'Complete IT check-in'}).click();
 await expect(page.locator('.cos-ticketfree-status')).not.toContainText('Take at least one photo');
 await expect.poll(()=>page.evaluate(()=>returnFixture.calls.filter(c=>c.name.startsWith('receive_')).length)).toBe(1);
});

test('IT check-in card names a unit the way the picker did, and falls back to family and number',async({page})=>{
 await setup(page);await open(page);
 await page.evaluate(()=>{
  returnFixture.names={'sniper:176':'Thermal Sniper 176','ranger:002':'RSU 002 (Ranger 002)'};
  const row=(id,key,family,tag,extra={})=>({id,service_tech_name:'Synthetic Service',family,unit_tag:tag,returned_key:key,identity_state:key?'matched':'needs_review',used_key:null,source_mode:'field_return',notes:'',photos:['p.jpg'],state:'waiting_it',revision:1,submitted_at:new Date().toISOString(),...extra});
  returnFixture.returns.push(row('11111111-1111-4111-8111-111111111111','sniper:176','Sniper','176',{used_key:'ranger:002',used_family:'Ranger',used_tag:'002',source_mode:'swap'}),
   row('22222222-2222-4222-8222-222222222222','gone:9','Spotter','900'),row('33333333-3333-4333-8333-333333333333',null,'Sniper','001'));
 });
 await asIT(page);
 await expect(page.getByRole('heading',{name:'Thermal Sniper 176',exact:true})).toBeVisible();
 await expect(page.getByText('Installed: RSU 002 (Ranger 002)',{exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Sniper 176',exact:true})).toHaveCount(0);
 await expect(page.getByRole('heading',{name:'Spotter 900',exact:true})).toBeVisible();
 await expect(page.getByRole('heading',{name:'Sniper 001',exact:true})).toBeVisible();
 await page.locator('[data-return-id="11111111-1111-4111-8111-111111111111"]').getByRole('button',{name:'Receive & inspect',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Check in Thermal Sniper 176',exact:true})).toBeVisible();
});

test('Service can discard a single unfinished swap, but cancel leaves it intact',async({page})=>{
 await setup(page);await swap(page);await addPhoto(page);
 await page.getByText('Notes & more',{exact:true}).click();await page.getByRole('textbox',{name:'Notes',exact:true}).fill('Wrong unit draft');
 const startOver=page.getByRole('button',{name:'Start over',exact:true});
 page.once('dialog',d=>d.dismiss());await startOver.click();
 await expect(page.getByRole('textbox',{name:'Notes',exact:true})).toHaveValue('Wrong unit draft');
 page.once('dialog',d=>d.accept());await startOver.click();
 await expect(page.getByRole('heading',{name:'What are you doing?'})).toBeVisible();
 await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();await open(page);
 await page.getByRole('button',{name:'Swap equipment',exact:true}).click();
 await expect(page.getByRole('button',{name:'I am bringing back: Choose equipment',exact:true})).toBeVisible();
 expect(await page.evaluate(writes)).toHaveLength(0);
});

test('IT Start over clears intake answers and evidence without altering the queued return',async({page})=>{
 await setup(page);await pickup(page);await addPhoto(page);
 await page.getByRole('button',{name:'Save pickup',exact:true}).click();await expect(page.getByText(/1 unit\(s\) sent to IT/)).toBeVisible();
 await asIT(page);await page.getByRole('button',{name:'Receive & inspect',exact:true}).click();
 await intake(page);await page.getByRole('textbox',{name:'Notes',exact:true}).fill('Draft only');await addPhoto(page);
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Start over',exact:true}).click();
 await expect(page.getByRole('combobox',{name:checks[0],exact:true})).toHaveValue('');
 await expect(page.getByRole('combobox',{name:'Inventory destination'})).toHaveValue('');
 await expect(page.getByRole('textbox',{name:'Notes',exact:true})).toHaveValue('');
 await expect(page.getByText('0 photo(s) in this draft',{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>returnFixture.returns.map(r=>r.state))).toEqual(['waiting_it']);
});

test('Service can restart one unit in a batch without clearing the other unit or shared evidence',async({page})=>{
 await setup(page);await pickup(page);await page.getByText('Notes & more',{exact:true}).click();
 await page.getByRole('button',{name:'Add another unit',exact:true}).click();await page.getByRole('searchbox').fill('Sniper 176');await page.getByRole('button',{name:'Select Sniper 176',exact:true}).click();
 await addPhoto(page);
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Start over for Spotter 257HDC2',exact:true}).click();
 await expect(page.getByRole('button',{name:'I am bringing back: Sniper 176',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'I am bringing back: Spotter 257HDC2',exact:true})).toHaveCount(0);
 await expect(page.getByText('1 photo(s) in this draft',{exact:true})).toBeVisible();
 expect(await page.evaluate(writes)).toHaveLength(0);
});

test('a unit signed for from IT that is not truck stock can go back unused',async({page})=>{
 await setup(page);await page.evaluate(()=>returnFixture.truck.push({family:'Helios',unit_tag:'012',equipment_key:'helios:012',status:'held',place:'held'}));
 await open(page);await page.getByRole('button',{name:'Return unused equipment',exact:true}).click();
 await expect(page.getByRole('checkbox',{name:'Return Helios 012',exact:true})).toBeEnabled();
 expect(await page.evaluate(writes)).toHaveLength(0);
});
test('a unit signed for from IT that is not truck stock is never offered as the installed unit',async({page})=>{
 await setup(page);await page.evaluate(()=>returnFixture.truck.push({family:'Helios',unit_tag:'012',equipment_key:'helios:012',status:'held',place:'held'}));
 await open(page);await page.getByRole('button',{name:'Swap equipment',exact:true}).click();await page.getByRole('button',{name:/^I installed from my truck:/}).click();
 await expect(page.getByRole('button',{name:'Select Ranger 002',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Select Helios 012',exact:true})).toHaveCount(0);
 expect(await page.evaluate(writes)).toHaveLength(0);
});

test('My truck return entry opens unused truck equipment without moving stock',async({page})=>{
 await setup(page);
 await page.evaluate(async()=>{const {openTicketfreeReturns}=await import('/tech-checks/ticketfree-returns/host.js');openTicketfreeReturns(TechCheckContext,{startWithUnusedReturn:true});});
 await expect(page.getByRole('heading',{name:'Return unused equipment',exact:true})).toBeVisible();
 await page.getByRole('checkbox',{name:'Return Sniper 001',exact:true}).check();
 await page.getByRole('checkbox',{name:'Return Sniper 001',exact:true}).uncheck();
 expect(await page.evaluate(writes)).toHaveLength(0);
 expect(await page.evaluate(()=>returnFixture.truck.find(x=>x.unit_tag==='001').status)).toBe('assigned');
});

test('Service can remove a picked unit directly from the unfinished list',async({page})=>{
 await setup(page);await pickup(page);await addPhoto(page);
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Remove Spotter 257HDC2 from draft',exact:true}).click();
 await expect(page.getByRole('button',{name:'I am bringing back: Choose equipment',exact:true})).toBeVisible();
 expect(await page.evaluate(writes)).toHaveLength(0);
});

});

test.describe('One question at a time on phones',()=>{
 test.use({viewport:{width:390,height:844}});
 const tap=(page,name)=>page.getByRole('button',{name,exact:true}).click();
 const heading=(page,name)=>expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
 async function pickUnit(page,name){
  await page.getByRole('searchbox',{name:'Search equipment'}).fill(name);
  await tap(page,'Select '+name);
 }
 async function photoAndReview(page){
  await tap(page,'Continue');await addPhoto(page);await tap(page,'Continue');await tap(page,'Continue');
 }
 async function reviewedPickup(page){
  await setup(page);await open(page);await tap(page,'Pick up equipment');await pickUnit(page,'Sniper 176');await photoAndReview(page);
 }
 test('Service swap pairs exact units, resumes at the saved photo and retries the identical request',async({page})=>{
  await setup(page);await open(page);await tap(page,'Swap equipment');
  await expect(page.getByRole('button',{name:'Select Sniper 001',exact:true})).toBeDisabled();
  await tap(page,'Select Ranger 002');await heading(page,'What are you bringing back?');
  await pickUnit(page,'Spotter 257HDC2');await heading(page,'Is the return list correct?');await tap(page,'Continue');
  await expect(page.getByLabel('Notes',{exact:true})).toHaveCount(0);
  await tap(page,'Continue');await expect(page.locator('.cos-ticketfree-status')).toContainText('at least one photo');expect(await page.evaluate(writes)).toHaveLength(0);
  await tap(page,'Save & close');await tap(page,'Equipment swaps & returns');await heading(page,'Can you add a photo of the return?');
  await addPhoto(page);await tap(page,'Continue');await page.getByLabel('Notes',{exact:true}).fill('Photo from pickup');await tap(page,'Continue');
  await page.evaluate(()=>returnFixture.loseOnce=true);await tap(page,'Save swap');await heading(page,'Verify saved return');
  await expect(page.getByRole('button',{name:/^Start over/})).toHaveCount(0);await tap(page,'Retry saved returns');
  await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
  const calls=await page.evaluate(writes);expect(calls).toHaveLength(2);expect(calls[0].args).toEqual(calls[1].args);
  expect(calls[0].args.p_items[0]).toMatchObject({returned_key:'spotter:257HDC2',used_key:'ranger:002',notes:'Photo from pickup'});
 });
 test('IT intake shows a single condition at a time, sends failures to repair and retains the unit on Back',async({page})=>{
  await reviewedPickup(page);await tap(page,'Save pickup');await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
  await asIT(page);await tap(page,'Receive & inspect');await heading(page,'Have you physically received this unit?');await tap(page,'Yes, I have the unit');
  for(const [index,label] of checks.entries()){
   // the question is the heading, with how many are left; two big answers side by side, and a tap goes on
   await heading(page,label);
   await expect(page.locator('.cos-ticketfree-section small').first()).toHaveText('Sniper 176 · check '+(index+1)+' of 6');
   await expect(page.locator('.cos-return-two').getByRole('button')).toHaveText(['Pass','Problem']);
   await tap(page,index===5?'Problem':'Pass');
  }
  await expect(page.getByRole('button',{name:'Ready Shop inventory',exact:true})).toHaveCount(0);
  await tap(page,'Back');await expect(page.getByRole('button',{name:'Problem',exact:true})).toHaveAttribute('aria-pressed','true');await tap(page,'Problem');
  await tap(page,'Needs repair');await tap(page,'Continue');await expect(page.locator('.cos-ticketfree-status')).toContainText('Describe the problem');
  await page.getByLabel('Notes',{exact:true}).fill('Power failed on the bench');await tap(page,'Continue');await tap(page,'Continue');
  await expect(page.locator('.cos-ticketfree-status')).toContainText('at least one photo');await addPhoto(page);await tap(page,'Continue');await tap(page,'Complete IT check-in');
  await expect(page.locator('.cos-ticketfree-status')).toContainText('Needs repair');
  expect(await page.evaluate(()=>returnFixture.returns[0].intake_notes)).toBe('Power failed on the bench');
 });
 test('removing one unit from a batch preserves its neighbor and the shared photo',async({page})=>{
  await setup(page);await open(page);await tap(page,'Pick up equipment');await pickUnit(page,'Sniper 176');
  await tap(page,'Add another unit');await pickUnit(page,'Spotter 257HDC2');await tap(page,'Continue');await addPhoto(page);await tap(page,'Back');
  await tap(page,'Edit a unit');await tap(page,'Sniper 176');page.once('dialog',d=>d.accept());await tap(page,'Start over for Sniper 176');
  await heading(page,'Is the return list correct?');await expect(page.locator('.cos-ticketfree-section li')).toHaveCount(1);
  await expect(page.locator('.cos-ticketfree-section li')).toContainText('Spotter 257HDC2');
  await tap(page,'Continue');await expect(page.getByText('1 photo(s) in this draft')).toBeVisible();expect(await page.evaluate(writes)).toHaveLength(0);
 });
 test('on a phone a unit signed for from IT is not offered as installed in a swap',async({page})=>{
  await setup(page);await page.evaluate(()=>returnFixture.truck.push({family:'Helios',unit_tag:'012',equipment_key:'helios:012',status:'held',place:'held'}));
  await open(page);await tap(page,'Swap equipment');
  await expect(page.getByRole('button',{name:'Select Ranger 002',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Select Helios 012',exact:true})).toHaveCount(0);
 });
 test('on a phone a unit signed for from IT goes back unused with its own key',async({page})=>{
  await setup(page);await page.evaluate(()=>returnFixture.truck.push({family:'Helios',unit_tag:'012',equipment_key:'helios:012',status:'held',place:'held'}));
  await open(page);await tap(page,'Return unused equipment');await tap(page,'Select Helios 012');
  await photoAndReview(page);await tap(page,'Save return');await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
  const calls=await page.evaluate(writes);expect(calls).toHaveLength(1);expect(calls[0].args.p_items[0]).toMatchObject({returned_key:'helios:012'});
  expect(calls[0].args.p_items[0].used_key||null).toBeNull();
 });
 test('an unmatched unused truck unit stays in identity review after restarting intake',async({page})=>{
  await setup(page);await open(page);await tap(page,'Return unused equipment');await tap(page,'Select Sniper 001');
  await photoAndReview(page);await tap(page,'Save return');await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');
  await asIT(page);await tap(page,'Receive & inspect');await tap(page,'Yes, I have the unit');await tap(page,'Pass');
  page.once('dialog',async d=>{expect(d.message()).toContain('Sniper 001');await d.accept()});await tap(page,'Start over');
  await heading(page,'Have you physically received this unit?');await tap(page,'Yes, I have the unit');
  for(const check of checks){await heading(page,check);await tap(page,'Pass');}
  await expect(page.getByRole('button',{name:'Ready Shop inventory',exact:true})).toHaveCount(0);
  await tap(page,'Unit ID review');await tap(page,'Continue');await addPhoto(page);await tap(page,'Continue');await tap(page,'Complete IT check-in');
  await expect(page.locator('.cos-ticketfree-status')).toContainText('Unit ID review');
 });
});


test('empty IT returns explain both paths and open the existing handoff flow without writing',async({page})=>{
 await setup(page);await open(page);await asIT(page);
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByText('No equipment is waiting for IT check-in.')).toBeVisible();
 await expect(dialog.getByText(/ask them to save the return in Tech Check/)).toBeVisible();
 await dialog.getByRole('button',{name:'Refresh Service returns',exact:true}).click();
 await expect(dialog.getByText('No equipment is waiting for IT check-in.')).toBeVisible();
 await page.evaluate(()=>window.addEventListener('techcheck:start-job',e=>window.openedReturnKind=e.detail.kind,{once:true}));
 await dialog.getByRole('button',{name:'Find an earlier IT handoff',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.openedReturnKind)).toBe('return');
 expect(await page.evaluate(()=>returnFixture.calls.filter(c=>/^(submit|receive)_/.test(c.name)))).toHaveLength(0);
});

// One door for a unit that came back (24 Dec 2026): IT sees what Service sent back, and a unit that is not on the list is found from there.
test('IT queue with a return waiting still offers the handoff lookup for a unit that is not on the list',async({page})=>{
 await page.setViewportSize({width:1024,height:900});
 await setup(page);await pickup(page);await addPhoto(page);await page.getByRole('button',{name:'Save pickup',exact:true}).click();
 await expect(page.locator('.cos-ticketfree-status')).toContainText('1 unit(s) sent');await asIT(page);
 const dialog=page.getByRole('dialog');
 await expect(dialog.getByRole('button',{name:'Receive & inspect',exact:true})).toBeVisible();
 await expect(dialog.getByText('No equipment is waiting for IT check-in.')).toHaveCount(0);
 await page.evaluate(()=>window.addEventListener('techcheck:start-job',e=>window.openedReturnKind=e.detail.kind,{once:true}));
 await dialog.getByRole('button',{name:'Not on this list? Find the handoff',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.openedReturnKind)).toBe('return');
 await expect(dialog).toBeHidden();
 expect(await page.evaluate(()=>returnFixture.calls.filter(c=>/^receive_/.test(c.name)))).toHaveLength(0);
});
