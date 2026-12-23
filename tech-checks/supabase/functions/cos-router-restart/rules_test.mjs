// Run: node --experimental-strip-types --test tech-checks/supabase/functions/cos-router-restart/rules_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed, deviceIdOk, outcomeOf, readRequest, reasonOf } from './rules.ts';

test('only an active Owner or IT account may restart a router', () => {
  const p = (role, active = true) => ({ id: 'x', name: 'N', role, active });
  assert.equal(allowed(p('owner')), true);
  assert.equal(allowed(p('it')), true);
  assert.equal(allowed(p('service')), false);
  assert.equal(allowed(p('owner', false)), false);
  assert.equal(allowed(null), false);
});

test('the request is exactly restart + unit; test:true is the only extra', () => {
  assert.deepEqual(readRequest({ action: 'restart', unit: ' SNIPER 208 ' }), { unit: 'SNIPER 208', test: false });
  assert.deepEqual(readRequest({ action: 'restart', unit: 'SNIPER 208', test: true }), { unit: 'SNIPER 208', test: true });
  assert.equal(readRequest({ action: 'restart', unit: 'SNIPER 208', test: false }), null);
  assert.equal(readRequest({ action: 'restart', unit: 'SNIPER 208', device: 'abc' }), null);
  assert.equal(readRequest({ action: 'reboot', unit: 'SNIPER 208' }), null);
  assert.equal(readRequest({ action: 'restart', unit: '' }), null);
  assert.equal(readRequest({ action: 'restart', unit: 'x'.repeat(81) }), null);
  assert.equal(readRequest([]), null);
});

test('a device id is letters and digits only, so it cannot change the path', () => {
  assert.equal(deviceIdOk('5d6349d6335c8c000178a194'), true);
  assert.equal(deviceIdOk('5d6349d6335c/../x'), false);
  assert.equal(deviceIdOk('short'), false);
  assert.equal(deviceIdOk(null), false);
});

test('InHand answers are read as sent, refused or failed, and nothing sent is echoed', () => {
  assert.equal(outcomeOf(200, { result: { status: 'ok' } }).state, 'sent');
  assert.equal(outcomeOf(204, null).state, 'sent');
  assert.equal(outcomeOf(401, { error: 'invalid_token' }).state, 'refused');
  assert.equal(outcomeOf(403, {}).state, 'refused');
  const late = outcomeOf(504, { error: 'method timeout', error_code: 30010 });
  assert.equal(late.state, 'sent');
  assert.match(late.message, /did not confirm/);
  assert.equal(outcomeOf(400, { error: 'request timed out' }).state, 'sent');
  const off = outcomeOf(400, { error: 'device is offline', error_code: 30007 });
  assert.equal(off.state, 'failed');
  assert.match(off.message, /offline/);
  assert.equal(outcomeOf(200, { error: 'something', error_code: 20006 }).state, 'failed');
  assert.equal(outcomeOf(500, null).state, 'failed');
  assert.equal(reasonOf(400, { error: 'Bearer abc.DEF/ghi <token>' }), '400:bearer abc.defghi token');
  assert.equal(reasonOf(400, { error_code: 30007, error: 'x' }), '400:30007');
});
