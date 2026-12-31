// node --experimental-strip-types --test tech-checks/supabase/functions/cos-health/rules_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed, readRequest } from './rules.ts';

const P = (role, active = true) => ({ id: 'u', name: 'N', role, active });

test('an active Owner or IT account reads COS Health; nobody else does', () => {
  assert.equal(allowed(P('owner')), true);
  assert.equal(allowed(P('it')), true);
  assert.equal(allowed(P('service')), false);
  assert.equal(allowed(P('owner', false)), false);
  assert.equal(allowed(P('it', false)), false);
  assert.equal(allowed(null), false);
});

test('the only request is a plain read', () => {
  assert.deepEqual(readRequest({ action: 'read' }), { action: 'read' });
  assert.equal(readRequest({ action: 'read', job: 'cos-investigations' }), null);
  assert.equal(readRequest({ action: 'run' }), null);
  assert.equal(readRequest({ action: 'delete' }), null);
  assert.equal(readRequest([]), null);
  assert.equal(readRequest(null), null);
  assert.equal(readRequest('read'), null);
});
