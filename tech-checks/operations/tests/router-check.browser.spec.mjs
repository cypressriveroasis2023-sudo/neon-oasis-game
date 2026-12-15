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
async function setup(page,body=sample()){
  const {frame}=await mountRouterFixture(page);
  const view=frame.locator('.router-check'), state={body,actions:[],fail:0};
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
  await expect(current.locator('.rc-success')).toContainText('Linked and online');
  await expect(view).toContainText('3 links need attention');
  expect(state.actions.filter(a=>a.action!=='read')).toHaveLength(1);
  await view.getByText('Next unit →').click();
  await expect(current).toContainText('Helios 015');
  await expect(current.locator('.rc-success')).toHaveCount(0);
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
  await expect(current.getByRole('link',{name:/another provider/})).toHaveAttribute('href',/camera-detail.html\?id=11#routerInfo/);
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

test('Fix is visible on each problem row and opens the exact repair without scrolling to details',async({page})=>{
  const {frame,state,view,start}=await setup(page);
  state.body.inventory.push(
    {productId:'116',unit:'HELIOS 099',label:'Helios 099',placement:'FIELD',issue:'On hold',checks:{hold:'oldSerial'}},
    {productId:'117',unit:'HELIOS 098',label:'Helios 098',placement:'FIELD',issue:'On hold',checks:{hold:'identity'}}
  );
  await frame.getByRole('button',{name:'Refresh routers',exact:true}).click();
  await frame.getByRole('button',{name:'Review field links (6)'}).click();
  const list=frame.getByLabel('Router records',{exact:true});
  const fix=id=>list.getByRole('button',{name:new RegExp('^Fix .*A#'+id+'$')});
  await expect(list.locator('.rc-fix')).toHaveCount(6);
  await expect(list.getByRole('button',{name:/^Fix /})).toHaveCount(6);
  await expect(list.getByText('Fix →').first()).toBeInViewport();
  expect(await list.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/vis-list-'+page.viewportSize().width+'.png'});
  for(const [id,action] of [['112','Link the Product ID'],['114','IP conflict'],['115','Identify the modem'],['116','Old router link on hold'],['117','Product label changed'],['111','Confirm the mHelp name']]){
    const button=fix(id),label=button.locator('.rc-fix');
    expect((await label.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await label.click();
    const dialog=frame.getByRole('dialog',{name:'Fix router for A#'+id});
    await expect(dialog).toContainText(action);
    await expect(dialog.getByRole('button',{name:'Close',exact:true})).toBeInViewport();
    expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
    if(id==='112'||id==='115'){
      const confirm=dialog.getByRole('button',{name:/Confirm & link/});
      await expect(confirm).toBeDisabled();
      await dialog.getByLabel('Installed InHand serial').fill(id==='112'?'RT001112':'RT001115');
      if(id==='112')await expect(confirm).toBeEnabled();
      else await expect(confirm).toBeDisabled();
    }
    if(['114','116','117'].includes(id)){
      await expect(dialog.getByText('Find router in InHand',{exact:false})).toHaveAttribute('href',/^https:\/\/iot\.inhandnetworks\.com/);
      await expect(dialog.getByRole('link',{name:/in COS/})).toHaveAttribute('href',/camera-health.html\?unit=/);
      await expect(dialog.getByRole('button',{name:/Confirm/})).toHaveCount(0);
    }
    if(id==='114'&&process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/vis-action-'+page.viewportSize().width+'.png'});
    if(id==='111'){
      expect(state.actions.every(a=>a.action==='read')).toBe(true);
      await dialog.getByRole('button',{name:'Confirm name for A#111'}).click();
      await expect(dialog).toContainText('Name hold cleared for A#111');
      await expect(dialog.locator('.rc-success')).toContainText('Linked and online');
    }
    await dialog.getByRole('button',{name:'Close',exact:true}).click();
    await expect(dialog).toHaveCount(0);
  }
  await expect(start).toBeEnabled();
  await expect(view).toContainText('5 links need attention');
  await expect(fix('111')).toHaveCount(0);
  expect(state.actions.filter(a=>a.action!=='read')).toHaveLength(1);
});
test('the repair checkmark follows only a current, confirmed online link for the selected A#',async({page})=>{
  const body=sample();
  const item={productId:'2340650',label:'Helios 020',placement:'FIELD',issue:'No camera unit linked to this Product ID.',checks:{allowProduct:true}};
  const router={unit:'HELIOS 020',serial:'RT0028126',status:'online',at:new Date(Date.now()-60000).toISOString()};
  body.inventory.push(item);
  body.routers.push(router);
  const {frame,state}=await setup(page,body);
  const fix=frame.getByRole('button',{name:'Fix Helios 020 · A#2340650'});
  await expect(fix).toBeVisible();
  // The list still shows Fix while the next read picks up the corrected record.
  item.unit=router.unit; delete item.issue; delete item.checks;
  await fix.click();
  const dialog=frame.getByRole('dialog',{name:'Fix router for A#2340650'});
  const success=dialog.locator('.rc-success');
  const again=dialog.getByRole('button',{name:'Check again',exact:true});
  await expect(success).toContainText('Linked and online');
  await expect(success).toHaveCSS('color','rgb(52, 211, 153)');
  await expect(success.locator('svg')).toBeInViewport();
  await expect(dialog).toContainText('28126');
  expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+'/router-success-'+page.viewportSize().width+'.png'});

  state.fail=503;
  await again.click();
  await expect(dialog.getByRole('alert')).toContainText('Check incomplete');
  await expect(success).toHaveCount(0);
  state.fail=0; router.status='offline';
  await dialog.getByRole('button',{name:'Retry this unit'}).click();
  await expect(dialog).toContainText('Linked but offline');
  await expect(success).toHaveCount(0);
  router.status='online'; router.at=new Date(Date.now()-90*60000).toISOString();
  await again.click();
  await expect(dialog).toContainText('Waiting for InHand');
  await expect(success).toHaveCount(0);
  router.at=new Date(Date.now()-60000).toISOString();
  await again.click();
  await expect(success).toContainText('Linked and online');
  await dialog.getByRole('button',{name:/Next issue/}).click();
  await expect(frame.getByRole('dialog')).toContainText('Confirm the mHelp name');
  await expect(frame.getByRole('dialog').locator('.rc-success')).toHaveCount(0);
  expect(state.actions.every(a=>a.action==='read')).toBe(true);
});
test('row retry keeps the requested A# and a denied private lookup offers recovery',async({page})=>{
  const {frame,state}=await setup(page);
  state.fail=503;
  await frame.getByRole('button',{name:'Fix SPOTTER 222 · A#114'}).click();
  const dialog=frame.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('Check incomplete');
  state.fail=0;
  await dialog.getByText('Retry this unit').click();
  await expect(dialog).toContainText('IP conflict with SPOTTER 224');
  state.fail=403;
  await dialog.getByText('Check again',{exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(frame.getByText('Field repair tools unavailable')).toBeVisible();
  await expect(frame.getByText(/A#114/)).toHaveCount(0);
  state.fail=0;
  await frame.getByText('Retry repair tools').click();
  await expect(frame.getByRole('button',{name:'Fix SPOTTER 222 · A#114'})).toBeVisible();
  expect(state.actions.every(a=>a.action==='read')).toBe(true);
});
test('unmatched and missing-A# entries offer an actionable path without inferring a unit',async({page})=>{
  const {frame,state}=await setup(page);
  await frame.getByRole('button',{name:/^Alerts/}).click();
  await frame.getByRole('button',{name:/Review Test - Broken/}).click();
  await expect(frame.locator('.router-unlinked-row')).toBeFocused();
  await expect(frame.locator('.router-unlinked-row')).toContainText('Keep unlinked');
  await frame.getByRole('button',{name:'← All routers'}).click();
  await frame.getByRole('button',{name:'Find A# HELIOS 015'}).click();
  const detail=frame.getByLabel('Selected router details');
  await expect(detail.getByRole('combobox')).toHaveValue('');
  await detail.getByRole('combobox').selectOption('112');
  await expect(frame.getByRole('dialog')).toContainText('Link the Product ID');
  await expect(frame.getByRole('dialog').getByLabel('Installed InHand serial')).toHaveValue('');
  expect(state.actions.every(a=>a.action==='read')).toBe(true);
});

test('camera card shortcuts filter, reset, find unlinked hardware and advance without a write',async({page})=>{
  const {frame,state}=await setup(page);
  const workspace=frame.getByRole('region',{name:'InHand Routers workspace'});
  const shortcuts=workspace.getByRole('group',{name:'Router tools'});
  const list=workspace.getByLabel('Router records',{exact:true});
  const action=shortcuts.getByRole('button',{name:/Fix links/});
  await expect(action).toBeInViewport();
  await expect(list.locator('.rc-fix').first()).toBeInViewport();
  expect(await workspace.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  for(const button of await shortcuts.getByRole('button').all()){
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    expect(await button.locator('svg').count()).toBe(1);
  }
  await frame.getByLabel('Search routers').fill('HELIOS');
  await action.click();
  await expect(frame.getByLabel('Search routers')).toHaveValue('');
  await expect(action).toHaveAttribute('aria-pressed','true');
  await expect(list.locator('.rc-fix')).toHaveCount(4);
  await list.getByRole('button',{name:/^Fix .*A#111/}).click();
  const dialog=frame.getByRole('dialog');
  await expect(dialog.getByText('Confirm name for A#111')).toBeEnabled();
  await dialog.getByRole('button',{name:/Next issue/}).click();
  await expect(dialog).toHaveAccessibleName('Fix router for A#112');
  await expect(dialog.getByLabel('Installed InHand serial')).toHaveValue('');
  await expect(dialog.getByRole('button',{name:/Confirm & link/})).toBeDisabled();
  await dialog.getByText('Close',{exact:true}).click();
  await frame.getByRole('button',{name:'Clear filters'}).click();
  await expect(frame.getByLabel('Router status filter')).toHaveValue('all');
  await shortcuts.getByRole('button',{name:/Unlinked/}).click();
  await frame.getByLabel('Search unlinked routers').fill('RT001115');
  await expect(frame.locator('.router-unlinked-row')).toHaveCount(1);
  await frame.getByLabel('Search unlinked routers').fill('no match');
  await frame.getByRole('button',{name:/Clear search/}).click();
  await expect(frame.locator('.router-unlinked-row')).toHaveCount(1);
  await frame.locator('.router-tile-unknown').click();
  await expect(frame.getByLabel('Router status filter')).toHaveValue('unknown');
  await expect(list.getByRole('button')).toHaveCount(4);
  expect(state.actions.every(a=>a.action==='read')).toBe(true);
});
