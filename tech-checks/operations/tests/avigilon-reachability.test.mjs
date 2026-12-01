// Avigilon Snipers and CAM Vs are Up only when the router is online and a fresh
// no-login check of the unit's address succeeded. A stale, missing or failed
// check stays Unknown. It is never Offline. Other families are unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cameraFeedCensus} from '../src/sharedFleetCounts.ts';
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
  boardData({feed, census: cameraFeedCensus(feed, [], now), now, routers}).units[0];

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
    assert.notEqual(row.vd, 'down');
    assert.equal(row.off, 0);
  }
  const listed = unit('SNIPER 318', failed);
  listed.cameraList = [{name: 'SNIPER 318 / Cam 1', status: 'offline', atSite: true}];
  const data = boardData({feed: [listed], census: cameraFeedCensus([listed], [], now), now, routers: [router('SNIPER 318')]});
  assert.equal(data.units[0].vd, 'unknown');
  assert.equal(data.cameras['SNIPER 318'][0].st, null);
});

test('a fresh address answer with the router offline or missing stays Unknown', () => {
  const feed = [unit('SNIPER 318', check('online', 5))];
  const offline = shown(feed, [router('SNIPER 318', {probeStatus: 'offline', reportedStatus: 'offline'})]);
  assert.equal(offline.vd, 'unknown');
  assert.equal(offline.on, 1, 'the address answer is still on the card');
  assert.equal(offline.off, 0);
  const missing = shown(feed, []);
  assert.equal(missing.vd, 'unknown');
  const staleRouter = shown(feed, [router('SNIPER 318', {checkedAt: at(25), reportedAt: at(25)})]);
  assert.equal(staleRouter.vd, 'unknown');
  assert.equal(avigilonRouterOnline(undefined, now), false);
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
