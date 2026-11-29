import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../../watchful-setup/edge/signal-imports.js';

// r5 §14.6 import route (not deployed): token check, allowlist cut before anything leaves the handler, no device route.
const env = {token: 'fixture-service-token', supabaseUrl: 'https://fixture.invalid', serviceKey: 'fixture-service-key'};
const req = (path, body, token = env.token) => new Request('https://fixture.invalid' + path, {method: 'POST',
  headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'}, body: JSON.stringify(body)});
test('wrong or missing token is refused; only the three import routes exist', async () => {
  let called = 0; const f = async () => { called++; return new Response('{}'); };
  assert.equal((await handle(req('/api/signal/imports/inhand', {}, 'nope'), env, f)).status, 401);
  assert.equal((await handle(req('/api/signal/imports/inhand', {}, ''), env, f)).status, 401);
  assert.equal((await handle(req('/api/signal/imports/devices', {}), env, f)).status, 404);
  assert.equal((await handle(new Request('https://fixture.invalid/api/signal/imports/inhand'), env, f)).status, 404);
  assert.equal(called, 0);
});
test('rows are cut to the allowlist before the database call; serial-shaped names and identifiers never leave', async () => {
  let sent = null; const f = async (_u, o) => { sent = o.body; return new Response(JSON.stringify({rows: 1, matched: 1, unmatched: 0, rejected: 0, dropped: ['iccid', 'serial']})); };
  const serial = 'RF' + '1234567890123';
  const r = await handle(req('/api/signal/imports/inhand', {read_at: '2026-11-29T12:45:00Z',
    rows: [{router_name: serial, unit_name: 'Spotter 900', connection_state: 'connected', serial, ICCID: '8901260123456789012'}]}), env, f);
  assert.equal(r.status, 200);
  assert.ok(!sent.includes(serial) && !sent.includes('8901260123456789012'));
  const body = JSON.parse(sent);
  assert.deepEqual(body.p_body.rows, [{unit_name: 'Spotter 900', connection_state: 'connected'}]);
  assert.deepEqual(body.p_body.dropped_columns, ['iccid', 'serial']);
  assert.match(body.p_body.sha256, /^[0-9a-f]{64}$/);
  assert.equal((await handle(req('/api/signal/imports/inhand', {read_at: '2026-11-29 06:45', rows: [{}]}), env, f)).status, 400, 'read_at needs a zone');
});
