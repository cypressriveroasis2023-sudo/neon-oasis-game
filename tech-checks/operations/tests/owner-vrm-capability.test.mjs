import test from 'node:test';
import assert from 'node:assert/strict';
import { createOperationsHandler } from '../../supabase/functions/cos-operations-pages/index.ts';

const org = 'ece6d2a2-fd19-4cc7-b56a-2fa004a6d8f5';
const identities = {
  owner: { legacy: 'e4abc521-1ef3-45a6-9829-b87faff78210', actor: '3f073784-96e7-43d8-b9e0-33ab31c3c8b1', department: 'owner', role: 'owner' },
  teddy: { legacy: '4f7044b5-86b6-411f-8898-39bb64b4ddbc', actor: 'd0757b64-9623-4adc-afff-21cc7853e88a', department: 'it', role: 'it_technician', name: 'Teddy Hopper' },
  victor: { legacy: 'b7cc3cbf-d11e-4d4a-9742-c07701857911', actor: '3caf7c00-627f-445f-bce4-ddeae574ee5c', department: 'it', role: 'it_technician', name: 'Victor Garcia' },
  service: { legacy: '78e54fbd-c2db-4d18-8e3d-a9740adcf285', actor: '7b3b8561-5dc1-46ff-8cdd-129ce2a2afb8', department: 'service', role: 'service_technician', name: 'Abel Cervantes' },
  unlinked: { legacy: 'a0000000-0000-4000-8000-000000000001', department: 'owner', role: 'owner' },
};
function bridge(who, { active = true, roleActive = true, fixture } = {}) {
  const calls = [];
  const handler = createOperationsHandler({ platformUrl: 'https://native.example', serviceKey: 'synthetic-test-key', ...(fixture?{vrm:{getAccessToken:()=> 'synthetic-vrm-token'}}:{}), fetch: async (url, init) => {
    calls.push(url);
    const json = value => new Response(JSON.stringify(value), { status: 200 });
    if (url.includes('/auth/v1/user')) return json({ id: who.legacy });
    if (url.includes('/rest/v1/profiles?')) return json([{ user_id: who.legacy, full_name: who.name || 'Fixture', role: who.department, active, archived_at: null }]);
    if (url.includes('/rest/v1/user_profiles?')) return json([{ user_id: who.actor, display_name: who.name || 'Fixture', department: who.department, active }]);
    if (url.includes('/rest/v1/user_roles?')) return json(roleActive ? [{ role_id: 'b0000000-0000-4000-8000-000000000001', roles: { code: who.role, organization_id: org } }] : []);
    if (fixture) return json(fixture(url,init));
    throw new Error('Unexpected transport: ' + url);
  } });
  const request = (path, method = 'GET') => handler(new Request('https://bridge.example', { method: 'POST', headers: { Authorization: 'Bearer synthetic-token', 'Content-Type': 'application/json', Origin: 'https://cypressriveroasis2023-sudo.github.io' }, body: JSON.stringify({ path, method, body: null }) }));
  return { request, calls };
}

test('Owner refresh requests actual Victron battery telemetry, unlike a saved fleet read', async () => {
  const now = Math.floor(Date.now()/1000);
  const item = {installationId:3700007,name:'HELIOS 007'};
  let power = [];
  const fixture = (url,init) => {
    const path = new URL(url).pathname;
    if(path.endsWith('/cos_vrm_fleet_snapshot'))return {items:[item],power,lastSuccessAt:new Date(now*1000).toISOString(),lastAttemptAt:null,errorCode:null,retryAfterAt:null,syncing:false,scheduleActive:true};
    if(path.endsWith('/cos_vrm_dashboard_embeds'))return {};
    if(path.endsWith('/cos_vrm_fleet_begin'))return {leaseId:'11111111-1111-4111-8111-111111111111'};
    if(path.endsWith('/cos_vrm_fleet_finish')){
      const installed=JSON.parse(init.body).p_items[0];
      assert.equal(installed.installationId,item.installationId);
      if(installed.power)power=[{...item,measurements:installed.power.observations,lastAttemptAt:installed.power.checkedAt,errorCode:installed.power.errorCode}];
      return true;
    }
    if(path==='/v2/users/me')return {success:true,user:{id:1}};
    if(path==='/v2/users/1/installations')return {success:true,records:[{idSite:item.installationId,name:item.name}]};
    if(path===`/v2/installations/${item.installationId}/diagnostics`){
      assert.equal(init.method,'GET');
      return {success:true,num_records:1,records:[{idSite:item.installationId,timestamp:now,instance:0,dbusServiceType:'system',dbusPath:'/Dc/Battery/Soc',rawValue:82.5}]};
    }
    throw Error('Unexpected test request: '+path);
  };
  const owner=bridge(identities.owner,{fixture});
  assert.equal((await owner.request('/api/vrm-fleet')).status,200);
  assert.equal(owner.calls.some(url=>url.includes('vrmapi.')),false);
  const it=bridge(identities.teddy,{fixture});
  assert.equal((await it.request('/api/vrm-fleet/refresh')).status,403);
  assert.equal(it.calls.some(url=>url.includes('vrmapi.')),false);
  const response=await owner.request('/api/vrm-fleet/refresh');
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.power[0]?.measurements[0]?.value,82.5);
  assert.equal(data.power[0]?.measurements[0]?.observedAt,new Date(now*1000).toISOString());
});

test('linked Owner advertises the Victron read already allowed by the backend', async () => {
  const f = bridge(identities.owner);
  const before = await f.request('/api/vrm-fleet');
  assert.equal(before.status, 200);
  assert.equal((await before.json()).items.length, 9);
  const response = await f.request('/api/session');
  assert.equal(response.status, 200);
  const session = await response.json();
  assert.equal(session.authorized, true);
  assert.equal(session.role, 'Owner');
  assert.equal(session.legacyOwner, true);
  assert.equal(session.features.vrmRead, true);
  assert.equal(session.productionOwnerUserId, identities.owner.actor);
  assert.equal(f.calls.some(url => /\/rpc\//.test(url)), false);
});

test('both exact verified IT identities retain saved Victron read and no refresh access', async () => {
  for (const who of [identities.teddy, identities.victor]) {
    const f = bridge(who);
    const session = await (await f.request('/api/session')).json();
    assert.equal(session.authorized, true);
    assert.equal(session.legacyOwner, false);
    assert.equal(session.role, 'IT');
    assert.equal(session.productionTechnicianUserId, who.actor);
    assert.equal(session.productionOwnerUserId, null);
    assert.equal(session.features.vrmRead, true);
    assert.equal(session.features.fieldLocationVerification, false);
    assert.equal((await f.request('/api/vrm-fleet')).status, 200);
    assert.equal((await f.request('/api/vrm-fleet/refresh')).status, 403);
    assert.equal((await f.request('/api/vrm-fleet/refresh', 'POST')).status, 403);
  }
});

test('unlinked Owner, Service, inactive and revoked-role accounts gain no access', async () => {
  const unlinked = bridge(identities.unlinked);
  const session = await (await unlinked.request('/api/session')).json();
  assert.equal(session.authorized, false);
  assert.equal(session.features.vrmRead, false);
  assert.equal((await unlinked.request('/api/vrm-fleet')).status, 403);
  for (const f of [bridge(identities.service), bridge(identities.owner, { active: false }), bridge(identities.owner, { roleActive: false }), bridge(identities.teddy, { active: false }), bridge(identities.teddy, { roleActive: false })]) {
    assert.equal((await f.request('/api/session')).status, 403);
    assert.equal((await f.request('/api/vrm-fleet')).status, 403);
  }
});
