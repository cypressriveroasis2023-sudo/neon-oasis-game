import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_LINK, groupPushes, groupTexts, pushPayload, readTake, textBody } from './rules.ts';

const a = '11111111-1111-4111-8111-111111111111', b = '22222222-2222-4222-8222-222222222222';
const josh = '33333333-3333-4333-8333-333333333333', teddy = '44444444-4444-4444-8444-444444444444';
const target = { sub_id: a, endpoint: 'https://push.example/1', p256dh: 'k', auth: 'x' };

test('what the database hands over is kept only when it is the right shape', () => {
  assert.deepEqual(readTake(null), { pushes: [], texts: [] });
  const r = readTake({
    pushes: [{ id: a, kind: 'handoff', recipient: josh, title: 'IT sent you Sniper 001', body: 'b', allowed: true, targets: [target, { endpoint: 'http://nope' }] }, { id: 'x' }],
    texts: [{ id: b, kind: 'handoff', recipient: josh, body: 'b', first: 'Josh', phone: '+18325550142' }, { id: a, recipient: josh, body: 'b', phone: '555' }],
  });
  assert.equal(r.pushes.length, 1);
  assert.deepEqual(r.pushes[0].targets, [target]);
  assert.equal(r.texts.length, 1);
});

test('one unit is its own push; several for one person in a minute are one push', () => {
  const one = groupPushes([{ id: a, kind: 'handoff', recipient: josh, title: 'IT sent you Sniper 001', body: 'Teddy sent you Sniper 001. Open Tech Check.', allowed: true, targets: [target] }]);
  assert.equal(one.length, 1);
  assert.equal(one[0].body, 'Teddy sent you Sniper 001. Open Tech Check.');
  const two = groupPushes([
    { id: a, kind: 'return', recipient: teddy, title: 'Service sent back Spotter 268', body: 'x', allowed: true, targets: [] },
    { id: b, kind: 'return', recipient: teddy, title: 'Service sent back Ranger 008', body: 'y', allowed: false, targets: [] },
  ]);
  assert.equal(two.length, 1);
  assert.equal(two[0].title, '2 units are waiting for you');
  assert.equal(two[0].body, 'Service sent back Spotter 268. Service sent back Ranger 008. Open Tech Check to check them and sign.');
  assert.deepEqual(two[0].ids, [a, b]);
});

test('a return opens IT on the handoff desk; anything else opens the home', () => {
  const p = JSON.parse(pushPayload({ ids: [a], title: 't', body: 'b', kind: 'return' }, 1));
  assert.equal(p.url, './?techCheck=1');
  assert.equal(p.kind, 'techcheck_handoff');
  assert.equal(p.assignment_id, 'handoff-' + a);
  assert.equal(JSON.parse(pushPayload({ ids: [a], title: 't', body: 'b', kind: 'handoff' }, 0)).url, './');
  assert.equal(JSON.parse(pushPayload({ ids: [a], title: 't\u0000x', body: 'b', kind: 'move' }, 0)).badge_count, '1');
});

test('one text per phone, with the tech name, the plain words and the Tech Check link', () => {
  const g = groupTexts([
    { id: a, kind: 'handoff', recipient: josh, body: 'Teddy sent you Sniper 001. Open Tech Check and tap Receive a unit to check it and sign.', first: 'Josh', phone: '+18325550142' },
    { id: b, kind: 'move', recipient: josh, body: 'Alonzo is giving you Ranger 008.', first: 'Josh', phone: '+18325550142' },
  ]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].ids, [a, b]);
  assert.equal(g[0].text, 'COS Tech Check: Josh, Teddy sent you Sniper 001. Open Tech Check and tap Receive a unit to check it and sign. Alonzo is giving you Ranger 008. ' + APP_LINK);
  assert.ok(textBody(Array.from({ length: 6 }, () => ({ id: a, kind: 'return', recipient: teddy, body: 'x.', first: 'Teddy', phone: '+12815550100' }))).includes('And 2 more.'));
});

test('a notes reminder opens My work, by notification and by text', () => {
  assert.equal(JSON.parse(pushPayload({ ids: ['x'], title: 'Your job notes are missing', body: 'b', kind: 'notes' }, 1)).url, './my-work.html');
  const notes = { id: 'x', recipient: 'y', first: 'Ada', phone: '+12815550100', kind: 'notes', body: 'Notes are missing.' };
  assert.match(textBody([notes]), /tech-checks\/my-work\.html$/);
  assert.match(textBody([notes, { ...notes, kind: 'handoff' }]), /tech-checks\/$/);
});
