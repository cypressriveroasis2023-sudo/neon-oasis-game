import {test,expect} from '@playwright/test';
import {mountTransfers,SERVICE,OTHER} from './helpers/transfer-fixture.mjs';
// James, 26 Dec 2026: "C" = a notification in the app as soon as a unit is sent, and a text from the office line if
// nobody opens it in 15 minutes. The screens run against the real database file on a blank PostgreSQL.
let f;test.afterEach(async()=>{await f?.close();f=null;});
const phoneWidth=page=>(page.viewportSize()?.width||0)<=900;
const startHere=page=>page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
const panel=page=>page.locator('[data-cos-start-here]');
async function serviceHome(page,opts){
 f=await mountTransfers(page,{role:'service',...opts});
 await page.evaluate(()=>{const home=document.createElement('div');home.id='wlSvcHome';home.innerHTML='<div class="wl-service-action-list"><button data-wl-service-truck-inventory>Truck Inventory</button></div>';document.getElementById('view-svc').prepend(home);});
 await startHere(page);await expect(panel(page)).toBeVisible();
}
async function openAlerts(page){
 const wide=(page.viewportSize()?.width||0)>900;
 if(wide)await panel(page).getByRole('button',{name:/Phone alerts/}).click();
 else{await panel(page).getByRole('button',{name:/More tools/}).click();await page.getByRole('dialog').getByRole('button',{name:/Phone alerts/}).click();}
 const sheet=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Phone alerts',exact:true})});await expect(sheet).toBeVisible();return sheet;
}

test('Service: Phone alerts says what comes and when, and saves only a real cell number',async({page})=>{
 await serviceHome(page,{handoffNotices:true});
 const sheet=await openAlerts(page);
 await expect(sheet).toContainText('If you do not open Tech Check within 15 minutes, a text comes from the office line.');
 await expect(sheet.locator('[data-sh-alert="push"]')).toContainText('This browser cannot get notifications. The text below still reaches you.');
 const text=sheet.locator('[data-sh-alert="text"]');
 await expect(text).toContainText('No number saved yet.');
 const box=text.getByLabel('Your cell number');
 await box.fill('555-12');await text.getByRole('button',{name:'Save my number'}).click();
 await expect(text).toContainText('Type your 10-digit cell number.');
 await box.fill('(832) 555-0142');await text.getByRole('button',{name:'Save my number'}).click();
 await expect(text).toContainText('Texts go to your number ending 0142.');
 expect((await f.db.query('select phone from app_private.techcheck_tech_phones where user_id=$1',[SERVICE])).rows).toEqual([{phone:'+18325550142'}]);
 // the main button is COS blue, never filled red
 expect(await text.getByRole('button',{name:'Save my number'}).evaluate(e=>getComputedStyle(e).backgroundImage)).toContain('246, 220, 132');
 await text.getByRole('button',{name:'Stop texts'}).click();
 await expect(text).toContainText('No number saved yet.');
 expect((await f.db.query('select count(*)::int c from app_private.techcheck_tech_phones')).rows[0].c).toBe(0);
 expect(f.unexpected).toEqual([]);expect(f.errors).toEqual([]);
});

test('a unit sent to Service: opening the Tech Check home counts as seen, so no text follows',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await serviceHome(page,{handoffNotices:true});
 await f.db.query("insert into app_private.truck_moves values (gen_random_uuid(),$1,'Other Service',$2,'Synthetic Service','Ranger','8','waiting')",[OTHER,SERVICE]);
 const n=await f.db.query('select title,seen_at from app_private.techcheck_notices where recipient=$1',[SERVICE]);
 expect(n.rows).toEqual([{title:'Other is giving you Ranger 008',seen_at:null}]);
 // the home redraws on its own when the app refreshes; the tech has it on screen
 await page.evaluate(()=>dispatchEvent(new Event('techcheck:data-refreshed')));
 await expect.poll(async()=>(await f.db.query('select seen_at from app_private.techcheck_notices where recipient=$1',[SERVICE])).rows[0].seen_at).not.toBeNull();
 expect((await f.db.query('select public.techcheck_notices_pending_v1() p')).rows[0].p).toBe(true); // the push is still due
 await f.db.query("update app_private.techcheck_notices set pushed_at=now(), created_at=now()-interval '20 minutes'");
 expect((await f.db.query('select public.techcheck_notices_pending_v1() p')).rows[0].p).toBe(false); // seen: no text
 expect(f.unexpected).toEqual([]);expect(f.errors).toEqual([]);
});

test('before the database has notices, Phone alerts says texts are not set up and nothing breaks',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 await serviceHome(page,{});
 const sheet=await openAlerts(page);
 await expect(sheet.locator('[data-sh-alert="text"]')).toContainText('Texts are not set up on Tech Check yet.');
 await expect(sheet.getByLabel('Your cell number')).toBeHidden();
 expect(f.unexpected).toEqual([]);expect(f.errors).toEqual([]);
});

test('IT: Phone alerts is in More tools on a phone too',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 f=await mountTransfers(page,{role:'it',handoffNotices:true});
 await startHere(page);await expect(panel(page)).toBeVisible();
 const sheet=await openAlerts(page);
 await expect(sheet.locator('[data-sh-alert="text"]')).toContainText('No number saved yet.');
 expect(f.unexpected).toEqual([]);expect(f.errors).toEqual([]);
});
