import test from 'node:test';
import assert from 'node:assert/strict';
import {connectPort, probeSavedCamera} from '../../supabase/functions/cos-operations-pages/cameraPortProbe.ts';
import {CameraDiagnosticError} from '../../supabase/functions/cos-operations-pages/cameraDiagnostics.ts';
import {createOperationsHandler} from '../../supabase/functions/cos-operations-pages/index.ts';

// 8.8.8.8 is the synthetic address the connection-check tests already use.
// 203.0.113.10 is documentation range and the saved-connection guard rejects it before any connect.
const device = {id: 21, unit_key: 'HELIOS 006', public_ip: '8.8.8.8', expected_ports: [1400, 1500, 1600], monitoring_enabled: true, monitoring_profile: 'helios'};
const body = {unitKey: 'HELIOS 006', publicIp: '8.8.8.8', ports: [1400, 1500, 1600], mode: 'ports'};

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
  assert.equal(result.publicIp, '8.8.8.8');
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

test('a connect that ignores the abort signal still ends when the timer wins', async () => {
  const result = await connectPort(() => new Promise(() => {}), '8.8.8.8', 1400, new AbortController().signal, 30);
  assert.deepEqual(result, {reachable: false, latencyMs: null});
});

async function refused(deviceRow, sent, status) {
  let connects = 0;
  await assert.rejects(
    () => probeSavedCamera({
      id: '21',
      body: sent,
      headers: {Authorization: 'Bearer synthetic-user', apikey: 'synthetic-public'},
      fetcher: async () => Response.json([deviceRow]),
      connect: async () => { connects += 1; return {close() {}}; },
    }),
    error => error instanceof CameraDiagnosticError && error.status === status,
  );
  assert.equal(connects, 0);
}

test('a 403 from the saved-record read is returned and nothing is connected', async () => {
  let connects = 0;
  await assert.rejects(
    () => probeSavedCamera({
      id: '21', body, headers: {Authorization: 'Bearer synthetic-user'},
      fetcher: async () => new Response('{"error":"permission denied"}', {status: 403}),
      connect: async () => { connects += 1; return {close() {}}; },
    }),
    error => error instanceof CameraDiagnosticError && error.status === 403,
  );
  assert.equal(connects, 0);
});

test('an IP that does not match the saved record is a 409 before any connect', async () => {
  await refused(device, {...body, publicIp: '203.0.113.10'}, 409);
});

test('a documentation address is refused before any connect', async () => {
  const documented = {...device, public_ip: '203.0.113.10'};
  await refused(documented, {...body, publicIp: '203.0.113.10'}, 409);
});

for (const profile of ['sniper', 'ip_check']) {
  test('a ' + profile + ' record is refused with 409 before any connect', async () => {
    await refused({...device, monitoring_profile: profile}, body, 409);
  });
}

test('a Service sign-in is refused with 403 and the camera record is not read', async () => {
  const calls = [];
  let connects = 0;
  const previous = globalThis.Deno;
  globalThis.Deno = {connect: async () => { connects += 1; return {close() {}}; }};
  try {
    const handler = createOperationsHandler({
      platformUrl: 'https://platform.example',
      serviceKey: 'synthetic-service',
      fetch: async (url) => {
        calls.push(String(url));
        if (url.includes('/auth/v1/user')) return Response.json({id: '78e54fbd-c2db-4d18-8e3d-a9740adcf285'});
        if (url.includes('/profiles?')) return Response.json([{user_id: '78e54fbd-c2db-4d18-8e3d-a9740adcf285', full_name: 'Abel Cervantes', role: 'service', active: true, archived_at: null}]);
        if (url.includes('/user_profiles?')) return Response.json([{user_id: '7b3b8561-5dc1-46ff-8cdd-129ce2a2afb8', display_name: 'Abel Cervantes', department: 'service', active: true}]);
        if (url.includes('/user_roles?')) return Response.json([{roles: {code: 'service_technician', organization_id: 'ece6d2a2-fd19-4cc7-b56a-2fa004a6d8f5'}}]);
        if (url.includes('/camera_devices?')) throw new Error('camera record was read');
        throw new Error('Unexpected synthetic request ' + url);
      },
    });
    const response = await handler(new Request('https://platform.example/functions/v1/cos-operations-pages', {
      method: 'POST',
      headers: {Authorization: 'Bearer synthetic-service-user', 'Content-Type': 'application/json'},
      body: JSON.stringify({method: 'POST', path: '/api/camera-health/devices/21/probe', body}),
    }));
    assert.equal(response.status, 403);
    assert.equal(connects, 0);
    assert.equal(calls.some(url => url.includes('/camera_devices?')), false);
  } finally {
    if (previous === undefined) delete globalThis.Deno;
    else globalThis.Deno = previous;
  }
});
