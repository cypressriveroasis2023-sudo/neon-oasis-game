import { openWorkspace } from './navigation-helper.mjs';
import { test, expect } from '@playwright/test';

// The Helios unit console: tapping a unit on the Victron page opens it (Brief, Overview, Alerts, Details).
// Every record is synthetic. Every request off this machine is answered here or blocked, and all are reads.
const origin = process.env.COS_VRM_TEST_ORIGIN || 'http://127.0.0.1:4173';
const edge = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-operations-pages';
const historyUrl = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-vrm-history';
const mpptUrl = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-vrm-mppt-read';
const unit = (installationId, name) => ({installationId, name, portalUrl: `https://vrm.victronenergy.com/installation/${installationId}/dashboard`, embedUrl: null});
const sync = {state: 'current', lastAttemptAt: '2026-10-09T12:00:00Z', lastSuccessAt: '2026-10-09T12:00:00Z', nextSyncAt: '2026-10-09T12:15:00Z', error: null, scheduleActive: true};
const units = [unit(3100001, 'HELIOS 001'), unit(3100002, 'HELIOS 002'), unit(3100003, 'HELIOS 003'), unit(3100004, 'HELIOS 004')];
// The page's clock is held at 9:11 PM so the night-time checks (Tonight, today's solar) do not depend on when this runs.
const NOW = new Date(2026, 11, 15, 21, 11, 0).getTime();
// One test looks at a morning instead (when the sun will have the battery full). Everything below reads `clock`.
const MORNING = new Date(2026, 11, 15, 9, 30, 0).getTime();
let clock = NOW;
test.afterEach(() => { clock = NOW; });

function power(item, {soc, volts, amps, watts, solar, load, ageMin = 1, alarm = 0}) {
  const observedAt = new Date(clock - ageMin * 60000).toISOString();
  const m = (metric, value, unit, source = 'system', instance = 0) => ({metric, value, unit, source, instance, observedAt});
  return {installationId: item.installationId, name: item.name, lastAttemptAt: new Date(clock).toISOString(), errorCode: null, measurements: [
    m('battery_soc', soc, '%'), m('battery_voltage', volts, 'V'), m('battery_current', amps, 'A'), m('battery_power', watts, 'W'),
    m('solar_power', solar, 'W'), m('load_power', load, 'W'), m('battery_soc', soc, '%', 'battery', 512), m('solar_power', solar, 'W', 'solarcharger', 279),
    ...(alarm ? [m('low_soc_alarm', alarm, 'state')] : []),
  ]};
}
// 48 hours of 15-minute readings ending now: sun from 8 AM to 5 PM, a steady 33 W load.
function history(item, endSoc) {
  const points = [], end = Math.floor(clock / 1000);
  let soc = 80;
  for (let t = end - 48 * 3600; t <= end; t += 900) {
    const hour = new Date(t * 1000).getHours() + new Date(t * 1000).getMinutes() / 60;
    const solar = hour > 8 && hour < 17 ? Math.round(330 * Math.sin((hour - 8) / 9 * Math.PI)) : 0, battery = solar - 33;
    soc = Math.max(5, Math.min(100, soc + battery * 0.25 / 29.5));
    points.push([t, Math.round(soc * 10) / 10, solar, battery]);
  }
  // Line the saved history up with the battery reading the page shows now.
  const shift = endSoc - points[points.length - 1][1];
  return {installationId: item.installationId, name: item.name, points: points.map(p => [p[0], Math.max(0, Math.min(100, Math.round((p[1] + shift) * 10) / 10)), p[2], p[3]])};
}

async function mount(page, {extras, first = {soc: 45, volts: 22.2, amps: -1.5, watts: -33, solar: 0, load: 33}} = {}) {
  const requests = [], json = (route, body, status = 200) => route.fulfill({status, contentType: 'application/json', headers: {'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type'}, body: JSON.stringify(body)});
  await page.route('**/*', async route => {
    const url = route.request().url();
    if (url === origin + '/vision-test') return route.fulfill({contentType: 'text/html', body: `<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}iframe{border:0;width:100%;height:100vh}</style></head><body><iframe title="Native Vision" src="/?theme=vision#victron-vrm"></iframe><script>addEventListener('message',e=>{if(e.origin===location.origin&&e.data.type==='COS_OPERATIONS_TOKEN_REQUEST')e.source.postMessage({type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId:e.data.requestId,accessToken:'synthetic-only',role:'owner'},location.origin)});</script></body></html>`});
    if (url.startsWith(origin + '/')) return route.continue();
    if (![edge, historyUrl, mpptUrl].includes(url)) return route.abort('blockedbyclient');
    if (route.request().method() === 'OPTIONS') return json(route, {}, 204);
    if (url === historyUrl) return json(route, {units: [history(units[0], first.soc), history(units[2], 16)]});
    if (url === mpptUrl) return json(route, {
      units: [{installationId: 3100001, observedAt: Math.floor(clock / 1000) - 60, yieldToday: 0.62, yieldYesterday: 1.1, peakToday: 310, peakYesterday: 330, panelVolts: 38, errorCode: 0}],
      placements: [{name: 'HELIOS 001', placement: 'FIELD', zip: '77301'}, {name: 'HELIOS 002', placement: 'SHOP', zip: null}, {name: 'HELIOS 003', placement: 'FIELD', zip: '77301'}, {name: 'HELIOS 004', placement: 'FIELD', zip: '77301'}],
      // Battery temperature, inverter / charger and AC loads: only once the server sends them.
      ...(extras ? {extras} : {}),
    });
    const request = route.request().postDataJSON(); requests.push(request);
    if (request.method !== 'GET') throw Error('Unexpected write in a read-only test');
    const data = request.path.startsWith('/api/vrm-') ? {items: units, sync, power: [
        power(units[0], first),
        power(units[1], {soc: 71, volts: 23.4, amps: 0, watts: 0, solar: 0, load: 0, ageMin: 60 * 24 * 9}),
        power(units[2], {soc: 16, volts: 20.9, amps: -1.6, watts: -34, solar: 0, load: 34, alarm: 2}),
        power(units[3], {soc: 97, volts: 24.8, amps: -1.4, watts: -34, solar: 0, load: 34}),
      ]}
      : request.path === '/api/session' ? {authorized: true, name: 'Fixture user', role: 'Owner', features: {}}
      : request.path === '/api/routers' ? {items: [], source: 'camera_health', gpsAvailable: false, generatedAt: new Date(clock).toISOString()} : {items: []};
    return json(route, data);
  });
  await page.clock.setFixedTime(clock);
  await page.goto(origin + '/vision-test');
  const frame = page.frameLocator('iframe');
  await expect(frame.getByText('OPERATIONS CONNECTED', {exact: true})).toBeVisible();
  await openWorkspace(frame, 'Victron VRM');
  await expect(frame.getByRole('heading', {name: 'Helios power monitoring'})).toBeVisible();
  return {frame, requests};
}
const tile = (frame, name) => frame.getByRole('navigation', {name: 'Helios installations'}).getByRole('button', {name: new RegExp('^' + name + ' ')});
// Primary tiles now open the verified camera card when the unit has a saved equipment match.
// The existing read-only console is available explicitly for the selected installation.
async function openConsole(frame,name){
  const nav=frame.getByRole('navigation',{name:'Helios installations'});
  await expect(tile(frame,name)).toBeVisible();
  for(let index=0;index<10;index++){
    const order=await nav.getByRole('button').evaluateAll(buttons=>buttons.map(b=>({name:b.querySelector('strong')?.textContent,selected:b.getAttribute('aria-pressed')==='true'})));
    const selected=order.findIndex(b=>b.selected),wanted=order.findIndex(b=>b.name===name);
    if(selected===wanted)break;
    if(selected<0||wanted<0)throw Error('Missing fixture installation');
    await frame.getByRole('button',{name:wanted>selected?'Next Helios unit':'Previous Helios unit',exact:true}).click();
  }
  await expect(tile(frame,name)).toHaveAttribute('aria-pressed','true');
  await frame.getByRole('button',{name:'Power console',exact:true}).click();
}
const shot = async (page, testInfo, name) => { if (process.env.SHOT_DIR) await page.screenshot({path: `${process.env.SHOT_DIR}/helios-console-${name}-${testInfo.project.name}.png`}); };

test('Power console opens with the battery, solar and loads, and it fits the screen', async ({page}, testInfo) => {
  const {frame, requests} = await mount(page);
  await openConsole(frame, 'HELIOS 001');
  const box = frame.getByRole('dialog', {name: 'HELIOS 001 power console'});
  await expect(box).toBeVisible();
  await expect(box.getByRole('tab', {name: 'Brief'})).toHaveAttribute('aria-selected', 'true');
  await expect(box.getByRole('img', {name: 'Battery 45 percent, discharging. Solar 0 watts. DC loads 33 watts.'})).toBeVisible();
  await expect(box.getByText('Running on battery: 33 W out, no sun.', {exact: true})).toBeVisible();
  await expect(box.getByText('Field', {exact: true})).toBeVisible();
  // The console never spills off the screen, on a phone or a desk.
  const fit = await box.evaluate(el => { const r = el.getBoundingClientRect(); return {left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: innerWidth, h: innerHeight, wide: document.documentElement.scrollWidth}; });
  expect(fit.left).toBeGreaterThanOrEqual(0); expect(fit.right).toBeLessThanOrEqual(fit.w); expect(fit.top).toBeGreaterThanOrEqual(0); expect(fit.bottom).toBeLessThanOrEqual(fit.h); expect(fit.wide).toBeLessThanOrEqual(fit.w);
  await shot(page, testInfo, 'brief');

  await box.getByRole('tab', {name: 'Overview'}).click();
  const battery = box.getByRole('article', {name: 'Battery'});
  await expect(battery).toContainText('45%'); await expect(battery).toContainText('Discharging');
  await expect(battery).toContainText('22.20V'); await expect(battery).toContainText('\u22121.5A'); await expect(battery).toContainText('\u221233W');
  await expect(box.getByRole('article', {name: 'DC loads'})).toContainText('33W');
  await expect(box.getByRole('article', {name: 'Solar yield'})).toContainText('Today 0.62 kWh');
  await expect(box.getByRole('img', {name: /^Solar by hour over the last 24 hours/})).toBeVisible();
  const squeezed = await box.locator('.hc-card').evaluateAll(cards => cards.filter(card => card.scrollWidth > card.clientWidth + 1).length);
  expect(squeezed).toBe(0);
  await shot(page, testInfo, 'overview');

  await box.getByRole('tab', {name: 'Details'}).click();
  await expect(box.getByText('Battery monitor 512', {exact: true})).toBeVisible();
  await expect(box.getByText('Solar charger 279', {exact: true})).toBeVisible();
  await expect(box.getByRole('link', {name: 'Open HELIOS 001 in VRM'})).toHaveAttribute('href', units[0].portalUrl);
  await shot(page, testInfo, 'details');

  // Close puts the page back, with the unit still the selected one.
  await box.getByRole('button', {name: 'Close console'}).click();
  await expect(box).toHaveCount(0);
  await expect(tile(frame, 'HELIOS 001')).toHaveAttribute('aria-pressed', 'true');
  expect(requests.every(r => r.method === 'GET')).toBeTruthy();
});

test('No alerts is only said on a current reading, a Victron alarm is listed once, and the arrows step through units', async ({page}, testInfo) => {
  const {frame} = await mount(page);
  // Field units come first on the page and Shop units last: 001, 003, 004, then 002.
  await openConsole(frame, 'HELIOS 004');
  const fine = frame.getByRole('dialog', {name: 'HELIOS 004 power console'});
  await fine.getByRole('tab', {name: 'Alerts'}).click();
  await expect(fine.getByText('No current alerts', {exact: true})).toBeVisible();
  await shot(page, testInfo, 'alerts');

  await fine.getByRole('button', {name: 'Next unit in console'}).click();
  const shop = frame.getByRole('dialog', {name: 'HELIOS 002 power console'});
  await expect(shop.getByRole('img', {name: 'Battery 71 percent, old reading. Solar not reported. DC loads not reported.'})).toBeVisible();
  await expect(shop.getByText('In the shop and not powered. Not counted as down.', {exact: false})).toBeVisible();
  await expect(shop.getByRole('button', {name: 'Next unit in console'})).toBeDisabled();
  await shop.getByRole('tab', {name: 'Alerts'}).click();
  await expect(shop.getByText('Alerts not known', {exact: true})).toBeVisible();
  await expect(shop.getByText('No current alerts', {exact: true})).toHaveCount(0);
  await shot(page, testInfo, 'old');

  await shop.getByRole('button', {name: 'Previous unit in console'}).click();
  await frame.getByRole('dialog', {name: 'HELIOS 004 power console'}).getByRole('button', {name: 'Previous unit in console'}).click();
  const low = frame.getByRole('dialog', {name: 'HELIOS 003 power console'});
  await expect(low).toBeVisible();
  await low.getByRole('tab', {name: /^Alerts/}).click();
  const list = low.getByRole('list', {name: 'Current alerts'});
  await expect(list.getByText('Low battery', {exact: true})).toHaveCount(1);
  await expect(list.getByText('Victron alarm', {exact: true})).toHaveCount(1);
  await shot(page, testInfo, 'alarm');

  await page.keyboard.press('Escape');
  await expect(low).toHaveCount(0);
  await expect(tile(frame, 'HELIOS 003')).toHaveAttribute('aria-pressed', 'true');
});

test('With Victron\'s extra readings: battery temperature, Inverter / charger and AC loads take Victron\'s places', async ({page}, testInfo) => {
  const S = Math.floor(NOW / 1000), base = {checkedAt: S - 120, batteryTemp: null, batteryTempAt: null, inverterState: null, inverterMode: null, inverterAt: null, systemState: null, systemStateAt: null, acLoad: null, acLoadAt: null};
  const {frame, requests} = await mount(page, {extras: [
    // HELIOS 001: no inverter, as Victron's own console shows a Helios. HELIOS 003: an inverter / charger running an AC load.
    {...base, installationId: 3100001, hasInverter: false, batteryTemp: 14, batteryTempAt: S - 60, systemState: 0, systemStateAt: S - 60, devices: [
      {service: 'battery', instance: 278, version: 'v4.16', common: 'v4.19', at: S - 60}, {service: 'platform', instance: 0, version: 'v3.55', common: null, at: S - 60},
      {service: 'solarcharger', instance: 279, version: 'v1.64', common: 'v1.64', at: S - 60}]},
    {...base, installationId: 3100003, hasInverter: true, batteryTemp: 21.4, batteryTempAt: S - 60, inverterState: 9, inverterMode: 3, inverterAt: S - 60, acLoad: 120.4, acLoadAt: S - 60},
  ]});
  await openConsole(frame, 'HELIOS 001');
  let box = frame.getByRole('dialog', {name: 'HELIOS 001 power console'});
  await box.getByRole('tab', {name: 'Overview'}).click();
  await expect(box.getByRole('article', {name: 'Battery'})).toContainText('14 \u00b0C \u00b7 57 \u00b0F');
  const inverter = box.getByRole('article', {name: 'Inverter / charger'}), ac = box.getByRole('article', {name: 'AC loads'});
  await expect(inverter).toContainText('Off'); await expect(inverter).toContainText('No inverter on this unit');
  await expect(ac).toContainText('--W'); await expect(ac).toContainText('No AC power on this unit');
  // COS's own two estimates are still there, in a row underneath.
  const estimates = box.getByRole('group', {name: 'COS estimates'});
  await expect(estimates.getByRole('article', {name: 'Tonight'})).toBeVisible(); await expect(estimates.getByRole('article', {name: 'Without sun'})).toBeVisible();
  // Victron's order: Solar on the left, Inverter / charger above the battery, AC loads above DC loads.
  const at = async name => box.getByRole('article', {name}).evaluate(el => { const r = el.getBoundingClientRect(); return {x: r.left, y: r.top, b: r.bottom}; });
  const [inv, acAt, batt, dc, night] = [await at('Inverter / charger'), await at('AC loads'), await at('Battery'), await at('DC loads'), await at('Tonight')];
  expect(Math.abs(inv.x - batt.x)).toBeLessThan(2); expect(inv.b).toBeLessThanOrEqual(batt.y);
  expect(Math.abs(acAt.x - dc.x)).toBeLessThan(2); expect(acAt.b).toBeLessThanOrEqual(dc.y); expect(night.y).toBeGreaterThanOrEqual(batt.b);
  const squeezed = await box.locator('.hc-card').evaluateAll(cards => cards.filter(card => card.scrollWidth > card.clientWidth + 1).length);
  expect(squeezed).toBe(0);
  const fit = await box.evaluate(el => { const r = el.getBoundingClientRect(); return {right: r.right, bottom: r.bottom, w: innerWidth, h: innerHeight, wide: document.documentElement.scrollWidth}; });
  expect(fit.right).toBeLessThanOrEqual(fit.w); expect(fit.bottom).toBeLessThanOrEqual(fit.h); expect(fit.wide).toBeLessThanOrEqual(fit.w);
  // COS's third estimate: when the sun will have it full. At 9:11 PM that is "after sunrise", never a made-up time.
  const charge = estimates.getByRole('article', {name: 'Full charge'});
  await expect(charge).toContainText('charges after sunrise');
  await shot(page, testInfo, 'extras-none');
  // Details: the firmware each device runs, which one is behind the rest, and where updates are done.
  await box.getByRole('tab', {name: 'Details'}).click();
  const firmware = box.getByRole('list', {name: 'Firmware'});
  await expect(firmware.getByRole('listitem')).toHaveCount(3);
  await expect(firmware.getByRole('listitem').nth(0)).toContainText('Battery monitor 278'); await expect(firmware.getByRole('listitem').nth(0)).toContainText('v4.16');
  await expect(firmware.getByRole('listitem').nth(0)).toContainText('Most units like this run v4.19');
  await expect(firmware.getByRole('listitem').nth(1)).toContainText('Victron hub (GX)'); await expect(firmware.getByRole('listitem').nth(2)).toContainText('Same as most units like this');
  await expect(box.getByText('Updates are done in VRM')).toBeVisible();
  await expect(box.getByText('Settings and firmware updates stay in VRM.')).toBeVisible();
  await shot(page, testInfo, 'firmware');

  // The next unit: an inverter / charger that is running.
  await box.getByRole('button', {name: 'Next unit in console'}).click();
  box = frame.getByRole('dialog', {name: 'HELIOS 003 power console'});
  await box.getByRole('tab', {name: 'Overview'}).click();
  await expect(box.getByRole('article', {name: 'Inverter / charger'})).toContainText('Inverting'); await expect(box.getByRole('article', {name: 'Inverter / charger'})).toContainText('Switch: On');
  await expect(box.getByRole('article', {name: 'AC loads'})).toContainText('120W'); await expect(box.getByRole('article', {name: 'Battery'})).toContainText('21 \u00b0C \u00b7 71 \u00b0F');
  await shot(page, testInfo, 'extras-inverter');

  // A unit the reader has not read yet says so instead of showing a made-up "Off".
  await box.getByRole('button', {name: 'Next unit in console'}).click();
  box = frame.getByRole('dialog', {name: 'HELIOS 004 power console'});
  await box.getByRole('tab', {name: 'Overview'}).click();
  await expect(box.getByRole('article', {name: 'Inverter / charger'})).toContainText('Not read yet');
  await expect(box.getByRole('article', {name: 'Battery'})).not.toContainText('\u00b0C');
  expect(requests.every(r => r.method === 'GET')).toBeTruthy();
});

test('In the morning the console says when the sun will have the battery full', async ({page}, testInfo) => {
  clock = MORNING;
  const {frame, requests} = await mount(page, {extras: [], first: {soc: 86, volts: 25.4, amps: 5.2, watts: 132, solar: 165, load: 33}});
  await openConsole(frame, 'HELIOS 001');
  const box = frame.getByRole('dialog', {name: 'HELIOS 001 power console'});
  // Brief: one plain line under the dial, to the quarter hour, and it says it is for the sun as it is now.
  await expect(box.locator('.hc-fullby')).toHaveText(/^Full by about (1[01]:(00|15|30|45)\s?AM|12:(00|15)\s?PM) at this sun\.$/);   // the made-up battery really fills near 11:30
  await shot(page, testInfo, 'fullby-brief');
  await box.getByRole('tab', {name: 'Overview'}).click();
  const charge = box.getByRole('group', {name: 'COS estimates'}).getByRole('article', {name: 'Full charge'});
  await expect(charge.locator('.hc-mid')).toHaveText(/^(1[01]:(00|15|30|45)\s?AM|12:(00|15)\s?PM)$/);
  await expect(charge).toContainText(/about (\d+ h( \d+ min)?|\d+ min) at this sun/);
  // Three estimates side by side, none squeezed, all on the screen.
  const squeezed = await box.locator('.hc-card').evaluateAll(cards => cards.filter(card => card.scrollWidth > card.clientWidth + 1).length);
  expect(squeezed).toBe(0);
  const fit = await box.evaluate(el => { const r = el.getBoundingClientRect(); return {right: r.right, bottom: r.bottom, w: innerWidth, h: innerHeight}; });
  expect(fit.right).toBeLessThanOrEqual(fit.w); expect(fit.bottom).toBeLessThanOrEqual(fit.h);
  await shot(page, testInfo, 'fullby-overview');
  // No firmware list until the server sends one.
  await box.getByRole('tab', {name: 'Details'}).click();
  await expect(box.getByRole('list', {name: 'Firmware'})).toHaveCount(0);
  expect(requests.every(r => r.method === 'GET')).toBeTruthy();
});
