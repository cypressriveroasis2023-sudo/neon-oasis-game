import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {mountTransfers} from './helpers/transfer-fixture.mjs';
// James, 31 Dec 2026: "i like the shelf, that way they can see the units onsite so they dont guess"; "i would like them to be
// able to populate the latest pics also". Service's More tools: Shelf in the shop (look only) and Unit pictures.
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
  if(b.action==='shelf')return route.fulfill({headers:h,json:{ok:true,ready:[{type:'Ranger',tag:'016',tested_by:'Victor Garcia',tested_at:'2026-12-30T15:00:00Z'}],waiting:[{type:'Spotter',tag:'253',needs:['SD card'],note:'cams 1 and 3'}]}});
  if(b.action==='units')return route.fulfill({headers:h,json:{ok:true,units:[{unit:'SPOTTER 247',customer:'Rock Creek',placement:'FIELD',cameras:2},{unit:'SPOTTER 264',customer:'Other',placement:'FIELD',cameras:4}]}});
  if(b.action==='unit')return route.fulfill({headers:h,json:{ok:true,...unit}});
  if(b.action==='pictures'){taken=new Date().toISOString();unit.cameras[0].takenAt=taken;return route.fulfill({headers:h,json:{ok:true,...unit,results:[{id:11,camera:'SPOTTER 247 CAM 1',ok:true,why:''},{id:12,camera:'SPOTTER 247 CAM 2',ok:false,why:'The camera did not answer. Check its power and the router.'}]}});}
  return route.fulfill({status:400,headers:h,json:{error:'Unknown request.'}});
 });
 return asked;
}
async function more(page,name){
 if((page.viewportSize()?.width||0)>900)return panel(page).getByRole('button',{name}).click(); // a desk shows each tool as a tile
 await panel(page).getByRole('button',{name:/More tools/}).click();
 await page.getByRole('dialog').getByRole('button',{name}).click();
}

test('Service sees the shelf in the shop, to look at only',async({page})=>{
 await serviceHome(page);const asked=await fieldRoute(page);
 await more(page,/Shelf in the shop/);
 const sheet=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Shelf in the shop'})});
 await expect(sheet).toContainText('1 unit tested and ready');
 await expect(sheet.getByRole('region',{name:'Ranger shelf'})).toContainText('Ranger 016');
 await expect(sheet.getByRole('region',{name:'Sniper shelf'})).toContainText('Nothing on this shelf right now');
 await expect(sheet.getByRole('region',{name:'Spotter shelf',exact:true})).toContainText('Needs SD card: cams 1 and 3');
 await expect(sheet.getByRole('button',{name:/Add|Transfer|Take off/})).toHaveCount(0);
 expect(asked).toEqual(['shelf']);expect(f.errors).toEqual([]);
});

test('Service finds a unit, sees its last pictures and gets new ones',async({page})=>{
 await serviceHome(page);const asked=await fieldRoute(page);
 await more(page,/Unit pictures/);
 const sheet=page.getByRole('dialog').filter({has:page.getByRole('heading',{name:'Unit pictures'})});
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
