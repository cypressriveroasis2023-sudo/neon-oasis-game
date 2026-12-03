import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {blocksDeviceLogin} from '../src/deviceLoginBlock.ts';

const rule = readFileSync(new URL('../../device-login-block.js', import.meta.url), 'utf8');
const history = readFileSync(new URL('../../camera-health-history.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../../camera-health.html', import.meta.url), 'utf8');
const detail = readFileSync(new URL('../../camera-detail.html', import.meta.url), 'utf8');
const overview = readFileSync(new URL('../../camera-health-overview.js', import.meta.url), 'utf8');

test('one shared rule blocks ip_check, Sniper, Avigilon and unit_key SPOTTER 179', () => {
  assert.equal(blocksDeviceLogin({k: 'SPOTTER 179', s: 'v', fam: 'Alibi'}), true);
  assert.equal(blocksDeviceLogin({unit_key: 'SPOTTER 179', source: 'vigilant_control_center'}), true);
  assert.equal(blocksDeviceLogin({unit: 'Spotter 179'}), true);
  assert.equal(blocksDeviceLogin({k: 'SNIPER 410', s: 'a', fam: 'Avigilon'}), true);
  assert.equal(blocksDeviceLogin({source: 'ip_check', unit: 'Helios 001'}), true);
  assert.equal(blocksDeviceLogin({unit: 'Sniper 312', monitoring_profile: 'sniper'}), true);
  assert.equal(blocksDeviceLogin({unit: 'CAM V 002'}), true);
  assert.equal(blocksDeviceLogin({fam: 'Avigilon', unit: 'CAM V 9'}), true);
  assert.equal(blocksDeviceLogin({k: 'SPOTTER 221', s: 'v', fam: 'Alibi'}), false);
  assert.equal(blocksDeviceLogin({unit: 'Ranger 022', source: 'vigilant'}), false);
  assert.equal(blocksDeviceLogin({k: 'SNIPER ALIBI 1', s: 'v', fam: 'Alibi'}), false);
  assert.match(rule, /key === 'SPOTTER 179'/);
  assert.match(rule, /source === 'a' \|\| source === 'ip_check'/);
});

test('connections with no rule loaded returns no device URLs', () => {
  const context = vm.createContext({Intl});
  vm.runInContext(history, context);
  const rows = context.CameraHealthHistory.connections({expected_ports: [80, 443, 8443], unit_key: 'RANGER 022'}, {}, '203.0.113.22');
  assert.ok(rows.length > 0);
  assert.ok(rows.every(row => row.url == null));
  assert.ok(rows.some(row => row.address === '203.0.113.22'));
  assert.ok(rows.some(row => row.address === '203.0.113.22:8443'));
});

test('camera detail connections keep a blocked address as text and still link a Ranger', () => {
  const context = vm.createContext({Intl, blocksDeviceLogin});
  vm.runInContext(history, context);
  const {connections} = context.CameraHealthHistory;
  const ports = {expected_ports: [80, 443, 8443, 1400]};
  const sniper = connections({...ports, unit_key: 'SNIPER 410', source: 'ip_check'}, {}, '203.0.113.50');
  assert.ok(sniper.every(row => row.url == null));
  assert.ok(sniper.some(row => row.address === '203.0.113.50'));
  assert.ok(sniper.some(row => row.address === '203.0.113.50:8443'));
  const spotter = connections({...ports, unit_key: 'SPOTTER 179', source: 'vigilant_control_center'}, {}, '203.0.113.51');
  assert.ok(spotter.every(row => row.url == null));
  assert.ok(spotter.some(row => row.address === '203.0.113.51:1400'));
  const ranger = connections({...ports, unit_key: 'RANGER 022'}, {}, '203.0.113.22');
  assert.equal(ranger.find(row => row.port == null).url, 'http://203.0.113.22');
  assert.equal(ranger.find(row => row.port === 8443).url, 'https://203.0.113.22:8443');
});

test('Camera Health troubleshoot and both pages call the same rule', () => {
  assert.match(html, /typeof blocksDeviceLogin!=='function'\|\|blocksDeviceLogin\(d\)/);
  assert.match(history, /typeof root\.blocksDeviceLogin !== 'function' \|\| root\.blocksDeviceLogin\(device\)/);
  assert.match(html, /item\.url\?'<a class="web-link"/);
  assert.match(html, /type="module" src="\.\/device-login-block\.js\?v=20261203b"/);
  assert.match(detail, /type="module" src="\.\/device-login-block\.js\?v=20261203b"/);
  assert.match(html, /await import\('\.\/device-login-block\.js\?v=20261203b'\)/);
  assert.match(detail, /await import\('\.\/device-login-block\.js\?v=20261203b'\)/);
  assert.match(html, /InHand Router/);
  assert.match(overview, /link\.url\?'<a class="mini"/);
  assert.match(overview, /'<span class="mini">'/);
});
