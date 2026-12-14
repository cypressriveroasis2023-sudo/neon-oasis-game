// Exercise the production HTTP handler with all external dependencies replaced
// at its import boundary. No camera, auth service, or database can be contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createHash, webcrypto} from 'node:crypto';
import vm from 'node:vm';
import * as importedPages from './pages.ts';
import * as importedVerification from './verification.ts';
const pages = importedPages.BY_KEY ? importedPages : importedPages.default;
const verification = importedVerification.sameJson ? importedVerification : importedVerification.default;

const require = createRequire(new URL('../../../operations/package.json', import.meta.url));
const ts = require('typescript');
const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8').replace(/^import .*;\n/gm, '');
const code = ts.transpileModule(`
const {createClient, crypto, CAM_PORTS, get, login, LOGIN} = __deps;
const {BY_KEY, PAGES, sameShape} = __deps.pages;
const {sameJson, validateSetting, verifyObserved} = __deps.verification;
${source}`, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext}}).outputText;
const WHO = '12345678-1234-1234-1234-123456789abc';
const INFO = '/LAPI/V1.0/System/DeviceInfo';
const PLAN = pages.BY_KEY.get('intrusionPlan').path;
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const week = () => ({Num: 7, Enabled: 1, Days: [1, 2, 3, 4, 5, 6, 7].map(ID => ({ID, Num: 2,
  TimeSectionInfos: [{Begin: '00:00:00', End: '23:59:59'}, {Begin: '24:00:00', End: '24:00:00'}]}))});
const changed = () => { const value = week(); value.Days[0].TimeSectionInfos[0].End = '18:00:00'; return value; };
const json = (value, status = 200) => new Response(JSON.stringify(value), {status, headers: {'Content-Type': 'application/json'}});

function harness(options = {}) {
  let handler;
  const state = {puts: 0, reads: [], logs: [], sent: undefined, settingReads: 0, logins: 0, events: []};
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
      if (name === 'cos_wall_targets_v1') return {data: [{host: '203.0.113.1', port: 1400}]};
      if (name === 'get_camera_playback_secrets') return {data: {username: 'mock-user', password: 'mock-password'}};
      if (name === 'cos_cam_setting_recent_v1') {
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
    if (url.startsWith('http://203.0.113.1:1400/') && init?.method === 'PUT') {
      state.puts++; state.events.push('put'); state.sent = JSON.parse(init.body);
      if (options.putThrows) throw Error('connection lost after sending the PUT');
      return json({Response: {ResponseCode: options.putRefused ? 4 : 0, ResponseString: options.putRefused ? 'Refused' : 'OK'}});
    }
    throw Error('NO NETWORK: unmocked request ' + url);
  };
  const deps = {
    pages, verification, createClient: () => db, CAM_PORTS: [1400], LOGIN: '/LAPI/V1.0/System/Login',
    crypto: {subtle: {async digest(_algorithm, value) { const result = createHash('md5').update(Buffer.from(value)).digest(); return result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength); }}},
    async login(f, host, port, user, password) {
      state.logins++;
      return {f, base: `http://${host}:${port}`, u: user, p: password, ch: 'Digest realm="mock", nonce="mock", qop="auth"', nc: 0, key: null};
    },
    async get(_session, path) {
      state.reads.push(path); state.events.push('get:' + path);
      if (path === INFO) return options.infoMissing ? {json: {ResponseCode: 1}} : {json: {ResponseCode: 0,
        Data: {SerialNumber: 'liveSerial' in options ? options.liveSerial : 'SERIAL-99', DeviceModel: 'ALI-PB50', FirmwareVersion: 'test'}}};
      if (path === (options.path ?? PLAN)) {
        state.settingReads++;
        if (state.settingReads === 1) return options.beforeMissing ? {json: {ResponseCode: 1}} : {json: {ResponseCode: 0, Data: clone(before)}};
        if (!state.puts) return options.prewriteMissing ? {json: {ResponseCode: 1}}
          : {json: {ResponseCode: 0, Data: clone(options.prewriteChanged ?? before)}};
        if (options.readbackThrows) throw Error('readback timed out');
        const observed = 'after' in options ? options.after : state.sent;
        return observed === undefined ? {json: {ResponseCode: 1}} : {json: {ResponseCode: 0, Data: clone(observed)}};
      }
      return {json: {ResponseCode: 1}};
    },
  };
  vm.runInNewContext(code, {
    __deps: deps, fetch: fetchMock, Request, Response, Headers, URL, AbortSignal, TextEncoder, Uint8Array,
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
  assert.equal(h.state.settingReads, 3); assert.equal(h.state.logs.at(-1).ok, true);
});

test('lost PUT response plus missing GET remains unknown', async () => {
  const h = harness({putThrows: true, after: undefined}), r = await h.request();
  assert.equal(r.http, 502); assert.equal(r.body.verification, 'unknown'); assert.equal(r.body.attempted, true);
  assert.equal(h.state.settingReads, 3); assert.equal(h.state.logs.at(-1).ok, false);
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
