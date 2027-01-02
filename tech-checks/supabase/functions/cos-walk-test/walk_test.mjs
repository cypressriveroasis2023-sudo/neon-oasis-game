// node --experimental-strip-types --test walk_test.mjs   (made-up people, units and alarms; nothing leaves the test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { armedAt, camNumber, markAlarms } from './rules.ts';
import { world, week, TECH, OTHER, OWNER, NIGHT, NOON, JPEG } from './fake_world.mjs';
const MIN = 60000, ok = async p => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const iso = ms => new Date(ms).toISOString();

test('a whole test at an armed site: picture, he is in it, the alarm marks itself, and it goes to the Owner', async () => {
  const w = world(); let now = NIGHT;
  const t = (await ok(w.call(TECH, { action: 'start', unit: 'spotter 900' }, now))).test;
  assert.deepEqual([t.unit, t.site, t.cams.map(c => c.name)], ['SPOTTER 900', 'Fixture Yard', ['Spotter 900_1', 'Spotter 900_2']]);
  assert.equal(JSON.stringify(t).includes('"ref"'), false);   // no camera id, address or port in what the phone gets
  assert.equal((await ok(w.call(TECH, { action: 'start', unit: 'SPOTTER 900' }, now))).test.id, t.id);   // he picks up where he was
  const go = (b, at) => w.call(TECH, { id: t.id, ...b }, at);
  assert.equal((await go({ action: 'finish' }, now)).status, 409);
  const one = await ok(go({ action: 'here', cam: 'c1' }, now));
  assert.equal(one.pic.url, 'https://pics.test/one.jpg'); assert.equal(one.test.cams[0].state, 'seen');
  assert.equal((await go({ action: 'seen', cam: 'c1', yes: true, jpeg: 'nope' }, now)).status, 400);
  await ok(go({ action: 'seen', cam: 'c1', yes: true, jpeg: JPEG }, now + MIN));
  w.alarms.push({ ref: 'A-1', at: iso(now + 40_000), camera: '900 - Camera 1 (new)' });
  await ok(go({ action: 'here', cam: 'c2' }, now + 3 * MIN));
  await ok(go({ action: 'seen', cam: 'c2', yes: false, jpeg: JPEG, note: 'It points at the fence' }, now + 4 * MIN));
  let r = (await ok(go({ action: 'alarms' }, now + 5 * MIN))).test;
  assert.deepEqual(r.cams.map(c => [c.tone, c.alarmState]), [['good', 'yes'], ['bad', 'wait']]);
  assert.match(r.cams[0].alarm, /8:00 PM/);
  r = (await ok(go({ action: 'finish', note: 'Gate was open' }, now + 12 * MIN))).test;
  assert.deepEqual([r.status, r.cams[1].alarmState, r.tally.good, r.tally.bad, r.tally.noAlarm], ['sent', 'none', 1, 1, 1]);
  assert.equal((await go({ action: 'here', cam: 'c2' }, now + 13 * MIN)).status, 409);
  // The Owner sees it with its pictures; another tech does not.
  assert.equal((await ok(w.call(OWNER, { action: 'list' }))).tests.length, 1);
  assert.ok((await ok(w.call(OWNER, { action: 'photo', id: t.id, photo: r.cams[0].photo }))).jpeg.length > 100);
  assert.equal((await w.call(OWNER, { action: 'photo', id: t.id, photo: 'photo-99' })).status, 404);
  assert.equal((await w.call(OTHER, { action: 'get', id: t.id })).status, 404);
  assert.equal((await w.call(TECH, { action: 'list' })).status, 403);
  assert.equal((await ok(w.call(OWNER, { action: 'looked', id: t.id }))).test.status, 'looked');
});

test('no picture is never good: red with the reason, tries are limited, and skipping takes a reason', async () => {
  const w = world(); w.pic = () => ({ ok: false, why: 'The camera did not answer. Check its power and the router.' });
  const id = (await ok(w.call(TECH, { action: 'start', unit: 'SPOTTER 900' }))).test.id, go = b => w.call(TECH, { id, cam: 'c1', ...b });
  for (let i = 0; i < 8; i++) { const r = await ok(go({ action: 'here' })); assert.equal(r.test.cams[0].state, 'open'); assert.match(r.test.cams[0].said, /did not answer/); assert.equal(r.pic, undefined); }
  assert.equal((await go({ action: 'here' })).status, 429);
  assert.equal((await go({ action: 'seen', yes: true, jpeg: JPEG })).status, 409);
  assert.equal((await go({ action: 'skip', reason: 'broken', note: '' })).status, 400);
  assert.equal((await go({ action: 'skip', reason: 'nope', note: 'No power' })).status, 400);
  assert.equal((await ok(go({ action: 'skip', reason: 'broken', note: 'No lights on it' }))).test.cams[0].said, 'Not tested: Camera is broken');
  // A busy camera line is not a try, and a picture Drive would not take is not a result.
  w.pic = () => ({ ok: false, busy: true, why: 'busy' });
  assert.equal((await go({ action: 'here', cam: 'c2' })).status, 409);
  w.pic = () => ({ ok: true, url: 'u', video: false }); w.drive = false;
  assert.equal((await ok(go({ action: 'here', cam: 'c2' }))).test.cams[1].tries, 1);
  assert.equal((await go({ action: 'seen', cam: 'c2', yes: true, jpeg: JPEG })).status, 502);
  assert.equal((await ok(go({ action: 'get' }))).test.cams[1].state, 'seen');
});

test('at noon the site is not armed: the camera can be good and the alarm says not tested, unless one came anyway', async () => {
  const w = world(), id = (await ok(w.call(TECH, { action: 'start', unit: '900' }, NOON))).test.id, go = (b, at = NOON) => w.call(TECH, { id, cam: 'c1', ...b }, at);
  await ok(go({ action: 'here' })); await ok(go({ action: 'seen', yes: true, jpeg: JPEG }));
  let c = (await ok(go({ action: 'alarms' }, NOON + MIN))).test.cams[0];
  assert.deepEqual([c.tone, c.alarm], ['good', 'Alarm not tested. The site was not armed.']);
  w.alarms.push({ ref: 'A-9', at: iso(NOON + 30_000), camera: '' });
  assert.equal((await ok(go({ action: 'alarms' }, NOON + 2 * MIN))).test.cams[0].alarmState, 'yes');
  const none = world({ site: null }), nid = (await ok(none.call(TECH, { action: 'start', unit: '900' }))).test.id;
  await ok(none.call(TECH, { action: 'here', id: nid, cam: 'c1' }));
  assert.equal((await ok(none.call(TECH, { action: 'alarms', id: nid }))).test.cams[0].alarmState, 'unknown');
});

test('an alarm only counts for the camera he stood at; a half-read Watchful never says no alarm', () => {
  const cam = (key, name, here, left = null) => ({ key, name, ref: {}, state: 'good', tries: 1, here_at: iso(here), left_at: left && iso(left), pic_at: null, why: '', reason: '', note: '', photo: '', alarm: { state: 'wait', at: null, ref: '' } });
  const t = { unit_key: 'SPOTTER 900', site: { id: 's', name: 'S', zone: 'America/Chicago', armed: week }, cams: [cam('c1', 'Spotter 900_1', NIGHT, NIGHT + 2 * MIN), cam('c2', 'Spotter 900_2', NIGHT + 2 * MIN)] };
  const mark = (seen, complete = true, now = NIGHT + 30 * MIN) => markAlarms(t, seen, complete, now).map(c => c.alarm.state);
  assert.deepEqual(mark([{ ref: 'a', at: iso(NIGHT + MIN), camera: '900- Camera 2' }]), ['none', 'none']);
  assert.deepEqual(mark([{ ref: 'a', at: iso(NIGHT + MIN), camera: '901 - Camera 1' }]), ['none', 'none']);
  assert.deepEqual(mark([{ ref: 'a', at: iso(NIGHT + MIN), camera: '' }]), ['yes', 'none']);
  assert.deepEqual(mark([{ ref: 'a', at: iso(NIGHT - 5 * MIN), camera: '' }]), ['none', 'none']);
  assert.deepEqual(mark([], false), ['wait', 'wait']);
  assert.deepEqual(mark([], true, NIGHT + 3 * MIN), ['wait', 'wait']);
  assert.deepEqual(['SS038_1', 'Helios 018 Cam 001', 'SolarSpotter 056 CAM 4', 'Spotter 246HD', '193 - Camera 2 (new)', 'Spotter_NVR 280HD'].map(camNumber), [1, 1, 4, null, 2, null]);
  assert.equal(armedAt(t.site, NIGHT), true); assert.equal(armedAt(t.site, NOON), false); assert.equal(armedAt(null, NIGHT), false);
});
