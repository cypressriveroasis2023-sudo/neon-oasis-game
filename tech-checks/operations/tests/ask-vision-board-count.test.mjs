// Ask Vision counts down units the way the COS Board does (James, 18 Dec 2026: Vision said more than 4 were
// down while the Fleet board showed 4; Spotter 183 was in the shop in mHelp but in the Field in the camera feed).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as boardCountModule from '../../supabase/functions/cos-ask-vision/boardCount.ts';
const {mhelpRecords, boardViews, boardCounts, boardVerdict, routersByUnitName} = boardCountModule.default ?? boardCountModule;
import {createHash} from 'node:crypto';

const here = new URL('.', import.meta.url);
const boardApp = readFileSync(new URL('../src/cosBoard/boardApp.ts', here), 'utf8');
const copy = readFileSync(new URL('../../supabase/functions/cos-ask-vision/boardCount.ts', here), 'utf8');
const boardData = readFileSync(new URL('../src/cosBoard/boardData.ts', here), 'utf8');
const evidence = readFileSync(new URL('../src/cameraEvidence.ts', here), 'utf8');
const shared = readFileSync(new URL('../src/sharedFleetCounts.ts', here), 'utf8');
const NOW = Date.parse('2026-12-18T15:14:00Z');
const body = (source, start) => { const i = source.indexOf(start); assert.ok(i >= 0, start + ' is gone'); return source.slice(i, source.indexOf('\n}\n', i) + 2); };
const sha = text => createHash('sha256').update(text).digest('hex').slice(0, 16);

test('the helpers are word for word the Board\'s own', () => {
  const block = copy.split('// BEGIN boardApp copy\n')[1].split('// END boardApp copy')[0];
  assert.ok(block.length > 1000);
  assert.ok(boardApp.includes(block), 'boardCount.ts no longer matches boardApp.ts; copy the helpers again');
});

const feedUnit = (unit, state, placement = 'FIELD', extra = {}) => ({unit, state, placement, cameras: 2, online: state === 'GREEN' ? 2 : 0, offline: state === 'RED' ? 2 : 0, down: [], observedAt: '2026-12-18T15:03:10Z', ...extra});
const rec = (productId, unitNumber, category, placement, customer = 'A customer') => ({productId, unitNumber, category, placement, customer});
const upload = {records: [
  rec('2271868', 'RANGER 007', 'RANGER', 'FIELD'),
  rec('2285299', 'RANGER 015', 'RANGER', 'FIELD'),
  rec('1714021', 'Sniper 227', 'Sniper', 'FIELD'),
  rec('1996358', 'Spotter 269HDC2', 'Spotter HD', 'FIELD'),
  rec('1935397', 'Spotter 183HDC2', 'Spotter HD', 'SHOP', 'Cameras OnSite'),
  rec('1287615', 'Sniper 168', 'Sniper', 'SHOP'),
  rec('1825636', 'Sniper 323', 'Sniper', 'SHOP'),
  rec('1000001', 'Spotter 300HDC2', 'Spotter HD', 'FIELD'),
  rec('1000002', 'Solar Stand 9', 'Solar Stand 72', 'FIELD'),
  rec('1713914', 'Spotter 052HDC2', 'Spotter HD', 'FIELD'),
]};
const feed = [
  feedUnit('RANGER 007', 'RED', 'FIELD', {productId: '2271868'}), feedUnit('RANGER 015', 'RED', 'FIELD', {productId: '2285299'}),
  feedUnit('SNIPER 227', 'RED', 'FIELD', {source: 'ip_check', productId: '1714021'}),
  feedUnit('SPOTTER 269', 'RED', 'FIELD', {productId: '1996358'}), feedUnit('SPOTTER 183', 'RED', 'FIELD', {productId: '1935397'}),
  feedUnit('SNIPER 168', 'UNKNOWN', 'FIELD', {source: 'ip_check', productId: '1287615'}), feedUnit('SNIPER 323', 'UNKNOWN', 'FIELD', {source: 'ip_check', productId: '1825636'}),
  feedUnit('SPOTTER 999', 'RED'),
];

test('mHelp decides Field or Shop, so a shop unit is never down', () => {
  const views = boardViews(feed, mhelpRecords(upload), NOW);
  const by = name => views.find(v => v.k === name);
  assert.equal(by('SPOTTER 183').status, 'shop');
  assert.equal(by('SPOTTER 183').placeDiffers, true);
  assert.equal(by('SNIPER 168').status, 'shop');
  assert.equal(by('SNIPER 323').status, 'shop');
  assert.equal(by('SPOTTER 999').status, 'notin');
  const counts = boardCounts(views);
  assert.equal(counts.down, 4);
  assert.deepEqual(views.filter(v => v.status === 'down').map(v => v.name).sort(), ['Ranger 007', 'Ranger 015', 'Sniper 227', 'Spotter 269']);
  // A Field unit mHelp lists with no camera record is Unknown, as on the Board. Stands and witness cameras are not.
  assert.equal(counts.unknown, 1);
  assert.equal(views.find(v => v.mhOnly && v.status === 'unknown').name, 'Spotter 300HDC2');
});

test('a placement set by hand in COS is kept over mHelp', () => {
  const views = boardViews([feedUnit('SPOTTER 183', 'RED', 'FIELD', {productId: '1935397', handEdits: {placement: {value: 'FIELD'}}})], mhelpRecords(upload), NOW);
  assert.equal(views.find(v => v.k === 'SPOTTER 183').status, 'down');
});

test('without the mHelp list the feed placement is used', () => {
  const counts = boardCounts(boardViews(feed, null, NOW));
  assert.equal(counts.down, 6);
});

test('the Board rules Vision copies have not changed on the Board', () => {
  // If one of these fails, the Board changed how it decides a unit. Copy the change into boardCount.ts, then update the pin.
  assert.equal(sha(body(boardData, 'function call(feed')), '424eec32f5640c07');
  assert.equal(sha(body(boardData, 'export function routerWitness(')), '839a4b38975aa193');
  assert.equal(sha(body(shared, 'export function presentedCameraState')), 'bf61ddc5a3abc55e');
  assert.ok(boardData.includes("const freshWindow = (feed: UnitCameraStatus) => feed.source === 'reconeyez' ? RECON_FRESH_MS : CAMERA_FRESH_MS;"));
  assert.ok(evidence.includes('export const CAMERA_FRESH_MS = 20 * 60 * 1000;'));
  assert.ok(evidence.includes('export const RECON_FRESH_MS = 6 * 60 * 60 * 1000;'));
  for (const line of ["export const ROUTER_WITNESS_SOURCE = 'InHand live pull';", 'export const ROUTER_WITNESS_FRESH_MS = 45 * 60 * 1000;', 'export const ROUTER_WITNESS_MAX_GAP_MS = 6 * 60 * 60 * 1000;']) {
    assert.ok(boardData.includes(line), line);
    assert.ok(copy.includes(line), 'boardCount.ts: ' + line);
  }
});

const minutesAgo = m => new Date(NOW - m * 60000).toISOString();
const sniper = (state, check, extra = {}) => ({unit: 'SNIPER 401', state, placement: 'FIELD', source: 'ip_check', publicIp: '10.0.0.1', cameras: 1,
  online: state === 'GREEN' ? 1 : 0, offline: state === 'RED' ? 1 : 0, unknown: state === 'UNKNOWN' ? 1 : 0, observedAt: check.at, directCheck: check, ...extra});
const router = (status, at, source = 'InHand live pull') => ({unitKey: 'Sniper 401', reportedStatus: status, reportedAt: at, reportedSource: source});

test('a reading older than 20 minutes is Unknown, as on the Board, and Reconeyez gets 6 hours', () => {
  assert.equal(boardVerdict(feedUnit('RANGER 007', 'RED', 'FIELD', {observedAt: minutesAgo(19)}), NOW).fs, 'down');
  assert.equal(boardVerdict(feedUnit('RANGER 007', 'RED', 'FIELD', {observedAt: minutesAgo(21)}), NOW).fs, 'unknown');
  assert.equal(boardVerdict(feedUnit('RECON 5', 'RED', 'FIELD', {source: 'reconeyez', observedAt: minutesAgo(300)}), NOW).fs, 'down');
  assert.equal(boardVerdict(feedUnit('RECON 5', 'RED', 'FIELD', {source: 'reconeyez', observedAt: minutesAgo(361)}), NOW).fs, 'unknown');
  // A shop unit keeps the feed's state, and a unit with no placement is Unknown.
  assert.equal(boardVerdict(feedUnit('RANGER 007', 'GREEN', 'SHOP', {observedAt: minutesAgo(600)}), NOW).fs, 'up');
  assert.equal(boardVerdict(feedUnit('RANGER 007', 'RED', null), NOW).fs, 'unknown');
  // One camera of two offline is camera issues; a camera taken off by hand does not count.
  const pair = {cameraList: [{name: 'A', status: 'online'}, {name: 'B', status: 'offline'}]};
  assert.equal(boardVerdict(feedUnit('RANGER 007', 'YELLOW', 'FIELD', {observedAt: minutesAgo(5), ...pair}), NOW).fs, 'issues');
  assert.equal(boardVerdict(feedUnit('RANGER 007', 'YELLOW', 'FIELD', {observedAt: minutesAgo(5), cameraList: [{name: 'A', status: 'online'}, {name: 'B', status: 'offline', removed: true}]}), NOW).fs, 'up');
});

test('the router check: InHand can uphold what the quiet COS check last found, and nothing else', () => {
  const quietUp = {status: 'online', at: minutesAgo(90)}, quietDown = {status: 'offline', at: minutesAgo(90), confirmed: true};
  const by = rows => routersByUnitName(rows);
  assert.deepEqual(boardVerdict(sniper('GREEN', quietUp), NOW, by([router('online', minutesAgo(10))])).fs, 'up');
  assert.equal(boardVerdict(sniper('RED', quietDown), NOW, by([router('offline', minutesAgo(10))])).fs, 'down');
  // Disagreeing, unconfirmed, old, wrong source, older than the check, two routers, or a check quiet over 6 hours: Unknown.
  assert.equal(boardVerdict(sniper('GREEN', quietUp), NOW, by([router('offline', minutesAgo(10))])).fs, 'unknown');
  assert.equal(boardVerdict(sniper('RED', {...quietDown, confirmed: false}), NOW, by([router('offline', minutesAgo(10))])).fs, 'unknown');
  assert.equal(boardVerdict(sniper('GREEN', quietUp), NOW, by([router('online', minutesAgo(50))])).fs, 'unknown');
  assert.equal(boardVerdict(sniper('GREEN', quietUp), NOW, by([router('online', minutesAgo(10), 'COS probe')])).fs, 'unknown');
  assert.equal(boardVerdict(sniper('GREEN', quietUp), NOW, by([router('online', minutesAgo(95))])).fs, 'unknown');
  assert.equal(boardVerdict(sniper('GREEN', quietUp), NOW, by([router('online', minutesAgo(10)), router('online', minutesAgo(10))])).fs, 'unknown');
  assert.equal(boardVerdict(sniper('GREEN', {status: 'online', at: minutesAgo(400)}), NOW, by([router('online', minutesAgo(10))])).fs, 'unknown');
  // A current check always wins over the router.
  assert.equal(boardVerdict(sniper('RED', {status: 'offline', at: minutesAgo(5), confirmed: true}), NOW, by([router('online', minutesAgo(1))])).fs, 'down');
  // Without the router list the unit simply stays Unknown.
  assert.equal(boardVerdict(sniper('GREEN', quietUp), NOW, null).fs, 'unknown');
});

test('the Board links a unit to mHelp by its A# only, never by name (#909)', () => {
  const mh = mhelpRecords(upload);
  // Same name, no A#: identity held, not counted, and mHelp's Ranger 007 is listed as Unknown with no camera link.
  let views = boardViews([feedUnit('RANGER 007', 'RED')], mh, NOW);
  assert.equal(views.find(v => v.k === 'RANGER 007').status, 'notin');
  assert.equal(views.find(v => v.k === 'RANGER 007').identityHold, 'No A# linked in COS.');
  assert.equal(boardCounts(views).down, 0);
  // Two feed units claiming one A#: both held.
  views = boardViews([feedUnit('RANGER 007', 'RED', 'FIELD', {productId: '2271868'}), feedUnit('RANGER 017', 'RED', 'FIELD', {productId: '2271868'})], mh, NOW);
  assert.deepEqual(views.filter(v => !v.mhOnly).map(v => v.status), ['notin', 'notin']);
  // An mHelp row marked missing reads Unknown. One only "to review" still counts when the same A# matches.
  const flagged = mhelpRecords({records: [{...rec('2271868', 'RANGER 007', 'RANGER', 'FIELD'), uploadLifecycle: 'MISSING'},
    {...rec('2285299', 'RANGER 015', 'RANGER', 'FIELD'), binding: {state: 'held', reason: 'identity_conflict'}}]});
  views = boardViews([feedUnit('RANGER 007', 'RED', 'FIELD', {productId: '2271868'}), feedUnit('RANGER 015', 'RED', 'FIELD', {productId: '2285299'})], flagged, NOW);
  assert.deepEqual(views.map(v => [v.status, v.held]), [['unknown', 'Marked missing in mHelp.'], ['down', undefined]]);
  // A shop stand is listed in the shop and never counted as up, down or unknown.
  views = boardViews([], mhelpRecords({records: [rec('1000003', 'Solar Stand 4', 'Solar Stand 72', 'SHOP')]}), NOW);
  assert.equal(views[0].status, 'shop');
  assert.deepEqual(boardCounts(views), {up: 0, down: 0, camera_issues: 0, unknown: 0});
});

test('the camera readings copy is word for word the Board\'s, and a two-vote Up clears a stale Down', () => {
  const block = copy.split('// BEGIN cameraPulse copy\n')[1].split('// END cameraPulse copy')[0];
  const source = readFileSync(new URL('../src/cameraPulse.ts', here), 'utf8');
  for (const start of ['export function mergePulses(', 'export function pulseAnswer(', 'export function pulseUnit(']) assert.ok(block.includes(body(source, start)), start);
  const unit = feedUnit('RANGER 007', 'RED', 'FIELD', {productId: '2271868', publicIp: '10.0.0.2', cameras: 1, offline: 1,
    cameraList: [{name: 'A', status: 'offline', port: 1500}], deviceIds: [7]});
  const row = {id: 7, unit: 'RANGER 007', pid: '2271868', ip: '10.0.0.2', port: 1500, at: new Date(NOW - 30000).toISOString(), direct: true, star: 'online', frameAt: null, misses: 0};
  const status = rows => boardViews([unit], mhelpRecords(upload), NOW, null, rows).find(v => v.k === 'RANGER 007').status;
  assert.equal(status(null), 'down');
  assert.equal(status([row]), 'up');
});
