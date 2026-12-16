// Node >=22.15, sax@1.6.1 available locally: node --test avigilon-replay_test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

// Deno's pinned npm: dependency, resolved to the identical package in Node.
const require = createRequire(import.meta.url);
assert.equal(require('sax/package.json').version, '1.6.1');
const hooks = registerHooks({ resolve(id, context, next) {
  return id === 'npm:sax@1.6.1' ? { shortCircuit: true, url: pathToFileURL(require.resolve('sax')).href } : next(id, context);
} });
const { avigilonReplay } = await import('./avigilon-replay.ts');
hooks.deregister();

const target = { host: '192.0.3.20', port: 1500, rtsp_port: 1554, serial: 'TEST-42', recording_token: 'stream-2' };
const origin = 'http://192.0.3.20:1500';
const rtsp = 'rtsp://192.0.3.20:1554';
const user = 'test&<reader>';
const password = 'mock-secret';
const device = 'http://www.onvif.org/ver10/device/wsdl';
const rec = 'http://www.onvif.org/ver10/recording/wsdl';
const replay = 'http://www.onvif.org/ver10/replay/wsdl';
const run = (overrides = {}) => avigilonReplay({ ...target, ...overrides }, user, password);
const soap = body => `<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"
  xmlns:t="http://www.onvif.org/ver10/schema" xmlns:d="${device}" xmlns:r="${rec}" xmlns:p="${replay}">
  <s:Body>${body}</s:Body></s:Envelope>`;
const service = (ns, path) => `<d:Service><d:Namespace>${ns}</d:Namespace><d:XAddr>${origin}${path}</d:XAddr></d:Service>`;
const channel = token => `<r:RecordingItem><t:RecordingToken>${token}</t:RecordingToken></r:RecordingItem>`;
const routes = [
  soap('<d:GetDeviceInformationResponse><d:SerialNumber>TEST-42</d:SerialNumber></d:GetDeviceInformationResponse>'),
  soap(`<d:GetServicesResponse>${service(rec, '/onvif/recording_service')}${service(replay, '/onvif/replay_service')}</d:GetServicesResponse>`),
  soap(`<r:GetRecordingsResponse>${channel('stream-1')}${channel('stream-2')}</r:GetRecordingsResponse>`),
  soap(`<p:GetReplayUriResponse><p:Uri>${rtsp}/replay/2</p:Uri></p:GetReplayUriResponse>`),
];
function mock(t, steps = routes) {
  let i = 0;
  return t.mock.method(globalThis, 'fetch', async () => {
    const value = steps[i++];
    if (value instanceof Error) throw value;
    if (value instanceof Response) return value;
    return new Response(value, { headers: { 'Content-Type': 'application/soap+xml' } });
  }).mock;
}

test('selects the exact recording after serial and endpoint checks with fresh read-only WSSE digests', async t => {
  const calls = mock(t);
  assert.equal(await run(), '/replay/2');
  assert.equal(calls.callCount(), 4);
  const nonces = new Set();
  const requests = calls.calls.map(({ arguments: [url, opts] }) => {
    assert.equal(opts.method, 'POST');
    assert.equal(opts.signal, calls.calls[0].arguments[1].signal);
    assert.equal(opts.redirect, 'manual');
    assert.ok(!opts.body.includes(password));
    assert.ok(opts.body.includes('test&amp;&lt;reader&gt;'));
    const nonce = opts.body.match(/<wsse:Nonce[^>]*>([^<]+)</)[1];
    nonces.add(nonce);
    const created = opts.body.match(/<wsu:Created>([^<]+)</)[1];
    const digest = createHash('sha1').update(Buffer.from(nonce, 'base64')).update(created + password).digest('base64');
    assert.ok(opts.body.includes(digest));
    return [url, opts.body.match(/<s:Body><q:(\w+)>/)[1]];
  });
  assert.deepEqual(requests, [
    [origin + '/onvif/device_service', 'GetDeviceInformation'], [origin + '/onvif/device_service', 'GetServices'],
    [origin + '/onvif/recording_service', 'GetRecordings'], [origin + '/onvif/replay_service', 'GetReplayUri'],
  ]);
  assert.equal(nonces.size, 4);
  assert.ok(calls.calls[3].arguments[1].body.includes('<q:RecordingToken>stream-2</q:RecordingToken>'));
});

test('rejects invalid target or credentials before any network request', async t => {
  const calls = mock(t);
  for (const overrides of [{ host: '127.0.0.1' }, { host: '169.254.169.254' }, { host: 'user@192.0.3.20' },
    { port: 0 }, { rtsp_port: 99999 }, { serial: 'unknown' }, { serial: '' }, { recording_token: '<x/>' }]) {
    await assert.rejects(run(overrides), { message: 'identity' });
  }
  await assert.rejects(avigilonReplay(target, user, ''), { message: 'auth' });
  assert.equal(calls.callCount(), 0);
});

for (const [name, index, result, reason] of [
  ['wrong camera', 0, routes[0].replace('TEST-42', 'TEST-99'), 'identity'],
  ['two serials', 0, routes[0].replace('TEST-42', 'TEST-42</d:SerialNumber><d:SerialNumber>TEST-42'), 'identity'],
  ['header masquerades as serial', 0, routes[0].replace('<s:Body>', '<s:Header><d:SerialNumber>TEST-42</d:SerialNumber></s:Header><s:Body>').replace('TEST-42</d:SerialNumber></d:', 'NO</d:SerialNumber></d:'), 'identity'],
  ['wrong namespace', 0, routes[0].replace(device, 'urn:other'), 'identity'],
  ['truncated XML', 0, routes[0].slice(0, -5), 'transfer'],
  ['DTD', 0, routes[0].replace('<s:Envelope', '<!DOCTYPE test><s:Envelope'), 'transfer'],
  ['unsupported device', 1, routes[1].replaceAll(replay, 'urn:other'), 'unsupported'],
  ['duplicate replay services', 1, routes[1].replace('</d:GetServicesResponse>', service(replay, '/onvif/extra') + '</d:GetServicesResponse>'), 'identity'],
  ['foreign service host', 1, routes[1].replace(origin, 'http://192.0.3.21:1500'), 'identity'],
  ['wrong service port', 1, routes[1].replace(':1500', ':1600'), 'identity'],
  ['missing token', 2, routes[2].replace('stream-2', 'unknown'), 'identity'],
  ['duplicate recording', 2, routes[2].replace('stream-1', 'stream-2'), 'identity'],
  ['multiple URIs', 3, routes[3].replace('</p:Uri>', '</p:Uri><p:Uri>another</p:Uri>'), 'identity'],
  ['non-replay path', 3, routes[3].replace('/replay/2', '/defaultStream'), 'unsupported'],
  ['live path', 3, routes[3].replace('/replay/2', '/replay/live'), 'unsupported'],
  ['wrong protocol', 3, routes[3].replace('rtsp://', 'http://'), 'identity'],
  ['credentials in URI', 3, routes[3].replace('rtsp://', 'rtsp://user:key@'), 'identity'],
  ['foreign replay host', 3, routes[3].replace(rtsp, 'rtsp://192.0.3.21:1554'), 'identity'],
  ['wrong replay port', 3, routes[3].replace(':1554', ':1654'), 'identity'],
  ['query string', 3, routes[3].replace('/replay/2', '/replay/2?live=1'), 'identity'],
  ['encoded path', 3, routes[3].replace('/replay/2', '/replay/%2e%2e/2'), 'identity'],
  ['path traversal', 3, routes[3].replace('/replay/2', '/replay/../stream'), 'identity'],
  ['HTTP redirect', 0, new Response(null, { status: 302, headers: { location: 'https://example.invalid/' } }), 'transfer'],
  ['login refusal', 0, new Response(null, { status: 401 }), 'auth'],
  ['SOAP login refusal', 0, new Response(soap('<s:Fault><s:Code><s:Value>s:Sender</s:Value><s:Subcode><s:Value>ter:NotAuthorized</s:Value></s:Subcode></s:Code></s:Fault>'), { status: 500 }), 'auth'],
  ['redacted transfer failure', 0, new Error('private network details'), 'transfer'],
]) {
  test('stops on ' + name, async t => {
    const calls = mock(t, [...routes.slice(0, index), result]);
    await assert.rejects(run(), { message: reason });
    assert.equal(calls.callCount(), index + 1);
  });
}

test('cancels an oversized stream without trusting a declared content length', async t => {
  let count = 0, cancelled = false;
  const body = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(32 * 1024)); count++; },
    cancel() { cancelled = true; },
  });
  mock(t, [new Response(body, { headers: { 'content-length': '1' } })]);
  await assert.rejects(run(), { message: 'transfer' });
  assert.ok(cancelled && count <= 6);
});
