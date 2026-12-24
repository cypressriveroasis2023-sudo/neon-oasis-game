import {readFileSync} from 'node:fs';
import {expect} from '@playwright/test';
import {mountFleet, fresh} from './fleet-dashboard-fixtures.mjs';
import {countUnits} from '../shared/starUnitStatus.ts';

const frame = readFileSync(new URL('./fixtures/wall-one-frame.mp4', import.meta.url));
const cameras = [1, 2].map(n => ({id: 414 + n, name: 'SPOTTER 002 / Cam ' + n, port: 1300 + n * 100, model: 'ALI-PB81-AI-D'}));
const drive = 'https://drive.google.com/file/d/fixture-only/view';
const cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type,x-cos-receipt,x-cos-label,x-cos-case', 'access-control-allow-methods': 'POST,OPTIONS'};
const failure = error => ({status: 503, json: {error}});

// Use the real board's closed shadow root and mountFleet's isolated session and fixed clock.
const inBoard = (host, fn, input) => host.evaluate((element, [source, arg]) =>
  (0, eval)('(' + source + ')')(element.cosBoardRoot, arg), [fn.toString(), input]);
async function openDesk(page, respond, it = false, investigationOwner=false) {
  const units = [{
    unit: 'SPOTTER 002', placement: 'FIELD', site: 'Fixture yard', state: 'RED', cameras: 2, online: 0, offline: 2,
    unknown: 0, down: [], onlineInShop: false, publicIp: null, observedAt: fresh, source: 'star4live',
    cameraList: cameras.map(({name}) => ({name, status: 'offline', atSite: true})),
  }];
  const cameraStatus = {
    contract: 'COS_STAR_UNIT_STATUS_V1', units, counts: countUnits(units), canEdit: true, handEditsRead: true, otherSourcesRead: true,
    feed: {provider: 'star4live', syncedAt: fresh, status: 'ok', enabled: true, fresh: true, ageMs: 1000}, refreshedAt: fresh,
  };
  const sdReport=investigationOwner?{day:'2026-10-04',checkedAt:fresh,cameras:[{id:415,unit:'SPOTTER 002',camera:cameras[0].name,verdict:'green',reason:'Saved recording index checked',recordedS:86400,daysHeld:12,totalMb:128000,at:fresh}]}:null;
  const {app, state} = await mountFleet(page, it, {cameraStatus,investigationOwner,sdReport});
  const host = app.locator('.cos-board-host');
  const asked = [];
  await page.route(/\/functions\/v1\/cos-camera-desk(\?|$)/, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const fileAction=new URL(route.request().url()).searchParams.get('deskFile');
    const body=fileAction?{action:fileAction+'-file',receipt:route.request().headers()['x-cos-receipt'],file:route.request().postDataBuffer(),caseId:route.request().headers()['x-cos-case']}:route.request().postDataJSON();
    asked.push(body);
    const reply = await respond(body) ?? (body.action === 'cameras' ? {json: {cameras}}
      : body.action === 'clips' ? {json: {clips: []}} : failure('Unexpected Desk request'));
    return route.fulfill({status: 200, headers: cors, ...reply});
  });
  await expect.poll(() => inBoard(host, root => root.querySelector('#list .row .name')?.textContent)).toBe('Spotter 002');
  await inBoard(host, root => root.querySelector('#list .row').click());
  await expect.poll(() => inBoard(host, root => !!root.querySelector('[aria-controls="cardDesk"]'))).toBe(true);
  await inBoard(host, root => root.querySelector('[aria-controls="cardDesk"]').click());
  return {host, asked, state};
}

const count = (host, selector) => inBoard(host, (root, query) => root.getElementById('cardDesk').querySelectorAll(query).length, selector);
const content = (host, selector) => inBoard(host, (root, query) => query
  ? [...root.getElementById('cardDesk').querySelectorAll(query)].map(el => el.textContent).join(' ')
  : root.getElementById('cardDesk').textContent, selector);
const ready = host => expect.poll(() => count(host, '.dk-cam:enabled')).toBe(2);
const press = (host, name, twice = false) => inBoard(host, (root, [label, repeat]) => {
  const b = [...root.querySelectorAll('#cardDesk button, #cardDesk summary')].find(el => el.textContent.trim() === label);
  if (!b || b.disabled || !b.getClientRects().length) throw Error('Desk control not available: ' + label);
  b.click();
  if (repeat) b.click();
}, [name, twice]);
const input = (host, selector, value) => inBoard(host, (root, [query, text]) => {
  const element = root.getElementById('cardDesk').querySelector(query);
  element.focus();
  element.value = text;
  element.dispatchEvent(new Event('input', {bubbles: true}));
  element.dispatchEvent(new Event('change', {bubbles: true}));
  return element.isConnected && root.activeElement === element && element.value === text;
}, [selector, value]);

// Probe the actual encoder configuration required by the preview, not a mocked codec.
export const previewAvcCapability = page => page.evaluate(async () => {
  const config={codec:'avc1.420028',width:720,height:576,bitrate:1658880,
    framerate:30,latencyMode:'quality',avc:{format:'avc'},hardwareAcceleration:'no-preference'};
  const encoder=typeof VideoEncoder!=='undefined' && !!(await VideoEncoder.isConfigSupported(config)).supported;
  const decoder=!!document.createElement('video').canPlayType('video/mp4; codecs="avc1.420028"');
  return {encoder,decoder};
});

export {frame,cameras,drive,cors,failure,inBoard,openDesk,count,content,ready,press,input};
