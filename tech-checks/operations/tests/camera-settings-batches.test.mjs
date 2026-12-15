// Only synthetic, serial-bound camera responses. No requests leave the process.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readCamSettings} from '../src/cameraSettings.ts';
import * as definitions from '../../supabase/functions/cos-camera-settings/pages.ts';

const catalog = (definitions.default ?? definitions).PAGES.map(({key, label, group}) => ({key, label, group}));
const keys = catalog.map(p => p.key);
const stamp = n => new Date(Date.UTC(2026, 11, 15, 19, 5, n)).toISOString();
const reply = (json, status = 200) => ({status, json: async () => json});
const identity = {verified: true, observed_serial: 'fixture-A', stored_serial: 'fixture-A'};
function fixture(change = () => {}) {
  const calls = [], progress = [];
  let active = 0, peak = 0;
  const fetcher = async (_, init) => {
    const body = JSON.parse(init.body);
    const n = calls.push(body);
    peak = Math.max(peak, ++active);
    try {
      await Promise.resolve();
      const res = {
        camera: 'Fixture Cam 001', unit: 'Fixture', model: 'ALI-PB50-LUAIS-D', firmware: 'fixture',
        read_at: stamp(n), identity: {...identity}, catalog: structuredClone(catalog),
        pages: catalog.filter(p => body.keys.includes(p.key)).map(p => ({...p, data: {batch: n}, write: true})),
        partial: false, unavailable: [],
        ...(body.include_meta ? {supports: {grid: [22, 18], light: true}, recent: [{at: stamp(n), setting: 'motion', ok: true}]} : {}),
      };
      return (await change(res, n, body, init.signal)) || reply(res);
    } finally { active--; }
  };
  return {
    calls, progress, peak: () => peak,
    read: options => readCamSettings(415, fetcher, 'fixture-token', {progress: p => progress.push(p), ...options}),
  };
}
function miss(res, key, reason) {
  const i = res.pages.findIndex(p => p.key === key);
  if (i < 0) return;
  const {label, group} = res.pages.splice(i, 1)[0];
  res.partial = true;
  res.unavailable.push({key, label, group, reason, retryable: reason !== 'unsupported'});
}

test('every catalog page is requested once in small serial sessions, with metadata retained and no writes', async () => {
  const f = fixture();
  const {ok, data} = await f.read();
  assert.equal(ok, true);
  assert.equal(f.peak(), 1);
  assert.deepEqual(f.calls[0].keys, ['motion', 'motionGrid', 'intrusion', 'intrusionPlan', 'intrusionLink', 'privacy']);
  assert.deepEqual(f.calls.flatMap(c => c.keys).sort(), [...keys].sort());
  assert.ok(f.calls.every((c, i) => c.action === 'read' && c.camera_id === 415 && c.include_meta === (i === 0)
    && c.keys.length > 0 && c.keys.length <= 8));
  assert.deepEqual(data.catalog, catalog);
  assert.deepEqual(data.pages.map(p => p.key), keys);
  assert.equal(data.partial, false);
  assert.deepEqual(data.unavailable, []);
  assert.equal(data.supports.light, true);
  assert.equal(data.recent[0].at, stamp(1));
  assert.equal(data.readAt, stamp(f.calls.length));
  for (const p of data.pages) assert.equal(p.readAt, stamp(p.data.batch));
  assert.deepEqual(f.progress.at(-1), {loaded: keys.length, done: keys.length, total: keys.length, retrying: false});
});

test('a 5-page first pass recovers every missing setting without rereading the five successes', async () => {
  const good = ['motion', 'motionGrid', 'motionAreaType', 'motionLink', 'intrusion'];
  const seen = new Set();
  const f = fixture((res, n, body) => {
    for (const k of body.keys) {
      if (!good.includes(k) && !seen.has(k)) miss(res, k, n === 1 ? 'timeout' : 'session');
      seen.add(k);
    }
  });
  const {data} = await f.read();
  assert.equal(data.partial, false);
  assert.deepEqual(data.pages.map(p => p.key), keys);
  assert.ok(f.progress.some(p => p.loaded === 5 && p.done === keys.length));
  assert.equal(f.progress.at(-1).loaded, keys.length);
  assert.equal(f.progress.at(-1).retrying, true);
  for (const key of keys) {
    const attempts = f.calls.filter(c => c.keys.includes(key));
    assert.equal(attempts.length, good.includes(key) ? 1 : 2);
    if (attempts.length === 2) assert.ok(attempts[1].keys.length <= 3);
  }
});

test('retry only transient failures, keep unsupported separate and never promote missing data', async () => {
  const f = fixture(res => {
    miss(res, 'motion', 'unsupported');
    miss(res, 'intrusion', 'session');
    res.pages = res.pages.filter(p => p.key !== 'mic');
    const item = res.pages.find(p => p.key === 'video');
    if (item) item.data = null;
  });
  const {data} = await f.read();
  assert.equal(data.partial, true);
  assert.deepEqual(data.unavailable.map(p => [p.key, p.reason, p.retryable]), [
    ['motion', 'unsupported', false], ['intrusion', 'session', true],
    ['mic', 'unavailable', true], ['video', 'unavailable', true],
  ]);
  assert.equal(data.pages.length, keys.length - 4);
  assert.equal(f.calls.filter(c => c.keys.includes('motion')).length, 1);
  assert.deepEqual([...f.calls.at(-1).keys].sort(), ['intrusion', 'mic', 'video']);
});

test('a manual retry requests only selected keys, even across more than one batch, with no automatic retry', async () => {
  const subset = keys.slice(1, 14).reverse();
  const f = fixture(res => miss(res, subset[0], 'timeout'));
  const {data} = await f.read({keys: subset});
  assert.deepEqual(f.calls.flatMap(c => c.keys).sort(), [...subset].sort());
  assert.equal(f.calls.length, Math.ceil(subset.length / 3));
  assert.ok(f.calls.every(c => c.keys.length <= 3));
  assert.deepEqual(data.catalog, catalog);
  assert.equal(data.pages.length, subset.length - 1);
  assert.deepEqual(data.unavailable.map(p => p.key), [subset[0]]);
  assert.equal(f.progress.at(-1).total, subset.length);
});

test('an empty batch is fully accounted for, without a retry loop', async () => {
  const f = fixture((res, _, body) => body.keys.forEach(k => miss(res, k, 'timeout')));
  const {ok, data} = await f.read();
  assert.equal(ok, true);
  assert.equal(data.partial, true);
  assert.deepEqual(data.pages, []);
  assert.deepEqual(data.unavailable.map(p => p.key), keys);
  assert.equal(f.calls.flatMap(c => c.keys).length, 2 * keys.length);
});

test('dropped sessions cannot erase good readings, and their smaller recovery batches may succeed independently', async () => {
  const firstPass = 1 + Math.ceil((keys.length - 6) / 8);
  const f = fixture((_, n) => {
    if (n === 2) throw new Error('transport');
    if (n > firstPass) return reply({}, 504);
  });
  const {data} = await f.read();
  assert.equal(data.partial, true);
  assert.deepEqual(data.unavailable.map(p => p.key), f.calls[1].keys);
  assert.deepEqual(data.pages.map(p => p.key), keys.filter(k => !f.calls[1].keys.includes(k)));
  assert.deepEqual(f.calls.slice(firstPass).flatMap(c => c.keys), f.calls[1].keys);
  const second = fixture((_, n) => n === 1 ? reply({}, 504) : undefined);
  const recovered = await second.read();
  assert.equal(recovered.data.partial, false);
  assert.deepEqual(second.calls[0], second.calls[1]);
  const truncated = fixture((_, n) => n === 2 ? {status: 200, json: async () => { throw new SyntaxError(); }} : undefined);
  assert.equal((await truncated.read()).data.partial, false);
  assert.deepEqual(truncated.calls.slice(firstPass).flatMap(c => c.keys), truncated.calls[1].keys);
});

test('sign-in, permission, identity and camera-login failures immediately stop reading', async () => {
  for (const [status, problem] of [[401, {}], [403, {}], [502, {status: 'identity_unverified'}],
    [409, {status: 'identity_mismatch'}], [502, {error: 'The camera refused the stored COS login.'}],
    [503, {error: 'Your sign-in could not be checked.'}]]) {
    for (const stop of [1, 2]) {
      const f = fixture((_, n) => n === stop ? reply(problem, status) : undefined);
      assert.equal((await f.read()).ok, false);
      assert.equal(f.calls.length, stop);
    }
  }
});

test('data from a different device, serial verification state, model or unit never mixes in', async () => {
  for (const change of [{identity: {...identity, stored_serial: 'B', observed_serial: 'B'}},
    {identity: {...identity, verified: false}}, {model: 'ALI-OTHER'}, {unit: 'Other'}, {firmware: 'new'}]) {
    const f = fixture((res, n) => { if (n === 2) Object.assign(res, change); });
    const result = await f.read();
    assert.equal(result.ok, false);
    assert.equal(result.status, 'identity_mismatch');
    assert.equal(f.calls.length, 2);
  }
  const f = fixture(res => { res.identity.observed_serial = null; });
  assert.equal((await f.read()).status, 'identity_unverified');
  const unbound = fixture(res => { res.identity = {...identity, verified: false, stored_serial: null}; });
  assert.ok((await unbound.read()).data.pages.every(p => !p.write));
});

test('aborting a read stops remaining batches without a retry', async () => {
  const controller = new AbortController();
  const f = fixture((_, n, body, signal) => {
    if (n === 2) {
      controller.abort();
      if (signal.aborted) throw new Error('canceled');
    }
  });
  assert.match((await f.read({signal: controller.signal})).error, /canceled/);
  assert.equal(f.calls.length, 2);
  assert.equal((await f.read({signal: controller.signal})).ok, false);
  assert.equal(f.calls.length, 2);
});

test('a total deadline returns known values and labels unattempted pages as timed out', async t => {
  let now = 100000;
  t.mock.method(Date, 'now', () => now);
  const f = fixture(() => { now += 91000; });
  const {data} = await f.read();
  assert.equal(f.calls.length, 1);
  assert.equal(data.partial, true);
  assert.equal(data.pages.length, f.calls[0].keys.length);
  assert.equal(data.unavailable.length, keys.length - data.pages.length);
  assert.ok(data.unavailable.every(p => p.reason === 'timeout' && p.retryable));
});

test('duplicate, missing or unsafe keys are refused, and legacy full replies remain single-call', async () => {
  const f = fixture();
  for (const invalid of [[], ['motion', 'motion'], ['__proto__'], ['constructor'], ['../motion']])
    assert.equal((await f.read({keys: invalid})).ok, false);
  assert.equal(f.calls.length, 0);
  const bad = fixture(res => { res.catalog.push({...res.catalog[0]}); });
  assert.equal((await bad.read()).ok, false);
  const drift = fixture((res, n) => { if (n === 2) res.catalog.pop(); });
  assert.equal((await drift.read()).ok, false);
  const legacy = fixture(res => {
    delete res.catalog;
    res.pages = catalog.map(p => ({...p, data: {enabled: true}}));
    miss(res, 'motion', 'timeout');
  });
  const result = await legacy.read();
  assert.equal(result.ok, true);
  assert.equal(result.data.pages.length, keys.length - 1);
  assert.equal(result.data.partial, true);
  assert.equal(legacy.calls.length, 1);
});

import {cameraButtonLabel} from '../src/cosBoard/settingsPanel.ts';
test('camera selectors keep both channels of a dual-view PTZ and avoid guessing unfamiliar names', () => {
  assert.equal(cameraButtonLabel('Helios 020 / PTZ Cam 003 & Cam 004'), 'PTZ 3 & 4');
  assert.equal(cameraButtonLabel('Helios 020 Cam 001'), 'Cam 1');
  assert.equal(cameraButtonLabel('Unit / PTZ Camera 003'), 'PTZ 3');
  assert.equal(cameraButtonLabel('Cam 003 and Cam 004'), 'Cam 003 and Cam 004');
  assert.equal(cameraButtonLabel('West gate'), 'West gate');
});

test('a lost session gets a fresh chance before previously interrupted replies and retry progress counts down', async () => {
  const retryStart = 1 + Math.ceil((keys.length - 6) / 8);
  const f = fixture((res,n) => {
    for (const k of ['motionPlan','intrusionPlan','arming','clips']) miss(res,k,'incomplete');
    if (n <= retryStart) miss(res,'hybrid','session');
  });
  const {data} = await f.read();
  assert.equal(f.calls[retryStart].keys[0], 'hybrid');
  assert.equal(data.pages.length, 30);
  assert.ok(data.unavailable.every(p=>p.reason==='incomplete' && p.retryable));
  assert.deepEqual(f.progress.filter(p=>p.retrying).map(p=>[p.retryDone,p.retryTotal]),[[0,5],[3,5],[5,5]]);
});

function hours() {
  return Array.from({length:7}, (_,day) => ({day, periods: day === 0
    ? [{begin:'00:00:00',end:'23:59:59'}]
    : day === 6 ? [] : [{begin:'00:00:00',end:'06:00:00'},{begin:'18:10:15',end:'24:00:00'}]}));
}

test('alternate camera hours keep the original timestamp and are never a loaded or writable schedule', async () => {
  const f = fixture((res,n) => {
    miss(res,'intrusionPlan','incomplete');
    if (n === 1) Object.assign(res.unavailable[0],{hours:hours(),hours_read_at:stamp(2)});
  });
  const {data} = await f.read();
  assert.equal(data.partial,true);
  assert.equal(data.pages.some(p=>p.key === 'intrusionPlan'),false);
  assert.equal(data.unavailable.length,1);
  assert.deepEqual(data.unavailable[0].alternateHours, {week:hours(),readAt:stamp(2)});
  assert.equal(data.unavailable[0].write,undefined);
  assert.deepEqual(f.calls.at(-1).keys,['intrusionPlan']);
  assert.equal(f.progress.at(-1).loaded,keys.length-1);
  const recovered = fixture((res,n) => {
    if (n !== 1) return;
    miss(res,'intrusionPlan','timeout');
    Object.assign(res.unavailable[0],{hours:hours(),hours_read_at:stamp(1)});
  });
  const full = (await recovered.read()).data;
  assert.equal(full.partial,false);
  assert.deepEqual(full.unavailable,[]);
  assert.ok(full.pages.find(p=>p.key==='intrusionPlan').data.batch > 1);
});

test('alternate camera hours require the right page, serial, timestamp and a complete valid week', async () => {
  for (const change of [
    (p,b) => { b.identity.verified=false; b.identity.stored_serial=null; },
    p => { p.reason='unsupported'; },
    p => { p.hours_read_at=stamp(-70); },
    p => { p.hours_read_at=stamp(70); },
    p => { p.hours_read_at='bad'; },
    p => { delete p.hours_read_at; },
    p => { p.hours.length=6; },
    p => { p.hours.reverse(); },
    p => { p.hours[4].day=2; },
    p => { p.hours[4].periods=null; },
    p => { p.hours[4].periods=[null]; },
    p => { p.hours[1].periods[0].begin='25:00:00'; },
    p => { p.hours[1].periods[0].begin='07:00:00'; },
    p => { p.hours[1].periods[1].begin='05:59:59'; },
  ]) {
    const f = fixture(res=>{
      miss(res,'intrusionPlan','incomplete');
      const p = res.unavailable[0];
      Object.assign(p,{hours:hours(),hours_read_at:stamp(1)});
      change(p,res);
    });
    const {data} = await f.read({keys:['intrusionPlan']});
    assert.equal(data.unavailable[0].alternateHours,undefined,String(change));
    assert.equal(data.pages.length,0);
  }
  const f = fixture(res=>{
    miss(res,'motionPlan','timeout');
    Object.assign(res.unavailable[0],{hours:hours(),hours_read_at:stamp(1)});
  });
  assert.equal((await f.read({keys:['motionPlan']})).data.unavailable[0].alternateHours,undefined);
});
