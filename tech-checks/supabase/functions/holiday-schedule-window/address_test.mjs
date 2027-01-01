import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { captureAddress, starPort, cameraIndex } from './address.ts';

const cam = (name, localIp, extra = {}) => ({ id: 1, unit_key: 'SS HYBRID 252', device_name: name, source_status: 'online',
  source_metadata: { publicIp: '203.0.113.7', localIp, deviceModel: 'ALI-FB21-A' }, ...extra });

test("the port still comes from the camera number in the COS name", () => {
  const c = cam('SS Hybrid 252 CAM 3', '192.168.10.17');
  assert.deepEqual(captureAddress(c, [c, c]), { host: '203.0.113.7', port: 1600, rule: 'camera number in the COS name' });
  assert.equal(cameraIndex('SS011_3'), 2);
});

test("Star4Live's local address gives the fallback port, and only for .14 to .17", () => {
  assert.equal(starPort(cam('x CAM 3', '192.168.10.17')), 1700);
  assert.equal(starPort(cam('x CAM 1', '192.168.10.14')), 1400);
  for (const ip of ['192.168.10.19', '192.168.10.170', '10.0.0.17', '', undefined, '192.168.10.17 '.repeat(2)]) assert.equal(starPort(cam('x', ip)), null);
});

test("the writer tries the fallback once, and only keeps it on a matching serial", () => {
  const src = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  const at = src.indexOf('const alt = starPort(c);');
  assert.ok(at > 0);
  const part = src.slice(at, at + 900);
  assert.match(part, /alt === null \|\| alt === a\.port\) throw new Hold/);
  assert.match(part, /if \(serial !== String\(c\.device_serial\)\.trim\(\)\) throw new Hold/);
  assert.equal(src.split('starPort(c)').length - 1, 1);
});
