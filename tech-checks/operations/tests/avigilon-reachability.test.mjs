// Avigilon Snipers and CAM Vs are Up only when the router is online and a fresh
// no-login check of the unit's address succeeded. A stale, missing or failed
// check stays Unknown. It is never Offline. Other families are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {avigilonCheckAge, avigilonRouterFor, avigilonStaleLine, cameraFeedCensus, fleetCountsFromCameraFeed, presentAvigilonUnit} from '../src/sharedFleetCounts.ts';
import {avigilonHealthRows, avigilonNotVerified, avigilonRouterPlace, lastAnsweredIso, prepareAvigilonFeed, fieldNeedsAttention, groupedUnits} from '../src/cameraStatusFilters.ts';
import {avigilonUnverifiedTodos, fleetProblems, technicianTodos} from '../src/technicianTodos.ts';
import {countUnits} from '../shared/starUnitStatus.ts';
import {needsYouRows} from '../src/fleetNeedsYou.ts';
import {unitPins, PIN_COLOUR} from '../src/unitStatusPins.ts';
import {readFileSync} from 'node:fs';
import {CAMERA_FRESH_MS} from '../src/cameraEvidence.ts';
import {boardData, avigilonRouterOnline} from '../src/cosBoard/boardData.ts';
import {ROUTER_FRESHNESS_MS} from '../../supabase/functions/cos-operations-pages/routers.ts';
import {projectIpCheckUnits} from '../shared/otherUnitStatus.ts';
import {boardAgo} from '../src/cosBoard/boardApp.ts';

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

test('a stale address check says how old it is, and an Unknown Sniper stays on the field list', () => {
  const row = shown([unit('SNIPER 318', check('offline', 40, {consecutive_failures: 2, confirmed_outage: true}))], [router('SNIPER 318')]);
  assert.equal(row.af, 'stale');
  assert.equal(row.vd, 'unknown');
  assert.equal(row.ac, row.t);
  assert.equal(avigilonStaleLine(row.ac * 1000, now), 'Last address check is 40 min old.');
  assert.equal(avigilonStaleLine(now - 3 * 24 * 60 * 60 * 1000, now), 'Last address check is 72 h old.');
  assert.equal(avigilonCheckAge(now - 47.6 * 60 * 60 * 1000, now), '48 h');
  assert.equal(avigilonCheckAge(now - 20 * 60 * 1000, now), '20 min');
  assert.equal(avigilonCheckAge(now - 20.4 * 60 * 1000, now), '21 min');
  assert.equal(avigilonStaleLine(now - 20.4 * 60 * 1000, now), 'Last address check is 21 min old.');
  assert.equal(avigilonStaleLine(now - 20.01 * 60 * 1000, now), 'Last address check is 21 min old.');
  assert.equal(avigilonCheckAge(now - 20.5 * 60 * 1000, now), '21 min');
  assert.equal(avigilonCheckAge(now - 59 * 60 * 1000, now), '59 min');
  assert.equal(avigilonCheckAge(now - 59.1 * 60 * 1000, now), '1 h');
  assert.equal(avigilonCheckAge(now - 59.5 * 60 * 1000, now), '1 h');
  assert.equal(avigilonCheckAge(now - 61 * 60 * 1000, now), '1 h');
  assert.equal(avigilonCheckAge(now - 90 * 60 * 1000, now), '2 h');
  assert.equal(avigilonCheckAge(now - 167.4 * 60 * 60 * 1000, now), '167 h');
  assert.equal(avigilonCheckAge(now - 167.5 * 60 * 60 * 1000, now), '7 days');
  assert.equal(avigilonCheckAge(now - 167.6 * 60 * 60 * 1000, now), '7 days');
  assert.equal(avigilonCheckAge(now - 168 * 60 * 60 * 1000, now), '7 days');
  const board = readFileSync(new URL('../src/cosBoard/boardApp.ts', import.meta.url), 'utf8');
  const camera = readFileSync(new URL('../src/FleetCameraStatus.tsx', import.meta.url), 'utf8');
  assert.match(board, /avigilonStaleLine/);
  assert.match(camera, /avigilonStaleLine/);
  const sniper = {unit: 'SNIPER 318', placement: 'FIELD', state: 'UNKNOWN', source: 'ip_check', site: '', address: '', down: [], onlineInShop: false, cameras: 1, online: 0, offline: 0, unknown: 1};
  assert.deepEqual(groupedUnits([sniper], 'field', '').map(item => item.unit), ['SNIPER 318']);
});

test('Unknown Avigilon units are their own Not verified group, longest silent first, and they do not raise the Down count', () => {
  const hours = minutes => new Date(now - minutes * 60 * 1000).toISOString();
  const silent = (name, minutesAgo, extra = {}) => ({
    unit: name, placement: 'FIELD', state: 'UNKNOWN', source: 'ip_check', site: 'Yard', address: '',
    down: [], onlineInShop: false, cameras: 1, online: 0, offline: 0, unknown: 1,
    observedAt: hours(minutesAgo), directCheck: {status: 'online', at: hours(minutesAgo), confirmed: false},
    ...extra,
  });
  const quiet = silent('SNIPER 010', 3 * 24 * 60);
  const recent = silent('SNIPER 002', 5 * 60);
  const noRouter = silent('SNIPER 007', 8 * 60);
  const down = {unit: 'SPOTTER 003', placement: 'FIELD', state: 'RED', source: 'star4live', site: 'Yard', address: '', down: [], onlineInShop: false, cameras: 1, online: 0, offline: 1, unknown: 0, observedAt: hours(10)};
  const recon = {unit: 'RII010', placement: 'FIELD', state: 'UNKNOWN', source: 'reconeyez', site: 'Yard', address: '', down: [], onlineInShop: false, cameras: 1, online: 0, offline: 0, unknown: 1, observedAt: hours(30)};
  const units = [recent, noRouter, down, quiet, recon];
  const routers = [router('SNIPER 010', {probeStatus: 'offline'}), router('SNIPER 002', {probeStatus: 'offline'})];
  const place = name => avigilonRouterPlace(name, routers, now);
  assert.equal(fieldNeedsAttention(quiet), true);
  assert.deepEqual(groupedUnits(units, 'attention', '').map(item => item.unit), ['SNIPER 002', 'SNIPER 007', 'SPOTTER 003', 'SNIPER 010', 'RII010']);
  const split = avigilonNotVerified(units, place, now);
  assert.deepEqual(split.router.map(item => item.unit), ['SNIPER 010', 'SNIPER 002']);
  assert.equal(split.router[0].line, 'no answer for 72 h · router not online');
  assert.equal(split.router[1].line, 'no answer for 5 h · router not online');
  assert.deepEqual(split.noRouter.map(item => item.unit), ['SNIPER 007']);
  assert.equal(split.noRouter[0].line, 'no answer for 8 h · no router on record');
  assert.deepEqual(avigilonNotVerified([recon, down], place, now), {failed: [], router: [], noRouter: []});
  const before = countUnits([down, recon]);
  const after = countUnits(units);
  assert.equal(after.field.red, before.field.red);
  assert.equal(after.field.camerasDown, before.field.camerasDown);
  assert.equal(needsYouRows(units).total, needsYouRows([down]).total);
  const outages = technicianTodos({cameras: units.map(item => ({unit: item.unit, placement: item.placement, state: item.state, offline: item.offline, online: item.online, unknown: item.unknown}))});
  assert.equal(outages.filter(item => item.group === 'offline' || item.severity === 'offline').length, 1);
  const attention = avigilonUnverifiedTodos(units, place, now);
  assert.deepEqual(attention.map(item => item.unit), ['SNIPER 010', 'SNIPER 002', 'SNIPER 007']);
  assert.ok(attention.every(item => item.group === 'unverified' && item.severity === 'unverified' && item.kind === 'avigilon_unverified'));
  assert.match(attention.find(item => item.unit === 'SNIPER 007').detail, /no router on record/);
  assert.doesNotMatch(attention.find(item => item.unit === 'SNIPER 010').detail, /Down|Offline/);
  const pin = unitPins([{...quiet, location: {latitude: 29.7, longitude: -95.4, matchedAddress: null, source: 'hand'}}]) .pins[0];
  assert.equal(pin.colour, PIN_COLOUR.UNKNOWN);
  assert.equal(pin.label, 'Not verified');
  assert.notEqual(pin.colour, PIN_COLOUR.RED);
  const starPin = unitPins([{...down, location: {latitude: 29.8, longitude: -95.5, matchedAddress: null, source: 'hand'}}]).pins[0];
  assert.equal(starPin.colour, PIN_COLOUR.RED);
});

test('a fresh answer says it answered, a failed check says so, and a long failure sorts first', () => {
  const stamp = minutes => new Date(now - minutes * 60 * 1000).toISOString();
  const row = (name, status, minutesAgo, extra = {}) => ({
    unit: name, placement: 'FIELD', state: 'UNKNOWN', source: 'ip_check', site: 'Yard', address: '',
    down: [], onlineInShop: false, cameras: 1, online: 0, offline: 0, unknown: 1,
    observedAt: stamp(minutesAgo),
    directCheck: {status, at: stamp(minutesAgo), confirmed: status === 'offline', ...extra},
  });
  const answered = row('SNIPER 004', 'online', 5);
  const noRouter = row('SNIPER 009', 'online', 5);
  const recentFail = row('SNIPER 011', 'offline', 5, {});
  recentFail.lastAnsweredAt = stamp(60);
  const longFail = row('SNIPER 318', 'offline', 5, {});
  longFail.lastAnsweredAt = stamp(3 * 24 * 60);
  const routers = [router('SNIPER 004', {probeStatus: 'offline'}), router('SNIPER 011'), router('SNIPER 318')];
  const place = name => avigilonRouterPlace(name, routers, now);
  const split = avigilonNotVerified([answered, noRouter, recentFail, longFail], place, now);
  assert.deepEqual(split.failed.map(item => item.unit), ['SNIPER 318', 'SNIPER 011']);
  assert.equal(split.failed[0].line, "didn't answer at the last check, 5 min ago · no answer for 72 h");
  assert.equal(split.failed[1].line, "didn't answer at the last check, 5 min ago · no answer for 1 h");
  assert.ok(split.failed[0].silenceMs > split.failed[1].silenceMs);
  assert.deepEqual(split.router.map(item => item.unit), ['SNIPER 004']);
  assert.equal(split.router[0].line, 'answered 5 min ago · router not online');
  assert.deepEqual(split.noRouter.map(item => item.unit), ['SNIPER 009']);
  assert.equal(split.noRouter[0].line, 'answered 5 min ago · no router on record');
  const problems = fleetProblems({
    cameras: [answered, noRouter, longFail].map(item => ({unit: item.unit, placement: 'FIELD', state: 'UNKNOWN', offline: 0})),
    units: [answered, noRouter, longFail],
    unitNow: now,
    unitRouters: routers,
  });
  assert.equal(problems.filter(item => item.group === 'offline').length, 0);
  assert.deepEqual(problems.filter(item => item.group === 'unverified').map(item => item.unit), ['SNIPER 318', 'SNIPER 004', 'SNIPER 009']);
  assert.ok(problems.every(item => !/Down|Offline/.test(item.detail)));
});

test('a fresh failed check keeps an old last answer, and a missing router read is not "no router"', () => {
  const stamp = minutes => new Date(now - minutes * 60 * 1000).toISOString();
  const failed = {
    unit: 'SNIPER 168', placement: 'FIELD', state: 'UNKNOWN', source: 'ip_check', site: 'Yard', address: '',
    down: [], onlineInShop: false, cameras: 1, online: 0, offline: 0, unknown: 1,
    observedAt: stamp(5), directCheck: {status: 'offline', at: stamp(5), confirmed: true},
    lastAnsweredAt: stamp(134 * 60),
  };
  const healthOnly = {
    ...failed, unit: 'SNIPER 227', lastAnsweredAt: undefined,
    directCheck: {status: 'offline', at: stamp(5), confirmed: true},
  };
  const health = [{unit: 'SNIPER 227', serviceEvidence: {lastOnlineAt: stamp(92 * 60)}}];
  assert.equal(lastAnsweredIso(healthOnly, health), stamp(92 * 60));
  const withHealth = {...healthOnly, lastAnsweredAt: lastAnsweredIso(healthOnly, health)};
  const routers = [router('SNIPER 168'), router('SNIPER 227')];
  const place = name => avigilonRouterPlace(name, routers, now);
  const split = avigilonNotVerified([failed, withHealth], place, now);
  assert.deepEqual(split.failed.map(item => item.unit), ['SNIPER 168', 'SNIPER 227']);
  assert.equal(split.failed[0].line, "didn't answer at the last check, 5 min ago · no answer for 134 h");
  assert.equal(split.failed[1].line, "didn't answer at the last check, 5 min ago · no answer for 92 h");
  assert.ok(split.failed[0].silenceMs > 100 * 60 * 60 * 1000, 'ranking uses the last answer, not the 5 min check');
  assert.ok(Math.abs(split.failed[0].silenceMs - 134 * 60 * 60 * 1000) < 1000);
  const unread = avigilonNotVerified([failed], name => avigilonRouterPlace(name, null, now), now);
  assert.equal(unread.noRouter.length, 0);
  assert.match(unread.failed[0].line, /router data unavailable/);
  assert.doesNotMatch(unread.failed[0].line, /no router on record/);
  const blank = {...failed, unit: 'SNIPER 000', lastAnsweredAt: null, directCheck: undefined, observedAt: null};
  assert.equal(avigilonNotVerified([blank], place, now).noRouter[0].line, 'never answered on record · no router on record');
});

test('raw server units, with no lastAnsweredAt, pick up the health summary before the problem list', () => {
  const stamp = minutes => new Date(now - minutes * 60 * 1000).toISOString();
  const answered = {unit: 'SNIPER 004', placement: 'FIELD', state: 'GREEN', source: 'ip_check', site: 'Yard', address: '', down: [], onlineInShop: false, cameras: 1, online: 1, offline: 0, unknown: 0, publicIp: '203.0.113.4', observedAt: stamp(20)};
  const missed = {unit: 'SNIPER 168', placement: 'FIELD', state: 'RED', source: 'ip_check', site: 'Yard', address: '', down: [{name: 'Avigilon check', status: 'offline'}], onlineInShop: false, cameras: 1, online: 0, offline: 1, unknown: 0, publicIp: '203.0.113.168', observedAt: stamp(5)};
  const noRouter = {unit: 'CAMV 013', placement: 'FIELD', state: 'GREEN', source: 'ip_check', site: 'Yard', address: '', down: [], onlineInShop: false, cameras: 1, online: 1, offline: 0, unknown: 0, publicIp: '203.0.113.13', observedAt: stamp(5)};
  const health = [
    {unit: 'SNIPER 004', serviceEvidence: {lastOnlineAt: stamp(20)}},
    {unit: 'SNIPER 168', serviceEvidence: {lastOnlineAt: stamp(134 * 60)}},
    {unit: 'CAMV 013', serviceEvidence: {lastOnlineAt: stamp(5)}},
  ];
  const routers = [router('SNIPER 004', {probeStatus: 'offline'}), router('SNIPER 168', {probeStatus: 'offline'})];
  const presented = prepareAvigilonFeed([answered, missed, noRouter], health, routers, now);
  assert.equal(presented.find(item => item.unit === 'SNIPER 004').lastAnsweredAt, stamp(20));
  assert.equal(presented.find(item => item.unit === 'SNIPER 004').state, 'UNKNOWN');
  assert.equal(presented.find(item => item.unit === 'SNIPER 168').state, 'UNKNOWN');
  assert.equal(presented.find(item => item.unit === 'SNIPER 168').offline, 0);
  const problems = fleetProblems({
    cameras: presented.map(item => ({unit: item.unit, placement: item.placement, state: item.state, offline: item.offline || 0, online: item.online || 0, unknown: item.unknown || 0})),
    units: presented,
    unitNow: now,
    unitRouters: routers,
  });
  assert.equal(problems.filter(item => item.kind === 'camera_offline').length, 0);
  const byUnit = new Map(problems.map(item => [item.unit, item.detail]));
  assert.equal(byUnit.get('SNIPER 004'), 'answered 20 min ago · router not online');
  assert.equal(byUnit.get('SNIPER 168'), "didn't answer at the last check, 5 min ago · no answer for 134 h · router not online");
  assert.equal(byUnit.get('CAMV 013'), 'answered 5 min ago · no router on record');
  const checkOnly = prepareAvigilonFeed([{...missed, observedAt: stamp(5)}], [], routers, now);
  assert.match(avigilonNotVerified(checkOnly, name => avigilonRouterPlace(name, routers, now), now).failed[0].line, /never answered on record/);
});

test('a health summary that has not loaded is not called never answered, and the confirmed flag is kept', () => {
  const stamp = minutes => new Date(now - minutes * 60 * 1000).toISOString();
  const missed = {unit: 'SNIPER 168', placement: 'FIELD', state: 'RED', source: 'ip_check', site: 'Yard', address: '', down: [{name: 'Avigilon check', status: 'offline'}], onlineInShop: false, cameras: 1, online: 0, offline: 1, unknown: 0, publicIp: '203.0.113.168', observedAt: stamp(5)};
  const partial = {...missed, unit: 'SNIPER 227', state: 'YELLOW'};
  const answered = {...missed, unit: 'CAMV 013', state: 'GREEN', online: 1, offline: 0, down: []};
  const routers = [router('SNIPER 168', {probeStatus: 'offline'}), router('SNIPER 227', {probeStatus: 'offline'})];
  const place = name => avigilonRouterPlace(name, routers, now);
  const held = [{unit: 'SNIPER 168', serviceEvidence: {lastOnlineAt: stamp(136 * 60)}}];
  const refreshing = avigilonHealthRows({data: {rows: held}, loading: true, error: ''});
  const loading = avigilonHealthRows({data: null, loading: true, error: ''});
  const failedRead = avigilonHealthRows({data: {rows: held}, loading: false, error: 'Camera Health could not be loaded.'});
  assert.equal(refreshing, held);
  assert.equal(loading, null);
  assert.equal(failedRead, null);
  assert.match(avigilonNotVerified(prepareAvigilonFeed([missed], refreshing, routers, now), place, now).failed[0].line, /no answer for 136 h/);
  for (const health of [loading, failedRead]) {
    const presented = prepareAvigilonFeed([missed], health, routers, now);
    const line = avigilonNotVerified(presented, place, now).failed[0].line;
    assert.match(line, /last answer unavailable/);
    assert.doesNotMatch(line, /never answered on record/);
  }
  const pending = prepareAvigilonFeed([missed, partial, answered], loading, routers, now);
  const pendingLine = avigilonNotVerified(pending, place, now).failed.find(item => item.unit === 'SNIPER 168').line;
  assert.match(pendingLine, /last answer unavailable/);
  assert.doesNotMatch(pendingLine, /never answered on record/);
  assert.equal(pending.find(item => item.unit === 'SNIPER 168').directCheck.confirmed, true);
  assert.equal(pending.find(item => item.unit === 'SNIPER 227').directCheck.confirmed, false);
  assert.equal(pending.find(item => item.unit === 'CAMV 013').directCheck.confirmed, false);
  const answeredLine = avigilonNotVerified(pending, name => avigilonRouterPlace(name, [], now), now).noRouter.find(item => item.unit === 'CAMV 013').line;
  assert.match(answeredLine, /answered 5 min ago/);
  assert.doesNotMatch(answeredLine, /last answer unavailable/);
  const arrived = avigilonHealthRows({data: {rows: [{unit: 'SNIPER 168', serviceEvidence: {lastOnlineAt: stamp(134 * 60)}}]}, loading: false, error: ''});
  assert.match(avigilonNotVerified(prepareAvigilonFeed([missed], arrived, routers, now), place, now).failed[0].line, /no answer for 134 h/);
  const loaded = prepareAvigilonFeed([missed], [], routers, now);
  const loadedLine = avigilonNotVerified(loaded, place, now).failed[0].line;
  assert.match(loadedLine, /never answered on record/);
  assert.doesNotMatch(loadedLine, /last answer unavailable/);
  const kept = prepareAvigilonFeed([
    {...missed, directCheck: {status: 'offline', at: stamp(5), confirmed: false}},
    {...missed, unit: 'SNIPER 302', directCheck: {status: 'offline', at: stamp(5), confirmed: true}},
  ], [], routers, now);
  assert.equal(kept.find(item => item.unit === 'SNIPER 168').directCheck.confirmed, false);
  assert.equal(kept.find(item => item.unit === 'SNIPER 302').directCheck.confirmed, true);
});

test('a raw server feed puts every Not verified Sniper on the list, and none of them as Offline', () => {
  const stamp = minutes => new Date(now - minutes * 60 * 1000).toISOString();
  const raw = (name, state, minutesAgo) => ({
    unit: name, placement: 'FIELD', state, source: 'ip_check', site: 'Yard', address: '',
    down: state === 'RED' ? [{name: 'Avigilon check', status: 'offline'}] : [],
    onlineInShop: false, cameras: 1, online: state === 'GREEN' ? 1 : 0, offline: state === 'RED' ? 1 : 0, unknown: 0,
    publicIp: '203.0.113.20', observedAt: stamp(minutesAgo),
  });
  const missed = [
    ['SNIPER 2 347', null],
    ['SNIPER 227', null],
    ['SNIPER 168', 134 * 60],
    ['SNIPER 302', 40 * 60],
  ];
  const routerOff = [['SNIPER 318', 8], ['SNIPER 335', 3]];
  const noRouter = ['CAMV 013', 'SNIPER 334', 'SNIPER 179', 'SNIPER 308', 'SNIPER 304', 'SNIPER 331', 'SNIPER 320', 'SNIPER 228', 'SNIPER 324'];
  const up = raw('SNIPER 001', 'GREEN', 4);
  const star = {unit: 'SPOTTER 003', placement: 'FIELD', state: 'RED', source: 'star4live', site: 'Yard', address: '', down: [{name: 'Cam 1', status: 'offline'}], onlineInShop: false, cameras: 1, online: 0, offline: 1, unknown: 0, observedAt: stamp(10)};
  const units = [
    ...missed.map(([name]) => raw(name, 'RED', 5)),
    ...routerOff.map(([name, minutesAgo]) => raw(name, 'GREEN', minutesAgo)),
    ...noRouter.map((name, index) => raw(name, 'GREEN', 9 - index)),
    up,
    star,
  ];
  const health = [
    ...missed.filter(([, age]) => age).map(([name, age]) => ({unit: name, serviceEvidence: {lastOnlineAt: stamp(age)}})),
    ...routerOff.map(([name, age]) => ({unit: name, serviceEvidence: {lastOnlineAt: stamp(age)}})),
    ...noRouter.map((name, index) => ({unit: name, serviceEvidence: {lastOnlineAt: stamp(9 - index)}})),
    {unit: 'SNIPER 001', serviceEvidence: {lastOnlineAt: stamp(4)}},
  ];
  const routers = [
    ...missed.map(([name]) => router(name, {probeStatus: 'offline'})),
    ...routerOff.map(([name]) => router(name, {probeStatus: 'offline'})),
    router('SNIPER 001'),
  ];
  const presented = prepareAvigilonFeed(units, health, routers, now);
  assert.equal(presented.find(item => item.unit === 'SNIPER 2 347').state, 'UNKNOWN');
  assert.equal(presented.find(item => item.unit === 'SNIPER 335').state, 'UNKNOWN');
  assert.equal(presented.find(item => item.unit === 'CAMV 013').state, 'UNKNOWN');
  assert.equal(presented.find(item => item.unit === 'SNIPER 001').state, 'GREEN');
  assert.equal(presented.find(item => item.unit === 'SPOTTER 003').state, 'RED');
  const split = avigilonNotVerified(presented, name => avigilonRouterPlace(name, routers, now), now);
  const order = [...split.failed, ...split.router, ...split.noRouter].map(item => item.unit);
  assert.deepEqual(order, [
    'SNIPER 2 347', 'SNIPER 227', 'SNIPER 168', 'SNIPER 302', 'SNIPER 318', 'SNIPER 335',
    ...noRouter,
  ]);
  assert.equal(order.length, missed.length + routerOff.length + noRouter.length);
  const problems = fleetProblems({
    cameras: presented.map(item => ({unit: item.unit, placement: item.placement, state: item.state, offline: item.offline || 0, online: item.online || 0, unknown: item.unknown || 0})),
    units: presented,
    unitNow: now,
    unitRouters: routers,
  });
  assert.deepEqual(problems.filter(item => item.kind === 'avigilon_unverified').map(item => item.unit), order);
  assert.deepEqual(problems.filter(item => item.kind === 'camera_offline').map(item => item.unit), ['SPOTTER 003']);
  const skipped = avigilonNotVerified(units, name => avigilonRouterPlace(name, routers, now), now);
  assert.ok([...skipped.failed, ...skipped.router, ...skipped.noRouter].length < order.length, 'raw rows that are not already Unknown drop out');
});

test('Star4Live keeps the board age line it had before the Avigilon clock', () => {
  const nowSec = now / 1000;
  const back = minutes => nowSec - minutes * 60;
  assert.equal(boardAgo(back(20.4), nowSec), '20 min');
  assert.equal(boardAgo(back(20.5), nowSec), '21 min');
  assert.equal(boardAgo(back(59), nowSec), '59 min');
  assert.equal(boardAgo(back(61), nowSec), '1 h');
  assert.equal(boardAgo(back(90), nowSec), '2 h');
  assert.equal(boardAgo(back(24 * 60), nowSec), '24 h');
  assert.equal(boardAgo(back(47.6 * 60), nowSec), '2 days');
  assert.equal(boardAgo(back(48 * 60), nowSec), '2 days');
  assert.equal(boardAgo(back(72 * 60), nowSec), '3 days');
  assert.equal(avigilonCheckAge(now - 47.6 * 60 * 60 * 1000, now), '48 h');
  assert.equal(avigilonCheckAge(now - 72 * 60 * 60 * 1000, now), '72 h');
  const historical = (sec, nowSec) => {
    const m = Math.max(0, Math.round(((nowSec || Date.now() / 1000) - sec) / 60));
    if (m < 60) return m + ' min';
    const hr = Math.round(m / 60);
    if (hr < 48) return hr + ' h';
    return Math.round(hr / 24) + ' days';
  };
  for (const minutes of [0, 1, 20, 20.4, 20.5, 59, 59.6, 61, 90, 24 * 60, 47.6 * 60, 48 * 60, 72 * 60, 136 * 60]) {
    assert.equal(boardAgo(back(minutes), nowSec), historical(back(minutes), nowSec), minutes + ' min');
  }
  const board = readFileSync(new URL('../src/cosBoard/boardApp.ts', import.meta.url), 'utf8');
  assert.match(board, /function ago\(sec, nowSec\)\{ return boardAgo\(sec, nowSec\); \}/);
  assert.doesNotMatch(board, /function ago\(sec, nowSec\)\{ return avigilonCheckAge/);
  assert.match(board, /Star4Live read ", h\("b",\{text:when\(S\.meta\.v\)\}\), " · "\+ago\(S\.meta\.v\)\+" ago"/);
  assert.match(board, /"Star4Live read ", h\("b",\{text:when\(at\)\}\), " · "\+ago\(at\)\+" ago"/);
  assert.doesNotMatch(board, /Star4Live read[\s\S]{0,120}avigilonCheckAge/);
});

test('a refresh keeps the health rows, and a failed read does not, on the Fleet path', () => {
  const stamp = minutes => new Date(now - minutes * 60 * 1000).toISOString();
  const missed = {unit: 'SNIPER 168', placement: 'FIELD', state: 'RED', source: 'ip_check', site: 'Yard', address: '', down: [{name: 'Avigilon check', status: 'offline'}], onlineInShop: false, cameras: 1, online: 0, offline: 1, unknown: 0, publicIp: '203.0.113.168', observedAt: stamp(5)};
  const rows = [{unit: 'SNIPER 168', serviceEvidence: {lastOnlineAt: stamp(136 * 60)}}];
  const routers = [router('SNIPER 168', {probeStatus: 'offline'})];
  const place = name => avigilonRouterPlace(name, routers, now);
  const line = health => avigilonNotVerified(prepareAvigilonFeed([missed], health, routers, now), place, now).failed[0].line;
  const refreshing = avigilonHealthRows({data: {rows}, loading: true, error: ''});
  assert.equal(refreshing, rows);
  assert.match(line(refreshing), /no answer for 136 h/);
  assert.doesNotMatch(line(refreshing), /last answer unavailable/);
  const errored = avigilonHealthRows({data: {rows}, loading: true, error: 'Camera Health could not be loaded.'});
  assert.equal(errored, null);
  assert.match(line(errored), /last answer unavailable/);
  assert.doesNotMatch(line(errored), /never answered on record/);
  const cold = avigilonHealthRows({data: null, loading: true, error: ''});
  assert.equal(cold, null);
  assert.match(line(cold), /last answer unavailable/);
  const dash = readFileSync(new URL('../src/FleetDashboard.tsx', import.meta.url), 'utf8');
  assert.match(dash, /const healthRows=avigilonHealthRows\(cameras\);/);
  assert.match(dash, /prepareAvigilonFeed\(cameraUnits, healthRows,/);
  assert.doesNotMatch(dash, /prepareAvigilonFeed\(cameraUnits, cameras\.data\?\.rows/);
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
