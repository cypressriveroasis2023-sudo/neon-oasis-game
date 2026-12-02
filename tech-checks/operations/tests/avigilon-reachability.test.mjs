// Avigilon Snipers and CAM Vs are Up only when the router is online and a fresh
// no-login check of the unit's address succeeded. A stale, missing or failed
// check stays Unknown. It is never Offline. Other families are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {avigilonRouterFor, avigilonStaleLine, cameraFeedCensus, fleetCountsFromCameraFeed, presentAvigilonUnit} from '../src/sharedFleetCounts.ts';
import {groupedUnits} from '../src/cameraStatusFilters.ts';
import {readFileSync} from 'node:fs';
import {CAMERA_FRESH_MS} from '../src/cameraEvidence.ts';
import {boardData, avigilonRouterOnline} from '../src/cosBoard/boardData.ts';
import {ROUTER_FRESHNESS_MS} from '../../supabase/functions/cos-operations-pages/routers.ts';
import {projectIpCheckUnits} from '../shared/otherUnitStatus.ts';

const now = Date.parse('2026-12-01T22:15:00Z');
const at = minutes => new Date(now - minutes * 60 * 1000).toISOString();
const device = (name, extra = {}) => ({
  id: 1, source: '2026_unit_tracker', unit_key: name, device_name: name,
  public_ip: '203.0.113.20', organization: 'AT&T Key st', activation_state: 'active', ...extra,
});
const check = (status, minutesAgo, more = {}) => ({
  camera_device_id: 1, overall_status: status, checked_at: at(minutesAgo),
  confirmed_outage: status === 'offline' && (more.consecutive_failures ?? 1) >= 2,
  consecutive_failures: status === 'online' ? 0 : 1, ...more,
});
const unit = (name, health, extra = {}) => projectIpCheckUnits([device(name, extra)], health ? [health] : [], now)[0];
const router = (unitKey, extra = {}) => ({
  id: 'r-' + unitKey, unitKey, name: unitKey, model: 'IR615', publicIp: null, unitIp: null, port: null, protocol: null,
  probeStatus: 'online', checkedAt: at(3), lastRecoveredAt: null,
  reportedStatus: 'online', reportedAt: at(8), reportedSource: 'InHand live pull',
  savedLatencyMs: null, match: 'exact_name', candidateUnit: null, gps: null, ...extra,
});
const shown = (feed, routers = [router(feed[0].unit)]) =>
  boardData({feed, census: cameraFeedCensus(feed, [], now, undefined, routers), now, routers}).units[0];

test('the board uses the same freshness windows it already uses for cameras and routers', () => {
  assert.equal(CAMERA_FRESH_MS, 20 * 60 * 1000);
  assert.equal(ROUTER_FRESHNESS_MS, 20 * 60 * 1000);
});

test('a Sniper with the router online and a fresh address answer is Up', () => {
  const row = shown([unit('SNIPER 318', check('online', 5))]);
  assert.equal(row.vd, 'up');
  assert.equal(row.s, 'a');
  assert.equal(row.on, 1);
  assert.equal(row.off, 0);
  assert.equal(row.w, undefined);
  assert.equal(row.rs, 'on');
  assert.equal(row.rr, 'on');
});

test('a CAM V is the same kind of unit as a Sniper', () => {
  const row = shown([unit('CAMV 014', check('online', 4))]);
  assert.equal(row.vd, 'up');
  assert.equal(row.s, 'a');
});

test('InHand online is enough when COS has no fresh router probe, and a COS probe online is enough on its own', () => {
  const feed = [unit('SNIPER 318', check('online', 5))];
  const inhandOnly = shown(feed, [router('SNIPER 318', {probeStatus: 'unknown', checkedAt: null})]);
  assert.equal(inhandOnly.vd, 'up');
  assert.equal(inhandOnly.rs, 'un');
  assert.equal(inhandOnly.rr, 'on');
  const probeOnly = shown(feed, [router('SNIPER 318', {reportedStatus: 'unknown', reportedAt: null})]);
  assert.equal(probeOnly.vd, 'up');
  assert.equal(probeOnly.rs, 'on');
});

test('a stale or missing address check stays Unknown even when the router is online', () => {
  for (const health of [check('online', 21), check('online', 60), null]) {
    const row = shown([unit('SNIPER 318', health)]);
    assert.equal(row.vd, 'unknown', JSON.stringify(health));
    assert.equal(row.off, 0);
    assert.equal(row.on, 0);
  }
});

test('a failed address check stays Unknown, not Offline, whether or not the router is online', () => {
  const failed = check('offline', 5, {consecutive_failures: 2, confirmed_outage: true});
  for (const routers of [[router('SNIPER 318')], [router('SNIPER 318', {probeStatus: 'offline', reportedStatus: 'offline'})], []]) {
    const row = shown([unit('SNIPER 318', failed)], routers);
    assert.equal(row.vd, 'unknown');
    assert.equal(row.af, 'miss');
    assert.notEqual(row.vd, 'down');
    assert.equal(row.off, 0);
  }
  const failedUnit = unit('SNIPER 318', failed);
  const presented = presentAvigilonUnit(failedUnit, [router('SNIPER 318')], now);
  assert.equal(presented.state, 'UNKNOWN');
  assert.equal(presented.offline, 0);
  const listed = unit('SNIPER 318', failed);
  listed.cameraList = [{name: 'SNIPER 318 / Cam 1', status: 'offline', atSite: true}];
  const listedRouters = [router('SNIPER 318')];
  const data = boardData({feed: [listed], census: cameraFeedCensus([listed], [], now, undefined, listedRouters), now, routers: listedRouters});
  assert.equal(data.units[0].vd, 'unknown');
  assert.equal(data.cameras['SNIPER 318'][0].st, null);
});

test('a fresh address answer with the router offline or missing stays Unknown', () => {
  const feed = [unit('SNIPER 318', check('online', 5))];
  const offline = shown(feed, [router('SNIPER 318', {probeStatus: 'offline', reportedStatus: 'offline'})]);
  assert.equal(offline.vd, 'unknown');
  assert.equal(offline.af, 'up');
  assert.equal(offline.on, 0);
  assert.equal(offline.off, 0);
  const missing = shown(feed, []);
  assert.equal(missing.vd, 'unknown');
  const staleRouter = shown(feed, [router('SNIPER 318', {checkedAt: at(25), reportedAt: at(25)})]);
  assert.equal(staleRouter.vd, 'unknown');
  assert.equal(avigilonRouterOnline(undefined, now), false);
});

test('a fresh address answer with the router offline is Unknown in the headline and on the board', () => {
  const feed = [unit('SNIPER 318', check('online', 5))];
  const routers = [router('SNIPER 318', {probeStatus: 'offline', reportedStatus: 'offline'})];
  const counts = fleetCountsFromCameraFeed(feed, [], now, undefined, [], routers);
  assert.deepEqual(counts.units, {online: 0, offline: 0, unknown: 1});
  const row = shown(feed, routers);
  assert.equal(row.vd, 'unknown');
  assert.equal(row.af, 'up');
  assert.equal(boardData({feed, census: cameraFeedCensus(feed, [], now, undefined, routers), now, routers}).units[0].vd, counts && 'unknown');
});

test('the address check and the router use the same 20-minute edge', () => {
  const edge = new Date(now - CAMERA_FRESH_MS).toISOString();
  const past = new Date(now - CAMERA_FRESH_MS - 1).toISOString();
  const atEdge = projectIpCheckUnits([device('SNIPER 318')], [{camera_device_id: 1, overall_status: 'online', checked_at: edge, confirmed_outage: false, consecutive_failures: 0}], now)[0];
  const pastEdge = projectIpCheckUnits([device('SNIPER 318')], [{camera_device_id: 1, overall_status: 'online', checked_at: past, confirmed_outage: false, consecutive_failures: 0}], now)[0];
  const onlineRouter = [router('SNIPER 318')];
  assert.equal(shown([atEdge], onlineRouter).vd, 'up');
  assert.equal(shown([pastEdge], onlineRouter).vd, 'unknown');
  assert.equal(fleetCountsFromCameraFeed([atEdge], [], now, undefined, [], onlineRouter).units.online, 1);
  assert.equal(fleetCountsFromCameraFeed([pastEdge], [], now, undefined, [], onlineRouter).units.unknown, 1);
  const freshCheck = [unit('SNIPER 318', check('online', 5))];
  const routerEdge = [router('SNIPER 318', {checkedAt: new Date(now - 20 * 60 * 1000).toISOString(), reportedAt: null, reportedStatus: 'unknown'})];
  const routerPast = [router('SNIPER 318', {checkedAt: new Date(now - 20 * 60 * 1000 - 1).toISOString(), reportedAt: null, reportedStatus: 'unknown'})];
  assert.equal(shown(freshCheck, routerEdge).vd, 'up');
  assert.equal(shown(freshCheck, routerPast).vd, 'unknown');
  assert.equal(fleetCountsFromCameraFeed(freshCheck, [], now, undefined, [], routerPast).units.online, 0);
  assert.equal(fleetCountsFromCameraFeed(freshCheck, [], now, undefined, [], routerPast).units.unknown, 1);
});

test('a Recon unit stays Down when its detectors are offline, with or without a router', () => {
  const recon = {
    unit: 'RII010 - Arcosa', placement: 'FIELD', site: 'Arcosa', siteNamePending: false, state: 'RED',
    cameras: 1, online: 0, offline: 1, unknown: 0, down: [{name: 'CAM 1', status: 'offline'}], onlineInShop: false,
    publicIp: null, observedAt: at(5), source: 'reconeyez',
    cameraList: [{name: 'CAM 1', status: 'offline', atSite: true}],
  };
  const routers = [router('RII010 - Arcosa', {probeStatus: 'offline', reportedStatus: 'offline'})];
  assert.equal(shown([recon], routers).vd, 'down');
  assert.equal(shown([recon], []).vd, 'down');
  assert.equal(fleetCountsFromCameraFeed([recon], [], now, undefined, [], routers).units.offline, 1);
});

test('two routers checked at the same time keep the smaller id on the tile, the card, the headline and Camera status', () => {
  const feed = [unit('SNIPER 318', check('online', 5))];
  const atSame = at(3);
  const offline = router('SNIPER 318', {id: 'a', probeStatus: 'offline', checkedAt: atSame, reportedStatus: 'unknown', reportedAt: null});
  const online = router('SNIPER 318', {id: 'b', probeStatus: 'online', checkedAt: atSame, reportedStatus: 'unknown', reportedAt: null});
  for (const routers of [[online, offline], [offline, online]]) {
    const row = shown(feed, routers);
    assert.equal(avigilonRouterFor(feed[0].unit, routers).id, 'a');
    assert.equal(row.vd, 'unknown');
    assert.equal(row.rs, 'of');
    assert.equal(fleetCountsFromCameraFeed(feed, [], now, undefined, [], routers).units.online, 0);
    assert.equal(presentAvigilonUnit(feed[0], routers, now).state, 'UNKNOWN');
  }
  const keptRouters = [
    router('SNIPER 318', {id: 'b', probeStatus: 'offline', checkedAt: atSame, reportedStatus: 'unknown', reportedAt: null}),
    router('SNIPER 318', {id: 'a', probeStatus: 'online', checkedAt: atSame, reportedStatus: 'unknown', reportedAt: null}),
  ];
  const kept = shown(feed, keptRouters);
  assert.equal(avigilonRouterFor(feed[0].unit, keptRouters).id, 'a');
  assert.equal(kept.vd, 'up');
  assert.equal(kept.rs, 'on');
  assert.equal(fleetCountsFromCameraFeed(feed, [], now, undefined, [], keptRouters).units.online, 1);
  assert.equal(presentAvigilonUnit(feed[0], keptRouters, now).state, 'GREEN');
});

test('a stale address check says how old it is, and an Unknown Sniper stays off the attention list', () => {
  const row = shown([unit('SNIPER 318', check('offline', 40, {consecutive_failures: 2, confirmed_outage: true}))], [router('SNIPER 318')]);
  assert.equal(row.af, 'stale');
  assert.equal(row.vd, 'unknown');
  assert.equal(avigilonStaleLine(row.t * 1000, now), 'Last address check is 40 min old.');
  assert.equal(avigilonStaleLine(now - 3 * 24 * 60 * 60 * 1000, now), 'Last address check is 3 days old.');
  const board = readFileSync(new URL('../src/cosBoard/boardApp.ts', import.meta.url), 'utf8');
  const camera = readFileSync(new URL('../src/FleetCameraStatus.tsx', import.meta.url), 'utf8');
  assert.match(board, /avigilonStaleLine/);
  assert.match(camera, /avigilonStaleLine/);
  const sniper = {unit: 'SNIPER 318', placement: 'FIELD', state: 'UNKNOWN', source: 'ip_check', site: '', address: '', down: [], onlineInShop: false, cameras: 1, online: 0, offline: 0, unknown: 1};
  const spotter = {unit: 'SPOTTER 003', placement: 'FIELD', state: 'RED', source: 'star4live', site: '', address: '', down: [], onlineInShop: false, cameras: 1, online: 0, offline: 1, unknown: 0};
  assert.deepEqual(groupedUnits([sniper, spotter], 'attention', '').map(item => item.unit), ['SPOTTER 003']);
  assert.deepEqual(groupedUnits([sniper], 'field', '').map(item => item.unit), ['SNIPER 318']);
});

test('a shop Sniper is unchanged, and a Star4Live unit stays Down when its cameras are offline', () => {
  const shop = shown([unit('SNIPER 318', check('online', 5), {organization: 'shop'})], []);
  assert.equal(shop.pl, 'shop');
  assert.equal(shop.so, true);
  const star = {
    unit: 'SPOTTER 003', placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'RED',
    cameras: 1, online: 0, offline: 1, unknown: 0, down: [{name: 'Cam 1', status: 'offline'}], onlineInShop: false,
    publicIp: '203.0.113.3', observedAt: at(5), source: 'star4live',
    cameraList: [{name: 'Cam 1', status: 'offline', atSite: true}],
  };
  const row = shown([star], [router('SPOTTER 003')]);
  assert.equal(row.s, 'v');
  assert.equal(row.vd, 'down');
  assert.equal(row.off, 1);
});
