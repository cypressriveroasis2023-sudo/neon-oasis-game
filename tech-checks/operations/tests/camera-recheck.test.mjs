// Camera Recheck (James, 16 Dec 2026: "Why am I still seeing things offline when I can get to it from the web link on
// COS? There has to be a way to make this to where I can press a button and fix it."). Helios 015 Cam 001 answered on
// port 1400 for two days while Star4Live called it offline. The card weighs COS's own port check, Recheck asks again now.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {camState, portKey, recheckLine, PORT_FRESH_MS} from '../src/cosBoard/boardRecheck.ts';
import {parsePortChecks, parseLiveCheck, readPortChecks, recheckUnit} from '../src/cameraRecheck.ts';
import {cameraChecks, quickStatus, starBySerial, starQuery, verdict} from '../../supabase/functions/cos-camera-recheck/recheck.ts';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const when = s => new Date(s * 1000).toISOString().slice(11, 16);
const NOW = Date.parse('2026-12-16T16:20:00Z');
const port = (over = {}) => ({id: 3322, unit: 'HELIOS 015', name: 'Helios 015 Cam 001', port: 1400, star: 'offline', starOnlineAt: '2026-12-14T20:48:09Z', open: true, at: '2026-12-16T16:16:03Z', ...over});

test('a fresh open port lifts Star4Live Offline to Reachable, and says why', () => {
  const s = camState({st: 0, p: 1400}, port(), null, null, NOW, when);
  assert.equal(s.status, 'Reachable'); assert.equal(s.tone, 'warn');
  assert.match(s.note, /answered on port 1400 at 16:16.*Star4Live says offline since 20:48.*cloud link is down, not the camera/);
});

test('a port check never overrules Star4Live Online, and never counts when old, closed or missing', () => {
  assert.equal(camState({st: 1, p: 1400}, port({open: false}), null, null, NOW, when).status, 'Online');
  assert.equal(camState({st: 0, p: 1400}, port({open: false}), null, null, NOW, when).status, 'Offline');
  assert.equal(camState({st: 0, p: 1400}, port({at: new Date(NOW - PORT_FRESH_MS - 1000).toISOString()}), null, null, NOW, when).status, 'Offline');
  assert.equal(camState({st: 0, p: 1400}, null, null, null, NOW, when).status, 'Offline');
  assert.equal(camState({st: null, p: 1400}, port(), null, null, NOW, when).status, 'No reading');
});

test('a live Recheck wins and is said plainly', () => {
  const live = {id: 3322, name: 'x', port: 1400, open: true, web: 200, star: 'offline', starLive: true, starOnlineAt: '2026-12-14T20:48:09Z', verdict: 'reachable'};
  const r = camState({st: 0, p: 1400}, null, live, '2026-12-16T16:22:00Z', NOW, when);
  assert.equal(r.status, 'Reachable'); assert.match(r.note, /at 16:22, but Star4Live still says offline since 20:48/);
  assert.equal(camState({st: 0, p: 1400}, port(), {...live, verdict: 'online', star: 'online'}, '2026-12-16T16:22:00Z', NOW, when).status, 'Online');
  const off = camState({st: 1, p: 1400}, port(), {...live, open: false, web: null, verdict: 'offline'}, '2026-12-16T16:22:00Z', NOW, when);
  assert.equal(off.status, 'Offline'); assert.match(off.note, /No answer on port 1400/);
  assert.match(recheckLine({unit: 'HELIOS 015', checkedAt: '2026-12-16T16:22:00Z', starRead: false, cameras: [live, {...live, verdict: 'online'}]}, when),
    /^Checked 16:22: 1 online, 1 reachable with Star4Live down\. Star4Live could not be read just now/);
  assert.equal(portKey(' Helios  015 ', 1400), 'HELIOS 015|1400');
});

test('the server keeps only Star4Live cameras on a known camera port of a public address', () => {
  const d = (over = {}) => ({id: 1, unit_key: 'HELIOS 015', device_name: 'Cam', public_ip: '38.246.195.72', device_serial: 'S1', source_status: 'offline', source_last_seen_at: '2026-12-16T16:20:05Z', last_online_at: '2026-12-14T20:48:09Z', last_probe_online_at: null, monitoring_enabled: true, activation_state: 'active', source: 'vigilant_control_center', source_metadata: {localIp: '192.168.10.14'}, ...over});
  const rows = cameraChecks([d(), d({id: 2, source_metadata: {localIp: '192.168.10.99'}}), d({id: 3, public_ip: '192.168.1.5'}), d({id: 4, source: 'reconeyez'}), d({id: 5, activation_state: 'deactivated'}), d({id: 6, source_metadata: {localIp: '192.168.10.16'}})],
    [{camera_device_id: 1, checked_at: '2026-12-16T16:16:03Z', port_status: {'1400': {online: true, latency_ms: 82}}}]);
  assert.deepEqual(rows.map(r => [r.id, r.port, r.open]), [[1, 1400, true], [6, 1600, null]]);
  assert.equal(rows[0].ms, 82); assert.equal(rows[1].at, null);
  // The time the port answered is the sweep's probe time, never checked_at (which job 13 sets to Star4Live's time).
  assert.equal(rows[0].at, null);
  const probed = cameraChecks([d({last_probe_online_at: '2026-12-16T17:01:03Z'})], [{camera_device_id: 1, checked_at: '2026-12-16T16:48:10Z', port_status: {'1400': {online: true}}}]);
  assert.equal(probed[0].at, '2026-12-16T17:01:03.000Z');
  const closed = cameraChecks([d({last_probe_online_at: '2026-12-16T17:01:03Z'})], [{camera_device_id: 1, checked_at: '2026-12-16T16:48:10Z', port_status: {'1400': {online: false}}}]);
  assert.deepEqual([closed[0].open, closed[0].at], [false, null]);
});

test('Star4Live answers are by serial, and a split answer is unknown', () => {
  const m = starBySerial([{deviceSerial: 'A', status: 1}, {deviceSerial: 'b', status: 0}, {deviceSerial: 'C', status: 1}, {deviceSerial: 'C', status: 0}, {deviceSerial: 'Z', status: 1}], ['a', 'B', 'c']);
  assert.deepEqual([...m.entries()].sort(), [['a', 'online'], ['b', 'offline'], ['c', 'unknown']]);
  assert.equal(starQuery('HELIOS 015'), '015'); assert.equal(starQuery('SOLAR SPOTTER 9'), '009'); assert.equal(starQuery('SPOTTER'), null);
  assert.equal(verdict('online', false, null), 'online'); assert.equal(verdict('offline', true, 200), 'reachable');
  assert.equal(verdict('offline', true, null), 'unknown'); assert.equal(verdict('offline', false, null), 'offline'); assert.equal(verdict('unknown', false, null), 'unknown');
});

test('the quick Star4Live pass touches only cameras the full sync matched, and only with a clear answer', () => {
  const v = {identityStatus: 'verified', matchedBy: 'device_serial'};
  const plan = quickStatus([
    {id: 1, device_serial: 'A', source_status: 'offline', source_metadata: v},
    {id: 2, device_serial: 'B', source_status: 'online', source_metadata: v},
    {id: 3, device_serial: 'C', source_status: 'online', source_metadata: {identityStatus: 'conflict'}},
    {id: 4, device_serial: 'D', source_status: 'online', source_metadata: v},
  ], [{deviceSerial: 'A', status: 1}, {deviceSerial: 'B', status: 1}, {deviceSerial: 'C', status: 0}]);
  assert.deepEqual(plan.online, [1, 2]); assert.deepEqual(plan.offline, []);
  assert.deepEqual(plan.changed, [{id: 1, from: 'offline', to: 'online'}]); assert.equal(plan.skipped, 1);
});

test('the client checks what comes back before the card draws it', async () => {
  assert.deepEqual(parsePortChecks({cameras: [port(), {...port(), port: 8080}, {...port(), id: 'x'}]}).map(c => c.id), [3322]);
  assert.throws(() => parsePortChecks({}));
  assert.equal(parseLiveCheck({ok: true, checkedAt: 'nope', cameras: []}), null);
  const live = parseLiveCheck({ok: true, unit: 'HELIOS 015', checkedAt: '2026-12-16T16:22:00Z', starRead: true, cameras: [{id: 3322, name: 'c', port: 1400, open: true, web: 200, star: 'offline', starLive: true, verdict: 'reachable'}, {id: 1, port: 1400, verdict: 'great'}]});
  assert.equal(live.cameras.length, 1);
  const sent = [];
  const f = async (url, init) => { sent.push([url, JSON.parse(init.body), init.headers.Authorization]); return {status: 200, json: async () => ({ok: true, unit: 'HELIOS 015', checkedAt: '2026-12-16T16:22:00Z', cameras: []})}; };
  assert.equal((await recheckUnit('HELIOS 015', f, 'tok')).ok, true);
  assert.match(sent[0][0], /cos-camera-recheck\?forceFunctionRegion=us-east-1$/); assert.deepEqual(sent[0][1], {action: 'check', unit: 'HELIOS 015'}); assert.equal(sent[0][2], 'Bearer tok');
  assert.deepEqual(await recheckUnit('HELIOS 015', async () => ({status: 403, json: async () => ({error: 'Camera checks are for COS Owner and IT accounts.'})}), 't'), {ok: false, error: 'Camera checks are for COS Owner and IT accounts.'});
  assert.deepEqual(await readPortChecks(async () => { throw new Error('offline'); }, 't'), {ok: false});
  assert.deepEqual(await readPortChecks(f, null), {ok: false});
});

test('the card and the app are wired, and the board still sends nothing itself', () => {
  const app = read('../src/cosBoard/boardApp.ts'), landing = read('../src/CosBoardLanding.tsx'), fn = read('../../supabase/functions/cos-camera-recheck/index.ts');
  assert.match(app, /recheckBar\(v, list\)/); assert.match(app, /await hooks\.recheck\.check\(v\.k\)/); assert.match(app, /void loadCamChecks\(\);/);
  assert.match(app, /status==="Reachable" \? "warn"/);
  assert.match(landing, /recheck: \{read: \(\) => readPortChecks\(\), check: \(unit: string\) => recheckUnit\(unit\)\}/);
  // Owner and IT only; the timer pass needs the scheduler secret; the live check writes nothing.
  assert.match(fn, /role === 'owner' \|\| p\.role === 'it'/); assert.match(fn, /verify_camera_health_cron_secret/);
  const check = fn.slice(fn.indexOf("const unit = unitKey(body.unit)"));
  assert.doesNotMatch(check, /\.update\(|\.insert\(|\.upsert\(|\.delete\(|rpc\(/);
});
