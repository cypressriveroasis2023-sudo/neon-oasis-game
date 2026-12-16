// Node 24, isolated fake LAPI endpoint. Only the Deno MD5 provider is substituted.
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier !== 'jsr:@std/crypto@1') return next(specifier, context);
    const shim = "import {createHash} from 'node:crypto'; export const crypto = {subtle:{digest:(alg,bytes)=>createHash(alg).update(bytes).digest()}}";
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(shim) };
  },
});
const { alibiRecords } = await import('./alibi-records.ts');
const { LOGIN, INFO, REC_CHANNELS, SEARCH, recSearch } = await import('../cos-camera-desk/camera.ts');
hook.deregister();

const end = 1780001000;
const camera = { host: '192.0.3.51', port: 1400, serial: 'DEVICE-02', source: 'alibi', channel: 0, channel_serial: null };
const recorder = { ...camera, source: 'recorder', port: 81 };
const input = { ...recorder, channel: 3, channel_serial: 'LENS-3' };
const load = (target = camera, at = end) => alibiRecords(target, 'test-user', 'test-password', at);
const response = Data => Response.json({ Response: { ResponseCode: 0, Data } });
function mock(t, options = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname, searchParams, origin } = new URL(url);
    const headers = new Headers(init.headers);
    const auth = headers.get('authorization');
    calls.push({ pathname, searchParams, origin, init, auth });
    if (pathname === LOGIN) {
      if (!auth) return new Response(null, {status: 401, headers: {'www-authenticate': 'Digest realm="test",nonce="12345",qop="auth"'}});
      if (options.login) return options.login();
      return response({ ServerString: 'test-random-key' });
    }
    if (pathname === INFO) return options.info ? options.info() : response({SerialNumber: camera.serial});
    if (pathname === REC_CHANNELS) return options.channelPage ? options.channelPage() : response({ DeviceInfos: options.channels ??
      [{ID: '1', SerialNumber: 'LENS-1'}, {ID: 2, SerialNumber: ''}, {ID: 3, SerialNumber: 'LENS-3'}] });
    if (pathname === SEARCH || pathname === recSearch(3)) return options.records ? options.records(init) : response({Total: 0});
    throw new Error('Unexpected request');
  });
  return calls;
}
const code = reason => e => e.message === reason;

test('reads only the verified camera, clips to the requested end and merges adjacent and overlapping segments', async t => {
  const calls = mock(t, {records: () => response({ Total: 5, RecordInfos: [
    {Begin: end - 10, End: end + 90}, {Begin: end - 45, End: end - 20},
    {Begin: end - 25, End: end - 10}, {Begin: end - 300, End: end - 60}, {Begin: end - 9, End: end - 4},
  ] })});
  assert.deepEqual(await load(), {window: {begin: end - 30, end}});
  assert.deepEqual(calls.map(c => [c.init.method ?? 'GET', c.pathname]),
    [['PUT', LOGIN], ['PUT', LOGIN], ['GET', INFO], ['GET', SEARCH]]);
  assert.ok(calls.every(c => c.origin === 'http://' + camera.host + ':1400' && c.init.redirect === 'error'));
  assert.ok(calls.every(c => c.init.signal instanceof AbortSignal && c.init.signal === calls[0].init.signal));
  assert.ok(calls.slice(1).every(c => c.auth.startsWith('Digest ') && !c.auth.includes('test-password')));
  assert.deepEqual(Object.fromEntries(calls.at(-1).searchParams), {
    Begin: String(end - 1200), End: String(end), randomKey: 'test-random-key',
  });
});

test('chooses the last short recording after a gap, never stretches it to 30 seconds', async t => {
  mock(t, {records: () => response({ Nums: 2, RecordInfos: [
    {Begin: end - 49, End: end - 40}, {Begin: end - 1300, End: end - 50},
  ] })});
  assert.deepEqual(await load(), {window: {begin: end - 49, end: end - 40}});
});

test('recorder discovery and per-channel lookup are separate and recheck both serials', async t => {
  const calls = mock(t, {records: () => response({ Nums: '1', RecordInfos: [{ Begin: end - 1550, End: end - 1190 }] })});
  assert.deepEqual(await load(recorder), {channels: [{channel: 1, serial: 'LENS-1'}, {channel: 3, serial: 'LENS-3'}]});
  assert.deepEqual(calls.map(c => c.pathname), [LOGIN, LOGIN, INFO, REC_CHANNELS]);
  assert.deepEqual(await load(input), {window: {begin: end - 1200, end: end - 1190}});
  assert.deepEqual(calls.slice(4).map(c => c.pathname), [LOGIN, LOGIN, INFO, REC_CHANNELS, recSearch(3)]);
  await assert.rejects(load({...input, channel_serial: 'REPLACED'}), code('identity'));
  await assert.rejects(load({...input, serial: 'OTHER-NVR'}), code('identity'));
  assert.equal(calls.filter(c => c.pathname === recSearch(3)).length, 1);
});

test('empty or ambiguous channel maps never imply channel 1 or an empty recording', async t => {
  const channels = [];
  const calls = mock(t, {channels});
  await assert.rejects(load(recorder), code('incomplete'));
  channels.push({ID: 1, SerialNumber: 'A'}, {ID: 1, SerialNumber: 'B'});
  await assert.rejects(load(recorder), code('identity'));
  channels[1] = {ID: 2, SerialNumber: 'A'};
  await assert.rejects(load(recorder), code('identity'));
  assert.equal(calls.filter(c => c.pathname.includes('/Records')).length, 0);
});

test('only a complete, explicitly empty index yields no recording', async t => {
  let data;
  mock(t, {records: () => response(data)});
  for (data of [{Total: 0}, {Nums: 0, RecordInfos: []}]) assert.deepEqual(await load(), {window: null});
  for (data of [undefined, {}, {RecordInfos: []}, {Total: null}, {Nums: 1}, {Total: 1, Nums: 0},
    {Total: 0, RecordInfos: 'bad'}, {Total: 1, RecordInfos: [{Begin: end, End: end - 1}]},
    {Total: 1, RecordInfos: [{Begin: end + 1, End: end + 50}]},
    {Total: 2, RecordInfos: [{Begin: end - 30, End: end}]}]) {
    await assert.rejects(load(), code('incomplete'));
  }
});

test('bad targets fail before any login', async t => {
  const calls = mock(t);
  for (const target of [{...camera, host:'127.0.0.1'}, {...camera, serial: ''}, {...camera, channel: 1},
    {...input, channel: 33}, {...input, channel_serial: null}]) await assert.rejects(load(target), code('identity'));
  await assert.rejects(load({...camera, port: 1900}), code('unsupported'));
  await assert.rejects(load(camera, NaN), code('incomplete'));
  assert.equal(calls.length, 0);
});

test('failed login attempts stop immediately, without sending requests to another path', async t => {
  const calls = mock(t, {login: () => new Response('secret', {status: 403})});
  await assert.rejects(load(), code('auth'));
  assert.deepEqual(calls.map(c => c.pathname), [LOGIN, LOGIN]);
});

test('timeouts, redirects, nonzero status and malformed pages are never evidence of a recording gap', async t => {
  let answer;
  mock(t, {records: () => answer()});
  for (const [factory, reason] of [
    [() => { throw new Error('timeout for test-password'); }, 'transfer'],
    [() => new Response(null, {status: 302, headers: {location: 'https://other.invalid'}}), 'transfer'],
    [() => new Response(null, {status: 404}), 'unsupported'],
    [() => new Response(null, {status: 503}), 'transfer'],
    [() => new Response('{'), 'incomplete'],
    [() => Response.json({ResponseCode: 1, Data: {Total: 0}}), 'incomplete'],
  ]) {
    answer = factory;
    await assert.rejects(load(), code(reason));
  }
});

test('rejects oversized declared and chunked bodies and cancels the stream', async t => {
  let declared, canceled = 0, reads = 0;
  mock(t, {records: () => new Response(new ReadableStream({
    pull(c) { reads++; c.enqueue(new Uint8Array(64 * 1024)); },
    cancel() { canceled++; },
  }), {headers: declared ? {'content-length': '99999999'} : {}})});
  for (declared of [true, false]) await assert.rejects(load(), code('transfer'));
  assert.equal(canceled, 2);
  assert.ok(reads <= 7);
});

test('a truncated channel list never schedules only a subset as full recorder coverage', async t => {
  mock(t, {channelPage: () => response({Total: 2, DeviceInfos: [{ID: 1, SerialNumber: 'A'}]})});
  await assert.rejects(load(recorder), code('incomplete'));
});

test('the single 12-second deadline covers the final record search', async t => {
  const deadline = new AbortController();
  const original = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal, 'timeout', ms => ms === 12000 ? deadline.signal : original(ms));
  const calls = mock(t, {records: ({signal}) => {
    deadline.abort();
    signal.throwIfAborted();
    return response({Total: 0});
  }});
  await assert.rejects(load(), code('transfer'));
  assert.equal(calls.length, 4);
  assert.ok(calls.every(c => c.init.signal === deadline.signal));
});
