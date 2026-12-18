// Ask Vision counts down units the way the COS Board does (James, 18 Dec 2026: Vision said more than 4 were
// down while the Fleet board showed 4; Spotter 183 was in the shop in mHelp but in the Field in the camera feed).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as boardCountModule from '../../supabase/functions/cos-ask-vision/boardCount.ts';
const {mhelpRecords, boardViews, boardCounts} = boardCountModule.default ?? boardCountModule;

const here = new URL('.', import.meta.url);
const boardApp = readFileSync(new URL('../src/cosBoard/boardApp.ts', here), 'utf8');
const copy = readFileSync(new URL('../../supabase/functions/cos-ask-vision/boardCount.ts', here), 'utf8');

test('the matching helpers are word for word the Board\'s own', () => {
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
  feedUnit('RANGER 007', 'RED'), feedUnit('RANGER 015', 'RED'), feedUnit('SNIPER 227', 'RED', 'FIELD', {source: 'ip_check'}),
  feedUnit('SPOTTER 269', 'RED'), feedUnit('SPOTTER 183', 'RED'),
  feedUnit('SNIPER 168', 'UNKNOWN', 'FIELD', {source: 'ip_check'}), feedUnit('SNIPER 323', 'UNKNOWN', 'FIELD', {source: 'ip_check'}),
  feedUnit('SPOTTER 999', 'RED'),
];

test('mHelp decides Field or Shop, so a shop unit is never down', () => {
  const views = boardViews(feed, mhelpRecords(upload));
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
  const views = boardViews([feedUnit('SPOTTER 183', 'RED', 'FIELD', {handEdits: {placement: {value: 'FIELD'}}})], mhelpRecords(upload));
  assert.equal(views.find(v => v.k === 'SPOTTER 183').status, 'down');
});

test('without the mHelp list the feed placement is used', () => {
  const counts = boardCounts(boardViews(feed, null));
  assert.equal(counts.down, 6);
});
