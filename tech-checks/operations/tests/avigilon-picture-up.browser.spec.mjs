import {test, expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';
// James, 20 Dec 2026 ("A"): a Sniper / CAM V that missed one check but sent COS a picture in the last 15 minutes is Up.
const cors = {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST,GET,OPTIONS'};
const inBoard = (host, fn, input) => host.evaluate((el,[src,arg]) => (0,eval)('('+src+')')(el.cosBoardRoot,arg),[fn.toString(),input]);
const tiles = host => inBoard(host, root => root.getElementById('tiles')?.textContent || '');
async function board(page, pictureAt) {
  const rows = [{unit:'CAMV 013', productId:'2000013', placement:'FIELD', site:'Fixture yard', siteNamePending:false, state:'UNKNOWN',
    publicIp:'203.0.113.13', cameras:1, online:0, offline:0, unknown:1, down:[{name:'Avigilon check missed once, checking again',status:'unknown'}],
    onlineInShop:false, observedAt:fresh, cameraList:[], source:'ip_check', directCheck:{at:fresh, status:'offline', confirmed:false}}];
  const cameraStatus = {contract:'COS_STAR_UNIT_STATUS_V1', units:rows, counts:countUnits(rows), refreshedAt:fresh, source:'Star4Live',
    feed:{provider:'star4live',syncedAt:fresh,status:'ok',enabled:true,fresh:true,ageMs:1000}, handEditsRead:true, otherSourcesRead:true, canEdit:true};
  const {app} = await mountFleet(page, false, {cameraStatus, skipInitialFieldCount:true});
  await page.route(/\/functions\/v1\/cos-camera-wall(\?|$)/, route => {
    if (route.request().method()==='OPTIONS') return route.fulfill({status:204,headers:cors});
    const a = route.request().postDataJSON().action, reply = json => route.fulfill({headers:cors,json});
    if (a==='read') return reply({cameras:[]});
    if (a==='avigs') return reply({avigs:[{device:901,unit:'CAM V 013',port:1400,camera:'Camera 1',at:pictureAt,src:'direct',
      url:'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/avigilon/901-1400.jpg?token=x'}]});
    if (a==='recons') return reply({recons:[]});
    if (a==='drops') return reply({drops:[]});
    return reply({error:'Unexpected'},400);
  });
  return app.locator('.cos-board-host');
}
test('one missed Avigilon check with a fresh picture reads Up', async ({page}) => {
  const host = await board(page, fresh);
  await expect.poll(() => tiles(host), {timeout: 20000}).toMatch(/1\s*up/i);
  expect(await tiles(host)).toMatch(/0\s*unknown/i);
});
test('a picture older than 15 minutes changes nothing', async ({page}) => {
  const old = new Date(Date.parse(fresh) - 40*60000).toISOString();
  const host = await board(page, old);
  await expect.poll(() => tiles(host)).toMatch(/1\s*unknown/i);
  await page.waitForTimeout(1500);
  expect(await tiles(host)).toMatch(/1\s*unknown/i);
});
