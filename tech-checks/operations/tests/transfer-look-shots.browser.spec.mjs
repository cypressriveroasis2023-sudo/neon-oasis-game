import {test,expect} from '@playwright/test';
import {mountTransfers} from './helpers/transfer-fixture.mjs';
import {mountServiceBasics} from './helpers/service-basics-fixture.mjs';
// Pictures of the Tech Check screens for a look review (James, 15 Dec 2026: "Tech check on COS needs to match COS theme").
// Runs only when SH_SHOTS names a folder; it checks no more than that each screen opened, and saves nothing anywhere else.
const shots=process.env.SH_SHOTS||'';
test.skip(!shots,'set SH_SHOTS to a folder to take the look pictures');
const photo={name:'synthetic.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=','base64')};
const snap=(page,name,full=false)=>page.screenshot({path:`${shots}/look-${name}.jpg`,type:'jpeg',quality:72,fullPage:full});
const next=page=>page.getByRole('button',{name:'Next',exact:true});
const PHONE={width:390,height:844},DESK={width:1280,height:900};
let f;test.afterEach(async()=>{await f?.close();f=null;});
async function itHome(page,size,seedHandoff=true){
 await page.setViewportSize(size);f=await mountTransfers(page,{seedHandoff});
 await page.addStyleTag({url:'/tech-checks/company-host-theme.css'});
 await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
 await page.addScriptTag({type:'module',url:'/tech-checks/ticketfree-returns/host.js'});
 // A computer opens on the fleet board; its Tech Check tab asks for the handoff desk (as COS does).
 if(size.width>900){await expect(page.locator('#cosITDailyFrame')).toBeAttached();await page.waitForTimeout(1500);
  // wait for the board to finish opening, or it takes the screen back after the desk opens
  await expect(page.frameLocator('#cosITDailyFrame').getByText(/Opening your board/)).toHaveCount(0,{timeout:20000}).catch(()=>{});
  await expect(page.getByText(/Opening your board/)).toHaveCount(0,{timeout:20000}).catch(()=>{});
  // the board may still be opening; ask again until the desk is there
  await expect.poll(async()=>page.evaluate(()=>{const frame=document.getElementById('cosITDailyFrame');
   if(frame)dispatchEvent(new MessageEvent('message',{origin:location.origin,source:frame.contentWindow,data:{type:'COS_OPERATIONS_NAVIGATE',route:'it'}}));
   return !!document.querySelector('#cosITDailyHost [data-cos-start-here]');}),{timeout:20000,intervals:[500,1000,2000]}).toBe(true);}
 await expect(page.locator('[data-cos-start-here]')).toBeVisible();
 if(size.width>900){await page.waitForTimeout(1500);await expect(page.locator('[data-cos-start-here]')).toBeVisible();}await page.waitForTimeout(600);
 return page.locator('[data-cos-start-here]');
}
const closeSheet=async page=>{await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);};

test('IT phone: home, sheets and the check-out steps',async({page})=>{
 const board=await itHome(page,PHONE,false);
 await snap(page,'it-phone-home',true);
 await board.getByRole('button',{name:/Check in a return/}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.waitForTimeout(300);
 await snap(page,'it-phone-sheet-checkin');await closeSheet(page);
 await board.getByRole('button',{name:'More tools'}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await snap(page,'it-phone-sheet-more');await closeSheet(page);
 await board.getByRole('button',{name:/Check out a unit/}).click();
 await expect(page.locator('.tc-guide-name')).toHaveText('What is this unit for?');
 await snap(page,'it-phone-step-purpose');
 await page.getByRole('button',{name:'Installation',exact:true}).click();await next(page).click();
 await page.getByRole('button',{name:'Synthetic Service',exact:true}).click();await snap(page,'it-phone-step-tech');await next(page).click();
 await page.getByLabel('Search equipment',{exact:true}).fill('001');await page.getByLabel('Select equipment').selectOption('sniper:001');
 await snap(page,'it-phone-step-unit');await next(page).click();
 await page.locator('[data-transfer-field="simText"]:visible').fill('00123456789012345670');await next(page).click();
 await page.getByLabel('Batteries / battery boxes on this unit 1',{exact:true}).fill('2');await next(page).click();
 await next(page).click();
 await snap(page,'it-phone-step-check');
 const checks=await page.locator('[data-check]').count();
 for(let i=0;i<checks;i++){await page.locator('[data-check]:visible input').check();await next(page).click();}
 await snap(page,'it-phone-step-photo');
 await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img')).toBeVisible();
 await next(page).click();await next(page).click();
 await snap(page,'it-phone-step-sign');
});

// The test page's fleet board can finish opening after the desk and take the screen back; the picture came from run 49639350620.
test.fixme('IT desktop: home and Waiting on Service',async({page})=>{
 const board=await itHome(page,DESK);
 await snap(page,'it-desk-home',true);
 await expect(board.getByRole('button',{name:/Waiting on Service/})).toBeVisible();
 await board.getByRole('button',{name:/Waiting on Service/}).click();await expect(page.getByRole('dialog')).toBeVisible();await page.waitForTimeout(500);
 await snap(page,'it-desk-sheet-waiting');
});

test('Service phone: home, sheets and the receipt steps',async({page})=>{
 await page.setViewportSize(PHONE);f=await mountTransfers(page,{role:'service',seedHandoff:true});
 await page.evaluate(()=>{const home=document.createElement('div');home.id='wlSvcHome';home.innerHTML='<div class="wl-service-action-list"><button data-wl-service-truck-inventory>Truck Inventory</button></div>';document.getElementById('view-svc').prepend(home);});
 await page.addStyleTag({url:'/tech-checks/company-host-theme.css'});
 await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
 const panel=page.locator('[data-cos-start-here]');
 await expect(panel.locator('[data-sh-tile="get"] .sh-badge')).toHaveText('1');await page.waitForTimeout(300);
 await snap(page,'svc-phone-home-waiting',true);
 await panel.getByRole('button',{name:/Move or return a unit/}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await snap(page,'svc-phone-sheet-move');await closeSheet(page);
 await panel.getByRole('button',{name:/Receive a unit/}).click();
 await expect(page.locator('.tc-guide-name')).toHaveText('Did you receive this unit as listed?');
 await snap(page,'svc-phone-step-listed',true);
 await page.getByRole('checkbox',{name:'I received this equipment as listed',exact:true}).check();await next(page).click();
 const pass=page.getByRole('button',{name:'Pass',exact:true});await expect(pass).toHaveCount(1);
 await snap(page,'svc-phone-step-passfail');
 await pass.click();await snap(page,'svc-phone-step-pass-pressed');
 const checks=await page.locator('select[data-service-check]').count();
 for(let i=0;i<checks;i++){const p=page.getByRole('button',{name:'Pass',exact:true});await p.click();await next(page).click();}
 await snap(page,'svc-phone-step-photo');
 await page.getByLabel('Equipment photo 1',{exact:true}).setInputFiles(photo);await expect(page.locator('.tc-evidence img').last()).toBeVisible();
 await next(page).click();await next(page).click();
 await snap(page,'svc-phone-step-sign');
});

test('Service real home: phone, Start my day, an inspection question, and desktop',async({page})=>{
 await page.setViewportSize(PHONE);await mountServiceBasics(page);
 await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
 const panel=page.locator('[data-sh-phone]');await expect(panel).toBeVisible();await page.waitForTimeout(400);
 await snap(page,'svc-real-phone-home',true);
 await panel.getByRole('button',{name:/Start my day/}).click();await expect(page.getByRole('dialog')).toBeVisible();
 await snap(page,'svc-real-phone-sheet-day');
 await page.getByRole('dialog').getByRole('button',{name:/Truck and trailer inspection/}).click();
 await page.locator('#wlInspection [data-wl-vehicle="own"]').click();await page.waitForTimeout(300);
 await snap(page,'svc-real-phone-inspection');
 await page.setViewportSize(DESK);await page.reload();
 await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});
 await expect(page.locator('[data-cos-start-here]')).toBeVisible();await page.waitForTimeout(400);
 await snap(page,'svc-real-desk-home',true);
});
