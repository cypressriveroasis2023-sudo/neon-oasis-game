// "Full by" (when the sun will have a Helios battery full) and the firmware each Victron device runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {fullBy, sunWindow, WH_PER_POINT, FULL_SUN_PAD_S} from '../src/vrmHistory.ts';
import {consoleCharge, consoleFirmware} from '../src/heliosConsole.ts';
import {parseExtras} from '../src/vrmMppt.ts';
import {parseFirmwareRecords, firmwareText, createMpptSyncHandler} from '../../supabase/functions/cos-vrm-mppt-sync/mppt.ts';
import {safeVrmExtras} from '../../supabase/functions/cos-vrm-mppt-read/read.ts';

// Every reading here is made up. Times are built in local time, so the tests read the same in any time zone.
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const LOAD = 35;
/** A day of readings every 15 minutes: the sun from 8:00 to 17:00, `peak` watts at midday, charging a battery that starts at `start` %. */
function sunny(day, start, peak, until = [24, 0]) {
  const out = []; let soc = start;
  for (let m = 0; m < 24 * 60; m += 15) {
    if (m > until[0] * 60 + until[1]) break;
    const lit = m >= 8 * 60 && m <= 17 * 60, pot = lit ? peak * Math.sin(Math.PI * (m - 7.5 * 60) / (10 * 60)) : 0;
    const room = soc < 100, into = pot > LOAD ? (room ? pot - LOAD : 0) : pot - LOAD, solar = pot > LOAD && !room ? LOAD + 5 : Math.max(0, pot);
    out.push([at(day, 0, m) / 1000, Math.round(soc * 10) / 10, Math.round(solar), Math.round(pot > LOAD && !room ? 5 : into)]);
    soc = Math.max(0, Math.min(100, soc + into * 0.25 / WH_PER_POINT));
  }
  return out;
}
const minutes = s => { const d = new Date(s * 1000); return d.getHours() * 60 + d.getMinutes(); };

test('sun hours are the unit\'s own from yesterday, widened a little; the season\'s hours when there is no yesterday', () => {
  const [rise, set] = sunWindow(sunny(14, 70, 400), at(15, 9, 30));
  assert.equal(rise, 8 * 3600 - FULL_SUN_PAD_S);     // yesterday's first reading with the panel making power was 8:00
  assert.equal(set, 17 * 3600 + FULL_SUN_PAD_S);     // and the last was 5:00 PM
  const [r2, s2] = sunWindow([], at(15, 9, 30));
  assert.ok(r2 > 6.5 * 3600 && r2 < 8 * 3600 && s2 > 16.5 * 3600 && s2 < 18 * 3600, 'December in Texas');
});

test('a sunny morning: a time, close to when the battery really fills', () => {
  const whole = [...sunny(14, 75, 420), ...sunny(15, 72, 420)];
  const filled = whole.find(p => p[0] > at(15, 8) / 1000 && p[1] >= 99.9)[0];
  for (const [h, m, slack] of [[9, 0, 60], [9, 30, 45], [10, 0, 30]]) {
    const now = at(15, h, m), f = fullBy(whole.filter(p => p[0] <= now / 1000), now);
    assert.equal(f.kind, 'eta', h + ':' + m);
    assert.ok(Math.abs(f.at - filled) <= slack * 60, h + ':' + m + ' said ' + minutes(f.at) + ', filled at ' + minutes(filled));
    assert.ok(f.needWh > 0 && f.hours > 0);
  }
});

test('at the top: topping off while it still takes a good charge, full once it does not', () => {
  const base = sunny(14, 75, 420), now = at(15, 10, 30), tail = watts => [[now / 1000 - 1800, 100, 300, watts], [now / 1000 - 900, 100, 300, watts], [now / 1000, 100, 300, watts]];
  assert.deepEqual(fullBy([...base, ...tail(220)], now), {kind: 'topping'});
  assert.deepEqual(fullBy([...base, ...tail(6)], now), {kind: 'full'});
});

test('weak sun: will not fill today, with about where it will be by sundown', () => {
  const whole = [...sunny(14, 48, 90), ...sunny(15, 40, 90)], now = at(15, 12, 0);
  const f = fullBy(whole.filter(p => p[0] <= now / 1000), now), end = whole.filter(p => p[0] < at(15, 17, 30) / 1000).at(-1)[1];
  assert.equal(f.kind, 'short');
  assert.ok(Math.abs(f.reach - end) <= 4, 'said ' + f.reach + '%, ended the day at ' + end + '%');
});

test('not gaining, too early, after dark, and nothing current', () => {
  const y = sunny(14, 60, 400);
  const now = at(15, 12, 0), flat = [[now / 1000 - 1800, 55, 30, -8], [now / 1000 - 900, 55, 32, -6], [now / 1000, 55, 30, -8]];
  assert.equal(fullBy([...y, ...flat], now).kind, 'flat');
  const dawn = at(15, 8, 0), early = [[dawn / 1000 - 900, 60, 20, -15], [dawn / 1000, 60, 60, 25]];
  assert.equal(fullBy([...y, ...early], dawn).kind, 'early');
  const dark = at(15, 20, 0), night = [[dark / 1000 - 900, 80, 0, -36], [dark / 1000, 80, 0, -36]];
  assert.equal(fullBy([...y, ...night], dark).kind, 'night');
  assert.equal(fullBy(y, at(15, 12, 0)), null, 'the newest reading is hours old');
  assert.equal(fullBy([], at(15, 12, 0)), null); assert.equal(fullBy(null, at(15, 12, 0)), null);
});

test('console words: a time to the quarter hour, and nothing claimed on an old reading', () => {
  const whole = [...sunny(14, 75, 420), ...sunny(15, 72, 420)], now = at(15, 9, 30), cut = whole.filter(p => p[0] <= now / 1000);
  const c = consoleCharge(cut, now, true);
  assert.match(c.line, /^Full by about \d{1,2}:(00|15|30|45)\s?[AP]M at this sun\.$/);
  assert.match(c.sub, /^about (\d+ h( \d+ min)?|\d+ min) at this sun$/); assert.equal(c.tone, 'good');
  assert.equal(consoleCharge(cut, now, false), null);
  const weak = [...sunny(14, 30, 60), ...sunny(15, 22, 60)], noon = at(15, 12, 0), w = consoleCharge(weak.filter(p => p[0] <= noon / 1000), noon, true);
  assert.equal(w.head, 'Not today'); assert.match(w.line, /^Will not fill today at this sun: about \d+% by sundown\.$/); assert.equal(w.tone, 'low');
  const dark = at(15, 20, 0);
  assert.deepEqual(consoleCharge([...sunny(14, 60, 400), [dark / 1000, 80, 0, -36]], dark, true), {head: '--', sub: 'charges after sunrise', tone: 'mute', line: ''});
});

// Firmware ------------------------------------------------------------------------------------------------------------
const NOW = Date.parse('2026-12-26T17:00:00Z'), T = NOW / 1000 - 60;
const rec = (service, path, rawValue, extra = {}) => ({idSite: 7001, timestamp: T, instance: 0, dbusServiceType: service, dbusPath: path, rawValue, formattedValue: String(rawValue), ...extra});

test('firmware: Victron\'s printed version when it reads like one, else the raw value; never decoded by guess', () => {
  assert.equal(firmwareText(356, 'v1.64'), 'v1.64');
  assert.equal(firmwareText('v3.55', 'v3.55'), 'v3.55');
  assert.equal(firmwareText(356, '356'), '356');
  assert.equal(firmwareText(356, undefined), '356');
  assert.equal(firmwareText('<script>', 'v1.2 <b>'), null);
  assert.equal(firmwareText('', ''), null);
  const rows = parseFirmwareRecords([
    rec('solarcharger', '/FirmwareVersion', 356, {instance: 279, formattedValue: 'v1.64'}), rec('solarcharger', '/ProductId', 41043, {instance: 279}),
    rec('battery', '/FirmwareVersion', 1046, {instance: 278, formattedValue: 'v4.16'}),
    rec('platform', '/Firmware/Installed/Version', 'v3.55'),
    rec('system', '/FirmwareVersion', 1),                                          // not a device COS lists
    rec('vebus', '/FirmwareVersion', 502, {instance: 276, timestamp: T - 30 * 86400}),   // a device that left weeks ago
    rec('battery', '/FirmwareVersion', 'DROP TABLE x;', {instance: 512, formattedValue: 'x; y'}),
    rec('solarcharger', '/FirmwareVersion', 999, {instance: 279, idSite: 9}),
  ], 7001, NOW);
  assert.deepEqual(rows.map(r => [r.service, r.instance, r.version, r.product]), [
    ['battery', 278, 'v4.16', null], ['platform', 0, 'v3.55', null], ['solarcharger', 279, 'v1.64', '41043']]);
  assert.deepEqual(Object.keys(rows[0]).sort(), ['installationId', 'instance', 'observedAt', 'product', 'service', 'version']);
});

test('firmware: an old stamp on the version is normal; the device is left out only when nothing comes from it', () => {
  // As live on 26 Dec 2026: the version is stamped when the hub starts, while readings keep arriving.
  const old = {timestamp: T - 40 * 86400}, rows = parseFirmwareRecords([
    rec('solarcharger', '/FirmwareVersion', 372, {instance: 277, formattedValue: 'v1.74', ...old}), rec('solarcharger', '/ProductId', 41056, {instance: 277, ...old}),
    rec('solarcharger', '/Pv/V', 68.4, {instance: 277}),
    rec('battery', '/FirmwareVersion', 1043, {instance: 278, formattedValue: 'v4.13', ...old}), rec('battery', '/Soc', 80, {instance: 278, timestamp: T - 3 * 86400}),
    rec('battery', '/Soc', 80, {instance: 512}),                                     // reporting, with no version
  ], 7001, NOW);
  assert.deepEqual(rows.map(r => [r.service, r.instance, r.version, r.product, r.observedAt]),
    [['solarcharger', 277, 'v1.74', '41056', new Date(old.timestamp * 1000).toISOString()]]);
});

async function database() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema cos_vrm_private;
    create table cos_vrm_private.installations(installation_id bigint primary key, name text not null);
    insert into cos_vrm_private.installations values(7001,'HELIOS 001'),(7002,'HELIOS 002'),(7003,'HELIOS 003'),(7004,'HELIOS 004'),(7009,'Shop bench');`);
  await db.exec(readFileSync(new URL('../db/20261226_cos_vrm_extra_readings.sql', import.meta.url), 'utf8'));
  await db.exec(readFileSync(new URL('../db/20261226b_cos_vrm_device_firmware.sql', import.meta.url), 'utf8'));
  return db;
}
const call = async (db, name, args) => (await db.query('select public.' + name + '(' + args.map((_, i) => '$' + (i + 1) + '::jsonb').join(',') + ') v', args.map(a => JSON.stringify(a)))).rows[0].v;
const fw = (id, service, instance, version, product = null, at = new Date(Date.now() - 60000).toISOString()) => ({installationId: id, service, instance, version, product, observedAt: at});

test('database: saves a version per device, and the read says what most units like it run', async () => {
  const db = await database();
  const kept = await call(db, 'cos_vrm_firmware_save', [[
    fw(7001, 'solarcharger', 279, 'v1.64', '41043'), fw(7002, 'solarcharger', 279, 'v1.64', '41043'), fw(7003, 'solarcharger', 279, 'v1.64', '41043'),
    fw(7004, 'solarcharger', 279, 'v1.61', '41043'),                 // the one behind
    fw(7001, 'platform', 0, 'v3.55'), fw(7001, 'battery', 278, 'v4.16', '41865'), fw(7002, 'battery', 278, 'v4.16', '41865'),
    fw(7009, 'solarcharger', 279, 'v9.99', '41043'), fw(9999, 'solarcharger', 279, 'v1.64'),      // not a Helios, not known
    fw(7001, 'gps', 1, 'v1.0'), fw(7001, 'solarcharger', 280, '<b>v1</b>'), {...fw(7001, 'solarcharger', 281, 'v1.0'), extra: 1}, 'junk',
    fw(7001, 'solarcharger', 282, 'v1.0', null, 'not-a-time'),
  ]]);
  assert.equal(kept, 7);
  await call(db, 'cos_vrm_extra_save', [[], [7001, 7002, 7003, 7004].map(id => ({installationId: id, services: ['system', 'battery', 'solarcharger']})), []]);
  const answer = await call(db, 'cos_vrm_extra_read', []);
  const devices = name => answer.units.find(u => u.name === name).devices.map(d => [d.service, d.instance, d.version, d.common]);
  assert.deepEqual(devices('HELIOS 001'), [['battery', 278, 'v4.16', null], ['platform', 0, 'v3.55', null], ['solarcharger', 279, 'v1.64', 'v1.64']]);
  assert.deepEqual(devices('HELIOS 004'), [['solarcharger', 279, 'v1.61', 'v1.64']]);
  assert.deepEqual(devices('HELIOS 003'), [['solarcharger', 279, 'v1.64', 'v1.64']]);
  // The same answer passes the server's check and the page's parser, and the console says which one is behind.
  const page = parseExtras({extras: safeVrmExtras(answer).units});
  assert.deepEqual(consoleFirmware(page.get(7004)), [{key: 'solarcharger-279', label: 'Solar charger 279', version: 'v1.61', behind: 'v1.64', note: 'Most units like this run v1.64'}]);
  assert.deepEqual(consoleFirmware(page.get(7001)).map(f => [f.label, f.version, f.note]), [['Battery monitor 278', 'v4.16', 'Too few like it to compare'],
    ['Victron hub (GX)', 'v3.55', 'Too few like it to compare'], ['Solar charger 279', 'v1.64', 'Same as most units like this']]);
  assert.deepEqual(consoleFirmware(undefined), []); assert.deepEqual(consoleFirmware(null), []);
  // A newer save replaces the version; the rest of the read is unchanged by this file.
  await call(db, 'cos_vrm_firmware_save', [[fw(7004, 'solarcharger', 279, 'v1.64', '41043')]]);
  assert.equal((await call(db, 'cos_vrm_extra_read', [])).units.find(u => u.name === 'HELIOS 004').devices[0].version, 'v1.64');
  assert.equal(answer.units[0].hasInverter, false); assert.equal(answer.units[0].batteryTemp, null);
  for (const role of ['anon', 'authenticated']) {
    await db.exec('begin; set local role ' + role);
    await assert.rejects(db.query("select public.cos_vrm_firmware_save('[]'::jsonb)"), /permission denied/);
    await db.exec('rollback; begin; set local role ' + role);
    await assert.rejects(db.query('select 1 from cos_vrm_private.device_firmware'), /permission denied/);
    await db.exec('rollback');
  }
  await assert.rejects(call(db, 'cos_vrm_firmware_save', [{}]), /Invalid firmware batch/);
});

test('server check and page parser: a device list is checked, and an answer without one is an empty list', () => {
  const S = Math.floor(NOW / 1000), unit = devices => ({installationId: 1, name: 'HELIOS 001', checkedAt: S - 120, hasInverter: false, batteryTemp: null, batteryTempAt: null,
    inverterState: null, inverterMode: null, inverterAt: null, systemState: null, systemStateAt: null, acLoad: null, acLoadAt: null, ...(devices ? {devices} : {})});
  const good = [{service: 'solarcharger', instance: 279, version: 'v1.64', common: null, at: S - 60}];
  assert.deepEqual(safeVrmExtras({units: [unit(good)]}, NOW).units[0].devices, good);
  assert.deepEqual(safeVrmExtras({units: [unit()]}, NOW).units[0].devices, []);
  assert.deepEqual(parseExtras({extras: [unit()]}, NOW).get(1).devices, []);
  for (const bad of [[{...good[0], version: '<b>'}], [{...good[0], service: 'Solar Charger'}], [{...good[0], common: 7}], [{...good[0], at: S + 99999}], [{...good[0], instance: -1}], 'no', Array(21).fill(good[0])]) {
    assert.throws(() => safeVrmExtras({units: [unit(bad)]}, NOW), undefined, JSON.stringify(bad));
    assert.equal(parseExtras({extras: [unit(bad)]}, NOW), null, JSON.stringify(bad));
  }
});

test('reader: firmware goes to its own save, from the same Victron answer; a failed save does not fail the run', async () => {
  for (const broken of [false, true]) {
    const calls = [];
    const fetcher = async (url, init) => {
      const u = String(url); calls.push({url: u, init});
      if (u.includes('/rest/v1/rpc/')) {
        const name = u.split('/rpc/')[1];
        if (name === 'cos_vrm_firmware_save' && broken) return new Response('{}', {status: 404});
        return Response.json(name === 'cos_vrm_scheduler_authorized' ? true : name === 'cos_vrm_mppt_targets' ? {ready: true, ids: [7001]} : 1);
      }
      const list = [rec('solarcharger', '/Pv/V', 68.4, {instance: 279}), rec('solarcharger', '/FirmwareVersion', 356, {instance: 279, formattedValue: 'v1.64'}), rec('platform', '/Firmware/Installed/Version', 'v3.55')];
      return Response.json({success: true, num_records: list.length, records: list});
    };
    const handler = createMpptSyncHandler({platformUrl: 'https://synthetic.invalid', serviceKey: 'synthetic-service', getAccessToken: () => 'synthetic-token', fetch: fetcher, wait: async () => {}, clock: () => NOW});
    const response = await handler(new Request('https://synthetic.invalid/functions/v1/cos-vrm-mppt-sync', {method: 'POST', headers: {'x-cos-vrm-sync': 'a'.repeat(64)}, body: '{}'}));
    assert.equal(response.status, 200); assert.deepEqual(await response.json(), {ok: true, state: 'current', units: 1, rows: 1});
    assert.equal(calls.filter(c => c.url.startsWith('https://vrmapi.victronenergy.com/')).length, 1);
    assert.ok(calls.filter(c => c.url.startsWith('https://vrmapi.victronenergy.com/')).every(c => c.init.method === 'GET'));
    const save = JSON.parse(calls.find(c => c.url.endsWith('/rpc/cos_vrm_firmware_save')).init.body);
    assert.deepEqual(save.p_rows.map(r => [r.service, r.instance, r.version]), [['platform', 0, 'v3.55'], ['solarcharger', 279, 'v1.64']]);
  }
});
