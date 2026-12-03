import test from 'node:test';
import assert from 'node:assert/strict';
import {assignProbes, camerasOnUnit, liveCameraCard, probeTargets, providerCameras, unitCheckPath} from '../src/liveCameraCheck.ts';
import {boardData} from '../src/cosBoard/boardData.ts';
import {cameraFeedCensus, cameraFeedClock} from '../src/sharedFleetCounts.ts';

const now = Date.parse('2026-12-03T16:45:00Z');
const fresh = new Date(now - 5 * 60 * 1000).toISOString();
const cam = (name, probe, provider = 'online', providerLabel = 'Star4Live', port = 1600) =>
  ({name, port, provider, providerLabel, probe});

test('router online and every camera answering is Online, naming none of them as down', () => {
  const card = liveCameraCard({router: 'online', cameras: [
    cam('Helios 006 / Cam 001', 'answering', 'online', 'Star4Live', 1400),
    cam('Helios 006 / Cam 002', 'answering', 'online', 'Star4Live', 1500),
    cam('Helios 006 / PTZ 003 & 004', 'answering', 'online', 'Star4Live', 1600),
  ]});
  assert.equal(card.tone, 'up');
  assert.equal(card.detail, 'Router online · 3 of 3 cameras answering');
  assert.deepEqual(card.lines.map(line => [line.name, line.state, line.label]), [
    ['Helios 006 / Cam 001', 'answering', 'Answering'],
    ['Helios 006 / Cam 002', 'answering', 'Answering'],
    ['Helios 006 / PTZ 003 & 004', 'answering', 'Answering'],
  ]);
  assert.doesNotMatch(card.detail, /Offline|not answering|unknown/i);
});

test('one camera not answering is Check, and names that camera, unless a source says offline', () => {
  const card = liveCameraCard({router: 'online', cameras: [
    cam('Helios 006 / Cam 002', 'answering', 'online', 'Star4Live', 1500),
    cam('Helios 006 / PTZ 003 & 004', 'answering', 'online', 'Star4Live', 1600),
    cam('Helios 006 / Cam 001', 'not_answering', 'online', 'Star4Live', 1400),
  ]});
  assert.equal(card.tone, 'check');
  assert.equal(card.detail, 'Router online · 2 of 3 cameras answering · Cam 001 not answering');
  assert.equal(card.lines.find(line => line.short === 'Cam 001').label, 'Not answering');
  assert.doesNotMatch(card.detail, /Offline/);
  const confirmed = liveCameraCard({router: 'online', cameras: [
    cam('Helios 006 / Cam 002', 'answering', 'online', 'Star4Live', 1500),
    cam('Helios 006 / Cam 001', 'not_answering', 'offline', 'Star4Live', 1400),
  ]});
  assert.equal(confirmed.tone, 'problem');
  assert.match(confirmed.detail, /Cam 001 offline \(Star4Live\)/);
});

test('an unknown or offline router is Check, not Online, when the cameras answered', () => {
  const cameras = [cam('Helios 006 / Cam 001', 'answering', 'online', 'Star4Live', 1400)];
  const unknown = liveCameraCard({router: 'unknown', cameras});
  const offline = liveCameraCard({router: 'offline', cameras});
  assert.equal(unknown.tone, 'check');
  assert.match(unknown.detail, /Router not confirmed/);
  assert.equal(offline.tone, 'check');
  assert.match(offline.detail, /Router offline/);
  assert.doesNotMatch(unknown.detail + offline.detail, /Offline · /);
});

test('three device records that share one port set are probed once and mapped to each camera', () => {
  const ports = [1400, 1500, 1600, 1700, 1900, 80, 443, 554, 8000, 8080, 8443, 9000, 5544, 1554, 2554, 3554, 4554, 5554];
  const records = [11, 12, 13].map(id => ({id: String(id), publicIp: '203.0.113.10', ports}));
  const targets = probeTargets(records);
  assert.equal(targets.length, 1);
  assert.deepEqual(targets[0].ports, [...ports].sort((left, right) => left - right));
  const outcome = targets[0].ports.map(port => ({port, reachable: port !== 1400}));
  const shared = [outcome, outcome, outcome].map(ports => ({ports: targets[0].ports, outcome: ports}));
  const cameras = [
    {name: 'Helios 006 / Cam 001', port: 1400},
    {name: 'Helios 006 / Cam 002', port: 1500},
    {name: 'Helios 006 / PTZ 003 & 004', port: 1600},
  ];
  assert.deepEqual(assignProbes(cameras, shared), ['not_answering', 'answering', 'answering']);
  const card = liveCameraCard({router: 'online', cameras: cameras.map((camera, index) => ({
    ...camera, provider: index === 0 ? 'offline' : 'online', providerLabel: 'Star4Live',
    probe: assignProbes(cameras, shared)[index],
  }))});
  assert.equal(card.tone, 'problem');
  assert.match(card.detail, /Cam 001 offline \(Star4Live\)/);
});

test('a camera probe error is Unknown, never Offline', () => {
  const card = liveCameraCard({router: 'online', cameras: [
    cam('Helios 006 / Cam 002', 'answering'),
    cam('Helios 006 / Cam 001', 'error', null, null, 1400),
  ]});
  const failed = card.lines.find(line => line.short === 'Cam 001');
  assert.equal(failed.state, 'unknown');
  assert.equal(failed.label, 'Unknown');
  assert.equal(card.tone, 'check');
  assert.match(card.detail, /Cam 001 unknown/);
  assert.doesNotMatch(card.detail, /Offline/);
  assert.doesNotMatch(failed.label, /Offline/);
});

test('Star4Live offline stays Offline with its source, and a shared port that answers does not clear it', () => {
  const card = liveCameraCard({router: 'online', cameras: [
    cam('Helios 006 / PTZ 003 & 004', 'answering', 'online', 'Star4Live', 1600),
    cam('Helios 006 / Cam 001', 'answering', 'offline', 'Star4Live', 1400),
  ]});
  assert.equal(card.tone, 'problem');
  const down = card.lines.find(line => line.short === 'Cam 001');
  assert.equal(down.state, 'offline');
  assert.equal(down.label, 'Offline · Star4Live');
  assert.match(card.detail, /Cam 001 offline \(Star4Live\)/);
  assert.equal(card.lines.find(line => line.short === 'PTZ 003 & 004').state, 'answering');
});

test('a port that does not answer is not answering, and a probe error is not offline', () => {
  const [silent, broken, up, missed] = assignProbes(
    [{port: 1400}, {port: 1500}, {port: 1600}, {port: 1700}],
    [
      {ports: [1400, 1600], outcome: [{port: 1400, reachable: false}, {port: 1600, reachable: true}]},
      {ports: [1500], outcome: 'error'},
    ],
  );
  assert.deepEqual([silent, broken, up, missed], ['not_answering', 'error', 'answering', 'none']);
});

test('each camera keeps its own status, and a camera missing from the list is shown', () => {
  const listed = camerasOnUnit({
    source: 'star4live',
    cameraList: [{name: 'Helios 006 / PTZ 003 & 004', status: 'online', atSite: true, port: 1600}],
    down: [{name: 'Helios 006 / Cam 001', status: 'offline'}],
  });
  assert.deepEqual(listed.map(camera => [camera.name, camera.status, camera.onUnit, camera.port]), [
    ['Helios 006 / PTZ 003 & 004', 'online', true, 1600],
    ['Helios 006 / Cam 001', 'offline', true, null],
  ]);
  const fromHealth = providerCameras([
    {unit: 'Helios 006', name: 'Helios 006 / Cam 002', evidence: {kind: 'provider', status: 'online'}},
    {unit: 'Helios 006', name: 'Helios 006', evidence: {kind: 'service_port', status: 'online'}},
  ], 'HELIOS 006');
  assert.deepEqual(fromHealth, [{name: 'Helios 006 / Cam 002', status: 'online'}]);
  const feed = [{
    unit: 'HELIOS 006', placement: 'FIELD', site: 'Fixture yard', siteNamePending: false, state: 'YELLOW',
    cameras: 2, online: 1, offline: 1, unknown: 0, down: [{name: 'Helios 006 / Cam 001', status: 'offline'}],
    onlineInShop: false, publicIp: null, observedAt: fresh, source: 'star4live',
    cameraList: [{name: 'Helios 006 / PTZ 003 & 004', status: 'online', atSite: true, port: 1600}],
  }];
  const health = [{id: '91', name: 'Helios 006 / Cam 002', unit: 'Helios 006', status: 'online', evidence: {kind: 'provider', source: 'Star4Live', status: 'online', observedAt: fresh, lastOnlineAt: fresh}}];
  const data = boardData({feed, census: cameraFeedCensus(feed, [], now), now: cameraFeedClock(feed, now), health});
  assert.deepEqual(data.cameras['HELIOS 006'].map(camera => [camera.name, camera.st, camera.p || null]), [
    ['Helios 006 / PTZ 003 & 004', 1, 1600],
    ['Helios 006 / Cam 001', 0, null],
    ['Helios 006 / Cam 002', 1, null],
  ]);
});

test('an Avigilon unit does not grow a camera from its unit-level down line', () => {
  const listed = camerasOnUnit({
    source: 'ip_check',
    cameraList: [],
    down: [{name: 'Avigilon check', status: 'offline'}],
  });
  assert.deepEqual(listed, []);
  assert.equal(unitCheckPath('ip_check', 0), 'avigilon');
});

test('a repeated camera name is one row, and a unit with no listed camera is not the Avigilon fallback', () => {
  const listed = camerasOnUnit({
    source: 'star4live',
    cameraList: [{name: 'Helios 006 / Cam 001', status: 'online', atSite: true, port: 1400}],
    down: [{name: 'Cam 001', status: 'offline'}],
  });
  assert.deepEqual(listed.map(camera => [camera.name, camera.status, camera.port]), [
    ['Helios 006 / Cam 001', 'offline', 1400],
  ]);
  assert.equal(unitCheckPath('star4live', 0), 'unlisted');
  assert.equal(unitCheckPath('reconeyez', 0), 'unlisted');
  assert.equal(unitCheckPath('star4live', 2), 'cameras');
});

test('a camera named both down and away stays away and is not a probe target', () => {
  const listed = camerasOnUnit({
    source: 'star4live',
    cameraList: [{name: 'Helios 006 / Cam 001', status: 'offline', atSite: true, port: 1400}],
    down: [{name: 'Helios 006 / Cam 001', status: 'offline'}],
    awayFromSite: [{name: 'Cam 001', status: 'offline'}],
  });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].away, true);
  assert.equal(listed[0].onUnit, false);
  assert.equal(listed[0].port, 1400);
  const onUnit = listed.filter(camera => camera.onUnit);
  assert.equal(onUnit.length, 0);
});

test('a shop unit and a camera that is away are not red Offline', () => {
  const feed = [{
    unit: 'HELIOS 020', placement: 'SHOP', site: null, siteNamePending: false, state: 'RED',
    cameras: 1, online: 0, offline: 1, unknown: 0, down: [{name: 'Helios 020 / Cam 001', status: 'offline'}],
    onlineInShop: false, publicIp: null, observedAt: fresh, source: 'star4live',
    cameraList: [{name: 'Helios 020 / Cam 001', status: 'offline', atSite: true}],
  }];
  const data = boardData({feed, census: cameraFeedCensus(feed, [], now), now: cameraFeedClock(feed, now)});
  assert.equal(data.cameras['HELIOS 020'][0].st, null);
  assert.equal(data.cameras['HELIOS 020'][0].type, 'In the shop');
});
