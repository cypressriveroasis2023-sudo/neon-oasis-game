import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {mountTransfers} from './helpers/transfer-fixture.mjs';
// James, 31 Dec 2026: "i would like them to be able to populate the latest pics also"; "no shelf but yes on the pics";
// "i want it to open tech check first and then have a toggle to open up cos". Service opens on Tech Check; a Tech Check /
// COS switch on top opens COS, which for Service is Unit pictures.
let f;test.afterEach(async()=>{await f?.close();f=null;});
const panel=page=>page.locator('[data-cos-start-here]');
async function serviceHome(page){
 f=await mountTransfers(page,{role:'service'});
 await page.evaluate(()=>{const home=document.createElement('div');home.id='wlSvcHome';home.innerHTML='<div class="wl-service-action-list"><button data-wl-service-truck-inventory>Truck Inventory</button></div>';document.getElementById('view-svc').prepend(home);});
 await page.addScriptTag({type:'module',url:'/tech-checks/start-here/host.js'});await expect(panel(page)).toBeVisible();
}
async function fieldRoute(page){
 const asked=[],pic=await readFile(new URL('./fixtures/site-pic.jpg',import.meta.url));
 let taken='2026-12-30T10:00:00Z';
 await page.route('https://pictures.example/**',r=>r.fulfill({contentType:'image/jpeg',body:pic}));
 await page.route('**/functions/v1/cos-field-view',async route=>{
  const h={'access-control-allow-origin':'*','access-control-allow-headers':'authorization, content-type'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers:h});
  const b=route.request().postDataJSON();asked.push(b.action);
  const unit={unit:'SPOTTER 247',customer:'Rock Creek',placement:'FIELD',cameras:[
   {id:11,camera:'SPOTTER 247 CAM 1',takenAt:taken,ok:true,why:'',thumb:'https://pictures.example/1.jpg',video:null},
   {id:12,camera:'SPOTTER 247 CAM 2',takenAt:null,ok:false,why:'The camera did not answer. Check its power and the router.',thumb:null,video:null}]};
  if(b.action==='units')return route.fulfill({headers:h,json:{ok:true,units:[{unit:'SNIPER 318',customer:'Blazer',placement:'FIELD',cameras:2},{unit:'SPOTTER 247',customer:'Rock Creek',placement:'FIELD',cameras:2},{unit:'SPOTTER 264',customer:'Other',placement:'FIELD',cameras:4}]}});
  if(b.action==='unit'&&b.unit==='SNIPER 318')return route.fulfill({headers:h,json:{ok:true,unit:'SNIPER 318',customer:'Blazer',placement:'FIELD',kind:'avigilon',cameras:[
   {id:'609-1',camera:'SNIPER 318 Camera 1',takenAt:new Date().toISOString(),ok:true,why:'',note:'',thumb:'https://pictures.example/s1.jpg',video:null},
   {id:'609-2',camera:'SNIPER 318 Camera 2',takenAt:'2026-12-31T09:00:00Z',ok:true,why:'',note:'Last alarm picture from Watchful',thumb:'https://pictures.example/s2.jpg',video:null}]}});
  if(b.action==='unit')return route.fulfill({headers:h,json:{ok:true,...unit}});
  if(b.action==='pictures'){taken=new Date().toISOString();unit.cameras[0].takenAt=taken;return route.fulfill({headers:h,json:{ok:true,...unit,results:[{id:11,camera:'SPOTTER 247 CAM 1',ok:true,why:''},{id:12,camera:'SPOTTER 247 CAM 2',ok:false,why:'The camera did not answer. Check its power and the router.'}]}});}
  return route.fulfill({status:400,headers:h,json:{error:'Unknown request.'}});
 });
 return asked;
}
test('Service opens on Tech Check, with a switch to COS and back',async({page})=>{
 await serviceHome(page);const asked=await fieldRoute(page);
 const sw=panel(page).getByRole('group',{name:'Tech Check or COS'});
 await expect(sw.getByRole('button',{name:'Tech Check'})).toHaveAttribute('aria-pressed','true');
 await expect(panel(page).locator('[data-sh-tile]').first()).toBeVisible();
 expect(asked).toEqual([]); // nothing is read from COS until the switch is pressed
 await expect(panel(page).getByText(/Shelf in the shop/)).toHaveCount(0);
 await sw.getByRole('button',{name:'COS'}).click();
 await expect(sw.getByRole('button',{name:'COS'})).toHaveAttribute('aria-pressed','true');
 await expect(panel(page).getByLabel('Find a unit')).toBeVisible();
 await expect(panel(page).locator('[data-sh-tile]').first()).toBeHidden();
 await sw.getByRole('button',{name:'Tech Check'}).click();
 await expect(panel(page).locator('[data-sh-tile]').first()).toBeVisible();
 await expect(panel(page).getByLabel('Find a unit')).toBeHidden();
 expect(asked).toEqual(['units']);expect(f.errors).toEqual([]);
});

test('Service finds a unit, sees its last pictures and gets new ones',async({page})=>{
 await serviceHome(page);const asked=await fieldRoute(page);
 await panel(page).getByRole('group',{name:'Tech Check or COS'}).getByRole('button',{name:'COS'}).click();
 const sheet=panel(page).getByRole('region',{name:'COS unit pictures'});
 await sheet.getByLabel('Find a unit').fill('247');
 await sheet.getByRole('button',{name:/SPOTTER 247/}).click();
 await expect(sheet.getByRole('heading',{name:'SPOTTER 247'})).toBeVisible();
 await expect(sheet.locator('[data-cam="11"] img')).toBeVisible();
 await expect(sheet.locator('[data-cam="12"]')).toContainText('No picture yet');
 await expect(sheet.locator('[data-cam="12"]')).toContainText('did not answer');
 await sheet.getByRole('button',{name:'Get new pictures of SPOTTER 247'}).click();
 await expect(sheet.getByRole('status')).toContainText('1 of 2 cameras sent a new picture.');
 await expect(sheet.locator('[data-cam="11"]')).toContainText('Just now');
 expect(asked).toEqual(['units','unit','pictures']);
 expect(await sheet.textContent()).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/); // never an address
 expect(f.errors).toEqual([]);
});

test('Service sees a Sniper\'s cameras too, and a Watchful backup picture says so',async({page})=>{
 await serviceHome(page);const asked=await fieldRoute(page);
 await panel(page).getByRole('group',{name:'Tech Check or COS'}).getByRole('button',{name:'COS'}).click();
 const cos=panel(page).getByRole('region',{name:'COS unit pictures'});
 await cos.getByLabel('Find a unit').fill('318');
 await cos.getByRole('button',{name:/SNIPER 318/}).click();
 await expect(cos.locator('[data-cam="609-1"] img')).toBeVisible();
 await expect(cos.locator('[data-cam="609-2"]')).toContainText('Last alarm picture from Watchful');
 await expect(cos.getByRole('button',{name:'Get new pictures of SNIPER 318'})).toBeVisible();
 expect(asked).toEqual(['units','unit']);
 expect(await cos.textContent()).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b|1[4-9]00\b/);
 expect(f.errors).toEqual([]);
});
