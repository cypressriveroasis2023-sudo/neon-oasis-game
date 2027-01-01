// Behavioral tests of the actual Edge Function handler. All auth, database, Watchful and camera I/O is mocked.
// No live request, credentials or device writes are used. Run from operations with node --import tsx --test this-file.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {createHash, webcrypto} from 'node:crypto';
import * as Rules from './match.ts';
import * as HolRules from './holiday.ts';
import * as RecRules from './recorder.ts';
import * as CoverageRules from '../holiday-cal/coverage.ts';
const {reconcileSite, BAD_OUTCOMES} = CoverageRules.reconcileSite ? CoverageRules : CoverageRules.default;

const M = Rules.build ? Rules : Rules.default;
const HOL = HolRules.unitHoliday ? HolRules : HolRules.default;
const REC = RecRules.runRecorder ? RecRules : RecRules.default;
const require = createRequire(new URL('../../../operations/package.json', import.meta.url));
const ts = require('typescript');
const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8').replace(/^import .*;\r?\n/gm, '');
const compiled = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None}}).outputText;
const L = '/LAPI/V1.0/';
const P = {
  caps: L + 'System/Capabilities',
  info: L + 'System/DeviceInfo', rule: L + 'Channels/0/Smart/IntrusionDetection/Rule',
  intrusion: L + 'Channels/0/Smart/IntrusionDetection/WeekPlan',
  outputs: L + 'Channels/0/Smart/IntrusionDetection/LinkageActions',
  legacy: L + 'Channel/0/Plan/WeekPlan/IntrosionZone', disarm: L + 'Channels/0/System/ShieldLinkage',
};
const END = '23:59:59', U = '24:00:00';
const copy = value => value === undefined ? undefined : structuredClone(value);
const days = extra => [1, 2, 3, 4, 5, 6, 7].map(ID => ({ID, Num: 1, TimeSectionInfos: [{Enabled: 1, Begin: '00:00:00', End: END, ...extra}]}));
const fullPlan = () => ({Enabled: 1, Num: 7, Days: [1, 2, 3, 4, 5, 6, 7].map(ID => ({ID, Num: 4,
  TimeSectionInfos: Array.from({length: 4}, (_, i) => ({Begin: i ? U : '00:00:00', End: i ? U : END}))}))});
const fullLink = () => ({Num: 4, Actions: [
  {ActID: 16, Enabled: 1}, {ActID: 25, Enabled: 1, ActParam: {Enabled: 1, Interval: 10, Luminance: 50}},
  {ActID: 28, Enabled: 1, ActParam: {TimeMode: 0, AudioCustomInfo: {Num: 7, Days: days({AudioActParamInfo: {AudioFileID: 2, WarnCount: 3, AudioVolume: 90}})}}},
  {ActID: 29, Enabled: 1, ActParam: {TimeMode: 0, LightCustomInfo: {LightActParamInfo: {Interval: 10}, LightWeekPlanInfo: {Num: 7, Days: days({})}}}},
]});
const legacyOf = native => ({DayNum: 7, Day: native.Days.map(d => ({ID: M.wdayOf(d.ID), SectionNum: d.TimeSectionInfos.length, TimeSection: copy(d.TimeSectionInfos)}))});
const allDay = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, ['00:00:00-' + END]]));
const armed = {...allDay, 1: ['00:00:00-05:00:00', '18:00:00-' + END], 2: ['00:00:00-05:00:00', '18:00:00-' + END]};
const TEST_USER = '11111111-1111-4111-8111-111111111111';
const SITE = '22222222-2222-4222-8222-222222222222';
const LINK = {unit_key: 'HELIOS 012', holiday_label: 'fixture', site_label: 'Lab site'};
const BINDING = {holiday_label: LINK.holiday_label, site_label: LINK.site_label, confirmed: true, watchful_project_id: SITE};
const CAM = {id: 1, unit_key: 'HELIOS 012', device_name: 'Lab camera', device_model: 'ALI-PB50-LUAIS-D', device_serial: 'TEST-SERIAL', activation_state: 'active'};

function harness(options = {}) {
  const pages = new Map([
    [P.caps, {IsSupportedLightAlarm: 1, IsSupportedAudioAlarm: 1}],
    [P.info, {SerialNumber: 'TEST-SERIAL', DeviceModel: 'ALI-PB50-LUAIS-D'}], [P.rule, {Enabled: 1}],
    [P.intrusion, fullPlan()], [P.outputs, fullLink()], [P.disarm, {Mode: 0}], [P.legacy, legacyOf(fullPlan())],
  ]);
  for (const [path, value] of Object.entries(options.pages || {})) pages.set(path, copy(value));
  const state = {pages, events: [], calls: [], puts: [], reads: new Map(), runs: new Map(), log: [], storedPlans: [], storedWatchful: [], undone: [], handler: null};
  let nextRun = 7;
  const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});
  const db = {
    from(table) {
      const filters = [];
      const chain = {
        select: () => chain, eq: (key, value) => { filters.push([key, value]); return chain; },
        in: (key, values) => { filters.push([key, values, 'in']); return chain; },
        order: () => chain, limit: () => chain, not: () => chain, gte: () => chain,
        then(resolve, reject) {
          let rows = table === 'camera_devices' ? copy(options.cameras || [CAM])
            : table === 'holiday_site_units' ? (options.links || [LINK])
            : table === 'holiday_watchful_sites' ? (options.bindings || [BINDING])
            : copy((options.tables || {})[table] || []);
          const valueOf = (r, k) => k.split('.').reduce((o, p) => o?.[p], r);
          rows = rows.filter(r => filters.every(([k, v, op]) => op === 'in' ? v.includes(valueOf(r, k)) : valueOf(r, k) === v));
          return Promise.resolve({data: rows, error: null}).then(resolve, reject);
        },
      };
      return chain;
    },
    rpc(name, args) {
      state.calls.push({name, args: copy(args)}); state.events.push('rpc:' + name);
      if (name === 'cos_nvr_read_v1') {
        // PostgREST RPC is a lazy, filterable builder, not an already-started Promise.
        if (options.rosterBuilderFailure) throw new Error('simulated roster builder failure');
        const filters = [];
        const chain = {
          select: () => chain,
          eq: (key, value) => {filters.push([key, value]); return chain;},
          then(resolve, reject) {
            const result = options.rosterReadFailure ? Promise.reject(new Error('simulated roster read failure'))
              : Promise.resolve({data: copy(options.nvrRoster || []).filter(r=>filters.every(([k,v])=>r[k]===v)),error:null});
            return result.then(resolve,reject);
          },
        };
        return chain;
      }
      if (options.rpcFailure?.(name, args, state)) return {data: null, error: {message: 'simulated persistence failure'}};
      if (name === 'verify_camera_health_cron_secret') return {data: args.candidate === 'test-cron'};
      if (name === 'cos_wall_targets_v1') return {data: options.noTarget ? [] : [{host: '203.0.113.12', port: 1400,
        camera_device_id: args.p_camera, unit_key: CAM.unit_key, ...options.target}]};
      if (name === 'get_camera_playback_secrets') return {data: {username: 'fixture-user', password: 'fixture-password', alt_passwords: []}};
      if (name === 'cos_match_watchful_save_v1') {
        const run = copy(args.p); run.id ??= nextRun++; state.runs.set(run.id, run); return {data: run.id, error: null};
      }
      if (name === 'cos_match_watchful_get_v1') return {data: copy(state.runs.get(args.p_id))};
      if (name === 'cos_unit_watchful_link_v1') return {data: copy(options.unitLink ?? null), error: null};
      if (name === 'cos_unit_watchful_options_v1') return {data: {unit: args.p_unit, link: copy(options.unitLink ?? null), mhelpSite: null, sites: []}, error: null};
      if (name === 'cos_unit_watchful_link_set_v1') { state.linkSets = [...(state.linkSets || []), copy(args)]; return {data: null, error: null}; }
      if (name === 'cos_match_watchful_last_v1') return {data: copy(options.lastRun?.(state) ?? null)};
      if (name === 'cos_match_watchful_undone_v1') {state.undone.push(copy(args)); return {data: null};}
      if (name === 'cos_cam_setting_log_v1') {state.log.push({...copy(args.p), at: new Date().toISOString()}); return {data: 1};}
      if (name === 'cos_cam_setting_recent_v1') return {data: copy(options.recentLog ?? state.log.filter(l => Number(l.camera_device_id) === Number(args.p_camera)))};
      if (name === 'cos_sched_plan_save_v1') {state.storedPlans.push(...copy(args.p_rows)); return {data: args.p_rows.length, error: null};}
      if (name === 'cos_sched_watchful_save_v1') {state.storedWatchful.push(...copy(args.p_rows)); return {data: args.p_rows.length, error: null};}
      throw new Error('Unexpected RPC in test: ' + name);
    },
  };
  const mockedFetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url), method = init.method || 'GET';
    if (url.hostname === 'example.supabase.co') {
      if (url.pathname === '/auth/v1/user') return options.invalidToken ? json({error: 'expired'}, 401) : json({id: TEST_USER, email: 'owner@example.test'});
      if (url.pathname === '/rest/v1/profiles') return json([{user_id: TEST_USER, role: options.role || 'owner', active: options.active !== false, archived_at: options.archivedUser ? '2026-01-01' : null}]);
    }
    if (url.hostname !== '203.0.113.12' || url.port !== '1400') throw new Error('Unexpected network request: ' + url.origin + url.pathname);
    state.events.push(method + ':' + url.pathname);
    if (method === 'GET') {
      const count = (state.reads.get(url.pathname) || 0) + 1; state.reads.set(url.pathname, count);
      options.beforeRead?.(url.pathname, count, state);
      if (options.failRead?.(url.pathname, count, state)) throw new Error('simulated camera timeout');
      if (options.dropSignIn?.(url.pathname, count, state)) return new Response('', {status: 401});
      const data = copy(pages.get(url.pathname));
      return json(data === undefined ? {ResponseCode: 1} : {ResponseCode: 0, Data: data});
    }
    if (method !== 'PUT' || !([P.intrusion, P.outputs].includes(url.pathname) || /^\/LAPI\/V1\.0\/Channels\/\d+\/Smart\/IntrusionDetection\/WeekPlan$/.test(url.pathname))) throw new Error('Unexpected mutation: ' + method + ' ' + url.pathname);
    const sent = JSON.parse(init.body);
    state.puts.push({path: url.pathname, data: copy(sent), runsBeforePut: [...state.runs.values()].map(copy)});
    if (options.rejectPut?.(url.pathname, state)) return json({ResponseCode: 1, ResponseString: 'Refused'});
    const after = options.afterPut ? options.afterPut(url.pathname, copy(sent), state) : sent;
    pages.set(url.pathname, copy(after));
    if (url.pathname === P.intrusion && !options.legacyStale) pages.set(P.legacy, legacyOf(after));
    if (options.throwAfterPut?.(url.pathname, state)) throw new Error('simulated lost PUT response');
    return json({ResponseCode: 0, ResponseString: 'Succeed'});
  };
  runInNewContext(compiled, {
    Deno: {env: {get: k => ({SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'fixture-service', SUPABASE_ANON_KEY: 'fixture-anon', MATCH_WATCHFUL_LIVE: options.liveOff ? 'off' : 'on', MATCH_WATCHFUL_RETRY_MS: '0', MATCH_WATCHFUL_BUDGET_MS: options.budgetMs === undefined ? undefined : String(options.budgetMs), WATCHFUL_BOT_EMAIL: 'fixture@example.test', WATCHFUL_BOT_PASSWORD: 'fixture-password'})[k]}, serve: fn => {state.handler = fn;}},
    createClient: () => db,
    crypto: {getRandomValues: webcrypto.getRandomValues.bind(webcrypto), subtle: {digest: async (alg, data) => {const b = createHash(alg.toLowerCase()).update(data).digest(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);}}},
    CAM_PORTS: [80, 1400, 1500, 1600, 1700], LOGIN: L + 'Login', M, HOL, REC, reconcileSite, BAD_OUTCOMES,
    login: async (f, host, port, u, p) => {state.events.push('camera:signIn'); state.passwords = [...(state.passwords || []), p]; if (options.refuseLogin) throw new Error('login refused; not retried'); return {f, base: `http://${host}:${port}`, key: '', nc: 0, ch: 'realm="fixture",nonce="fixture",qop="auth"', u, p};},
    get: async (s, path) => {const res = await s.f(s.base + path, {method: 'GET'}); return {http: res.status, json: await res.json().catch(() => null)};},
    signIn: async () => {state.events.push('watchful:signIn'); return 'fixture-token';},
    readSite: async (_token, pid) => {state.events.push('watchful:readSite'); state.pid = pid;
      const lostRead = options.watchfulFailure?.(state.events.filter(e => e === 'watchful:readSite').length); if (lostRead) throw new Error(lostRead);
      return {id: options.returnedId ?? SITE, name: 'Lab site', tz: Object.hasOwn(options, 'tz') ? options.tz : 'America/Chicago', archived: !!options.archivedSite, armed: copy(options.armed || allDay)};},
    fetch: mockedFetch, URL, Response, Request, Headers, TextEncoder, AbortSignal, Uint8Array, setTimeout,
  });
  return {
    state,
    async call(body = {action: 'preview', unit: 'HELIOS 012'}, headers = {Authorization: 'Bearer fixture-token'}) {
      if (!options.staleClient && ['preview', 'apply'].includes(body.action)) body = {enable_supported_warnings: true, ...body};
      const response = await state.handler(new Request('https://example.supabase.co/functions/v1/cos-match-watchful', {method: 'POST', headers: {...headers, 'Content-Type': 'application/json'}, body: JSON.stringify(body)}));
      return {status: response.status, body: await response.json()};
    },
  };
}

test('preview reads all schedules and refreshes the comparison from exact observed values, without a camera write', async () => {
  const h = harness(); const r = await h.call();
  assert.equal(r.status, 200); assert.equal(r.body.cameras[0].result, 'matches');
  assert.equal(r.body.compare_refreshed, true);
  assert.match(r.body.checked_at, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(r.body.watchful_checked_at, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(r.body.cameras[0].legacy_verified, true);
  assert.equal(h.state.puts.length, 0);
  assert.equal(h.state.runs.size, 0);
  assert.deepEqual(h.state.storedPlans[0].plan, h.state.pages.get(P.legacy));
  assert.deepEqual(h.state.storedWatchful[0].armed, allDay);
  for (const key of ['rule', 'disarm', 'intrusion', 'outputs', 'legacy']) assert.ok(h.state.reads.get(P[key]) > 0, key + ' was read');
  assert.ok(h.state.events.indexOf('GET:' + P.legacy) < h.state.events.indexOf('rpc:cos_sched_plan_save_v1'));
});

test('an already-matching native plan cannot hide a stale or unreadable legacy comparison', async () => {
  const stale = legacyOf(M.build('intrusion', fullPlan(), armed).data);
  for (const options of [{pages: {[P.legacy]: stale}}, {failRead: path => path === P.legacy}]) {
    const h = harness(options); const r = await h.call(); const cam = r.body.cameras[0];
    assert.equal(cam.pages.intrusion.result, 'matches');
    assert.equal(cam.result, 'partly'); assert.equal(cam.legacy_verified, false);
    assert.equal(r.body.compare_refreshed, false); assert.equal(h.state.storedPlans.length, 0);
    assert.ok(cam.warnings.length > 0); assert.equal(h.state.puts.length, 0);
  }
});

test('comparison storage failure remains visible rather than claiming a fresh saved comparison', async () => {
  for (const name of ['cos_sched_plan_save_v1', 'cos_sched_watchful_save_v1']) {
    const h = harness({rpcFailure: rpc => rpc === name}); const r = await h.call();
    assert.equal(r.body.compare_refreshed, false);
    assert.match(r.body.compare_note, /could not be fully refreshed/);
    assert.equal(h.state.puts.length, 0);
  }
});

test('an inconsistent action count remains held even with a readable sound plan', async () => {
  const outputs = fullLink(); outputs.Actions = outputs.Actions.filter(a => a.ActID !== 29);
  const h = harness({pages: {[P.outputs]: outputs}}); const r = await h.call(); const cam = r.body.cameras[0];
  assert.equal(cam.result, 'partly'); assert.equal(cam.outputs.light, true);
  assert.equal(cam.pages.outputs.result, 'held');
  assert.match(cam.pages.outputs.note, /action count/);
  assert.equal(cam.pages.outputs.acts.length, 1);
  assert.equal(cam.pages.outputs.acts[0].act, 'sound');
  assert.equal(cam.pages.outputs.acts[0].now[0], 'Mon all day');
  assert.equal(h.state.puts.length, 0);
});

test('disabled detection, disabled schedule and disarm overrides prevent an all-clear without changing switches', async () => {
  const offPlan = fullPlan(); offPlan.Enabled = 0;
  const cases = [
    {pages: {[P.rule]: {Enabled: 0}}, word: /detection is switched off/},
    {pages: {[P.intrusion]: offPlan}, word: /schedule is switched off/},
    {pages: {[P.disarm]: {Mode: 1}}, word: /disarm schedule is switched on/},
    {pages: {[P.disarm]: undefined}, word: /disarm override could not be verified/},
    {pages: {[P.disarm]: {Mode: null}}, word: /disarm override could not be verified/},
  ];
  for (const options of cases) {
    const h = harness(options); const before = copy([...h.state.pages]); const r = await h.call();
    assert.equal(r.body.cameras[0].result, 'partly'); assert.match(r.body.cameras[0].note, options.word);
    assert.deepEqual([...h.state.pages], before); assert.equal(h.state.puts.length, 0);
  }
});

test('Owner/IT authorization is enforced before camera or Watchful access', async () => {
  for (const options of [{role: 'service'}, {active: false}, {archivedUser: true}, {invalidToken: true}]) {
    const h = harness(options); const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
    assert.equal(r.status, 403); assert.equal(h.state.reads.size, 0); assert.equal(h.state.puts.length, 0);
    assert.equal(h.state.events.includes('watchful:signIn'), false);
    assert.equal(h.state.calls.some(c => c.name === 'get_camera_playback_secrets'), false);
  }
  const h = harness(); const r = await h.call({action: 'apply', unit: 'HELIOS 012'}, {});
  assert.equal(r.status, 401); assert.equal(h.state.puts.length, 0);
});

test('serial mismatch and missing targets are never written', async () => {
  for (const options of [{pages: {[P.info]: {SerialNumber: 'DIFFERENT-CAMERA'}}}, {noTarget: true}]) {
    const h = harness(options); const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
    assert.equal(h.state.puts.length, 0);
    assert.ok(r.status === 409 || r.body.cameras[0].result === 'failed');
  }
});

test('missing stored or live serial warns on preview and blocks every write', async () => {
  for (const options of [{cameras: [{...CAM, device_serial: null}]}, {pages: {[P.info]: {DeviceModel: CAM.device_model}}}]) {
    const h = harness(options); const preview = await h.call();
    assert.equal(preview.body.cameras[0].result, 'partly');
    assert.match(preview.body.cameras[0].note, /serial numbers could not both be verified/);
    const applied = await h.call({action: 'apply', unit: 'HELIOS 012'});
    assert.equal(applied.body.cameras[0].result, 'failed'); assert.equal(h.state.puts.length, 0);
  }
});

test('unverified timezone, archived site and unauthorized manual site override are held before writes', async () => {
  for (const options of [{tz: null}, {tz: 'America/Denver'}, {archivedSite: true}]) {
    const h = harness(options); const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
    assert.equal(r.status, 409); assert.equal(h.state.puts.length, 0); assert.equal(h.state.reads.size, 0);
  }
  const h = harness(); const r = await h.call({action: 'apply', unit: 'HELIOS 012', watchful_project_id: SITE});
  assert.equal(r.status, 400); assert.equal(h.state.puts.length, 0);
});

test('apply saves originals before each PUT and verifies exact settings and fresh legacy readings', async () => {
  const h = harness({armed}); const initial = copy([...h.state.pages]);
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(r.status, 200); assert.equal(r.body.cameras[0].result, 'matched'); assert.equal(r.body.compare_refreshed, true);
  assert.deepEqual(h.state.puts.map(x => x.path), [P.intrusion, P.outputs]);
  for (const write of h.state.puts) {
    const name = write.path === P.intrusion ? 'intrusion' : 'outputs';
    const backup = write.runsBeforePut[0].cameras[0].pages[name];
    assert.deepEqual(backup.before, new Map(initial).get(write.path)); assert.equal(backup.attempted, true);
  }
  assert.equal(h.state.log.length, 2); assert.ok(h.state.log.every(x => x.ok === true));
  assert.deepEqual(h.state.pages.get(P.outputs), M.buildOutputs(new Map(initial).get(P.outputs), armed).data);
  assert.deepEqual(h.state.storedPlans[0].plan, h.state.pages.get(P.legacy));
});

test('a lost PUT reply is resolved by actual readback with no repeated write', async () => {
  const h = harness({armed, throwAfterPut: () => true}); const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(r.body.cameras[0].result, 'matched'); assert.equal(h.state.puts.length, 2);
  assert.ok(h.state.log.every(x => x.ok === true));
  assert.ok([...h.state.runs.values()][0].cameras[0].pages.intrusion.ok);
});

test('missing readback after a PUT never becomes verified success or an invented observed value', async () => {
  const h = harness({armed, failRead: (path, _count, state) => state.puts.some(x => x.path === path)});
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'}); const cam = r.body.cameras[0];
  assert.equal(cam.result, 'needs_a_person'); assert.equal(r.body.compare_refreshed, false);
  assert.equal(cam.pages.intrusion.result, 'not_confirmed'); assert.match(cam.pages.intrusion.note, /outcome is unknown/);
  assert.deepEqual(cam.pages.intrusion.now, []);
  // Once an answer is lost for good the camera has gone quiet: nothing more is asked or saved in that try, and the second
  // try (same press) learns nothing new, so the first try's verdict stands and Start over is offered.
  assert.equal(cam.pages.outputs.result, 'not_read'); assert.match(cam.pages.outputs.note, /stopped answering/);
  assert.equal(h.state.puts.length, 1); assert.equal(cam.tries, 2);
  assert.equal(cam.again, true); assert.equal(r.body.start_over, true);
  assert.ok(h.state.log.every(x => x.ok === false && x.after === null));
  assert.equal([...h.state.runs.values()][0].cameras[0].pages.intrusion.verification, 'outcome_unknown');
});

test('matching times with a changed light switch or sound volume fail exact post-write verification', async () => {
  const h = harness({armed, afterPut: (path, value) => {
    if (path === P.outputs) value.Actions.find(a => a.ActID === 29).Enabled = 0;
    return value;
  }});
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'}); const cam = r.body.cameras[0];
  assert.equal(cam.pages.outputs.result, 'not_confirmed'); assert.equal(cam.result, 'needs_a_person');
  assert.equal(h.state.log.find(x => x.setting === 'intrusionLink').ok, false);
  assert.match(cam.pages.outputs.note, /different settings/);
});

test('a concurrent change after backup is preserved and stops a stale page write', async () => {
  const h = harness({armed, beforeRead: (path, count, state) => {
    if (path === P.intrusion && count === 2) state.pages.get(path).Enabled = 0;
  }});
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(r.body.cameras[0].pages.intrusion.result, 'held');
  assert.match(r.body.cameras[0].pages.intrusion.note, /changed or could not be reread/);
  assert.equal(h.state.puts.some(x => x.path === P.intrusion), false);
  assert.equal(h.state.pages.get(P.intrusion).Enabled, 0);
  // COS does not try again by itself over someone else's change; the person is offered Start over.
  assert.equal(r.body.cameras[0].tries, 1); assert.equal(r.body.cameras[0].again, true); assert.equal(r.body.start_over, true);
});

test('a failure to store the original prevents camera writes', async () => {
  const h = harness({armed, rpcFailure: name => name === 'cos_match_watchful_save_v1'});
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(r.status, 503); assert.equal(h.state.puts.length, 0);
});

test('undo restores exact originals and does not publish historical Watchful data as a fresh observation', async () => {
  const h = harness({armed}); const original = copy([...h.state.pages]);
  const applied = await h.call({action: 'apply', unit: 'HELIOS 012'});
  const wfCount = h.state.storedWatchful.length;
  const r = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(r.body.cameras[0].result, 'undone');
  assert.deepEqual(h.state.pages.get(P.intrusion), new Map(original).get(P.intrusion));
  assert.deepEqual(h.state.pages.get(P.outputs), new Map(original).get(P.outputs));
  assert.equal(h.state.storedWatchful.length, wfCount); assert.equal(r.body.compare_refreshed, false);
  assert.equal(r.body.watchful_checked_at, null);
  assert.equal(r.body.cameras[0].pages.intrusion.now[0], 'Mon all day');
  assert.equal(r.body.cameras[0].pages.outputs.acts[0].now[0], 'Mon all day');
  assert.match(r.body.compare_note, /Verify now/); assert.equal(h.state.undone.length, 1);
});

test('partial undo remains retryable and protects a concurrently edited page', async () => {
  const h = harness({armed}); const applied = await h.call({action: 'apply', unit: 'HELIOS 012'});
  const writtenOutputs = copy(h.state.pages.get(P.outputs));
  h.state.pages.get(P.outputs).Actions[0].Enabled = 0;
  const before = h.state.puts.length;
  const partial = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(partial.body.cameras[0].pages.outputs.result, 'left');
  assert.equal(h.state.puts.length, before + 1); assert.equal(h.state.undone.length, 0);
  h.state.pages.set(P.outputs, writtenOutputs); // the conflicting external edit was resolved
  const retried = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(retried.body.cameras[0].pages.intrusion.result, 'nothing_to_undo');
  assert.equal(retried.body.cameras[0].pages.outputs.result, 'undone'); assert.equal(h.state.undone.length, 1);
});

test('Undo keeps missing, moved and deactivated original cameras explicit and recoverable after restoring the rest', async () => {
  const cases = [
    {name: 'missing', current: null},
    {name: 'moved', current: {...CAM, id: 2, unit_key: 'HELIOS 013'}, attemptedOnly: true},
    {name: 'deactivated', current: {...CAM, id: 2, activation_state: 'deactivated'}},
    {name: 'no longer a camera', current: {...CAM, id: 2, device_model: 'ALI-NR-TEST'}},
  ];
  for (const scenario of cases) {
    const options = {armed}; const h = harness(options);
    const applied = await h.call({action: 'apply', unit: 'HELIOS 012'});
    const savedRun = h.state.runs.get(applied.body.run_id);
    // The saved run includes another original camera, independent of which inventory rows exist at restore time.
    const second = {...copy(savedRun.cameras[0]), id: 2, camera: 'Second original camera'};
    if (scenario.attemptedOnly) for (const page of Object.values(second.pages)) {page.written = false; page.attempted = true;}
    savedRun.cameras.push(second);
    const originals = copy(savedRun.cameras);
    options.cameras = scenario.current ? [CAM, scenario.current] : [CAM];
    const targetCalls = h.state.calls.length;
    const r = await h.call({action: 'undo', run_id: applied.body.run_id});
    assert.equal(r.status, 200, scenario.name);
    assert.deepEqual(r.body.cameras.map(c => c.id).sort(), [1, 2], scenario.name);
    assert.equal(r.body.cameras.find(c => c.id === 1).restore_complete, true, scenario.name);
    const blocked = r.body.cameras.find(c => c.id === 2);
    assert.equal(blocked.result, 'partly', scenario.name); assert.equal(blocked.restore_complete, false, scenario.name);
    assert.match(blocked.note, /original has not been verified restored/, scenario.name);
    for (const page of Object.values(blocked.pages)) assert.equal(page.restore_verified, false, scenario.name);
    assert.equal(h.state.undone.length, 0, scenario.name);
    assert.equal(h.state.calls.slice(targetCalls).some(c => c.name === 'cos_wall_targets_v1' && c.args.p_camera === 2), false, scenario.name);
    assert.deepEqual(h.state.runs.get(applied.body.run_id).cameras, originals, scenario.name);

    // Once the exact original row is eligible again, fresh reads can independently confirm its original settings.
    // This fixture now reports the saved originals; no speculative completion was recorded during the blocked attempt.
    options.cameras = [CAM, {...CAM, id: 2, device_name: 'Second original camera'}];
    const recovered = await h.call({action: 'undo', run_id: applied.body.run_id});
    assert.ok(recovered.body.cameras.every(c => c.restore_complete === true), scenario.name);
    assert.equal(h.state.undone.length, 1, scenario.name);
  }
});

test('Undo with every original camera missing returns blocked evidence without using camera credentials', async () => {
  const options = {armed}; const h = harness(options);
  const applied = await h.call({action: 'apply', unit: 'HELIOS 012'});
  options.cameras = [];
  const callsBefore = h.state.calls.length, putsBefore = h.state.puts.length;
  const r = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(r.status, 200); assert.equal(r.body.cameras.length, 1);
  assert.equal(r.body.cameras[0].restore_complete, false); assert.equal(h.state.undone.length, 0);
  assert.equal(h.state.puts.length, putsBefore);
  assert.equal(h.state.calls.slice(callsBefore).some(c => c.name === 'get_camera_playback_secrets'), false);
  options.cameras = [CAM];
  const retry = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(retry.body.cameras[0].restore_complete, true); assert.equal(h.state.undone.length, 1);
});

test('Undo completion requires the original changed pages, excluding a backup that was never attempted', async () => {
  const options = {armed, pages: {[P.outputs]: M.buildOutputs(fullLink(), armed).data}};
  const h = harness(options); const applied = await h.call({action: 'apply', unit: 'HELIOS 012'});
  const savedRun = h.state.runs.get(applied.body.run_id);
  assert.deepEqual(Object.keys(savedRun.cameras[0].pages), ['intrusion']);
  savedRun.cameras.push({id: 2, camera: 'Unchanged camera', pages: {intrusion: {before: fullPlan(), sent: fullPlan(), written: false, attempted: false}}});
  options.failRead = path => path === P.outputs; // this page was never changed by the run
  const r = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(r.body.cameras.length, 1);
  assert.equal(r.body.cameras[0].pages.intrusion.restore_verified, true);
  assert.equal(r.body.cameras[0].restore_complete, true); assert.equal(h.state.undone.length, 1);
});

test('Undo cannot silently omit an unsupported originally changed page', async () => {
  const h = harness({armed}); const applied = await h.call({action: 'apply', unit: 'HELIOS 012'});
  h.state.runs.get(applied.body.run_id).cameras[0].pages.unknownPlan = {written: true, attempted: true, before: {}, after: {Enabled: 1}};
  const putsBefore = h.state.puts.length;
  const r = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(r.status, 409); assert.match(r.body.error, /restore targets could not be verified/);
  assert.equal(h.state.puts.length, putsBefore); assert.equal(h.state.undone.length, 0);
});

test('a camera that cannot be reached during undo is never marked restored', async () => {
  const options = {armed}; const h = harness(options);
  const applied = await h.call({action: 'apply', unit: 'HELIOS 012'});
  options.noTarget = true;
  const r = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(r.body.cameras[0].result, 'failed'); assert.equal(h.state.undone.length, 0);
});

test('a unit above the bounded camera count is held instead of silently testing only its first six', async () => {
  const h = harness({cameras: Array.from({length: 7}, (_, i) => ({...CAM, id: i + 1}))});
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(r.status, 409); assert.equal(h.state.puts.length, 0);
});

test('disabled legacy periods are not published as reliably refreshed while the comparator ignores flags', async () => {
  const native = fullPlan(); native.Days[0].TimeSectionInfos[0].Enabled = false;
  const h = harness({pages: {[P.intrusion]: native, [P.legacy]: legacyOf(native)}}); const r = await h.call();
  assert.equal(r.body.cameras[0].legacy_verified, true); assert.equal(r.body.compare_refreshed, false);
  assert.equal(h.state.storedPlans.length, 0);
  assert.match(r.body.cameras[0].warnings.join(' '), /disabled periods/);
});

test('after applying nighttime to all-day, Camera now and warning mode show the actual new readback', async () => {
  const native = M.build('intrusion', fullPlan(), armed).data;
  const outputs = M.buildOutputs(fullLink(), armed).data;
  outputs.Actions.find(a => a.ActID === 29).ActParam.TimeMode = 1;
  const h = harness({pages: {[P.intrusion]: native, [P.legacy]: legacyOf(native), [P.outputs]: outputs}});
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'}); const cam = r.body.cameras[0];
  assert.equal(cam.result, 'matched');
  assert.deepEqual(cam.pages.intrusion.now, ['Mon all day', 'Tue all day', 'Wed all day', 'Thu all day', 'Fri all day', 'Sat all day', 'Sun all day']);
  for (const a of cam.pages.outputs.acts) {
    assert.equal(a.now[0], 'Mon all day'); assert.equal(a.follows_week, true);
  }
});

test('a settings-audit failure does not erase verified device results', async () => {
  const h = harness({armed, rpcFailure: name => name === 'cos_cam_setting_log_v1'});
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'}); const cam = r.body.cameras[0];
  assert.equal(cam.pages.intrusion.result, 'matched'); assert.equal(cam.pages.outputs.result, 'matched');
  assert.equal(cam.result, 'partly'); assert.match(cam.note, /audit record could not be saved/);
});

const usCentral = ['America/Chicago', 'America/Indiana/Knox', 'America/Indiana/Tell_City', 'America/Menominee',
  'America/North_Dakota/Beulah', 'America/North_Dakota/Center', 'America/North_Dakota/New_Salem'];

for (const tz of usCentral) test(tz + ' verifies current schedules without a camera write or timezone rewrite', async () => {
  const h = harness({tz}); const r = await h.call();
  assert.equal(r.status, 200);
  assert.equal(r.body.cameras[0].result, 'matches');
  assert.equal(r.body.cameras[0].legacy_verified, true);
  assert.equal(r.body.compare_refreshed, true);
  assert.equal(h.state.puts.length, 0);
  assert.equal(h.state.runs.size, 0);
  assert.equal(h.state.storedWatchful[0].tz, tz);
  assert.deepEqual(h.state.storedWatchful[0].armed, allDay);
  for (const key of ['intrusion', 'outputs', 'legacy']) assert.ok(h.state.reads.get(P[key]) > 0);
});

for (const tz of usCentral) test(tz + ' applies and reads back intrusion, light and sound while preserving switches', async () => {
  const h = harness({tz, armed}); const beforeOutputs = copy(h.state.pages.get(P.outputs));
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  const cam = r.body.cameras[0];
  assert.equal(r.status, 200); assert.equal(cam.result, 'matched');
  assert.equal(cam.pages.intrusion.result, 'matched'); assert.equal(cam.pages.outputs.result, 'matched');
  assert.equal(cam.legacy_verified, true); assert.equal(r.body.compare_refreshed, true);
  assert.deepEqual(h.state.puts.map(x => x.path), [P.intrusion, P.outputs]);
  assert.equal(M.matches('intrusion', h.state.pages.get(P.intrusion), armed), true);
  assert.equal(M.outputsMatch(h.state.pages.get(P.outputs), armed), true);
  assert.equal(h.state.storedWatchful[0].tz, tz);
  assert.deepEqual(h.state.storedWatchful[0].armed, armed);
  assert.deepEqual(h.state.pages.get(P.outputs).Actions.map(a => [a.ActID, a.Enabled]),
    beforeOutputs.Actions.map(a => [a.ActID, a.Enabled]));
  for (const write of h.state.puts) {
    const page = write.path === P.intrusion ? 'intrusion' : 'outputs';
    assert.equal(write.runsBeforePut[0].cameras[0].pages[page].attempted, true);
    assert.ok(h.state.reads.get(write.path) >= 2, page + ' was read back');
  }
  assert.equal(h.state.log.length, 2); assert.ok(h.state.log.every(row => row.ok === true));
});

test('missing, invalid and seasonally different timezones stop preview and apply before camera access', async () => {
  const rejected = [undefined, null, '', 42, {}, {toString: null}, ['America/Chicago'], {zone: 'America/Chicago'}, 'CST', 'America/Not_A_Zone',
    'America/Denver', 'America/New_York', 'UTC', 'America/Mexico_City', 'America/Regina', 'Etc/GMT+6',
    'America/North_Dakota/Unknown', 'America/Indiana/Indianapolis', 'America/North_Dakota/Center '];
  for (const tz of rejected) for (const action of ['preview', 'apply']) {
    const h = harness({tz}); const r = await h.call({action, unit: 'HELIOS 012'});
    const label = action + ': ' + JSON.stringify(tz);
    assert.equal(r.status, 409, label); assert.match(r.body.error, /Central time zone could not be verified/, label);
    assert.equal(h.state.puts.length, 0, label); assert.equal(h.state.reads.size, 0, label);
    assert.equal(h.state.calls.some(c => c.name === 'get_camera_playback_secrets' || c.name === 'cos_wall_targets_v1'), false, label);
    assert.equal(h.state.runs.size, 0, label);
    assert.equal(h.state.storedWatchful.length, 0, label); assert.equal(h.state.storedPlans.length, 0, label);
  }
});

for (const tz of usCentral) test(tz + ' still requires exact camera identity and observed schedule readback', async () => {
  const wrongCamera = harness({tz, armed, pages: {[P.info]: {SerialNumber: 'DIFFERENT-CAMERA'}}});
  const refused = await wrongCamera.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(refused.body.cameras[0].result, 'failed');
  assert.equal(wrongCamera.state.puts.length, 0);
  const ignoredSave = harness({tz, armed, afterPut: (path, sent, state) => copy(state.pages.get(path))});
  const mismatch = await ignoredSave.call({action: 'apply', unit: 'HELIOS 012'});
  assert.notEqual(mismatch.body.cameras[0].result, 'matched');
  assert.notEqual(mismatch.body.cameras[0].pages.intrusion.result, 'matched');
  assert.equal(M.matches('intrusion', ignoredSave.state.pages.get(P.intrusion), armed), false);
});

test('US Central locations agree through current seasonal transitions but are not historical aliases', () => {
  const wall = (tz, instant) => new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(new Date(instant));
  const instants = ['2026-01-15T12:00:00Z', '2026-07-15T12:00:00Z'];
  for (const boundary of ['2026-03-08T08:00:00Z', '2026-11-01T07:00:00Z',
    '2027-03-14T08:00:00Z', '2027-11-07T07:00:00Z']) {
    instants.push(new Date(Date.parse(boundary) - 1000).toISOString(), boundary);
  }
  for (const tz of usCentral) for (const instant of instants) {
    assert.equal(wall(tz, instant), wall('America/Chicago', instant), tz + ' ' + instant);
  }
  assert.notEqual(wall('America/North_Dakota/Beulah', '2010-07-15T12:00:00Z'),
    wall('America/Chicago', '2010-07-15T12:00:00Z'));
  for (const tz of ['America/Mexico_City', 'America/Regina', 'Etc/GMT+6']) {
    assert.equal(wall(tz, '2026-01-15T12:00:00Z'), wall('America/Chicago', '2026-01-15T12:00:00Z'));
    assert.notEqual(wall(tz, '2026-07-15T12:00:00Z'), wall('America/Chicago', '2026-07-15T12:00:00Z'));
  }
});

test('matching ignores inert audio defaults while preserving the active sound profile through exact readback', async () => {
  const outputs = fullLink(), sound = outputs.Actions.find(a => a.ActID === 28);
  const profile = {AudioFileID: 4, WarnCount: 2, AudioVolume: 83};
  for (const day of M.outputDays(sound)) {
    day.TimeSectionInfos = [
      {Enabled: 0, Begin: '00:00:00', End: END, AudioActParamInfo: {AudioFileID: 0, WarnCount: 1, AudioVolume: 0}},
      {Enabled: 1, Begin: '00:00:00', End: '05:59:59', AudioActParamInfo: copy(profile)},
      {Enabled: 1, Begin: '19:00:00', End: END, AudioActParamInfo: copy(profile)},
      {Enabled: 1, Begin: U, End: U, AudioActParamInfo: {AudioFileID: 0, WarnCount: 9, AudioVolume: 0}},
    ];
    day.Num = 4;
  }
  const h = harness({tz: 'America/North_Dakota/Beulah', armed, pages: {[P.outputs]: outputs}});
  const preview = await h.call();
  assert.equal(preview.status, 200); assert.equal(preview.body.cameras[0].pages.outputs.result, 'would_change');
  assert.equal(h.state.puts.length, 0);
  const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(r.status, 200); assert.equal(r.body.cameras[0].result, 'matched');
  assert.equal(r.body.compare_refreshed, true);
  assert.deepEqual(h.state.puts.map(p => p.path), [P.intrusion, P.outputs]);
  const after = h.state.pages.get(P.outputs);
  assert.equal(M.outputsMatch(after, armed), true);
  assert.deepEqual(after.Actions.map(a => [a.ActID, a.Enabled]), outputs.Actions.map(a => [a.ActID, a.Enabled]));
  for (const day of M.outputDays(after.Actions.find(a => a.ActID === 28))) {
    for (const period of day.TimeSectionInfos) assert.deepEqual(period.AudioActParamInfo, profile);
  }
  const write = h.state.puts.find(p => p.path === P.outputs);
  assert.deepEqual(write.runsBeforePut[0].cameras[0].pages.outputs.before, outputs);
  assert.ok(h.state.log.every(row => row.ok === true));
});

const applyUnit = {action: 'apply', unit: CAM.unit_key};

test('only one confirmed, campaign-scoped project can supply a complete regular week', async () => {
  const other = '33333333-3333-4333-8333-333333333333';
  const historical = {...BINDING, holiday_label: 'older', watchful_project_id: other};
  for (const invalid of [
    {links: []}, {links: [LINK, {...LINK, site_label: 'Other'}]}, {bindings: [historical]},
    {bindings: [{...BINDING, confirmed: false}]}, {bindings: [BINDING, {...BINDING, watchful_project_id: other}]},
    {bindings: [historical, {...BINDING, watchful_project_id: null}]},
    {returnedId: other}, {armed: {...armed, 5: null}}, {armed: {...armed, 0: ['12:00-10:00']}},
  ]) {
    const h = harness({armed, ...invalid});
    const r = await h.call(applyUnit);
    assert.equal(r.status, 409); assert.equal(h.state.reads.size, 0);
    assert.equal(h.state.storedWatchful.length, 0); assert.equal(h.state.runs.size, 0);
    assert.equal(h.state.puts.length, 0);
    if (invalid.links || invalid.bindings) assert.equal(h.state.events.includes('watchful:signIn'), false);
  }
  const h = harness({armed, bindings: [historical, BINDING]});
  assert.equal((await h.call(applyUnit)).body.cameras[0].result, 'matched');
  assert.equal(h.state.pid, SITE);
});

test('a changed project link or inconsistent camera assignment prevents a stale write', async () => {
  for (const target of [{unit_key: 'OTHER'}, {camera_device_id: CAM.id + 1}]) {
    const h = harness({armed, target});
    assert.equal((await h.call(applyUnit)).body.cameras[0].result, 'failed');
    assert.equal(h.state.reads.size, 0); assert.equal(h.state.puts.length, 0);
  }
  const options = {armed, beforeRead(path, count) {
    if (path === P.intrusion && count === 2) options.bindings = [];
  }};
  const h = harness(options);
  const cam = (await h.call(applyUnit)).body.cameras[0];
  assert.equal(h.state.puts.length, 0);
  assert.equal(cam.pages.intrusion.result, 'held'); assert.match(cam.pages.intrusion.note, /site link changed/);
  assert.equal(cam.pages.outputs.result, 'held');
});

test('a lone warning plan updates even when intrusion already matches, with missing plan flagged and exact Undo', async () => {
  for (const id of [28, 29]) {
    const outputs = fullLink();
    outputs.Actions = outputs.Actions.filter(a => ![28, 29].includes(a.ActID) || a.ActID === id);
    outputs.Num = outputs.Actions.length;
    const act = outputs.Actions.find(a => a.ActID === id);
    act.ActParam.TimeMode = 1;
    const week = {...armed, 0: ['08:00-13:00'], 4: [], 6: ['10:00-23:59:59']};
    const native = M.build('intrusion', fullPlan(), week).data;
    const h = harness({armed: week, pages: {[P.intrusion]: native, [P.legacy]: legacyOf(native), [P.outputs]: outputs}});
    const preview = (await h.call()).body.cameras[0];
    assert.equal(preview.pages.outputs.result, 'would_change'); assert.equal(h.state.puts.length, 0);
    const r = await h.call(applyUnit); const cam = r.body.cameras[0];
    assert.equal(cam.result, 'partly'); assert.match(cam.note, id === 28 ? /No independent light/ : /No independent sound/);
    assert.equal(cam.pages.outputs.result, 'matched');
    assert.equal(cam.pages.outputs.acts.length, 1);
    const [plan] = cam.pages.outputs.acts;
    assert.equal(plan.act, M.SCHED_ACTS[id]); assert.equal(plan.follows_week, true);
    assert.equal(plan.on, act.Enabled === 1);
    assert.deepEqual(plan.now, r.body.site.week); assert.deepEqual(plan.want, cam.pages.intrusion.now);
    assert.deepEqual(h.state.puts.map(w => w.path), [P.outputs]);
    assert.equal((await h.call(applyUnit)).body.cameras[0].pages.outputs.result, 'matches');
    assert.equal(h.state.puts.length, 1);
    assert.equal((await h.call({action: 'undo', run_id: r.body.run_id})).body.cameras[0].result, 'undone');
    assert.deepEqual(h.state.pages.get(P.outputs), outputs);
  }
});

function paddedWarnings(link) {
  for (const a of link.Actions) for (const d of M.outputDays(a) || []) {
    while (d.Num < 4) {
      d.TimeSectionInfos.push({Enabled: 0, Begin: U, End: U, ...(a.ActID === 28
        ? {AudioActParamInfo: {AudioFileID: 0, WarnCount: 3, AudioVolume: 242}} : {})});
      d.Num++;
    }
  }
  return link;
}

test('firmware padding is verified without losing the observed page, issuing another write or breaking Undo', async () => {
  const initial = paddedWarnings(fullLink());
  const h = harness({armed, pages: {[P.outputs]: initial}, afterPut: (path, value) => path === P.outputs ? paddedWarnings(value) : value});
  const r = await h.call(applyUnit); const cam = r.body.cameras[0];
  assert.equal(cam.result, 'matched'); assert.equal(cam.pages.outputs.result, 'matched');
  const stored = h.state.runs.get(r.body.run_id).cameras[0].pages.outputs;
  assert.notDeepEqual(stored.sent, stored.after); assert.deepEqual(stored.after, h.state.pages.get(P.outputs));
  assert.equal(stored.verification, 'verified'); assert.equal(h.state.log.at(-1).ok, true);
  for (const plan of cam.pages.outputs.acts) assert.deepEqual(plan.now, r.body.site.week);
  assert.equal((await h.call(applyUnit)).body.cameras[0].result, 'matched'); assert.equal(h.state.puts.length, 2);
  const undo = await h.call({action: 'undo', run_id: r.body.run_id});
  assert.equal(undo.body.cameras[0].result, 'undone'); assert.deepEqual(h.state.pages.get(P.outputs), initial);
});

test('padding cannot hide active or malformed slots, lost warnings or unexpected changes to any retained field', async () => {
  const sound = link => M.outputDays(link.Actions.find(a => a.ActID === 28))[0];
  for (const mutate of [
    link => {sound(link).TimeSectionInfos[2].Enabled = 1;},
    link => {sound(link).TimeSectionInfos[2].Begin = '09:00:00';},
    link => {sound(link).TimeSectionInfos[0].AudioActParamInfo.AudioVolume++;},
    link => {sound(link).TimeSectionInfos[0].End = '04:59:00';},
    link => {sound(link).Num = 3;},
    link => {link.Actions[1].ActParam.AudioFileID = 101;},
    link => {link.Actions[2].Enabled = 0;},
    link => {link.Actions[3].ActParam.TimeMode = 1;},
    link => {link.Actions.pop(); link.Num--;},
  ]) {
    const h = harness({armed, afterPut(path, value) {
      if (path === P.outputs) mutate(paddedWarnings(value));
      return value;
    }});
    const cam = (await h.call(applyUnit)).body.cameras[0];
    assert.equal(cam.result, 'needs_a_person'); assert.equal(cam.pages.outputs.result, 'not_confirmed');
    assert.equal(h.state.log.at(-1).ok, false);
  }
});

test('a changed voice clip is distinguished from a time mismatch even with valid firmware padding', async () => {
  const outputs = fullLink();
  outputs.Actions.push({ActID: 24, Enabled: 1, ActParam: {AudioFileID: 3}}); outputs.Num++;
  const h = harness({armed, pages: {[P.outputs]: outputs}, afterPut(path, value) {
    if (path === P.outputs) paddedWarnings(value).Actions.at(-1).ActParam.AudioFileID = 101;
    return value;
  }});
  const cam = (await h.call(applyUnit)).body.cameras[0];
  assert.equal(cam.result, 'needs_a_person');
  assert.match(cam.pages.outputs.note, /weekly times match.*audio file ID changed/);
});

function offWarnings() {
  const link = fullLink();
  link.Actions.push({ActID: 24, Enabled: false, ActParam: {Enabled: '0', AudioFileID: 2, WarnCount: 3}},
    {ActID: 0, Enabled: 0}, {ActID: 1, Enabled: false});
  link.Num = link.Actions.length;
  const action = id => link.Actions.find(a => a.ActID === id);
  action(25).Enabled = '0'; action(25).ActParam.Enabled = 0;
  action(28).Enabled = 0; action(29).Enabled = false;
  return link;
}

test('matching hours with warnings off still require activation, exact verification, and reversible backup', async () => {
  const initial = offWarnings(), h = harness({pages: {[P.outputs]: initial}});
  const preview = (await h.call()).body.cameras[0];
  assert.equal(preview.pages.intrusion.result, 'matches');
  assert.equal(preview.pages.outputs.result, 'would_change');
  assert.ok(preview.pages.outputs.acts.every(a => !a.on && a.follows_week));
  assert.equal(h.state.puts.length, 0); assert.deepEqual(h.state.pages.get(P.outputs), initial);
  const applied = (await h.call(applyUnit)).body, cam = applied.cameras[0];
  assert.equal(cam.result, 'matched');
  assert.equal(cam.pages.outputs.result, 'matched');
  assert.ok(cam.pages.outputs.acts.every(a => a.on && a.follows_week));
  assert.deepEqual(h.state.puts.map(w => w.path), [P.outputs]);
  const expected = copy(initial), action = id => expected.Actions.find(a => a.ActID === id);
  action(24).Enabled = true; action(24).ActParam.Enabled = '1';
  action(25).Enabled = '1'; action(25).ActParam.Enabled = 1;
  action(28).Enabled = 1; action(29).Enabled = true;
  assert.deepEqual(h.state.puts[0].data, expected);
  assert.deepEqual(h.state.puts[0].runsBeforePut[0].cameras[0].pages.outputs.before, initial);
  assert.deepEqual(h.state.runs.get(applied.run_id).cameras[0].pages.outputs.after, expected);
  assert.equal((await h.call(applyUnit)).body.cameras[0].pages.outputs.result, 'matches');
  assert.equal(h.state.puts.length, 1);
  assert.equal((await h.call({action: 'undo', run_id: applied.run_id})).body.cameras[0].result, 'undone');
  assert.deepEqual(h.state.pages.get(P.outputs), initial);
});

test('matching hours and one working switch cannot conceal a failed warning switch readback', async () => {
  for (const id of [24, 25, 28, 29]) {
    const h = harness({pages: {[P.outputs]: offWarnings()}, afterPut(path, link) {
      if (path === P.outputs) {
        const a = link.Actions.find(item => item.ActID === id);
        if (id === 24 || id === 25) a.ActParam.Enabled = id === 24 ? '0' : 0;
        else a.Enabled = id === 28 ? 0 : false;
      }
      return link;
    }});
    const cam = (await h.call(applyUnit)).body.cameras[0];
    assert.equal(cam.pages.outputs.result, 'not_confirmed', String(id));
    assert.equal(cam.result, 'needs_a_person');
    assert.equal(h.state.log.at(-1).ok, false);
    assert.equal(h.state.puts.length, 1);
  }
});

test('new warning activation requires enabled detection, no override, exact model and a current matching intrusion page', async () => {
  const initial = offWarnings();
  for (const pages of [
    {[P.rule]: {Enabled: 0}}, {[P.disarm]: {Mode: 1}},
    {[P.info]: {SerialNumber: CAM.device_serial, DeviceModel: 'ALI-OTHER-MODEL'}},
    {[P.intrusion]: undefined},
  ]) {
    const h = harness({pages: {[P.outputs]: initial, ...pages}});
    const cam = (await h.call(applyUnit)).body.cameras[0];
    assert.notEqual(cam.result, 'matched');
    assert.deepEqual(h.state.pages.get(P.outputs), initial);
    assert.equal(h.state.puts.length, 0);
  }
  const h = harness({pages: {[P.outputs]: initial}, beforeRead(path, count, state) {
    if (path === P.intrusion && count === 2) state.pages.set(path, M.build('intrusion', fullPlan(), armed).data);
  }});
  assert.notEqual((await h.call(applyUnit)).body.cameras[0].result, 'matched');
  assert.equal(h.state.puts.length, 0);
  assert.deepEqual(h.state.pages.get(P.outputs), initial);
});

test('an old client cannot turn on warnings without the new activation request', async () => {
  const initial = offWarnings(), h = harness({staleClient: true, pages: {[P.outputs]: initial}});
  await h.call(applyUnit);
  assert.equal(h.state.puts.length, 0); assert.deepEqual(h.state.pages.get(P.outputs), initial);
});

test('absent warning actions require explicit negative capabilities before counting intrusion alone as a match', async () => {
  const model = 'ALI-TEST-UNKNOWN', noWarnings = {Num: 1, Actions: [{ActID: 16, Enabled: 1}]};
  for (const caps of [undefined, {IsSupportedLightAlarm: 0, IsSupportedAudioAlarm: 0}]) {
    const h = harness({armed, cameras: [{...CAM, device_model: model}], pages: {
      [P.info]: {SerialNumber: CAM.device_serial, DeviceModel: model},
      [P.caps]: caps, [P.outputs]: noWarnings,
    }});
    const cam = (await h.call(applyUnit)).body.cameras[0];
    assert.equal(cam.result, caps ? 'matched' : 'partly');
    if (caps) assert.equal(cam.pages.outputs.result, 'not_supported');
    assert.deepEqual(h.state.puts.map(w => w.path), [P.intrusion]);
    assert.deepEqual(h.state.pages.get(P.outputs), noWarnings);
  }
});

test('exact model fallback turns on only scheduled capabilities and keeps all camera profiles intact', async () => {
  const model = 'ALI-PB40-UAIS-D';
  const outputs = offWarnings();
  const h = harness({armed, cameras: [{...CAM, device_model: model}], pages: {
    [P.info]: {SerialNumber: CAM.device_serial, DeviceModel: model}, [P.caps]: {}, [P.outputs]: outputs,
  }});
  const preview = (await h.call()).body.cameras[0];
  assert.match(preview.pages.outputs.note, /will turn on light and sound/);
  const cam = (await h.call(applyUnit)).body.cameras[0];
  assert.equal(cam.result, 'matched');
  assert.deepEqual(cam.outputs, {light: true, sound: true});
  for (const a of cam.pages.outputs.acts) {
    assert.equal(a.on, true);
    assert.deepEqual(a.now, M.weekLines(armed));
  }
  assert.deepEqual(h.state.puts.map(p => p.path), [P.intrusion, P.outputs]);
  const saved = h.state.pages.get(P.outputs);
  assert.deepEqual(saved.Actions.find(a => a.ActID === 24).ActParam, {Enabled: '1', AudioFileID: 2, WarnCount: 3});
  assert.deepEqual(saved.Actions.find(a => a.ActID === 25).ActParam, {Enabled: 1, Interval: 10, Luminance: 50});
});

function ptzFixture(edit = () => {}, caps = {}, model = 'ALI-PZ40-UZAI-D') {
  const outputs = offWarnings();
  outputs.Actions = outputs.Actions.filter(a => [16, 24, 25, 28].includes(a.ActID));
  outputs.Actions.push({ActID: 6, Enabled: 1});
  outputs.Num = outputs.Actions.length;
  edit(outputs, outputs.Actions.find(a => a.ActID === 25));
  return harness({armed, cameras: [{...CAM, device_model: model}], pages: {
    [P.info]: {SerialNumber: CAM.device_serial, DeviceModel: model}, [P.caps]: caps, [P.outputs]: outputs,
  }});
}

test('dual-lens PTZ verifies sound without inventing a light week or changing the inactive light control', async () => {
  for (const caps of [{}, {IsSupportedLightAlarm: 0, IsSupportedAudioAlarm: 1}]) {
    const h = ptzFixture(undefined, caps), before = copy(h.state.pages.get(P.outputs));
    const preview = (await h.call()).body.cameras[0];
    assert.equal(preview.result, 'would_change');
    assert.match(preview.pages.outputs.note, /turn on sound.*No separate warning light schedule/);
    assert.equal(h.state.puts.length, 0);
    const run = (await h.call(applyUnit)).body, cam = run.cameras[0];
    assert.equal(cam.result, 'matched');
    assert.deepEqual(cam.warnings, []);
    assert.deepEqual(cam.pages.outputs.acts.map(a => [a.act, a.on, a.now]), [['sound', true, M.weekLines(armed)]]);
    const saved = h.state.pages.get(P.outputs);
    assert.deepEqual(saved.Actions.find(a => a.ActID === 25), before.Actions.find(a => a.ActID === 25));
    assert.ok(!saved.Actions.some(a => a.ActID === 29));
    const verify = (await h.call()).body.cameras[0];
    assert.equal(verify.result, 'matches');
    assert.match(verify.pages.outputs.note, /sound schedule only/);
    assert.equal(h.state.puts.length, 2);
    const restored = (await h.call({action: 'undo', run_id: run.run_id})).body;
    assert.equal(restored.cameras[0].result, 'undone');
    assert.deepEqual(h.state.pages.get(P.outputs), before);
  }
});

test('a missing PTZ light plan still needs review for conflicting capability, active switches or incomplete evidence', async () => {
  for (const h of [
    ptzFixture(undefined, {IsSupportedLightAlarm: 1}),
    ptzFixture((_, a) => { a.Enabled = 1; }),
    ptzFixture((_, a) => { a.ActParam.Enabled = 1; }, {IsSupportedLightAlarm: 0}),
    ptzFixture((_, a) => { a.ActParam.Enabled = 'unknown'; }),
    ptzFixture((o, a) => { o.Actions.push(copy(a)); o.Num++; }, {IsSupportedLightAlarm: 0}),
    ptzFixture(o => { delete o.Num; }),
    ptzFixture(o => { o.Actions.pop(); }),
    ptzFixture(o => { delete o.Actions[0].ActID; }),
    ptzFixture(o => { o.Actions.find(a => a.ActID === 28).ActParam.AudioCustomInfo.Days.pop(); }),
    ptzFixture(undefined, {IsSupportedAudioAlarm: 1}, 'ALI-PZ40-UZAI-D-OTHER'),
    ptzFixture(undefined, {}, 'ALI-PB50-LUAIS-D'),
  ]) {
    const cam = (await h.call(applyUnit)).body.cameras[0];
    assert.equal(cam.result, 'partly');
    assert.ok(cam.pages.outputs.result === 'held' || cam.note.includes('No independent light'));
    assert.doesNotMatch(cam.pages.outputs.note || '', /sound schedule only/);
  }
});

test('a PTZ with a confirmed scheduled light still matches both weekly plans', async () => {
  const h = ptzFixture(o => {
    o.Actions.push(offWarnings().Actions.find(a => a.ActID === 29)); o.Num++;
  }, {IsSupportedLightAlarm: 1});
  const cam = (await h.call(applyUnit)).body.cameras[0];
  assert.equal(cam.result, 'matched');
  assert.deepEqual(cam.outputs, {light: true, sound: true});
  assert.equal(cam.pages.outputs.acts.length, 2);
  for (const a of cam.pages.outputs.acts) assert.deepEqual(a.now, M.weekLines(armed));
});

test('single-output models enable only the supported pair and never invent their companion plan', async () => {
  for (const kind of ['sound', 'light']) {
    const model = 'ALI-TEST-SINGLE', outputs = offWarnings();
    const supported = kind === 'sound' ? [24, 28] : [25, 29];
    outputs.Actions = outputs.Actions.filter(a => ![24, 25, 28, 29].includes(a.ActID) || supported.includes(a.ActID));
    outputs.Num = outputs.Actions.length;
    const h = harness({armed, cameras: [{...CAM, device_model: model}], pages: {
      [P.info]: {SerialNumber: CAM.device_serial, DeviceModel: model}, [P.outputs]: outputs,
      [P.caps]: {IsSupportedLightAlarm: kind === 'light', IsSupportedAudioAlarm: kind === 'sound'},
    }});
    const cam = (await h.call(applyUnit)).body.cameras[0];
    assert.equal(cam.result, 'matched'); assert.equal(cam.pages.outputs.acts.length, 1);
    assert.equal(cam.pages.outputs.acts[0].on, true);
    const result = h.state.pages.get(P.outputs);
    assert.equal(M.warningOn(result, kind), true);
    assert.deepEqual(result.Actions.map(a => a.ActID), outputs.Actions.map(a => a.ActID));
  }
});

test('capability conflicts, uncertain models and duplicate or invalid switches cannot activate either output', async () => {
  for (const variant of ['contradiction', 'unknown', 'bad switch', 'duplicate', 'missing model']) {
    const model = variant === 'unknown' ? 'ALI-PB40-UAIS-D-OTHER' : CAM.device_model, outputs = offWarnings();
    if (variant === 'bad switch') outputs.Actions.find(a => a.ActID === 24).ActParam.Enabled = 'unknown';
    if (variant === 'duplicate') { outputs.Actions.push(copy(outputs.Actions.find(a => a.ActID === 25))); outputs.Num++; }
    const h = harness({cameras: [{...CAM, device_model: model}], pages: {
      [P.info]: {SerialNumber: CAM.device_serial, DeviceModel: variant === 'missing model' ? null : model},
      [P.outputs]: outputs, [P.caps]: variant === 'contradiction'
        ? {IsSupportedLightAlarm: 0, IsSupportedAudioAlarm: 1} : {LightCtrlNum: 2, SupportTalkback: 1},
    }});
    const cam = (await h.call(applyUnit)).body.cameras[0];
    assert.equal(cam.pages.outputs.result, 'held', variant);
    assert.equal(h.state.puts.length, 0, variant);
  }
});

test('a newly active override or changed detection blocks warning activation just before the write', async () => {
  for (const p of [P.rule, P.disarm]) {
    const h = harness({pages: {[P.outputs]: offWarnings()}, beforeRead(path, count, state) {
      if (path === p && count === 2) state.pages.set(p, p === P.rule ? {Enabled: 0} : {Mode: 1});
    }});
    const cam = (await h.call(applyUnit)).body.cameras[0];
    assert.equal(cam.pages.outputs.result, 'held');
    assert.equal(h.state.puts.length, 0);
  }
});

// ---------- a press that recovers by itself, and Start over (James, 17 Dec 2026)
const count = (h, event) => h.state.events.filter(e => e === event).length;
const applyLab = {action: 'apply', unit: 'HELIOS 012'};

test('an answer lost once on the cellular link is asked for again and the press still matches', async () => {
  const h = harness({armed, failRead: (path, n) => path === P.outputs && n === 1});
  const r = await h.call(applyLab); const cam = r.body.cameras[0];
  assert.equal(cam.result, 'matched'); assert.equal(cam.tries, 1); assert.equal(cam.again, false);
  assert.equal(r.body.start_over, false); assert.equal(h.state.puts.length, 2);
});

test('a camera that drops the sign-in is signed in again with the accepted password and read again', async () => {
  const h = harness({armed, dropSignIn: (path, n) => path === P.outputs && n === 1});
  const r = await h.call(applyLab);
  assert.equal(r.body.cameras[0].result, 'matched'); assert.equal(count(h, 'camera:signIn'), 2);
  assert.equal(r.body.cameras[0].tries, 1); assert.equal(h.state.puts.length, 2);
});

test('a camera that says no to a page from the start is not asked again or treated as a lost answer', async () => {
  const h = harness({armed, pages: {[P.caps]: undefined}}); const r = await h.call({action: 'preview', unit: 'HELIOS 012'});
  assert.equal(h.state.reads.get(P.caps), 1); assert.equal(r.body.cameras[0].tries, 1); assert.equal(count(h, 'camera:signIn'), 1);
});

test('a camera that goes quiet late in a press gets one more whole try, without a second save', async () => {
  const h = harness({armed, failRead: (path, n) => path === P.legacy && n <= 2});
  const r = await h.call(applyLab); const cam = r.body.cameras[0];
  assert.equal(cam.result, 'matched'); assert.equal(cam.tries, 2); assert.equal(cam.again, false);
  assert.equal(cam.pages.intrusion.result, 'matched'); assert.equal(cam.pages.outputs.result, 'matched');
  assert.equal(h.state.puts.length, 2); assert.equal(cam.legacy_verified, true); assert.equal(r.body.compare_refreshed, true);
  assert.equal(r.body.start_over, false); assert.equal([...h.state.runs.values()][0].status, 'matched');
});

test('a save whose answer was lost is confirmed by the second try, keeps the true original and can be undone', async () => {
  const original = fullPlan(); let failures = 0;
  const h = harness({armed, failRead: (path, _n, state) => path === P.intrusion && state.puts.length === 1 && ++failures <= 2});
  const r = await h.call(applyLab); const cam = r.body.cameras[0];
  assert.equal(cam.result, 'matched'); assert.equal(cam.tries, 2); assert.equal(r.body.start_over, false);
  assert.equal(h.state.puts.filter(x => x.path === P.intrusion).length, 1, 'the save is not sent twice when the camera shows it');
  assert.equal(h.state.puts.filter(x => x.path === P.outputs).length, 1);
  const saved = [...h.state.runs.values()][0].cameras[0].pages;
  assert.equal(saved.intrusion.verification, 'verified'); assert.equal(saved.intrusion.ok, true);
  assert.deepEqual(saved.intrusion.before, original);
  const rows = h.state.log.filter(x => x.setting === 'intrusionPlan');
  assert.deepEqual(rows.map(x => x.ok), [false, true]); assert.match(rows[1].answer, /second try/);
  const undo = await h.call({action: 'undo', run_id: r.body.run_id});
  assert.equal(undo.body.cameras[0].result, 'undone'); assert.deepEqual(h.state.pages.get(P.intrusion), original);
  assert.equal(h.state.undone.length, 1);
});

test('when the second try cannot reach the camera, what the first try found still stands and Start over is offered', async () => {
  const h = harness({armed, failRead: (path, n) => (path === P.legacy && n <= 2) || (path === P.info && n >= 2)});
  const r = await h.call(applyLab); const cam = r.body.cameras[0];
  assert.equal(cam.tries, 2); assert.equal(cam.pages.intrusion.result, 'matched'); assert.equal(cam.pages.outputs.result, 'matched');
  assert.equal(cam.result, 'partly'); assert.equal(cam.again, true); assert.equal(r.body.start_over, true);
  assert.equal(h.state.puts.length, 2);
  const summary = [...h.state.runs.values()][0].summary[0];
  assert.equal(summary.again, true); assert.equal(summary.tries, 2);
});

test('a save the camera acknowledged but did not keep is sent once more, and an explicit refusal is not', async () => {
  const kept = harness({armed, afterPut: (path, sent, state) => path === P.intrusion && state.puts.filter(x => x.path === path).length === 1 ? copy(state.pages.get(path)) : sent});
  const r = await kept.call(applyLab);
  assert.equal(r.body.cameras[0].result, 'matched');
  assert.equal(kept.state.puts.filter(x => x.path === P.intrusion).length, 2);
  assert.match(kept.state.log.find(x => x.setting === 'intrusionPlan').answer, /sent twice/);
  assert.equal(kept.state.log.find(x => x.setting === 'intrusionPlan').ok, true);
  const refused = harness({armed, rejectPut: path => path === P.intrusion});
  const no = await refused.call(applyLab);
  assert.equal(refused.state.puts.filter(x => x.path === P.intrusion).length, 1);
  assert.equal(no.body.cameras[0].pages.intrusion.result, 'not_confirmed');
  assert.equal(no.body.cameras[0].again, true); assert.equal(no.body.cameras[0].tries, 1);
});

test('a press that is out of time starts no camera and no save, and says to start over', async () => {
  const h = harness({armed, budgetMs: 0}); const r = await h.call(applyLab); const cam = r.body.cameras[0];
  assert.equal(r.status, 200); assert.equal(cam.result, 'partly'); assert.match(cam.note, /Start over/);
  assert.equal(cam.again, true); assert.equal(r.body.start_over, true);
  assert.equal(h.state.puts.length, 0); assert.equal(count(h, 'camera:signIn'), 0);
  assert.equal([...h.state.runs.values()][0].status, 'partly');
  const done = harness({armed}); const applied = await done.call(applyLab);
  const lateUndo = harness({armed, budgetMs: 0}); lateUndo.state.runs.set(applied.body.run_id, done.state.runs.get(applied.body.run_id));
  const u = await lateUndo.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(u.body.cameras[0].again, true); assert.equal(lateUndo.state.undone.length, 0); assert.equal(lateUndo.state.puts.length, 0);
});

test('one press per unit at a time; a press that died stops blocking and offers Start over', async () => {
  const fresh = new Date(Date.now() - 20000).toISOString(), stale = new Date(Date.now() - 600000).toISOString();
  const busy = harness({armed, lastRun: () => ({id: 3, at: fresh, status: 'running', by: 'owner@example.test', summary: null, undone_at: null})});
  const r = await busy.call(applyLab);
  assert.equal(r.status, 409); assert.equal(r.body.busy, true); assert.equal(r.body.retry, true); assert.match(r.body.error, /already running/);
  assert.equal(busy.state.puts.length, 0); assert.equal(busy.state.runs.size, 0); assert.equal(count(busy, 'watchful:signIn'), 0);
  const last = await busy.call({action: 'last', unit: 'HELIOS 012'});
  assert.equal(last.body.running, true); assert.equal(last.body.start_over, false);
  const died = harness({armed, lastRun: () => ({id: 3, at: stale, status: 'running', by: 'owner@example.test', summary: null, undone_at: null})});
  const lastDied = await died.call({action: 'last', unit: 'HELIOS 012'});
  assert.equal(lastDied.body.running, false); assert.equal(lastDied.body.start_over, true);
  assert.equal((await died.call(applyLab)).body.cameras[0].result, 'matched');
  const preview = await busy.call({action: 'preview', unit: 'HELIOS 012'});
  assert.equal(preview.status, 200, 'Verify now only reads, so it is never blocked');
});

test('the last press says whether Start over is worth offering', async () => {
  const summary = again => [{id: 1, camera: 'Lab camera', result: 'partly', again}];
  const at = new Date(Date.now() - 600000).toISOString();
  for (const [row, expected] of [
    [{id: 4, at, status: 'partly', summary: summary(true), undone_at: null}, true],
    [{id: 4, at, status: 'partly', summary: summary(false), undone_at: null}, false],
    [{id: 4, at, status: 'partly', summary: summary(true), undone_at: at}, false],
    [{id: 4, at, status: 'matched', summary: [{id: 1, result: 'matched'}], undone_at: null}, false],
    [null, false],
  ]) {
    const h = harness({lastRun: () => row}); const r = await h.call({action: 'last', unit: 'HELIOS 012'});
    assert.equal(r.body.start_over, expected); assert.equal(h.state.puts.length, 0);
  }
});

test('Watchful is read once more when its answer is lost, and never after a refused sign-in', async () => {
  const lost = harness({armed, watchfulFailure: n => n === 1 ? 'watchful: site read failed (HTTP 502)' : null});
  const r = await lost.call(applyLab);
  assert.equal(r.status, 200); assert.equal(r.body.cameras[0].result, 'matched'); assert.equal(count(lost, 'watchful:readSite'), 2);
  const down = harness({armed, watchfulFailure: () => 'watchful: site read failed (HTTP 502)'});
  const d = await down.call(applyLab);
  assert.equal(d.status, 502); assert.equal(d.body.retry, true); assert.match(d.body.error, /Start over/);
  assert.equal(count(down, 'watchful:readSite'), 2); assert.equal(down.state.puts.length, 0); assert.equal(down.state.runs.size, 0);
  const refused = harness({armed, watchfulFailure: () => 'watchful: password not accepted'});
  const no = await refused.call(applyLab);
  assert.equal(no.status, 502); assert.equal(no.body.retry, false); assert.equal(count(refused, 'watchful:signIn'), 1);
});

test('Undo restores a save whose answer was lost only when the camera shows exactly what was sent', async () => {
  const original = fullPlan();
  const options = {armed, failRead: (path, _n, state) => state.puts.some(x => x.path === path)};
  const h = harness(options); const applied = await h.call(applyLab);
  assert.equal([...h.state.runs.values()][0].cameras[0].pages.intrusion.verification, 'outcome_unknown');
  options.failRead = undefined;
  const sent = copy(h.state.pages.get(P.intrusion));
  h.state.pages.get(P.intrusion).Days[0].TimeSectionInfos[0].End = '04:00:00';   // someone changed it since
  const left = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(left.body.cameras[0].pages.intrusion.result, 'left'); assert.match(left.body.cameras[0].pages.intrusion.note, /does not show what was sent/);
  assert.equal(h.state.undone.length, 0); assert.equal(h.state.puts.length, 1);
  h.state.pages.set(P.intrusion, sent);
  const back = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(back.body.cameras[0].pages.intrusion.result, 'undone'); assert.deepEqual(h.state.pages.get(P.intrusion), original);
  assert.equal(back.body.cameras[0].restore_complete, true); assert.equal(h.state.undone.length, 1);
});

test('an Undo the camera acknowledged but did not keep is sent once more', async () => {
  const options = {armed}; const h = harness(options); const original = copy(h.state.pages.get(P.intrusion));
  const applied = await h.call(applyLab); const before = h.state.puts.length; let dropped = false;
  options.afterPut = (path, sent, state) => { if (path === P.intrusion && !dropped) { dropped = true; return copy(state.pages.get(path)); } return sent; };
  const r = await h.call({action: 'undo', run_id: applied.body.run_id});
  assert.equal(r.body.cameras[0].result, 'undone'); assert.deepEqual(h.state.pages.get(P.intrusion), original);
  assert.equal(h.state.puts.slice(before).filter(x => x.path === P.intrusion).length, 2); assert.equal(h.state.undone.length, 1);
});

// James, 24 Dec 2026: "i need the back end to work to match schedules. also, if the camera im looking at is in the middle
// of a holiday scheudle then there should be an area on the camera card when opened to see it."
const XMAS_CAL = {label: 'fixture', name: 'Christmas and New Year', status: 'approved', legacy: true, start_local: '2026-12-24T18:00:00', end_local: '2027-01-02T07:00:00', created_at: '2026-12-20T22:38:46Z'};
const copies = [LINK, {...LINK, holiday_label: 'mlk'}, {...LINK, holiday_label: 'mlk_2'}];
const cancelled = l => ({label: l, name: 'Martin Luther King Jr. Day', status: 'cancelled', legacy: false, start_local: '2027-01-17T18:00:00', end_local: '2027-01-19T07:00:00', created_at: '2026-12-24T05:33:11Z'});

test('copied holiday lists no longer stop a press: the link comes from the lists that are not cancelled', async () => {
  const h = harness({armed, links: copies, bindings: [BINDING, {...BINDING, holiday_label: 'mlk'}, {...BINDING, holiday_label: 'mlk_2'}],
    tables: {holiday_calendar: [XMAS_CAL, cancelled('mlk'), cancelled('mlk_2')]}});
  const r = await h.call(applyUnit);
  assert.equal(r.status, 200); assert.equal(r.body.cameras[0].result, 'matched'); assert.equal(h.state.pid, SITE);
  assert.equal(r.body.holiday, null);
});

const onPlan = {holiday_label: 'fixture', camera_device_id: CAM.id, rule_path: '/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone',
  applied_at: new Date(Date.now() - 60_000).toISOString(), applied_verified: true, restored_at: null};
const runningNow = () => ({holiday_calendar: [{...XMAS_CAL, start_local: '2020-01-01T00:00:00', end_local: '2099-01-01T00:00:00', legacy: false}],
  holiday_schedule_choices: [{holiday_label: 'fixture', site_label: LINK.site_label, choice: 'closed', unit_key: CAM.unit_key}],
  holiday_schedule_baselines: [{...onPlan, unit_key: CAM.unit_key}]});

test('a unit in its holiday window is left alone: no camera sign-in, no write, no saved run', async () => {
  for (const action of ['preview', 'apply']) {
    const h = harness({armed, tables: runningNow()});
    const r = await h.call({action, unit: 'HELIOS 012'});
    assert.equal(r.status, 200); assert.equal(r.body.cameras[0].result, 'holiday'); assert.equal(r.body.nothing_changed, true);
    assert.match(r.body.cameras[0].note, /holiday schedule/);
    assert.equal(h.state.events.includes('camera:signIn'), false); assert.equal(h.state.puts.length, 0); assert.equal(h.state.runs.size, 0);
    assert.equal(r.body.holiday.state, 'on');
  }
});

test('the holiday action reads the unit\'s holiday schedule for the card, read only', async () => {
  const tables=runningNow();
  tables.holiday_watchful_events=[{id:1,run_id:'live-fixture',holiday_label:'fixture',site_label:LINK.site_label,action:'kept',choice:'closed',watchful_project_id:SITE,live:true,start_local:'2020-01-01T00:00:00',end_local:'2099-01-01T00:00:00',observed_at:new Date().toISOString()}];
  const h = harness({tables,cameras:[{...CAM,source:'vigilant_control_center',device_type:'IPC',monitoring_enabled:true}]});
  const r = await h.call({action: 'holiday', unit: 'HELIOS 012'});
  assert.equal(r.status, 200); assert.equal(r.body.holiday.state, 'on'); assert.equal(r.body.holiday.cameras[0].on, true);
  assert.equal(r.body.holiday.coverage.complete,true);
  assert.equal(r.body.holiday.coverage.watchful.matched,true);
  assert.equal(r.body.holiday.coverage.targets.length,1);
  assert.equal(r.body.holiday.coverage.targets[0].state,'verified');
  assert.deepEqual(h.state.calls.map(c=>c.name),['cos_nvr_read_v1']);
  assert.equal(h.state.puts.length,0); assert.equal(h.state.runs.size,0);
  assert.equal(h.state.events.includes('watchful:signIn'), false); assert.equal(h.state.events.includes('camera:signIn'), false);
  const none = await harness().call({action: 'holiday', unit: 'HELIOS 012'});
  assert.equal(none.status, 200); assert.equal(none.body.holiday, null);
  assert.equal((await harness({role: 'service'}).call({action: 'holiday', unit: 'HELIOS 012'})).status, 403);
});

test('holiday card retains base read-only answer if optional roster builder or read fails', async () => {
  for(const options of [{rosterBuilderFailure:true},{rosterReadFailure:true}]){
    const h=harness({tables:runningNow(),...options});
    const r=await h.call({action:'holiday',unit:'HELIOS 012'});
    assert.equal(r.status,200);
    assert.equal(r.body.holiday.state,'on');
    assert.equal(r.body.holiday.coverage,null);
    assert.equal(h.state.puts.length,0);assert.equal(h.state.runs.size,0);
    assert.equal(h.state.events.includes('camera:signIn'),false);
  }
});

test('holiday card includes exact recorder roster channels and newer channel exception',async()=>{
  const tables=runningNow();
  const d={...CAM,device_type:'NVR',device_model:'ALI-NR040F-1',monitoring_enabled:true};
  const plan=ch=>({...onPlan,unit_key:CAM.unit_key,channel:ch,rule_path:'/LAPI/V1.0/Channels/'+ch+'/Smart/IntrusionDetection/WeekPlan'});
  tables.holiday_schedule_baselines=[plan(1),plan(2)];
  tables.holiday_watchful_events=[{id:1,run_id:'live-fixture',holiday_label:'fixture',site_label:LINK.site_label,action:'kept',choice:'closed',watchful_project_id:SITE,live:true,start_local:'2020-01-01T00:00:00',end_local:'2099-01-01T00:00:00',observed_at:new Date().toISOString()}];
  tables.holiday_schedule_events=[{id:1,unit_key:CAM.unit_key,camera_device_id:CAM.id,action:'nvr_apply',outcome:'held',detail:'channel 2: changed since original',observed_at:new Date().toISOString(),holiday_schedule_runs:{holiday_label:'fixture',mode:'live'}}];
  const nvrRoster=[2,3].map(channel=>({recorder:CAM.id,channel,unit_key:CAM.unit_key,placement:'FIELD'}));
  const h=harness({tables,cameras:[d],nvrRoster});
  const r=await h.call({action:'holiday',unit:CAM.unit_key});
  assert.equal(r.status,200);
  const c=r.body.holiday.coverage;
  assert.equal(c.targets.length,3);
  assert.equal(c.targets.find(t=>t.channel===1).state,'verified');
  assert.equal(c.targets.find(t=>t.channel===2).state,'attention');
  assert.match(c.targets.find(t=>t.channel===2).reason,/changed since original/);
  assert.equal(c.targets.find(t=>t.channel===3).state,'attention');
  assert.equal(h.state.puts.length,0);assert.equal(h.state.runs.size,0);
});

// 31 Dec 2026 (James: "A yes"): a unit on no holiday list uses the unit link (hand pick or mHelp site name) and says so.
test('a unit with no holiday list uses its own Watchful link and says where it came from', async () => {
  const h = harness({armed, links: [], unitLink: {id: SITE, name: 'Linked by hand', source: 'hand', by: 'owner@example.com'}});
  const r = await h.call(applyUnit);
  assert.equal(r.body.cameras[0].result, 'matched');
  assert.equal(h.state.pid, SITE);
  assert.match(r.body.link_note, /picked by hand by owner@example\.com/);
  const none = harness({armed, links: []});
  const n = await none.call(applyUnit);
  assert.equal(n.status, 409); assert.equal(n.body.unlinked, true);
  assert.match(n.body.error, /Pick it below/);
});

// ---------- recorder units (31 Dec 2026): every camera behind the recorder, one channel at a time
const RECORDER = {id: 235, unit_key: 'HELIOS 012', device_name: 'Lab recorder', device_model: 'ALI-NR040F-1', device_serial: 'TEST-SERIAL', activation_state: 'active'};
const recPlan = () => ({Num: 8, Days: [1, 2, 3, 4, 5, 6, 7, 8].map(ID => ({ID, Num: 1, TimeSectionInfos: [{Begin: '00:00:00', End: '24:00:00', ArmingType: 0}]}))});
const R = {channels: L + 'Channels/System/DeviceInfos', wp: n => L + 'Channels/' + n + '/Smart/IntrusionDetection/WeekPlan', ci: n => L + 'Channels/' + n + '/System/DeviceInfo', link: n => L + 'Channels/' + n + '/Smart/IntrusionDetection/LinkageActions'};
const recPages = (extra = {}) => ({[R.channels]: {DeviceInfos: [{ID: 1, SerialNumber: 'CAM-1'}, {ID: 2, SerialNumber: 'CAM-2'}, {ID: 3, SerialNumber: ''}]},
  [R.wp(1)]: recPlan(), [R.wp(2)]: recPlan(), [R.ci(1)]: {SerialNumber: 'CAM-1'}, [R.ci(2)]: {SerialNumber: 'CAM-2'},
  [R.link(1)]: {Num: 1, Actions: [{ActID: 28}]}, ...extra});
const recHarness = (options = {}) => harness({cameras: [RECORDER], armed, ...options, pages: recPages(options.pages)});

test('recorder preview reads every connected channel and writes nothing', async () => {
  const h = recHarness(); const r = await h.call({action: 'preview', unit: 'HELIOS 012'});
  assert.equal(r.status, 200); assert.equal(r.body.recorder, true);
  assert.deepEqual(r.body.cameras.map(c => [c.id, c.result]), [[REC.chId(235, 1), 'would_change'], [REC.chId(235, 2), 'would_change']]);
  assert.deepEqual(r.body.cameras[0].pages.intrusion.want.slice(0, 2), ['Mon 00:00–05:00, 18:00–24:00', 'Tue 00:00–05:00, 18:00–24:00']);
  assert.match(r.body.cameras[0].pages.outputs.note, /shows sound warning settings.*does not change them/);
  assert.match(r.body.cameras[1].pages.outputs.note, /did not show/);
  assert.equal(h.state.puts.length, 0); assert.equal(h.state.runs.size, 0);
  assert.equal(h.state.events.filter(e => e === 'camera:signIn').length, 1);
});

test('recorder apply saves first, sets Monday to Sunday, keeps the holiday day and reads every channel back', async () => {
  const h = recHarness(); const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.cameras.map(c => c.result), ['matched', 'matched']);
  assert.deepEqual(h.state.puts.map(p => p.path), [R.wp(1), R.wp(2)]);
  const sent = h.state.puts[0].data;
  assert.deepEqual(sent.Days.find(d => d.ID === 1), {ID: 1, Num: 2, TimeSectionInfos: [{Begin: '00:00:00', End: '05:00:00', ArmingType: 0}, {Begin: '18:00:00', End: '24:00:00', ArmingType: 0}]});
  assert.deepEqual(sent.Days.find(d => d.ID === 8), recPlan().Days[7]);
  assert.deepEqual(sent.Days.find(d => d.ID === 3), recPlan().Days[2]);
  // the original was saved before the PUT
  const firstRunBefore = h.state.puts[0].runsBeforePut.at(-1);
  assert.equal(firstRunBefore.cameras[0].pages.intrusion.attempted, true);
  assert.deepEqual(firstRunBefore.cameras[0].pages.intrusion.before, recPlan());
  assert.deepEqual(h.state.log.map(l => [l.camera_device_id, l.setting, l.ok]), [[235, 'intrusionPlan ch1', true], [235, 'intrusionPlan ch2', true]]);
  assert.equal(h.state.events.filter(e => e === 'camera:signIn').length, 1);
});

test('one camera of the recorder at a time', async () => {
  const h = recHarness(); const r = await h.call({action: 'apply', unit: 'HELIOS 012', channel: 2});
  assert.deepEqual(r.body.cameras.map(c => [c.id, c.result]), [[REC.chId(235, 2), 'matched']]);
  assert.deepEqual(h.state.puts.map(p => p.path), [R.wp(2)]);
  const bad = await recHarness().call({action: 'apply', unit: 'HELIOS 012', channel: 40});
  assert.equal(bad.status, 400);
});

test('undo puts a recorder channel back only while it holds what Match wrote', async () => {
  const h = recHarness(); const a = await h.call({action: 'apply', unit: 'HELIOS 012'});
  const u = await h.call({action: 'undo', run_id: a.body.run_id});
  assert.equal(u.status, 200);
  assert.deepEqual(u.body.cameras.map(c => c.result), ['undone', 'undone']);
  assert.deepEqual(h.state.pages.get(R.wp(1)), recPlan());
  assert.equal(h.state.undone.length, 1);
  // changed on the recorder since: left alone
  const h2 = recHarness(); const a2 = await h2.call({action: 'apply', unit: 'HELIOS 012', channel: 1});
  h2.state.pages.set(R.wp(1), {...recPlan(), Days: recPlan().Days.map(d => d.ID === 4 ? {...d, TimeSectionInfos: [{Begin: '01:00:00', End: '02:00:00', ArmingType: 0}]} : d)});
  const u2 = await h2.call({action: 'undo', run_id: a2.body.run_id});
  assert.equal(u2.body.cameras[0].pages.intrusion.result, 'left');
  assert.equal(h2.state.puts.length, 1);
});

test('a recorder that refuses the password is tried once, logged, and not signed in to again within the hour', async () => {
  const h = recHarness({refuseLogin: true}); const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(r.body.cameras[0].result, 'failed');
  assert.match(r.body.cameras[0].note, /refused COS’s saved password/);
  assert.equal(h.state.events.filter(e => e === 'camera:signIn').length, 1);
  assert.deepEqual(h.state.log.map(l => [l.setting, l.ok]), [['login', false]]);
  const again = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.match(again.body.cameras[0].note, /minutes ago|waits an hour/);
  assert.equal(h.state.events.filter(e => e === 'camera:signIn').length, 1);
  assert.equal(h.state.puts.length, 0);
});

test('a recorder with another serial, or a channel with another camera, is never written', async () => {
  const h = recHarness({pages: {[P.info]: {SerialNumber: 'OTHER-RECORDER'}}}); const r = await h.call({action: 'apply', unit: 'HELIOS 012'});
  assert.equal(r.body.cameras[0].result, 'failed'); assert.equal(h.state.puts.length, 0);
  const h2 = recHarness({pages: {[R.ci(1)]: {SerialNumber: ''}}}); const r2 = await h2.call({action: 'apply', unit: 'HELIOS 012', channel: 1});
  assert.equal(r2.body.cameras[0].pages.intrusion.result, 'held'); assert.equal(h2.state.puts.length, 0);
});

test('recorder week rules', () => {
  const plan = recPlan();
  assert.equal(REC.recMatches(plan, allDay), true);
  assert.equal(REC.recBuild(plan, allDay).changed, false);
  const noMonday = {...allDay, 1: []};
  assert.equal(REC.recBuild(plan, noMonday).ok, false);
  assert.equal(REC.recWeek({Days: plan.Days.slice(1)}), null);
  assert.equal(REC.loginWait([{setting: 'login', ok: false, at: new Date(Date.now() - 10 * 60000).toISOString()}], [], Date.now()) !== null, true);
  assert.equal(REC.loginWait([{setting: 'login', ok: false, at: new Date(Date.now() - 2 * 3600000).toISOString()}], [], Date.now()), null);
  assert.deepEqual(REC.splitId(REC.chId(235, 4)), {rec: 235, ch: 4});
});
