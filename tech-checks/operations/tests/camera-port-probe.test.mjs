import test from 'node:test';
import assert from 'node:assert/strict';
import {probeSavedCamera} from '../../supabase/functions/cos-operations-pages/cameraPortProbe.ts';
import {createOperationsHandler} from '../../supabase/functions/cos-operations-pages/index.ts';

const device = {id: 21, unit_key: 'HELIOS 006', public_ip: '192.0.3.10', expected_ports: [1400, 1500, 1600], monitoring_enabled: true};
const body = {unitKey: 'HELIOS 006', publicIp: '192.0.3.10', ports: [1400, 1500, 1600], mode: 'ports'};

test('the read-only probe reads the saved record, connects, retries one miss, and does not write', async () => {
  const calls = [];
  const attempts = new Map();
  const result = await probeSavedCamera({
    id: '21',
    body,
    headers: {Authorization: 'Bearer synthetic-user', apikey: 'synthetic-public'},
    fetcher: async (url, init) => {
      calls.push({url, method: init?.method || 'GET'});
      return Response.json([device]);
    },
    connect: async (_host, port) => {
      const seen = (attempts.get(port) || 0) + 1;
      attempts.set(port, seen);
      if (port === 1400 && seen === 1) throw new Error('timeout');
      if (port === 1500) throw new Error('timeout');
      return {close() {}};
    },
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /camera_devices\?/);
  assert.equal(calls[0].method, 'GET');
  assert.equal(result.contract, 'COS_CAMERA_PORT_PROBE_V1');
  assert.equal(result.probeOnly, true);
  assert.equal(result.publicIp, '192.0.3.10');
  assert.deepEqual(result.ports.map(port => [port.port, port.reachable]), [[1400, true], [1500, false], [1600, true]]);
  assert.equal(attempts.get(1400), 2);
  assert.equal(attempts.get(1500), 2);
  assert.equal(attempts.get(1600), 1);
  assert.doesNotMatch(JSON.stringify(calls), /camera-health-check/);
});

test('the probe route does not call the writing camera check', async () => {
  const calls = [];
  const previous = globalThis.Deno;
  globalThis.Deno = {connect: async () => ({close() {}})};
  try {
    const handler = createOperationsHandler({
      platformUrl: 'https://platform.example',
      serviceKey: 'synthetic-service',
      fetch: async (url, init = {}) => {
        calls.push(url);
        if (url.includes('/auth/v1/user')) return Response.json({id: 'e4abc521-1ef3-45a6-9829-b87faff78210'});
        if (url.includes('/profiles?')) return Response.json([{user_id: 'e4abc521-1ef3-45a6-9829-b87faff78210', full_name: 'Owner', role: 'owner', active: true, archived_at: null}]);
        if (url.includes('/user_profiles?')) return Response.json([{user_id: '3f073784-96e7-43d8-b9e0-33ab31c3c8b1', display_name: 'Owner', department: 'owner', active: true}]);
        if (url.includes('/user_roles?')) return Response.json([{roles: {code: 'owner', organization_id: 'ece6d2a2-fd19-4cc7-b56a-2fa004a6d8f5'}}]);
        if (url.includes('/camera_devices?')) return Response.json([device]);
        if (String(url).endsWith('/camera-health-check')) throw new Error('writing check was called');
        throw new Error('Unexpected synthetic request ' + url);
      },
    });
    const response = await handler(new Request('https://platform.example/functions/v1/cos-operations-pages', {
      method: 'POST',
      headers: {Authorization: 'Bearer synthetic-user', 'Content-Type': 'application/json'},
      body: JSON.stringify({method: 'POST', path: '/api/camera-health/devices/21/probe', body}),
    }));
    const payload = await response.json();
    assert.equal(response.status, 200);
    assert.equal(payload.contract, 'COS_CAMERA_PORT_PROBE_V1');
    assert.equal(payload.probeOnly, true);
    assert.equal(payload.ports.every(port => port.reachable), true);
    assert.equal(calls.some(url => String(url).endsWith('/camera-health-check')), false);
  } finally {
    if (previous === undefined) delete globalThis.Deno;
    else globalThis.Deno = previous;
  }
});
