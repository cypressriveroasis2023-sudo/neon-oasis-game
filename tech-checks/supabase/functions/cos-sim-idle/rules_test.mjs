// node --experimental-strip-types --test tech-checks/supabase/functions/cos-sim-idle/rules_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed, canKeep, readRequest } from './rules.ts';

const P = (role, active = true) => ({ id: 'u', name: 'N', role, active });

test('Owner and IT read the list; only the Owner keeps a SIM', () => {
  assert.equal(allowed(P('owner')), true);
  assert.equal(allowed(P('it')), true);
  assert.equal(allowed(P('service')), false);
  assert.equal(allowed(P('owner', false)), false);
  assert.equal(allowed(null), false);
  assert.equal(canKeep(P('owner')), true);
  assert.equal(canKeep(P('it')), false);
  assert.equal(canKeep(P('owner', false)), false);
  assert.equal(canKeep(null), false);
});

test('only the two known requests are read, and nothing extra rides along', () => {
  assert.deepEqual(readRequest({ action: 'read' }), { action: 'read' });
  assert.equal(readRequest({ action: 'read', unit: 'x' }), null);
  assert.equal(readRequest({ action: 'drop' }), null);
  assert.equal(readRequest(null), null);
  assert.equal(readRequest([]), null);
  assert.deepEqual(readRequest({ action: 'keep', serial: ' rf3022412359432 ', keep: true, unit: ' CAMV 002\n ' }),
    { action: 'keep', serial: 'RF3022412359432', keep: true, unit: 'CAMV 002' });
  assert.deepEqual(readRequest({ action: 'keep', serial: 'RF3022412359432', keep: false }), { action: 'keep', serial: 'RF3022412359432', keep: false, unit: '' });
  assert.equal(readRequest({ action: 'keep', serial: 'RF30; drop', keep: true }), null);
  assert.equal(readRequest({ action: 'keep', serial: 'RF3022412359432', keep: 'yes' }), null);
  assert.equal(readRequest({ action: 'keep', serial: 'RF3022412359432', keep: true, unit: 7 }), null);
  assert.equal(readRequest({ action: 'keep', serial: 'RF3022412359432', keep: true, actor: 'someone-else' }), null);
  assert.equal(readRequest({ action: 'keep', serial: 'RF3022412359432', keep: true, unit: 'x'.repeat(300) }).unit.length, 120);
});
