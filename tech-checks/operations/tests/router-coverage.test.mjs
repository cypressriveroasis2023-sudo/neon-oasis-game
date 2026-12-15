import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRouterDetails} from '../src/routerDetails.ts';
import {routerCoverage, coverageCounts, coverageMatches} from '../src/routerCoverage.ts';
import {routerWork} from '../src/routerWork.ts';

const now = Date.parse('2026-12-15T12:00:00-06:00');
const at = new Date(now - 30*60*1000).toISOString();
const field = (productId, unit, extra = {}) => ({productId, label: unit, unit, placement: 'FIELD', ...extra});
const online = (unit, serial, extra = {}) => ({unit, serial, at, status: 'online', ...extra});
const read = (inventory, routers, legacy = []) => {
  const details = parseRouterDetails({inventory, routers, unmatched: [], units: []});
  const rows = routerCoverage(legacy, new Map(), details, now);
  const work = routerWork(rows.map(row => ({unit: row.unitKey, state: row.reading.state, blocked: !!row.note})), details, now);
  return {rows, summary: coverageCounts(rows), work};
};

test('one row per Product ID, even when the map name differs, the serial is missing, or shop is offline', () => {
  const {rows, summary, work} = read([
    field('10', 'SOLARSPOTTER 047', {label: 'Solar Spotter 047HDC2'}),
    field('11', 'HELIOS 003'), field('12', 'RANGER 001'), field('13', 'SHOP 020', {placement: 'SHOP'}),
    field('14', undefined, {label: 'UNASSIGNED 010', issue: 'Check the Product ID.'}), field('15', 'NO SERIAL'),
  ], [
    online('SolarSpotter   047', 'RF100000'), online('HELIOS 003', 'RF110000'),
    online('RANGER 001', 'RF120000', {status: 'offline'}), online('SHOP 020', 'RF130000', {status: 'offline'}),
    online('UNASSIGNED 010', 'RF140000'),
  ], [{unitKey: 'SOLARSPOTTER 047', match: 'unmatched'}]);
  assert.deepEqual(summary, {field: 5, online: 2, offline: 1, unknown: 2, in_shop: 1, unassigned: 1, review: 2});
  assert.deepEqual(work.map(j => j.units), [['RANGER 001']]);
  const select = (filter, query = '') => rows.filter(row => coverageMatches(row, filter, query));
  for (const query of ['Solar Spotter 047HDC2', 'SOLARSPOTTER 047', 'a#10', 'rf100000']) {
    assert.deepEqual(select('online', query).map(r => r.productId), ['10']);
  }
  assert.equal(select('field').length, 5);
  assert.equal(select('needs_link').length, 2);
  assert.equal(select('unassigned')[0].serial, 'RF140000');
  assert.equal(select('unknown', 'A#14')[0].serial, undefined, 'display label cannot claim a router');
  assert.match(select('needs_link', 'A#15')[0].note, /No InHand serial/);
});

test('wrong-unit, duplicate and held links give no green or outage, weak signal, or address-change advice', () => {
  const units = ['A','B','C','D','E'];
  const {summary, work, rows} = read(units.map((key,i) => field(String(i), key, i === 2 ? {issue: 'Held for review'} : {})), [
    online('A','RF100000',{linkDoubt: 'B', cosDiffers: true, sig: {rsrp: -115}}),
    online('B','RF200000',{status:'offline', linkDoubt:'A'}),
    online('C','RF300000',{status:'offline'}),
    online('D','RF400000'), online('E','rf400000'),
  ]);
  assert.equal(summary.unknown, 5);
  assert.equal(summary.review, 5);
  assert.deepEqual(work.map(j => j.key), ['link']);
  assert.match(rows[0].note, /matches B/);
  assert.match(rows[2].note, /Held/);
  assert.match(rows[4].note, /assigned more than once/);
});

test('a stale, future or absent reading stays Unknown even if the older source says online', () => {
  const {summary, work} = read(['A','B','C'].map((k,i) => field(String(i), k)), [
    online('A', 'RF100000', {at: new Date(now+1).toISOString()}),
    online('B', 'RF200000', {at: new Date(now-75*60000-1).toISOString(), status:'offline'}),
    online('C', 'RF300000', {at: undefined}),
  ], [{unitKey: 'A', reportedStatus: 'online', reportedAt: at, match: 'exact_name'}]);
  assert.equal(summary.unknown, 3);
  assert.equal(summary.review, 0);
  assert.deepEqual(work, []);
});

test('the restricted view still requires a resolved exact placement and has no serial or Product ID', () => {
  const legacy = [{id:'test', unitKey:'B', candidateUnit:{id:'m'}, match:'exact_name',
    reportedStatus:'online', reportedAt:at, reportedSource:'InHand live pull'}];
  const restricted = routerCoverage(legacy, new Map([['m','field']]), null, now);
  assert.equal(restricted[0].reading.state, 'online');
  assert.equal(restricted[0].serial, undefined);
  assert.equal(restricted[0].productId, undefined);
  assert.equal(routerCoverage(legacy, new Map(), null, now)[0].reading.state, 'unknown');
});
