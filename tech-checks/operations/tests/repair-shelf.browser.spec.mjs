import {test,expect} from '@playwright/test';
import {mountTransfers,SERVICE} from './helpers/transfer-fixture.mjs';
// "Fixed. Back on the shelf." (James, 24 Dec 2026: a perfect flow back and forth.) A unit IT checked in with a Problem had no
// way back to the Check Out list. The screens run against the real database file on a blank PostgreSQL.
let f;test.afterEach(async()=>{await f?.close();f=null;});
// The IT start screen lives with the phone handoff desk, so every test opens on a phone; the wide board is reached by widening it.
test.beforeEach(async({page})=>{await page.setViewportSize({width:390,height:844});});
const startHere=page=>page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
const panel=page=>page.locator('[data-cos-start-here]');
const phone=page=>(page.viewportSize()?.width||0)<=900;
// the seeded handoff, checked in by IT with a failed check: what the live check-in leaves behind
async function checkedInForRepair(note='Will not power on from 120V.'){
 const id=f.handoff.transfer_id,pass={physical_condition_ok:true,accessories_ok:true,batteries_ok:true,sd_cards_ok:true,electronics_ok:true,power_functions_ok:true};
 await f.db.query("update app_private.techcheck_transfers set state='returned_repair',revision=revision+2 where id=$1",[id]);
 await f.db.query("insert into app_private.techcheck_transfer_events(id,transfer_id,actor_id,actor_name,kind,request,snapshot,photos,signed_at) select gen_random_uuid(),$1,it_actor,it_name,'return','{}'::jsonb,$2::jsonb,'[]'::jsonb,now() from app_private.techcheck_transfers where id=$1",
  [id,JSON.stringify({notes:note,checks:{'sniper:001':{...pass,power_functions_ok:false}}})]);
 expect((await f.db.query('select equipment_key from app_private.techcheck_transfer_reservations')).rows).toEqual([{equipment_key:'sniper:001'}]);
}
async function openShelf(page){
 if(phone(page)){await panel(page).getByRole('button',{name:/More tools/}).click();await page.getByRole('dialog').getByRole('button',{name:/Units in repair/}).click();}
 else await panel(page).getByRole('button',{name:/Units in repair/}).click();
 const sheet=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Units in repair',exact:true})});await expect(sheet).toBeVisible();return sheet;
}

test('IT: a unit checked in with a Problem waits on the repair shelf, and one button puts it back',async({page})=>{
 f=await mountTransfers(page,{role:'it',seedHandoff:true,repairShelf:true});await checkedInForRepair();
 await startHere(page);await expect(panel(page)).toBeVisible();
 // the home says something is waiting, without being asked
 const tile=panel(page).locator(phone(page)?'[data-sh-tile="more"]':'[data-sh-tile="repairs"]');
 await expect(tile.locator('.sh-badge')).toHaveText('1');await expect(tile).toContainText(phone(page)?'1 in repair':'1 waiting to be fixed');
 const sheet=await openShelf(page),card=sheet.locator('[data-sh-repair="sniper:001"]');
 await expect(card.getByRole('heading',{name:'Sniper 001',exact:true})).toBeVisible();
 await expect(card).toContainText('Came back from Synthetic Service');await expect(card).toContainText('checked in by Synthetic IT');
 await expect(card).toContainText('What was wrong: Will not power on from 120V.');
 await expect(card).toContainText('Marked Problem: Does it power on and run?');
 // a note saying what was fixed comes first: the button waits for it
 const go=card.getByRole('button',{name:'Fixed. Back on the shelf',exact:true});await expect(go).toBeDisabled();
 expect(await go.evaluate(e=>getComputedStyle(e).backgroundImage)).not.toContain('77, 134, 232');
 await card.getByLabel('What did you fix?').fill('Replaced the power supply.');await expect(go).toBeEnabled();
 // the main button is COS blue with white words, never red
 expect(await go.evaluate(e=>getComputedStyle(e).backgroundImage)).toContain('77, 134, 232');expect(await go.evaluate(e=>getComputedStyle(e).color)).toBe('rgb(255, 255, 255)');
 expect((await go.boundingBox()).height).toBeGreaterThanOrEqual(56);
 await go.click();
 await expect(card).toContainText('Back on the shelf. It can be checked out again.');await expect(go).toHaveCount(0);
 // the hold is gone and who fixed what is kept
 expect((await f.db.query('select count(*)::int n from app_private.techcheck_transfer_reservations')).rows[0].n).toBe(0);
 const [done]=(await f.db.query('select equipment_key,source,problem,notes,fixed_by_name from app_private.techcheck_repairs_done_v1')).rows;
 expect(done).toEqual({equipment_key:'sniper:001',source:'handoff',problem:'Will not power on from 120V.',notes:'Replaced the power supply.',fixed_by_name:'Synthetic IT'});
 await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();
 // the home's number goes away by itself
 await expect(tile.locator('.sh-badge')).toBeHidden();
 // reopening shows nothing waiting and the unit under "Put back on the shelf"
 const again=await openShelf(page);await expect(again).toContainText('Nothing is waiting on a repair.');
 await expect(again.locator('.sh-history')).toContainText('Sniper 001');await expect(again.locator('.sh-history')).toContainText('Replaced the power supply.');
 await page.getByRole('dialog').getByRole('button',{name:'Close'}).click();
 expect(f.unexpected).toEqual([]);
 // "Where is a unit?" tells the same story, newest first
 if(phone(page)){await panel(page).getByRole('button',{name:/More tools/}).click();await page.getByRole('dialog').getByRole('button',{name:/Find a unit/}).click();}
 else await panel(page).getByRole('button',{name:/Where is a unit/}).click();
 await page.getByLabel('Unit number',{exact:true}).fill('001');
 await expect(page.locator('.sh-out .sh-now').first()).toHaveText('Now: Fixed by Synthetic IT and back on the shelf: Replaced the power supply.');
 expect(f.errors).toEqual([]);
});

test('IT: a lost answer after the save still ends on Back on the shelf, and nothing is done twice',async({page})=>{
 f=await mountTransfers(page,{role:'it',seedHandoff:true,repairShelf:true});await checkedInForRepair('Mast is bent.');
 await startHere(page);const sheet=await openShelf(page),card=sheet.locator('[data-sh-repair="sniper:001"]');
 await card.getByLabel('What did you fix?').fill('Straightened the mast.');
 await page.evaluate(()=>{fixture.loseResponse=true;});
 await card.getByRole('button',{name:'Fixed. Back on the shelf',exact:true}).click();
 await expect(card).toContainText('Back on the shelf. It can be checked out again.');
 expect((await f.db.query('select count(*)::int n from app_private.techcheck_repairs_done_v1')).rows[0].n).toBe(1);
 expect(f.calls.filter(c=>c.name==='techcheck_repair_done_v1')).toHaveLength(1);
});

test('IT: on a weak signal the note is kept and the same button works when the signal is back',async({page})=>{
 f=await mountTransfers(page,{role:'it',seedHandoff:true,repairShelf:true});await checkedInForRepair();
 await startHere(page);const sheet=await openShelf(page),card=sheet.locator('[data-sh-repair="sniper:001"]');
 const note=card.getByLabel('What did you fix?'),go=card.getByRole('button',{name:'Fixed. Back on the shelf',exact:true});await note.fill('Swapped the board.');
 await page.evaluate(()=>{fixture.rpcFail=true;});
 await go.click();
 await expect(card.getByRole('alert')).toContainText('Synthetic connection interrupted');
 await expect(note).toHaveValue('Swapped the board.');await expect(go).toBeEnabled();
 expect((await f.db.query('select count(*)::int n from app_private.techcheck_transfer_reservations')).rows[0].n).toBe(1);
 await page.evaluate(()=>{fixture.rpcFail=false;});
 await go.click();await expect(card).toContainText('Back on the shelf. It can be checked out again.');
 expect((await f.db.query('select notes from app_private.techcheck_repairs_done_v1')).rows).toEqual([{notes:'Swapped the board.'}]);
});

test('IT on a wide screen: the board has its own Units in repair tile with the number',async({page})=>{
 f=await mountTransfers(page,{role:'it',seedHandoff:true,repairShelf:true});await checkedInForRepair();
 await startHere(page);await expect(panel(page)).toBeVisible();
 await page.setViewportSize({width:1280,height:900});
 const tile=panel(page).locator('[data-sh-tile="repairs"]');
 await expect(tile).toBeVisible();await expect(tile.locator('.sh-badge')).toHaveText('1');await expect(tile).toContainText('1 waiting to be fixed');
 // it sits with the other tiles, before Where is a unit?, and does not overflow the board
 const order=await panel(page).locator('[data-sh-tile]').evaluateAll(list=>list.map(e=>e.dataset.shTile));
 expect(order.indexOf('repairs')).toBe(order.indexOf('where')-1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 const sheet=await openShelf(page);await expect(sheet.locator('[data-sh-repair="sniper:001"]')).toContainText('What was wrong: Will not power on from 120V.');
});

test('before the repair shelf is in the database, IT sees no repair button and nothing breaks',async({page})=>{
 f=await mountTransfers(page,{role:'it',seedHandoff:true});
 await startHere(page);await expect(panel(page)).toBeVisible();
 await expect.poll(()=>f.calls.filter(c=>c.name==='techcheck_repairs_v1').length).toBe(1);
 await expect(panel(page).locator('[data-sh-tile="repairs"]')).toHaveCount(0);
 if(phone(page)){
  await expect(panel(page).locator('[data-sh-tile="more"] .sh-badge')).toBeHidden();
  await panel(page).getByRole('button',{name:/More tools/}).click();
  await expect(page.getByRole('dialog').getByRole('button',{name:/Find a unit/})).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button',{name:/Units in repair/})).toHaveCount(0);
 }
 expect(f.unexpected).toEqual([]);expect(f.errors).toEqual([]);
});

test('Service is never asked about the repair shelf',async({page})=>{
 f=await mountTransfers(page,{role:'service',seedHandoff:true,repairShelf:true});
 await page.evaluate(()=>{const home=document.createElement('div');home.id='wlSvcHome';home.innerHTML='<div class="wl-service-action-list"><button data-wl-service-truck-inventory>Truck Inventory</button></div>';document.getElementById('view-svc').prepend(home);});
 await startHere(page);await expect(panel(page)).toBeVisible();
 await expect(panel(page).getByRole('button',{name:/Receive a unit|Get a unit from IT/})).toBeVisible();
 await expect(panel(page).locator('[data-sh-tile="repairs"]')).toHaveCount(0);
 expect(f.calls.filter(c=>c.name==='techcheck_repairs_v1')).toHaveLength(0);
 // and the database refuses a Service sign-in that asks anyway
 await expect(f.run(SERVICE,'select public.techcheck_repairs_v1()')).rejects.toThrow(/Only IT or the Owner can see the repair shelf/);
});
