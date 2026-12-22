// Exercise the production HTTP handler with all external dependencies replaced
// at its import boundary. No camera, auth service, or database can be contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createHash, webcrypto} from 'node:crypto';
import vm from 'node:vm';
import * as WriterLock from '../_shared/holiday-writer-lock.ts';
import * as importedPages from './pages.ts';
import * as importedVerification from './verification.ts';
const pages = importedPages.BY_KEY ? importedPages : importedPages.default;
const verification = importedVerification.sameJson ? importedVerification : importedVerification.default;

const {withHolidayWriterLock} = WriterLock.withHolidayWriterLock ? WriterLock : WriterLock.default;
const require = createRequire(new URL('../../../operations/package.json', import.meta.url));
const ts = require('typescript');
const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
const code = ts.transpileModule(`
const {createClient, crypto, CAM_PORTS, get, login, LOGIN, PLAN, withHolidayWriterLock} = __deps;
const {BY_KEY, PAGES, sameShape} = __deps.pages;
const {intrusionHours, sameJson, validateSetting, verifyObserved} = __deps.verification;
${source}`, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const WHO = '12345678-1234-1234-1234-123456789abc';
const INFO = '/LAPI/V1.0/System/DeviceInfo';
const PLAN = pages.BY_KEY.get('intrusionPlan').path;
const LEGACY = '/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone';
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const week = () => ({Num: 7, Enabled: 1, Days: [1, 2, 3, 4, 5, 6, 7].map(ID => ({ID, Num: 2,
  TimeSectionInfos: [{Begin: '00:00:00', End: '23:59:59'}, {Begin: '24:00:00', End: '24:00:00'}]}))});
const changed = () => { const value = week(); value.Days[0].TimeSectionInfos[0].End = '18:00:00'; return value; };
const json = (value, status = 200) => new Response(JSON.stringify(value), {status, headers: {'Content-Type': 'application/json'}});

function harness(options = {}) {
  let handler;
  const state = {puts: 0, reads: [], logs: [], sent: undefined, settingReads: 0, logins: 0, historyReads: 0, events: []};
  const before = clone(options.before ?? week());
  const db = {
    from(name) {
      assert.equal(name, 'camera_devices');
      return {select(columns) { state.columns = columns; return this; }, eq() { return this; }, async maybeSingle() {
        return {data: {id: 99, unit_key: 'HELIOS 002', device_name: 'Cam 002', device_model: options.model ?? 'ALI-PB50',
          device_serial: 'storedSerial' in options ? options.storedSerial : 'SERIAL-99', activation_state: 'active'}};
      }};
    },
    async rpc(name, args) {
      if (name === 'cos_holiday_native_writer_acquire_v1') {
        state.events.push('lock:acquire'); assert.equal(args.p_unit, 'HELIOS 002');
        if (options.lockDenied) return {data: false};
        if (options.lockUnavailable) return {error: {message: 'lock unavailable'}};
        state.lock = args.p_token; return {data: true};
      }
      if (name === 'cos_holiday_native_writer_release_v1') {
        state.events.push('lock:release'); assert.equal(args.p_token, state.lock); state.lock = null; return {data: true};
      }
      if (name === 'cos_wall_targets_v1') return {data: [{host: '203.0.113.1', port: 1400}]};
      if (name === 'get_camera_playback_secrets') return {data: {username: 'mock-user', password: 'mock-password'}};
      if (name === 'cos_cam_setting_recent_v1') {
        state.historyReads++;
        if (options.historyThrows) throw Error('history unavailable');
        return {data: []};
      }
      if (name === 'cos_cam_setting_log_v1') {
        state.logs.push(clone(args.p));
        const pending = String(args.p.answer).startsWith('pending:');
        state.events.push(pending ? 'audit:pending' : 'audit:result');
        if (options.auditThrows || (!pending && options.finalAuditThrows)) throw Error('audit unavailable');
        return options.auditError || (!pending && options.finalAuditError) ? {error: {message: 'audit unavailable'}}
          : {data: options.auditMissingId || (!pending && options.finalAuditMissingId) ? null : state.logs.length, error: null};
      }
      throw Error('Unexpected database call: ' + name);
    },
  };
  const fetchMock = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/auth/v1/user')) return json({id: WHO, email: 'owner@example.invalid'});
    if (url.includes('/rest/v1/profiles?')) return json([{user_id: WHO, role: options.role ?? 'owner', active: options.active !== false, archived_at: null}]);
    if (options.transport) return options.transport(new URL(url), init);
    if (url.startsWith('http://203.0.113.1:1400/') && init?.method === 'PUT') {
      assert.ok(state.lock, 'PUT must hold the unit writer lock'); state.puts++; state.events.push('put'); state.sent = JSON.parse(init.body);
      if (options.putThrows) throw Error('connection lost after sending the PUT');
      return json({Response: {ResponseCode: options.putRefused ? 4 : 0, ResponseString: options.putRefused ? 'Refused' : 'OK'}});
    }
    throw Error('NO NETWORK: unmocked request ' + url);
  };
  const deps = {
    pages, verification, withHolidayWriterLock, createClient: () => db, CAM_PORTS: [1400], LOGIN: '/LAPI/V1.0/System/Login', PLAN: LEGACY,
    crypto: {subtle: {async digest(_algorithm, value) { const result = createHash('md5').update(Buffer.from(value)).digest(); return result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength); }}},
    async login(f, host, port, user, password) {
      state.logins++;
      return {f, base: `http://${host}:${port}`, u: user, p: password, ch: 'Digest realm="mock", nonce="mock", qop="auth"', nc: 0, key: null};
    },
    async get(_session, path) {
      state.reads.push(path); state.events.push('get:' + path);
      if (path === INFO) return options.infoMissing ? {http: 200, json: {ResponseCode: 1}} : {http: 200, json: {ResponseCode: 0,
        Data: {SerialNumber: 'liveSerial' in options ? options.liveSerial : 'SERIAL-99', DeviceModel: 'ALI-PB50', FirmwareVersion: 'test'}}};
      if (options.readPage) return options.readPage(path, state);
      if (path === (options.path ?? PLAN)) {
        state.settingReads++;
        if (state.settingReads === 1) return options.beforeMissing ? {http: 200, json: {ResponseCode: 1}} : {http: 200, json: {ResponseCode: 0, Data: clone(before)}};
        if (!state.puts) return options.prewriteMissing ? {json: {ResponseCode: 1}}
          : {json: {ResponseCode: 0, Data: clone(options.prewriteChanged ?? before)}};
        if (options.readbackThrows) throw Error('readback timed out');
        const observed = 'after' in options ? options.after : state.sent;
        return observed === undefined ? {json: {ResponseCode: 1}} : {json: {ResponseCode: 0, Data: clone(observed)}};
      }
      return {http: 200, json: {ResponseCode: 1}};
    },
  };
  if (options.transport) {
    const src = readFileSync(new URL('./camera.ts', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
    const transport = ts.transpileModule('const crypto = __md5;\n' + src, {
      compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS},
    }).outputText;
    const exports = {};
    vm.runInNewContext(transport, {exports, __md5: deps.crypto, crypto: webcrypto, AbortSignal, TextEncoder, TextDecoder, Uint8Array});
    Object.assign(deps, exports);
  }
  vm.runInNewContext(code, {
    __deps: deps, fetch: fetchMock, Request, Response, Headers, URL, AbortSignal: options.signals ?? AbortSignal, TextEncoder, Uint8Array,
    Date: options.clock ?? Date,
    console: {info(line) { state.report = JSON.parse(line); }},
    crypto: webcrypto,
    Deno: {env: {get(name) { return {SUPABASE_URL: 'https://mock-supabase.invalid', SUPABASE_SERVICE_ROLE_KEY: 'mock-service', SUPABASE_ANON_KEY: 'mock-anon'}[name]; }},
      serve(fn) { handler = fn; }},
  });
  assert.equal(typeof handler, 'function');
  return {state, async request(overrides = {}, authenticated = true) {
    const body = {action: 'set', camera_id: 99, key: 'intrusionPlan', data: changed(), expected: week(), ...overrides};
    const response = await handler(new Request('https://function.invalid/cos-camera-settings', {method: 'POST',
      headers: {'Content-Type': 'application/json', ...(authenticated ? {Authorization: 'Bearer mock-token'} : {})}, body: JSON.stringify(body)}));
    return {http: response.status, body: await response.json()};
  }};
}

test('a verified save reads the expected serial first, checks the baseline and logs only observed success', async () => {
  const h = harness(), r = await h.request();
  assert.equal(r.http, 200); assert.equal(r.body.verification, 'verified'); assert.equal(r.body.matches, true);
  assert.deepEqual(r.body.data, changed()); assert.deepEqual(r.body.observed, changed());
  assert.equal(h.state.puts, 1); assert.equal(h.state.logs.at(-1).ok, true);
  assert.equal(h.state.logs.length, 2); assert.equal(h.state.logs[0].ok, false);
  assert.equal(h.state.logs[0].after, null); assert.deepEqual(h.state.logs[0].before, week());
  assert.match(h.state.logs[0].answer, /^pending:/); assert.equal(r.body.baseline_audit_id, 1);
  assert.equal(h.state.reads[0], INFO); assert.ok(h.state.columns.includes('device_serial'));
  assert.ok(h.state.events.indexOf('get:' + INFO) < h.state.events.indexOf('put'));
  assert.ok(h.state.events.indexOf('audit:pending') < h.state.events.indexOf('put'));
  assert.ok(h.state.events.indexOf('audit:result') > h.state.events.indexOf('put'));
});

test('missing original value is rejected before contacting a camera', async () => {
  const h = harness(), r = await h.request({expected: undefined});
  assert.equal(r.http, 409); assert.equal(r.body.status, 'refresh_required'); assert.equal(r.body.attempted, false);
  assert.equal(h.state.logins, 0); assert.equal(h.state.puts, 0);
});

test('a newer camera setting blocks a stale save and returns the fresh observed value', async () => {
  const current = week(); current.Enabled = 0;
  const h = harness({before: current}), r = await h.request();
  assert.equal(r.http, 409); assert.equal(r.body.status, 'conflict'); assert.equal(r.body.verification, 'not_written');
  assert.deepEqual(r.body.data, current); assert.equal(h.state.puts, 0); assert.equal(h.state.logs.length, 0);
});

test('a stale Undo is subject to the same baseline conflict check', async () => {
  const current = changed(); current.Enabled = 0;
  const h = harness({before: current}), r = await h.request({data: week(), expected: changed()});
  assert.equal(r.body.status, 'conflict'); assert.equal(h.state.puts, 0);
});

test('an unchanged setting verifies without a PUT or audit entry', async () => {
  const h = harness(), r = await h.request({data: week()});
  assert.equal(r.http, 200); assert.equal(r.body.status, 'unchanged'); assert.equal(r.body.unchanged, true);
  assert.equal(r.body.matches, true); assert.equal(r.body.attempted, false); assert.equal(h.state.puts, 0); assert.equal(h.state.logs.length, 0);
});

test('canonical comparison accepts reordered original and observed object keys', async () => {
  const original = week(), desired = changed();
  const expected = {Days: original.Days.map(d => ({TimeSectionInfos: d.TimeSectionInfos, Num: d.Num, ID: d.ID})), Enabled: 1, Num: 7};
  const observed = {Days: desired.Days.map(d => ({TimeSectionInfos: d.TimeSectionInfos, Num: d.Num, ID: d.ID})), Enabled: 1, Num: 7};
  const h = harness({after: observed}), r = await h.request({expected});
  assert.equal(r.http, 200); assert.equal(r.body.verification, 'verified'); assert.equal(h.state.puts, 1);
});

test('missing readback is unknown, never the sent value or a successful audit', async () => {
  const h = harness({after: undefined}), r = await h.request();
  assert.equal(r.http, 502); assert.equal(r.body.ok, false); assert.equal(r.body.verification, 'unknown');
  assert.equal(r.body.data, null); assert.equal(r.body.observed, null); assert.equal(r.body.attempted, true);
  assert.equal(r.body.acknowledged, true); assert.equal(h.state.logs.at(-1).ok, false); assert.equal(h.state.logs.at(-1).after, null);
});

test('readback timeout is unknown and still records the attempted change', async () => {
  const h = harness({readbackThrows: true}), r = await h.request();
  assert.equal(r.body.verification, 'unknown'); assert.equal(r.body.data, null); assert.equal(h.state.logs.length, 2);
});

test('different readback is a mismatch and returns only the observed camera value', async () => {
  const h = harness({after: week()}), r = await h.request();
  assert.equal(r.http, 409); assert.equal(r.body.ok, false); assert.equal(r.body.verification, 'mismatch');
  assert.deepEqual(r.body.data, week()); assert.equal(r.body.matches, false); assert.equal(h.state.logs.at(-1).ok, false);
});

test('lost PUT response is followed by a GET and can be independently verified', async () => {
  const h = harness({putThrows: true}), r = await h.request();
  assert.equal(r.http, 200); assert.equal(r.body.verification, 'verified'); assert.equal(r.body.acknowledged, null);
  assert.equal(h.state.settingReads, 4); assert.equal(h.state.logs.at(-1).ok, true);
});

test('lost PUT response plus missing GET remains unknown', async () => {
  const h = harness({putThrows: true, after: undefined}), r = await h.request();
  assert.equal(r.http, 502); assert.equal(r.body.verification, 'unknown'); assert.equal(r.body.attempted, true);
  assert.equal(h.state.settingReads, 4); assert.equal(h.state.logs.at(-1).ok, false);
});

test('a rejected PUT cannot claim the old setting unless it was actually observed', async () => {
  const h = harness({putRefused: true, after: undefined}), r = await h.request();
  assert.equal(r.body.verification, 'unknown'); assert.equal(r.body.data, null); assert.equal(r.body.acknowledged, false);
  assert.doesNotMatch(r.body.error, /still has its old setting/);
});

test('final audit/history failure does not misclassify a verified camera result', async () => {
  for (const options of [{finalAuditError: true}, {finalAuditThrows: true}, {finalAuditMissingId: true}]) {
    const h = harness({...options, historyThrows: true}), r = await h.request();
    assert.equal(r.http, 200); assert.equal(r.body.verification, 'verified'); assert.equal(r.body.audit_saved, false);
    assert.match(r.body.warning, /could not save/); assert.deepEqual(r.body.recent, []);
  }
});

test('failure to durably save the baseline blocks PUT rather than losing recovery data', async () => {
  for (const options of [{auditError: true}, {auditThrows: true}, {auditMissingId: true}]) {
    const h = harness(options), r = await h.request();
    assert.equal(r.http, 503); assert.equal(r.body.status, 'history_unavailable');
    assert.equal(r.body.verification, 'not_written'); assert.equal(r.body.attempted, false);
    assert.equal(h.state.puts, 0); assert.equal(h.state.logs.length, 1); assert.equal(h.state.logs[0].ok, false);
  }
});

test('a change made while the baseline is saved blocks PUT and returns the current value', async () => {
  const current = week(); current.Enabled = 0;
  const h = harness({prewriteChanged: current}), r = await h.request();
  assert.equal(r.http, 409); assert.equal(r.body.status, 'conflict'); assert.equal(r.body.attempted, false);
  assert.deepEqual(r.body.observed, current); assert.equal(h.state.puts, 0); assert.equal(h.state.logs.length, 1);
});

test('missing fresh prewrite read blocks PUT after preserving the baseline', async () => {
  const h = harness({prewriteMissing: true}), r = await h.request();
  assert.equal(r.http, 502); assert.equal(r.body.status, 'unavailable'); assert.equal(r.body.attempted, false);
  assert.equal(r.body.observed, null); assert.equal(h.state.puts, 0); assert.equal(h.state.logs.length, 1);
});

test('stored serial mismatch blocks before reading any settings or writing', async () => {
  const h = harness({liveSerial: 'DIFFERENT-CAMERA'}), r = await h.request();
  assert.equal(r.http, 409); assert.equal(r.body.status, 'identity_mismatch');
  assert.deepEqual(h.state.reads, [INFO]); assert.equal(h.state.puts, 0);
});

test('missing live serial blocks saves before a settings read', async () => {
  const h = harness({infoMissing: true}), r = await h.request();
  assert.equal(r.http, 502); assert.equal(r.body.status, 'identity_unverified'); assert.equal(h.state.settingReads, 0);
});

test('missing stored serial permits read-only inspection and blocks every save', async () => {
  const h = harness({storedSerial: null}), r = await h.request();
  assert.equal(r.body.status, 'identity_unverified'); assert.equal(h.state.puts, 0);
  const reader = harness({storedSerial: null}), read = await reader.request({action: 'read'});
  assert.equal(read.http, 200); assert.equal(read.body.identity.verified, false);
  assert.ok(read.body.pages.length > 0); assert.equal(read.body.pages.every(p => p.write === false), true);
});

test('partial reads identify unavailable pages and return an observation time', async () => {
  const h = harness(), r = await h.request({action: 'read'});
  assert.equal(r.http, 200); assert.equal(r.body.partial, true); assert.ok(Number.isFinite(Date.parse(r.body.read_at)));
  assert.equal(r.body.pages.length, 1); assert.equal(r.body.pages[0].key, 'intrusionPlan');
  assert.equal(r.body.unavailable.length, pages.PAGES.length - 1);
  assert.equal(r.body.unavailable.some(p => p.key === 'intrusionLink'), true);
  assert.equal(h.state.puts, 0);
});

test('an empty read is an explicit failure, not a successful blank settings card', async () => {
  const h = harness({beforeMissing: true}), r = await h.request({action: 'read'});
  assert.equal(r.http, 502); assert.equal(r.body.status, 'read_unavailable');
  assert.equal(r.body.unavailable.length, pages.PAGES.length); assert.equal(h.state.puts, 0);
});

const pathFor = key => pages.BY_KEY.get(key).path;
const observed = Data => ({http: 200, json: {ResponseCode: 0, Data}});
const oldWeek = () => ({DayNum: 7, Day: [1, 2, 3, 4, 5, 6, 0].map(ID => ({
  ID, SectionNum: 2, TimeSection: [{Begin: '00:00:00', End: '23:59:59'}, {Begin: '24:00:00', End: '24:00:00'}],
}))});
const planRead = {action: 'read', keys: ['intrusionPlan'], include_meta: false};

test('only a full alternate week supplies separate read-only hours after a native timeout or dropped body', async () => {
  for (const native of [{http: 504}, {http: 200, interrupted: true, expected: 2310}]) {
    const fallback = oldWeek();
    fallback.Day[0].Enabled = false;
    fallback.Day[1].TimeSection[0].Enabled = '0';
    fallback.Day[2].TimeSection = [{Enabled: 1, Begin: '17:00:00', End: '24:00:00'}, {Enabled: '1', Begin: '00:00:00', End: '08:00:00'}];
    const h = harness({readPage: path => path === PLAN ? native : observed(fallback)});
    const r = await h.request(planRead);
    assert.equal(r.http, 200); assert.deepEqual(r.body.pages, []); assert.equal(r.body.partial, true);
    const missing = r.body.unavailable[0];
    assert.equal(missing.key, 'intrusionPlan'); assert.equal(missing.retryable, true);
    assert.equal(missing.reason, native.interrupted ? 'incomplete' : 'timeout');
    assert.equal(missing.write, undefined); assert.equal(missing.data, undefined);
    assert.equal(missing.hours_read_at, new Date(missing.hours_read_at).toISOString());
    assert.deepEqual(missing.hours.map(h => h.day), [0, 1, 2, 3, 4, 5, 6]);
    assert.deepEqual(missing.hours[0].periods, [{begin: '00:00:00', end: '23:59:59'}]);
    assert.deepEqual(missing.hours[1].periods, []); assert.deepEqual(missing.hours[2].periods, []);
    assert.deepEqual(missing.hours[3].periods, [{begin: '00:00:00', end: '08:00:00'}, {begin: '17:00:00', end: '24:00:00'}]);
    assert.deepEqual(h.state.reads, [INFO, PLAN, LEGACY]); assert.equal(h.state.logins, 1); assert.equal(h.state.puts, 0);
    assert.equal(h.state.report.intrusion_hours, true);
    assert.doesNotMatch(JSON.stringify(h.state.report), /00:00|hours_read_at|periods|TimeSection|SERIAL/);
  }
});

test('the alternate schedule requires consistent counts, day IDs, switches and unambiguous periods', () => {
  for (const breakWeek of [
    w => w.Day.pop(), w => delete w.DayNum, w => w.DayNum = 6, w => w.Enabled = 0, w => w.Enabled = 'uncertain',
    w => w.Day[0].ID = 0, w => w.Day[0].ID = 7, w => w.Day[0].ID = null, w => w.Day[0].Enabled = 2,
    w => w.Day[0].SectionNum = 1, w => delete w.Day[0].SectionNum, w => w.Day[0].TimeSection = null,
    w => w.Day[0].TimeSection[0].Enabled = null, w => w.Day[0].TimeSection[0].End = '24:00:01',
    w => w.Day[0].TimeSection[0].Begin = '23:59:59', w => w.Day[0].TimeSection[1].End = '02:00:00',
    w => w.Day[0].TimeSection[1] = {Begin: '18:00:00', End: '23:00:00'},
  ]) {
    const w = oldWeek(); breakWeek(w);
    assert.equal(verification.intrusionHours(w), null, String(breakWeek));
  }
});

test('no alternate reads on unknown identity, expired session or budget, supported native reads, other settings or saves', async () => {
  for (const [response, options = {}, keys = planRead.keys] of [
    [{http: 200, json: {ResponseCode: 5, ResponseString: 'Not supported'}}], [{http: 401}], [observed(week())],
    [{http: 504}, {storedSerial: null}], [{http: 504}, {}, ['motionPlan']],
    [{http: 504}, {clock: class extends Date { static now() { return this.t = (this.t || 0) + 22001; } }}],
    [{http: 504}, {}, ['motion', 'intrusionPlan']],
  ]) {
    const h = harness({...options, readPage: path => path === pathFor('motion') ? {http: 401} : response});
    const r = await h.request({...planRead, keys});
    assert.equal(r.http, 200); assert.equal(h.state.reads.includes(LEGACY), false);
    assert.equal(h.state.report.intrusion_hours, false);
  }
  const save = harness({beforeMissing: true}); await save.request();
  assert.deepEqual(save.state.reads, [INFO, PLAN]); assert.equal(save.state.puts, 0);
});

test('unreadable alternate data preserves the original failure with no hours or alternate timestamp', async () => {
  for (const alt of [{http: 401}, {http: 200, interrupted: true}, observed({DayNum: 7, Day: []}), observed(week())]) {
    const h = harness({readPage: path => path === PLAN ? {http: 504} : alt});
    const r = await h.request(planRead);
    assert.deepEqual(h.state.reads, [INFO, PLAN, LEGACY]); assert.equal(h.state.report.intrusion_hours, false);
    assert.deepEqual(r.body.pages, []); assert.equal(r.body.unavailable[0].reason, 'timeout');
    assert.equal(r.body.unavailable[0].hours, undefined); assert.equal(r.body.unavailable[0].hours_read_at, undefined);
  }
});

test('one batch returns the whole catalog but only reads selected pages in order, with no writes', async () => {
  const keys = ['motion', 'motionGrid', 'intrusion', 'intrusionPlan', 'intrusionLink', 'privacy'];
  const h = harness({role: 'it', readPage: path => path.endsWith('/System/Capabilities')
    ? observed({IsSupportedLightAlarm: 1, IsSupportedAudioAlarm: 1}) : observed({Enabled: 0})});
  const {http, body} = await h.request({action: 'read', keys});
  assert.equal(http, 200); assert.equal(body.partial, false); assert.equal(body.identity.verified, true);
  assert.deepEqual(body.catalog, pages.PAGES.map(({key, group, label}) => ({key, group, label})));
  assert.deepEqual(body.pages.map(p => p.key), keys);
  assert.deepEqual(h.state.reads, [INFO, ...keys.map(pathFor), '/LAPI/V1.0/Channel/0/Alarm/Capabilities', '/LAPI/V1.0/System/Capabilities']);
  assert.equal(body.supports.light, true); assert.equal(body.supports.sound, true);
  assert.equal(h.state.historyReads, 1); assert.equal(h.state.logins, 1);
  assert.equal(h.state.puts, 0); assert.deepEqual(h.state.logs, []);
});

test('later batches fetch only the selected keys, recheck identity, and keep read-only pages locked', async () => {
  const h = harness({readPage: () => observed({})});
  const keys = pages.PAGES.map(p => p.key);
  const outputs = [];
  for (let i = 0; i < keys.length; i += 8) {
    const r = await h.request({action: 'read', keys: keys.slice(i, i + 8), include_meta: false});
    assert.equal(r.http, 200); assert.equal(r.body.partial, false);
    assert.equal(r.body.supports, undefined); assert.equal(r.body.recent, undefined);
    outputs.push(...r.body.pages);
  }
  assert.deepEqual(outputs.map(p => p.key), keys);
  assert.deepEqual(outputs.map(p => p.write), pages.PAGES.map(p => p.write));
  assert.equal(h.state.reads.filter(path => path === INFO).length, Math.ceil(keys.length / 8));
  assert.deepEqual(h.state.reads.filter(path => path !== INFO), keys.map(pathFor));
  assert.equal(h.state.historyReads, 0); assert.equal(h.state.puts, 0);
});

test('invalid, duplicate, oversized and arbitrary page lists cannot turn into a full or custom camera read', async () => {
  const h = harness();
  for (const keys of [null, 'motion', [], {}, ['motion', 'motion'], [1], ['unknown'], ['__proto__'],
    ['motion', '/LAPI/V1.0/System/Reboot'], pages.PAGES.slice(0, 9).map(p => p.key)]) {
    const r = await h.request({action: 'read', keys});
    assert.equal(r.http, 400); assert.equal(r.body.status, 'invalid_request');
  }
  assert.equal(h.state.logins, 0); assert.deepEqual(h.state.reads, []);
});

test('only explicit unsupported responses stop retry, and dropped or malformed pages do not hide later results', async () => {
  const keys = pages.PAGES.slice(0, 8).map(p => p.key);
  const replies = [
    {http: 200, json: {ResponseCode: 5, ResponseString: 'Not Supported'}},
    {http: 404, json: null}, new Error('timed out'), {http: 200, json: {ResponseCode: 7, ResponseString: 'Common Error'}},
    observed(null), {http: 502, json: {ResponseCode: 0, Data: {bad: true}}},
    {http: 200, json: {ResponseCode: '0', Data: 0}}, observed({Enabled: 1}),
  ];
  const h = harness({readPage() { const r = replies.shift(); if (r instanceof Error) throw r; return r; }});
  const {http, body} = await h.request({action: 'read', keys, include_meta: false});
  assert.equal(http, 200); assert.equal(body.partial, true);
  assert.deepEqual(body.pages.map(p => p.data), [0, {Enabled: 1}]);
  assert.deepEqual(body.unavailable.map(p => p.reason), ['unsupported', 'unavailable', 'timeout', 'unavailable', 'unavailable', 'unavailable']);
  assert.deepEqual(body.unavailable.map(p => p.retryable), [false, true, true, true, true, true]);
  assert.deepEqual(h.state.reads, [INFO, ...keys.map(pathFor)]); assert.equal(h.state.puts, 0);
});

test('a session loss stops the digest sequence and a fresh batch recovers only missing pages', async () => {
  const keys = ['motion', 'privacy', 'picture'];
  const h = harness({readPage: (path, state) => path === pathFor('privacy') && state.logins === 1
    ? {http: 401, json: null} : observed({Enabled: 1})});
  const first = await h.request({action: 'read', keys});
  assert.deepEqual(first.body.pages.map(p => p.key), ['motion']);
  assert.deepEqual(first.body.unavailable.map(p => [p.key, p.reason, p.retryable]), [['privacy', 'session', true], ['picture', 'session', true]]);
  assert.deepEqual(h.state.reads, [INFO, pathFor('motion'), pathFor('privacy')]); assert.equal(h.state.logins, 1);
  const missing = first.body.unavailable.map(p => p.key);
  const retry = await h.request({action: 'read', keys: missing, include_meta: false});
  assert.deepEqual(retry.body.pages.map(p => p.key), missing); assert.equal(retry.body.partial, false);
  assert.deepEqual(h.state.reads.slice(3), [INFO, ...missing.map(pathFor)]);
  assert.equal(h.state.logins, 2); assert.equal(h.state.puts, 0);
});

test('the real transport bounds slow GETs and uses one ordered digest session per batch', async () => {
  const calls = [];
  const signals = {timeout(ms) { return {ms}; }};
  let ms = Date.now();
  const h = harness({signals, clock: class extends Date { static now() { return ms; } }, transport(url, init) {
    const path = url.pathname, method = init.method ?? 'GET';
    const counter = init.headers.authorization?.match(/nc=(\d+)/)?.[1] ?? null;
    calls.push([method, path, init.signal?.ms, counter, init.redirect]);
    if (calls.length === 1) return new Response('', {status: 401, headers: {'www-authenticate': 'Digest realm="test", nonce="test", qop="auth"'}});
    if (calls.length === 2) { ms += 10_000; return json({Response: {ResponseCode: 0, Data: {ServerString: 'simulated-session'}}}); }
    if (path === INFO) { ms += 6_000; return json({Response: {ResponseCode: '0', Data: {SerialNumber: 'SERIAL-99'}}}); }
    if (path === pathFor('motion')) { ms += 5_000; throw Error('TimeoutError'); }
    return json({Response: {ResponseCode: 0, Data: {Enabled: 1}}});
  }});
  const r = await h.request({action: 'read', keys: ['motion', 'picture'], include_meta: false});
  assert.equal(r.http, 200); assert.equal(r.body.unavailable[0].reason, 'timeout');
  assert.deepEqual(r.body.pages.map(p => p.key), ['picture']);
  const login = '/LAPI/V1.0/System/Security/Login';
  assert.deepEqual(calls, [
    ['PUT', login, 15000, null, 'error'], ['PUT', login, 15000, '00000001', 'error'],
    ['GET', INFO, 12000, '00000002', 'error'], ['GET', pathFor('motion'), 5000, '00000003', 'error'],
    ['GET', pathFor('picture'), 1000, '00000004', 'error'],
  ]);
  assert.doesNotMatch(JSON.stringify(r.body), /simulated-session|mock-password|mock-user/);
});

test('an expired budget keeps successful settings and reports skipped pages, even if the first read failed', async () => {
  for (const first of [observed(7), {http: 504, json: null}]) {
    let ms = Date.now();
    const h = harness({clock: class extends Date { static now() { return ms; } },
      readPage() { ms += 22_001; return first; }});
    const keys = ['motion', 'picture', 'privacy'];
    const r = await h.request({action: 'read', keys});
    assert.equal(r.http, 200); assert.equal(r.body.partial, true);
    assert.equal(r.body.catalog.length, pages.PAGES.length);
    assert.equal(r.body.pages.length, first.http === 200 ? 1 : 0);
    assert.equal(r.body.unavailable.length, keys.length - r.body.pages.length);
    assert.ok(r.body.unavailable.every(p => p.reason === 'timeout' && p.retryable));
    assert.deepEqual(h.state.reads, [INFO, pathFor('motion')]); assert.equal(h.state.puts, 0);
  }
});

test('batch reads still require Owner/IT and the expected camera identity', async () => {
  const body = {action: 'read', keys: ['motion'], include_meta: false};
  for (const options of [{role: 'service'}, {active: false}, {liveSerial: 'OTHER'}, {infoMissing: true}]) {
    const h = harness(options), r = await h.request(body);
    assert.ok([403, 409, 502].includes(r.http)); assert.equal(r.body.pages, undefined);
    assert.deepEqual(h.state.reads, r.http === 403 ? [] : [INFO]); assert.equal(h.state.puts, 0);
  }
  const h = harness({storedSerial: null, readPage: () => observed({Enabled: 1})});
  const r = await h.request(body);
  assert.equal(r.http, 200); assert.equal(r.body.identity.verified, false); assert.equal(r.body.pages[0].write, false);
});

test('an invalid manual schedule is rejected at the handler before PUT', async () => {
  const invalid = changed(); invalid.Days[6].ID = 1;
  const h = harness(), r = await h.request({data: invalid});
  assert.equal(r.http, 400); assert.equal(r.body.status, 'invalid_request'); assert.match(r.body.error, /exactly once/);
  assert.equal(h.state.puts, 0);
});

test('unrelated pages retain their existing shape rules and can save', async () => {
  const path = pages.BY_KEY.get('picture').path, before = {Brightness: 30, Contrast: 40}, data = {Brightness: 35, Contrast: 40};
  const h = harness({path, before}), r = await h.request({key: 'picture', expected: before, data});
  assert.equal(r.http, 200); assert.equal(r.body.verification, 'verified'); assert.deepEqual(r.body.data, data);
});

test('auth and recorder restrictions still prevent camera access', async () => {
  const unauth = harness(), unsigned = await unauth.request({}, false);
  assert.equal(unsigned.http, 401); assert.equal(unauth.state.logins, 0);
  const service = harness({role: 'service'}), denied = await service.request();
  assert.equal(denied.http, 403); assert.equal(service.state.logins, 0);
  const recorder = harness({model: 'ALI-NR123'}), held = await recorder.request();
  assert.equal(held.http, 409); assert.equal(recorder.state.logins, 0); assert.equal(recorder.state.puts, 0);
});

test('a single retry allows a longer compressed GET and refuses a truncated HTTP 200 without revealing it', async () => {
  const calls = [];
  const h = harness({signals: {timeout(ms) { return {ms}; }}, transport(url, init) {
    calls.push([url.pathname, init.signal?.ms, init.headers['accept-encoding'], init.headers.connection]);
    if (calls.length === 1) return new Response('', {status: 401, headers: {'www-authenticate': 'Digest realm="test", nonce="test", qop="auth"'}});
    if (calls.length === 2) return json({Response: {ResponseCode: 0, Data: {ServerString:'mock-session'}}});
    if (url.pathname === INFO) return json({Response: {ResponseCode: 0, Data: {SerialNumber: 'SERIAL-99'}}});
    return new Response(new ReadableStream({start(c) {
      c.enqueue(new TextEncoder().encode('{"Response":{"ResponseCode":0,"Data":{"value":"sensitive"}}}'));
      c.error(Error('TimeoutError: body timed out'));
    }}), {status: 200, headers: {'content-length':'3200'}});
  }});
  const r = await h.request({action:'read',keys:['motionPlan'],include_meta:true});
  assert.equal(r.http, 200);
  assert.deepEqual(calls[3], [pathFor('motionPlan'), 17000, 'gzip', 'close']);
  assert.ok(calls.every(c=>c[0]!==LEGACY));
  assert.ok(calls.slice(0,3).every(c => c[2] === undefined && c[3] === undefined));
  assert.deepEqual(r.body.pages, []);
  assert.equal(r.body.unavailable[0].reason, 'incomplete');
  assert.doesNotMatch(JSON.stringify(r.body), /mock-session|sensitive|3200/);
  calls.length = 0;
  await h.request({action:'read',keys:['intrusionPlan'],include_meta:true});
  assert.deepEqual(calls[3], [LEGACY, 5000, undefined, undefined]);
  assert.deepEqual(calls[4], [PLAN, 5000, undefined, undefined]);
});

test('the compact read precedes a second stalled page that could end a camera session', async () => {
  const h = harness({readPage: path => path===LEGACY ? observed(oldWeek()) : path===PLAN ? {http:200,interrupted:true} : {http:401}});
  const r = await h.request({...planRead,keys:['intrusionPlan','intrusionLink']});
  assert.deepEqual(h.state.reads, [INFO,PLAN,LEGACY,pathFor('intrusionLink')]);
  assert.equal(r.body.unavailable[0].hours.length,7);
  assert.equal(r.body.unavailable[1].reason,'session');
  assert.deepEqual(r.body.pages,[]);
});

test('a dedicated retry reads compact hours first but prefers a complete native week', async () => {
  for (const full of [true,false]) {
    const h = harness({readPage:path=>path===LEGACY ? observed(oldWeek()) : full ? observed(week()) : {http:200,interrupted:true}});
    const r = await h.request({...planRead,include_meta:true});
    assert.deepEqual(h.state.reads.slice(0,3),[INFO,LEGACY,PLAN]);
    assert.equal(h.state.reads.filter(p=>p===LEGACY).length,1);
    assert.equal(r.body.pages.length,full?1:0);
    if (full) assert.deepEqual(r.body.unavailable,[]);
    else assert.equal(r.body.unavailable[0].hours.length,7);
    assert.equal(h.state.puts,0);
  }
});


test('a reserved unit or missing writer gate blocks device writes', async () => {
  for (const options of [{lockDenied: true}, {lockUnavailable: true}]) {
    const h = harness(options), r = await h.request();
    assert.equal(r.body.attempted, false); assert.equal(h.state.puts, 0);
    assert.ok(h.state.events.includes('lock:acquire'));
    assert.ok(!h.state.events.includes('lock:release'));
  }
});
