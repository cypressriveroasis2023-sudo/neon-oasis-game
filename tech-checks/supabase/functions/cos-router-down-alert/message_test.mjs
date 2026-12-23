import test from 'node:test';
import assert from 'node:assert/strict';
import { pushPayload, readAlerts } from './message.ts';

test('push opens the unit on the board card', () => {
  const p = JSON.parse(pushPayload({ kind: 'down', unit: 'SPOTTER 100', title: 'Router down: SPOTTER 100', body: 'x' }, 2));
  assert.equal(p.url, './?fieldUnit=SPOTTER%20100'); assert.equal(p.kind, 'router_down'); assert.equal(p.badge_count, '2');
  const s = JSON.parse(pushPayload({ kind: 'down', unit: null, title: 'Routers down: 3 more', body: 'y' }, 1));
  assert.equal(s.url, './?fleetDashboard=1');
  const bad = JSON.parse(pushPayload({ kind: 'back', unit: 'A\u0000B', title: 't', body: 'b' }, 0));
  assert.equal(bad.url, './?fleetDashboard=1'); assert.equal(bad.kind, 'router_back'); assert.equal(bad.badge_count, '1');
});

test('alerts are read defensively', () => {
  assert.deepEqual(readAlerts(null), []);
  assert.deepEqual(readAlerts({ alerts: [{ kind: 'back', unit: 'U', title: 'T', body: 'B' }, { nope: 1 }, 5] }), [{ kind: 'back', unit: 'U', title: 'T', body: 'B' }]);
});

test('an investigation alert goes only to its recipients and opens the case', async () => {
  const owner = '11111111-1111-4111-8111-111111111111', it = '22222222-2222-4222-8222-222222222222';
  const caseId = 'aede5e5f-b6af-4228-b7be-df260d953811';
  const [a] = readAlerts({ alerts: [{ kind: 'down', unit: null, title: 'Investigation needs your answer', body: 'b', recipients: [owner], caseId }] });
  const targets = [{ user_id: owner, endpoint: 'o' }, { user_id: it, endpoint: 'i' }];
  const { targetsFor } = await import('./message.ts');
  assert.deepEqual(targetsFor(a, targets).map(t => t.endpoint), ['o']);
  assert.equal(JSON.parse(pushPayload(a, 1)).url, './?visionCase=' + caseId);
});

test('a broken recipients list sends to nobody; no list sends to all', async () => {
  const { targetsFor } = await import('./message.ts');
  const targets = [{ user_id: '11111111-1111-4111-8111-111111111111', endpoint: 'o' }];
  const [bad] = readAlerts({ alerts: [{ title: 't', recipients: 'everyone', caseId: 'not-a-uuid' }] });
  assert.deepEqual(targetsFor(bad, targets), []);
  assert.equal(JSON.parse(pushPayload(bad, 1)).url, './?fleetDashboard=1');
  const [all] = readAlerts({ alerts: [{ title: 't' }] });
  assert.equal(targetsFor(all, targets).length, 1);
});
