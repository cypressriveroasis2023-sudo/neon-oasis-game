import {test,expect} from '@playwright/test';
import {mountRouterFixture} from './fixtures/routers.mjs';
const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'};
const sample=()=>({
  inventory:[
    {productId:'111',label:'Solar Spotter 018',unit:'SOLARSPOTTER 018',placement:'FIELD',issue:'mHelp identity on hold.',checks:{hold:'name',cameras:4,ipAgrees:true,site:'New Site',category:'Solar Spotter'}},
    {productId:'112',label:'Helios 015',placement:'FIELD',issue:'No camera unit linked to this Product ID.',checks:{allowProduct:true}},
    {productId:'113',label:'RII 029',unit:'R-II 029',placement:'FIELD',issue:'No InHand link.',checks:{category:'Recon II',provider:'Reconeyez',cameras:3}},
    {productId:'114',label:'Spotter 222',unit:'SPOTTER 222',placement:'FIELD',issue:'Camera address also reported by the router on SPOTTER 224.',checks:{reportedBy:'SPOTTER 224'}},
    {productId:'115',label:'CAMV 013',unit:'CAMV 013',placement:'FIELD',issue:'No InHand serial linked.',checks:{cameraId:'11',serialEntry:true}},
  ],
  routers:[
    {unit:'SOLARSPOTTER 018',serial:'RT001111',status:'online',at:new Date(Date.now()-60000).toISOString()},
    {unit:'HELIOS 015',serial:'RT001112',productEntry:true,status:'online',at:new Date(Date.now()-60000).toISOString()},
    {unit:'SPOTTER 222',serial:'RT001114',linkDoubt:'SPOTTER 224',status:'online',at:new Date(Date.now()-60000).toISOString()},
  ],units:['CAMV 013','R-II 029'],unmatched:[{serial:'RT001115',name:'Test - Broken',online:true,at:new Date().toISOString()}]
});
async function setup(page){
  const {frame}=await mountRouterFixture(page);
  const view=frame.locator('.router-check'), state={body:sample(),actions:[],fail:0};
  await page.route(/\/functions\/v1\/cos-(router-details|fix-list)$/,route=>{
    const req=route.request();
    if(req.method()==='OPTIONS') return route.fulfill({status:204,headers});
    const arg=req.postDataJSON(); state.actions.push(arg);
    if(req.url().endsWith('cos-router-details')){
      expect(arg).toEqual({action:'read'});
      return route.fulfill({headers,status:state.fail||200,json:state.fail?{error:'Load failed'}:state.body});
    }
    if(arg.action==='read')return route.fulfill({headers,json:{contract:'COS_FIX_LIST_V1',mhelpHolds:[{unitNumber:'Solar Spotter 018',productId:'111',customer:'New Site',category:'Solar Spotter',placement:'FIELD'}],recent:[]}});
    expect(arg).toEqual({action:'release',productId:'111',unitNumber:'Solar Spotter 018'});
    delete state.body.inventory[0].issue; delete state.body.inventory[0].checks;
    return route.fulfill({headers,json:{contract:'COS_FIX_HOLD_RELEASED_V1',productId:'111',already:false}});
  });
  await frame.getByRole('navigation',{name:'Equipment systems'}).getByRole('button',{name:'Router connections'}).click();
  const start=view.getByRole('button',{name:'Check & Fix',exact:true});
  await expect(start).toBeEnabled();
  return {frame,state,view,start};
}
test('one check gives actionable steps and updates counts only after confirmed readback', async({page})=>{
  const {frame,state,view,start}=await setup(page);
  await expect(view).toContainText('4 links need attention');
  await expect(view).toContainText('1 outside InHand');
  await start.click();
  const current=view.locator('.router-check-current');
  await expect(view.getByText('Copy all 4 steps for IT')).toBeVisible();
  await expect(current).toContainText('All 4 camera addresses agree');
  await expect(current).toContainText('New Site');
  if (process.env.SHOT_DIR) {
    await view.scrollIntoViewIfNeeded();
    await page.screenshot({path:process.env.SHOT_DIR+'/router-check-'+page.viewportSize().width+'.png'});
  }
  expect(state.actions.map(a=>a.action)).toEqual(['read','read']);
  await view.getByRole('button',{name:'Confirm name for A#111'}).click();
  await expect(view).toContainText('Name hold cleared for A#111');
  await expect(current).toContainText('Router linked · Online');
  await expect(view).toContainText('3 links need attention');
  expect(state.actions.filter(a=>a.action!=='read')).toHaveLength(1);
  await view.getByText('Next unit →').click();
  await expect(current).toContainText('Helios 015');
  await current.getByLabel('Installed InHand serial').fill('RT001111');
  await expect(current).toContainText('cannot verify');
  await current.getByLabel('Installed InHand serial').fill('RT001112');
  await expect(current.getByText('Confirm & link A#112')).toBeVisible();
  const select=view.getByLabel('Choose field unit to fix');
  await select.selectOption('114');
  await expect(current).toContainText('SPOTTER 224');
  await expect(current).toContainText('01114');
  await expect(current.getByRole('button',{name:/Confirm/})).toHaveCount(0);
  await select.selectOption('115');
  await expect(current.getByRole('link')).toHaveAttribute('href',/camera-detail.html\?id=11#routerInfo/);
  await current.getByLabel('Installed InHand serial').fill('RT001115');
  await expect(current).toContainText('flagged');
  expect(state.actions.filter(a=>a.action!=='read')).toHaveLength(1);
  expect(await frame.locator('body').evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('a failed recheck never clears a row or opens a write prompt and denial removes the panel',async({page})=>{
  const {state,view,start}=await setup(page);
  state.fail=503; await start.click();
  await expect(view.getByRole('alert')).toContainText('Check incomplete');
  await expect(view).toContainText('4 links need attention');
  await expect(view.getByRole('button',{name:/Confirm/})).toHaveCount(0);
  state.fail=0; await start.click();
  await expect(view).toContainText('Confirm the mHelp name');
  state.fail=403; await view.getByText('Check again',{exact:true}).click();
  await expect(view).toHaveCount(0);
  expect(state.actions.every(a=>a.action==='read')).toBeTruthy();
});
test('a corrected record clears automatically and a specific A# is rechecked in one tap',async({page})=>{
  const {frame,state,view,start}=await setup(page);
  delete state.body.inventory[0].issue; delete state.body.inventory[0].checks;
  await start.click();
  await expect(view).toContainText('Confirmed on recheck · Solar Spotter 018');
  await expect(view).toContainText('3 links need attention');
  await frame.getByLabel('Search routers').fill('A#114');
  await frame.getByRole('button',{name:'Check & Fix this unit'}).click();
  await expect(view.locator('.router-check-current')).toContainText('A#114');
  await expect(view.locator('.router-check-current')).toContainText('IP conflict with SPOTTER 224');
  expect(state.actions.every(a=>a.action==='read')).toBeTruthy();
});
