import {test,expect} from '@playwright/test';
import assert from 'node:assert/strict';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

// James, 11 Dec 2026: a Ranger's Web link went to the camera's :1400; Rangers and NVR units open at 81, 80 or 1900.
const unit = (name, extra = {}) => ({
  unit: name, placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'GREEN',
  cameras: 1, online: 1, offline: 0, unknown: 0, down: [], onlineInShop: false, publicIp: '203.0.113.42', observedAt: fresh,
  cameraList: [{name: name + ' / Cam 1', status: 'online', atSite: true, port: 1400}], source: 'star4live', ...extra,
});
const rows = [unit('RANGER 002'), unit('SPOTTER 202', {publicIp: '203.0.113.44', cameras: 2, online: 2, cameraList: [{name: 'SPOTTER 202 / Cam 1', status: 'online', atSite: true, port: 1400}, {name: 'SPOTTER 202 / Cam 2', status: 'online', atSite: true, port: 1500}]}), unit('SOLARSPOTTER 001', {publicIp: '203.0.113.43', cameraList: [{name: 'SOLARSPOTTER 001 / Cam 1', status: 'online', atSite: true, port: 1400}]})];
const report = {contract: 'COS_STAR_UNIT_STATUS_V1', units: rows.map((r, i) => ({...r, productId: String(3000000 + i)})), counts: countUnits(rows),
  feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000},
  handEditsRead: true, otherSourcesRead: true, canEdit: true, refreshedAt: fresh, source: 'Star4Live'};
const inBoard=(host,fn,input)=>host.evaluate((element,[source,a])=>(0,eval)('('+source+')')(element.cosBoardRoot,a),[fn.toString(),input]);

test('Ranger card opens the unit web page at 81, 80 and 1900; a Spotter adds them beside each camera port; a Solar Spotter keeps each camera port', async ({page},info)=>{
  test.skip(!['mobile-390','desktop-1440'].includes(info.project.name), 'phone and desktop');
  const {app} = await mountFleet(page,false,{cameraStatus:report,skipInitialFieldCount:true});
  const host=app.locator('.cos-board-host');
  await expect.poll(()=>inBoard(host,root=>root.querySelectorAll("#tiles .tile").length)).toBe(4);
  const open=(label)=>inBoard(host,(root,label)=>{ root.querySelector('#tiles .t-up').click();
    const row=[...root.querySelectorAll('#list .row')].find(r=>r.querySelector('.name').textContent===label); row.click();
    root.querySelector('[aria-controls="cameraRows"]').click(); return [...root.querySelectorAll('#cameraRows a')].filter(a=>!a.closest('.allports')).map(a=>[a.textContent,a.getAttribute('href')]); },label);
  const ranger=await open('Ranger 002');
  assert.deepEqual(ranger,[['Web :81','http://203.0.113.42:81'],['Web :80','http://203.0.113.42'],['Web :1900','http://203.0.113.42:1900']]);
  await page.screenshot({path:info.outputPath('ranger-002-card.png')});
  // James, 11 Dec 2026: all six web ports, folded away until opened.
  const fold=await inBoard(host,root=>{ const d=root.querySelector('#cameraRows details.allports'); const was=d.open; d.open=true;
    return {was, summary:d.querySelector('summary').textContent, links:[...d.querySelectorAll('a')].map(a=>a.getAttribute('href'))}; });
  assert.equal(fold.was,false);
  assert.equal(fold.summary,'All web ports (80, 81, 1400, 1500, 1600, 1700)');
  assert.deepEqual(fold.links,['http://203.0.113.42','http://203.0.113.42:81','http://203.0.113.42:1400','http://203.0.113.42:1500','http://203.0.113.42:1600','http://203.0.113.42:1700']);
  await inBoard(host,root=>root.querySelector('#cameraRows details.allports').scrollIntoView());
  await page.screenshot({path:info.outputPath('ranger-002-all-ports.png')});
  const apps=await inBoard(host,root=>{ root.querySelector('[aria-controls="cardApps"]').click(); return [...root.querySelectorAll('#cardApps a')].map(a=>a.textContent).filter(t=>/^Web :|^Port /.test(t)); });
  assert.deepEqual(apps,['Web :81','Web :80','Web :1900']);
  await inBoard(host,root=>root.querySelector('#panel .close').click());
  const spotter=await open('Spotter 202');
  assert.deepEqual(spotter.map(x=>x[1]),['http://203.0.113.44:81','http://203.0.113.44','http://203.0.113.44:1900',
    'http://203.0.113.44:1400','https://203.0.113.44:1443','http://203.0.113.44:1500','https://203.0.113.44:1543']);
  await inBoard(host,root=>root.querySelector('#panel .close').click());
  const solar=await open('Solar Spotter 001');
  assert.deepEqual(solar.map(x=>x[1]),['http://203.0.113.43:1400','https://203.0.113.43:1443']);
});
