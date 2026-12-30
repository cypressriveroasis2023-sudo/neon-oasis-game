// Battery temperature, inverter / charger state and AC loads for the Helios console:
// read from Victron's answer, saved, read back, checked on the server and the page, and put into words.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {parseExtraRecords, parseMpptRecords, createMpptSyncHandler, EXTRA_PATHS} from '../../supabase/functions/cos-vrm-mppt-sync/mppt.ts';
import {safeVrmExtras} from '../../supabase/functions/cos-vrm-mppt-read/read.ts';
import {parseExtras} from '../src/vrmMppt.ts';
import {consoleExtras, tempText} from '../src/heliosConsole.ts';

const migration = readFileSync(new URL('../db/20261226_cos_vrm_extra_readings.sql', import.meta.url), 'utf8');
const diagnosticMigration = readFileSync(new URL('../db/20261229_cos_vrm_battery_diagnostics.sql', import.meta.url), 'utf8');
const firmwareMigration = readFileSync(new URL('../db/20261226b_cos_vrm_device_firmware.sql', import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-26T15:00:00Z'), T = NOW / 1000 - 60;
// Every credential, installation and reading here is synthetic. No real database or network is touched.
const SECRET = 'a'.repeat(64);
const rec = (service, path, rawValue, extra = {}) => ({idSite: 7001, timestamp: T, instance: 0, dbusServiceType: service, dbusPath: path, rawValue, formattedValue: 'x', ...extra});

test('Victron answer: keeps only the known readings, newest each; lists device kinds seen lately and path names', () => {
  const out = parseExtraRecords([
    rec('system', '/Dc/Battery/Temperature', 14), rec('system', '/Dc/Battery/Temperature', 11, {timestamp: T - 900}),
    rec('system', '/SystemState/State', '0'), rec('system', '/Ac/Consumption/L1/Power', 120.5),
    rec('battery', '/Dc/0/Temperature', 13.5, {instance: 278}), rec('battery', '/Soc', 45, {instance: 278}),
    rec('vebus', '/State', 9, {instance: 276}), rec('vebus', '/Mode', 3, {instance: 276}),
    rec('solarcharger', '/Pv/V', 68.4, {instance: 279}),
    rec('multi', '/State', 3, {timestamp: T - 30 * 86400}),          // a device that was removed weeks ago
    rec('system', '/Dc/Battery/Temperature', 999),                   // out of range
    rec('system', '/Dc/Battery/Temperature', 'warm'), rec('system', '/Dc/Battery/Temperature', 20, {idSite: 9999}),
    rec('system', '/Dc/Battery/Temperature', 20, {timestamp: NOW / 1000 + 9999}), rec('system', '/bad path!', 1), rec('Sys Tem', '/State', 1),
  ], 7001, NOW);
  assert.deepEqual(out.rows.map(r => [r.service, r.instance, r.path, r.value]), [
    ['battery', 278, '/Dc/0/Temperature', 13.5], ['multi', 0, '/State', 3],
    ['system', 0, '/Ac/Consumption/L1/Power', 120.5], ['system', 0, '/Dc/Battery/Temperature', 14], ['system', 0, '/SystemState/State', 0],
    ['vebus', 276, '/Mode', 3], ['vebus', 276, '/State', 9]]);
  assert.equal(out.rows[3].observedAt, new Date(T * 1000).toISOString());
  // The removed device's old value is kept as a value but it is not a device on the unit today.
  assert.deepEqual(out.services, ['battery', 'solarcharger', 'system', 'vebus']);
  assert.deepEqual(out.paths.map(p => p.service + ' ' + p.path), ['battery /Dc/0/Temperature', 'battery /Soc', 'multi /State',
    'system /Ac/Consumption/L1/Power', 'system /Dc/Battery/Temperature', 'system /SystemState/State', 'vebus /Mode', 'vebus /State']);
  assert.throws(() => parseExtraRecords({}, 7001, NOW), /invalid_response/);
  // The solar charger's own readings are read exactly as before.
  assert.deepEqual(parseMpptRecords([rec('solarcharger', '/Pv/V', 68.4, {instance: 279}), rec('vebus', '/State', 9)], 7001, NOW).rows.map(r => r.path), ['/Pv/V']);
});

async function database() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema cos_vrm_private;
    create table cos_vrm_private.installations(installation_id bigint primary key, name text not null, available boolean not null default true);
    insert into cos_vrm_private.installations values(7001,'HELIOS 001'),(7002,'HELIOS 002'),(7003,'Shop bench'),(7004,'HELIOS 004');`);
  await db.exec(migration);
  return db;
}
const call = async (db, name, args) => (await db.query('select public.' + name + '(' + args.map((_, i) => '$' + (i + 1) + '::jsonb').join(',') + ') v', args.map(a => JSON.stringify(a)))).rows[0].v;
const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
const row = (service, path, value, {at = ago(1), id = 7001, instance = 0} = {}) => ({installationId: id, service, instance, path, value, observedAt: at});

test('save: keeps known readings for known Helios units, skips everything else, never fails the batch', async () => {
  const db = await database();
  const kept = await call(db, 'cos_vrm_extra_save', [[
    row('system', '/Dc/Battery/Temperature', 14), row('system', '/SystemState/State', 0), row('battery', '/Dc/0/Temperature', 13.5, {instance: 278}),
    row('system', '/Dc/Battery/Temperature', 9, {at: ago(60)}),                 // older than what is already saved
    row('system', '/Dc/Battery/Soc', 45), row('solarcharger', '/State', 3),     // not one of these readings
    row('system', '/Dc/Battery/Temperature', 14, {id: 7003}), row('system', '/Dc/Battery/Temperature', 14, {id: 9999}),
    row('system', '/Dc/Battery/Temperature', 14, {at: 'not-a-time'}), row('system', '/Ac/Consumption/L1/Power', 1e9),
    {...row('system', '/SystemState/State', 0), extra: true}, 'junk', row('system', '/SystemState/State', 0, {at: new Date(Date.now() + 3600000).toISOString()}),
  ], [
    {installationId: 7001, services: ['system', 'battery', 'solarcharger', 'battery']}, {installationId: 7002, services: []},
    {installationId: 7003, services: ['system']}, {installationId: 7004, services: ['Not A Service']}, {installationId: 7004}, 'junk',
  ], [{service: 'system', path: '/Dc/Battery/Temperature'}, {service: 'vebus', path: '/State'}, {service: 'x y', path: '/State'}, {service: 'system', path: 'not a path'}, 'junk']]);
  assert.equal(kept, 4);
  assert.deepEqual((await db.query('select service, path, value::float v from cos_vrm_private.extra_latest order by 1, 2')).rows, [
    {service: 'battery', path: '/Dc/0/Temperature', v: 13.5}, {service: 'system', path: '/Dc/Battery/Temperature', v: 14}, {service: 'system', path: '/SystemState/State', v: 0}]);
  assert.deepEqual((await db.query('select installation_id::int id, services from cos_vrm_private.extra_units order by 1')).rows, [
    {id: 7001, services: ['battery', 'solarcharger', 'system']}, {id: 7002, services: []}]);
  assert.deepEqual((await db.query("select service || ' ' || path p from cos_vrm_private.extra_paths_seen order by 1")).rows.map(r => r.p), ['system /Dc/Battery/Temperature', 'vebus /State']);
  // A later read replaces which devices are on the unit; saving the same names again adds nothing.
  await call(db, 'cos_vrm_extra_save', [[], [{installationId: 7001, services: ['system', 'vebus']}], [{service: 'vebus', path: '/State'}]]);
  assert.deepEqual((await db.query('select services from cos_vrm_private.extra_units where installation_id = 7001')).rows[0].services, ['system', 'vebus']);
  assert.equal((await db.query('select count(*)::int n from cos_vrm_private.extra_paths_seen')).rows[0].n, 2);
  await assert.rejects(call(db, 'cos_vrm_extra_save', [{}, [], []]), /Invalid extra batch/);
});

test('read: one row per Helios read, in the shape the server check and the page both accept', async () => {
  const db = await database();
  await call(db, 'cos_vrm_extra_save', [[
    // HELIOS 001: no inverter. Two battery monitors and the system report a temperature at the same moment: the system's wins.
    row('system', '/Dc/Battery/Temperature', 14), row('battery', '/Dc/0/Temperature', 13.5, {instance: 278}), row('battery', '/Dc/0/Temperature', 15, {instance: 512}),
    row('system', '/SystemState/State', 0),
    // HELIOS 002: an inverter / charger, AC on two phases, and only a battery monitor's temperature.
    row('battery', '/Dc/0/Temperature', 21.4, {id: 7002, instance: 278}), row('vebus', '/State', 9, {id: 7002, instance: 276}), row('vebus', '/Mode', 3, {id: 7002, instance: 276}),
    row('system', '/Ac/Consumption/L1/Power', 100, {id: 7002}), row('system', '/Ac/Consumption/L2/Power', 20.5, {id: 7002}),
    row('system', '/Ac/Consumption/L3/Power', 900, {id: 7002, at: ago(600)}),   // a phase that stopped reporting hours ago is not added in
    row('vebus', '/Ac/Out/L1/P', 77, {id: 7002, instance: 276}),
    // HELIOS 004: an inverter whose only AC figure is its own output.
    row('inverter', '/State', 9, {id: 7004, instance: 290}), row('inverter', '/Ac/Out/L1/P', 55, {id: 7004, instance: 290}),
  ], [{installationId: 7001, services: ['system', 'battery', 'solarcharger']}, {installationId: 7002, services: ['system', 'battery', 'vebus']},
    {installationId: 7004, services: ['inverter']}], []]);
  const answer = await call(db, 'cos_vrm_extra_read', []);
  assert.deepEqual(answer.units.map(u => u.name), ['HELIOS 001', 'HELIOS 002', 'HELIOS 004']);
  const [one, two, four] = answer.units;
  assert.equal(one.hasInverter, false); assert.equal(one.batteryTemp, 14); assert.equal(one.systemState, 0);
  assert.equal(one.inverterState, null); assert.equal(one.inverterAt, null); assert.equal(one.acLoad, null); assert.equal(one.acLoadAt, null);
  assert.equal(two.hasInverter, true); assert.equal(two.batteryTemp, 21.4); assert.equal(two.inverterState, 9); assert.equal(two.inverterMode, 3);
  assert.equal(two.acLoad, 120.5); assert.equal(two.systemState, null);
  assert.equal(four.hasInverter, true); assert.equal(four.acLoad, 55); assert.equal(four.inverterMode, null); assert.equal(four.batteryTemp, null);
  // The same answer passes the server's check and the page's parser, and they agree.
  const safe = safeVrmExtras(answer).units, page = parseExtras({extras: safe});
  assert.deepEqual(safe.map(u => u.installationId), [7001, 7002, 7004]);
  assert.deepEqual(page.get(7002), {checkedAt: two.checkedAt, hasInverter: true, batteryTemp: 21.4, batteryTempAt: two.batteryTempAt,
    inverterState: 9, inverterMode: 3, inverterAt: two.inverterAt, systemState: null, systemStateAt: null, acLoad: 120.5, acLoadAt: two.acLoadAt, devices: []});
  assert.ok(Math.abs(two.acLoadAt - Date.now() / 1000) < 120);
});

test('only the service role may call the functions or read the tables', async () => {
  const db = await database();
  for (const role of ['anon', 'authenticated']) {
    for (const fn of ['cos_vrm_extra_read()', "cos_vrm_extra_save('[]'::jsonb,'[]'::jsonb,'[]'::jsonb)"]) {
      await db.exec('begin; set local role ' + role);
      await assert.rejects(db.query('select public.' + fn), /permission denied/);
      await db.exec('rollback');
    }
    for (const table of ['extra_latest', 'extra_units', 'extra_paths_seen']) {
      await db.exec('begin; set local role ' + role);
      await assert.rejects(db.query('select 1 from cos_vrm_private.' + table), /permission denied/);
      await db.exec('rollback');
    }
  }
  await db.exec('set role service_role');
  assert.equal(await call(db, 'cos_vrm_extra_save', [[], [], []]), 0);
  assert.deepEqual(await call(db, 'cos_vrm_extra_read', []), {units: []});
});

test('the database keeps exactly the readings the function sends', () => {
  const known = diagnosticMigration.match(/known constant text\[\] := array\[([^\]]+)\]/)[1].split(',').map(s => s.trim().replace(/^'|'$/g, ''));
  const sent = Object.entries(EXTRA_PATHS).flatMap(([service, paths]) => Object.keys(paths).map(path => service + ' ' + path));
  assert.deepEqual(known.sort(), sent.sort());
});

function harness({victron, extraSave = 'ok'} = {}) {
  const calls = [];
  const fetcher = async (url, init) => {
    const u = String(url); calls.push({url: u, init});
    if (u.includes('/rest/v1/rpc/')) {
      const name = u.split('/rpc/')[1], body = JSON.parse(init.body);
      if (name === 'cos_vrm_extra_save') return extraSave === 'missing' ? new Response('{}', {status: 404}) : Response.json(body.p_rows.length);
      return Response.json(name === 'cos_vrm_scheduler_authorized' ? true : name === 'cos_vrm_mppt_targets' ? {ready: true, ids: [7001, 7002]} : name === 'cos_vrm_mppt_save' ? body.p_rows.length : null);
    }
    return victron(u, init);
  };
  const handler = createMpptSyncHandler({platformUrl: 'https://synthetic.invalid', serviceKey: 'synthetic-service', getAccessToken: () => 'synthetic-token', fetch: fetcher, wait: async () => {}, clock: () => NOW});
  return {calls, post: () => handler(new Request('https://synthetic.invalid/functions/v1/cos-vrm-mppt-sync', {method: 'POST', headers: {'x-cos-vrm-sync': SECRET}, body: '{}'}))};
}
const page = (id, list) => Response.json({success: true, num_records: list.length, records: list.map(r => ({...r, idSite: id}))});
const answer = u => page(Number(u.match(/installations\/(\d+)/)[1]), [rec('solarcharger', '/Pv/V', 68.4, {instance: 279}), rec('system', '/Dc/Battery/Temperature', 14), rec('system', '/SystemState/State', 0)]);

test('reader: one Victron request per unit as before; the extras are saved in their own step', async () => {
  const h = harness({victron: async u => answer(u)});
  const response = await h.post();
  assert.deepEqual(await response.json(), {ok: true, state: 'current', units: 2, rows: 2});
  // No extra request to Victron, and nothing but GET.
  const victron = h.calls.filter(c => c.url.startsWith('https://vrmapi.victronenergy.com/'));
  assert.deepEqual(victron.map(c => c.init.method + ' ' + c.url.replace('https://vrmapi.victronenergy.com/v2', '')), [
    'GET /installations/7001/diagnostics?count=500&page=1', 'GET /installations/7002/diagnostics?count=500&page=1']);
  const save = JSON.parse(h.calls.find(c => c.url.endsWith('/rpc/cos_vrm_extra_save')).init.body);
  assert.deepEqual(Object.keys(save).sort(), ['p_paths', 'p_rows', 'p_units']);
  assert.deepEqual(save.p_rows.map(r => [r.installationId, r.service, r.path, r.value]), [
    [7001, 'system', '/Dc/Battery/Temperature', 14], [7001, 'system', '/SystemState/State', 0], [7002, 'system', '/Dc/Battery/Temperature', 14], [7002, 'system', '/SystemState/State', 0]]);
  assert.deepEqual(Object.keys(save.p_rows[0]).sort(), ['installationId', 'instance', 'observedAt', 'path', 'service', 'value']);
  assert.deepEqual(save.p_units, [{installationId: 7001, services: ['solarcharger', 'system']}, {installationId: 7002, services: ['solarcharger', 'system']}]);
  assert.deepEqual(save.p_paths, [{service: 'system', path: '/Dc/Battery/Temperature'}, {service: 'system', path: '/SystemState/State'}]);
  // The charger readings go to their own save exactly as before.
  assert.deepEqual(JSON.parse(h.calls.find(c => c.url.endsWith('/rpc/cos_vrm_mppt_save')).init.body).p_rows.map(r => r.path), ['/Pv/V', '/Pv/V']);
});

test('reader: when the extras cannot be saved, the charger readings are still saved and the run is still good', async () => {
  const h = harness({extraSave: 'missing', victron: async u => answer(u)});
  const response = await h.post();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {ok: true, state: 'current', units: 2, rows: 2});
  assert.ok(h.calls.some(c => c.url.endsWith('/rpc/cos_vrm_mppt_save')));
});

const S = Math.floor(NOW / 1000);
const unit = (id, extra = {}) => ({installationId: id, name: 'HELIOS 00' + id, checkedAt: S - 120, hasInverter: false, batteryTemp: 14, batteryTempAt: S - 60,
  inverterState: null, inverterMode: null, inverterAt: null, systemState: 0, systemStateAt: S - 60, acLoad: null, acLoadAt: null, ...extra});

test('server check and page parser accept the same shape and refuse anything odd', () => {
  const body = {units: [unit(1), unit(2, {hasInverter: true, inverterState: 9, inverterMode: 3, inverterAt: S - 60, acLoad: 120.5, acLoadAt: S - 60})]};
  assert.deepEqual(safeVrmExtras(body, NOW).units.map(u => u.installationId), [1, 2]);
  assert.equal(parseExtras({extras: safeVrmExtras(body, NOW).units}, NOW).get(2).inverterState, 9);
  for (const bad of [{units: [unit(1), unit(1)]}, {units: [unit(1, {batteryTemp: 500})]}, {units: [unit(1, {batteryTemp: 14, batteryTempAt: null})]},
    {units: [unit(1, {batteryTemp: null})]}, {units: [unit(1, {inverterState: 9.5, inverterAt: S})]}, {units: [unit(1, {inverterMode: 3})]},
    {units: [unit(1, {hasInverter: 'yes'})]}, {units: [unit(1, {checkedAt: S + 99999})]}, {units: [unit(1, {acLoad: 'lots', acLoadAt: S})]},
    {units: [{...unit(1), name: 'Shop bench'}]}, {units: 'no'}, null]) {
    assert.throws(() => safeVrmExtras(bad, NOW), undefined, JSON.stringify(bad));
  }
  for (const bad of [[unit(1), unit(1)], [unit(1, {batteryTemp: 500})], [unit(1, {batteryTemp: 14, batteryTempAt: null})], [unit(1, {inverterMode: 3})], [unit(1, {hasInverter: 'yes'})], 'no']) {
    assert.equal(parseExtras({extras: bad}, NOW), null, JSON.stringify(bad));
  }
  // An answer from before the server sent these has no `extras` at all: the console keeps its older layout.
  assert.equal(parseExtras({units: []}, NOW), null);
});

test('console: says what a unit really reports, and why when it does not', () => {
  const page = extra => parseExtras({extras: [extra]}, NOW).get(extra.installationId);
  // Not sent by the server yet: nothing new is drawn.
  assert.equal(consoleExtras(undefined, NOW), null);
  // Sent, but this unit has not been read.
  assert.deepEqual(consoleExtras(null, NOW), {tempC: null, inverter: {label: '--', sub: 'Not read yet', on: false}, acW: null, acSub: 'Not read yet'});
  // A Helios with no inverter, the way Victron's own console shows it: "Off" and no AC.
  assert.deepEqual(consoleExtras(page(unit(1)), NOW), {tempC: 14, inverter: {label: 'Off', sub: 'No inverter on this unit', on: false}, acW: null, acSub: 'No AC power on this unit'});
  // No inverter and Victron's system state is not "Off": COS does not print that state as if it were an inverter's.
  assert.equal(consoleExtras(page(unit(1, {systemState: 256})), NOW).inverter.label, 'None');
  assert.equal(consoleExtras(page(unit(1, {systemState: null, systemStateAt: null})), NOW).inverter.label, 'None');
  // An inverter / charger that is reporting now.
  const on = unit(2, {hasInverter: true, inverterState: 9, inverterMode: 3, inverterAt: S - 60, acLoad: 120.5, acLoadAt: S - 60});
  assert.deepEqual(consoleExtras(page(on), NOW), {tempC: 14, inverter: {label: 'Inverting', sub: 'Switch: On', on: true}, acW: 121, acSub: 'AC power in use'});
  assert.equal(consoleExtras(page({...on, inverterState: 77, inverterMode: null}), NOW).inverter.label, 'State 77');
  // Readings past the page's 45-minute cutoff are not drawn as current.
  const old = {...on, inverterAt: S - 3600, acLoadAt: S - 3600, batteryTempAt: S - 3600};
  assert.deepEqual(consoleExtras(page(old), NOW), {tempC: null, inverter: {label: '--', sub: 'Not reported right now', on: false}, acW: null, acSub: 'Not reported right now'});
  // A unit COS has not read in over a week: COS does not claim to know what is on it.
  assert.deepEqual(consoleExtras(page(unit(1, {checkedAt: S - 8 * 86400, batteryTempAt: S - 8 * 86400, systemStateAt: S - 8 * 86400})), NOW),
    {tempC: null, inverter: {label: '--', sub: 'Not read lately', on: false}, acW: null, acSub: 'Not read lately'});
  assert.equal(tempText(14), '14 \u00b0C \u00b7 57 \u00b0F');
  assert.equal(tempText(-5.4), '-5 \u00b0C \u00b7 22 \u00b0F');
});


test('battery module and cell readings are exact-source, bounded, preserved through additive migration and read APIs',async()=>{
  const parsed=parseExtraRecords([
    rec('battery','/System/NrOfModulesOnline',1,{instance:512}),rec('battery','/System/NrOfModulesOffline',1,{instance:512}),
    rec('battery','/System/NrOfModulesOnline',1.5,{instance:513}),rec('bms','/System/MinCellVoltage',3.556,{instance:512}),
    rec('bms','/System/MaxCellVoltage',3.565,{instance:512}),rec('bms','/System/MaxCellVoltage',7,{instance:513}),
    rec('battery','/History/DeepestDischarge',-101.9,{instance:278}),rec('battery','/History/TimeSinceLastFullCharge',100001,{instance:278})
  ],7001,NOW);
  assert.equal(parsed.rows.length,6);
  const db=await database();
  try {
    await db.exec(firmwareMigration);await db.exec(diagnosticMigration);
    const rows=parsed.rows.map(r=>({...r,observedAt:ago(1)}));
    const kept=await call(db,'cos_vrm_extra_save',[[...rows,row('battery','/System/NrOfModulesOnline',1.5),row('bms','/System/MinCellVoltage',7)], [{installationId:7001,services:['battery','bms']}],[]]);
    assert.equal(kept,6);
    const result=await call(db,'cos_vrm_extra_read',[]);
    const safe=safeVrmExtras(result).units;
    const diagnostics=parseExtras({extras:safe}).get(7001).batteryDiagnostics;
    assert.equal(diagnostics.length,6);
    assert.equal(diagnostics.find(d=>d.path==='/System/NrOfModulesOffline').value,1);
    assert.equal(diagnostics.find(d=>d.path==='/System/MinCellVoltage').value,3.556);
    assert.equal(diagnostics.find(d=>d.path==='/History/DeepestDischarge').instance,278);
    await db.exec('begin;set local role authenticated');await assert.rejects(db.query('select public.cos_vrm_extra_read()'),/permission denied/);await db.exec('rollback');
    assert.throws(()=>safeVrmExtras({units:[{...result.units[0],batteryDiagnostics:[{...diagnostics[0],value:999999999}]}]}),/diagnostic invalid/i);
  } finally { await db.close(); }
});
