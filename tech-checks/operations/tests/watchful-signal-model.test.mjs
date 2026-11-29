import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../watchful-setup/signal-model.js';

// r5 screen logic: the same name rules as the server, the allowlists, the §8 table and the job PDF page.
test('§14.4a serial-shaped rules (a) and (b), IPv4, tokens', () => {
  for (const v of ['RF1234567890123', 'rf-1234567890-123', 'AB 1234567890', 'Spotter 900 12345678901', 'RF1234567890124)', 'x1234567890'])
    assert.equal(S.serialShaped(v), true, v);
  for (const v of ['Spotter 900', 'SS029', 'Router 901', 'A-5489909', 'Helios 005 - Cam 001', '123456789']) assert.equal(S.serialShaped(v), false, v);
  assert.equal(S.cleanName('Gate 10.1.2.3'), null);
  assert.equal(S.cleanName('feed tok_1a2b3c4d5e6f7g8h9i0jklmnop'), null);
  assert.equal(S.cleanName('https://x.invalid'), null);
  assert.equal(S.cleanName('  Spotter 900 Cam 1 '), 'Spotter 900 Cam 1');
});
test('cutRows keeps only the allowlist, reports dropped column names (never values) and rejected row numbers', () => {
  const csv = 'ROUTER_NAME,unit_name,connection_state,Serial,WAN IP,weird 123456789012 col\nRouter 1,Spotter 1,online,SN1,1.2.3.4,x\n'
    + 'Router 2,Spotter 2,not_connected,,,\nRouter 3,Gate 10.0.0.9,connected,,,\n';
  const r = S.cutRows('inhand', csv);
  assert.deepEqual(r.dropped, ['(unreadable column name)', 'serial', 'wan ip']);
  assert.deepEqual(r.rows, [{router_name: 'Router 1', unit_name: 'Spotter 1', connection_state: 'unknown'},
    {router_name: 'Router 2', unit_name: 'Spotter 2', connection_state: 'not_connected'}], 'an IP in a dropped column is simply dropped; "online" is not a state');
  assert.deepEqual(r.rejected, [{row: 4, reason: 'contains an IP address'}]);
  assert.ok(!JSON.stringify(r).includes('1.2.3.4') && !JSON.stringify(r).includes('10.0.0.9') && !JSON.stringify(r).includes('SN1'));
  const p = S.cutRows('placement', [{unit_name: 'Spotter 1', placement: 'Shop', mhelp_id: 'x'}]);
  assert.deepEqual(p.rows, [{unit_name: 'Spotter 1', placement: 'Shop'}]); assert.deepEqual(p.dropped, ['mhelp_id']);
  const w = S.cutRows('watchful', 'Site Name,Feed,Camera Name,Last Event,Health\nS,Spotter 1,Cam 1,2026-11-28T10:00:00Z,failing\n');
  assert.deepEqual(w.rows, [{site: 'S', unit: 'Spotter 1', camera: 'Cam 1', last_event_at: '2026-11-28T10:00:00.000Z', health_probe: 'failing'}]);
  assert.throws(() => S.cutRows('nope', []), /Unknown import/);
});
test('§8 table: first match wins, in the spec order', () => {
  const u = (o = {}) => ({placement: 'field', placementFresh: true, routerLinked: true, routerFresh: true, routerState: 'connected', cameras: [{state: 'ok', health: 'ok'}], ...o});
  assert.equal(S.bucketOf(u({placement: 'shop', routerState: 'not_connected'})), 'X');
  assert.equal(S.bucketOf(u({placementFresh: false})), 'D');
  assert.equal(S.bucketOf(u({routerState: 'not_connected', cameras: [{state: 'not_reaching'}]})), 'A');
  assert.equal(S.bucketOf(u({cameras: [{state: 'not_reaching'}, {state: 'unknown'}]})), 'B');
  assert.equal(S.bucketOf(u({cameras: [{state: 'unknown'}, {state: 'ok', health: 'failing'}]})), 'D');
  assert.equal(S.bucketOf(u({cameras: [{state: 'ok', health: 'failing'}]})), 'C');
  assert.equal(S.bucketOf(u({cameras: [{state: 'pending', health: 'ok'}]})), 'E');
  assert.deepEqual(S.SECTION8.map(r => r[0]), ['X', 'D', 'A', 'B', 'D', 'C', 'E']);
  assert.deepEqual(S.BUCKET_ORDER, ['X', 'D', 'A', 'B', 'C', 'E']);
  for (const label of Object.values(S.BUCKETS).concat(Object.values(S.STATE_TEXT))) assert.doesNotMatch(label, /offline|down/i);
});
test('the job page escapes everything and shows alert IDs, both sign-offs and fingerprints', () => {
  const html = S.reportHtml({job: {unit: '<b>Spotter</b>', trigger: 'move', ticket: '48213', statusText: 'Done and live', techSignedBy: 'Josh', officeSignedBy: 'Teddy', sendingX: 4, sendingY: 4, cosCount: 4},
    items: [], steps: [], waivers: [], photosLeftOut: 0, audit: {entries: 3},
    walkTests: [{camera: 'ch1', attempt: 1, received: true, alertId: 'A-5489909', namesOk: true, by: 'Josh', photo: {path: 'p', sha256: 'a'.repeat(64)}}]});
  assert.ok(html.includes('&lt;b&gt;Spotter&lt;/b&gt;')); assert.ok(html.includes('A-5489909')); assert.ok(html.includes('Move · mHelp ticket 48213'));
  assert.ok(html.includes('SHA-256 ' + 'a'.repeat(64))); assert.match(html, /Tech: Josh.*Office: Teddy/s);
});
test('the next step puts step 7 and the Move / Pickup proof before the walk test', () => {
  const chk = {status: 'in_progress', canEdit: true, blockers: [], selection: {cameras: [{id: 'c1', name: 'ch1'}]},
    signal: {trigger: 'move', cameraSteps: {c1: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]}, steps: []}};
  assert.deepEqual(S.signalNext(chk, {kind: 'walk'}), {kind: 'site', key: 'old_site_cleared'});
  chk.signal.steps.push({key: 'old_site_cleared', cameraId: null, result: 'pass'});
  assert.equal(S.signalNext(chk, {kind: 'walk'}).kind, 'rec');
  chk.signal.steps.push({key: 'rec_playback', cameraId: 'c1', result: 'pass'});
  assert.deepEqual(S.signalNext(chk, {kind: 'walk'}), {kind: 'walk'});
  assert.deepEqual(S.signalNext({...chk, signal: {trigger: 'pickup', steps: []}}, {kind: 'equipment'}), {kind: 'site', key: 'removed_in_watchful'});
});
