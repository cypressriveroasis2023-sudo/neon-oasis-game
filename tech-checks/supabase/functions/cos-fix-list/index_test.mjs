// Run: node --experimental-strip-types --test tech-checks/supabase/functions/cos-fix-list/index_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {allowed, mayLink, readFixAsk, actorName} from './rules.ts';
import {createFixList} from './index.ts';

test('only active Owner and IT', () => {
  assert.equal(allowed({id: 'x', name: '', role: 'owner', active: true}), true);
  assert.equal(allowed({id: 'x', name: '', role: 'it', active: true}), true);
  assert.equal(allowed({id: 'x', name: '', role: 'service', active: true}), false);
  assert.equal(allowed({id: 'x', name: '', role: 'owner', active: false}), false);
  assert.equal(allowed(null), false);
});

test('requests are exact', () => {
  assert.deepEqual(readFixAsk({action: 'read'}), {action: 'read'});
  assert.deepEqual(readFixAsk({action: 'refresh'}), {action: 'refresh'});
  assert.equal(readFixAsk({action: 'refresh', x: 1}), null);
  assert.deepEqual(readFixAsk({action: 'release', productId: '1832148', unitNumber: 'Sniper 318'}), {action: 'release', productId: '1832148', unitNumber: 'Sniper 318'});
  assert.equal(readFixAsk({action: 'release', productId: 'x', unitNumber: 'Sniper 318'}), null);
  assert.equal(readFixAsk({action: 'release', productId: '1', unitNumber: ''}), null);
  assert.deepEqual(readFixAsk({action: 'log', kind: 'place', key: 'p:1', unit: 'SPOTTER 1', result: 'fixed', detail: {}}).result, 'fixed');
  assert.equal(readFixAsk({action: 'log', kind: 'Place!', key: 'p:1', unit: 'S', result: 'fixed', detail: {}}), null);
  assert.equal(readFixAsk({action: 'log', kind: 'place', key: 'p:1', unit: 'S', result: 'deleted', detail: {}}), null);
  assert.equal(readFixAsk({action: 'log', kind: 'place', key: 'p:1', unit: 'S', result: 'fixed', detail: []}), null);
  assert.equal(readFixAsk({action: 'log', kind: 'place', key: 'p:1', unit: 'S', result: 'fixed', detail: {x: 'y'.repeat(5000)}}), null);
  assert.equal(readFixAsk({action: 'drop'}), null);
});

test('names say who and from where', () => {
  assert.equal(actorName({id: 'x', name: 'James Martin', role: 'owner', active: true}), 'James Martin (Owner, Fix list)');
  assert.equal(actorName({id: 'x', name: '', role: 'it', active: true}), 'COS user (IT, Fix list)');
});

const env = {SUPABASE_URL: 'https://tc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc', SUPABASE_ANON_KEY: 'anon'};
const USER = 'e4abc521-1ef3-45a6-9829-b87faff78210';
function fake(role, rpcs = {}, opsReply = {items: []}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    url = String(url); calls.push([url, init.body ? JSON.parse(init.body) : null]);
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({id: USER}));
    if (url.includes('/rest/v1/profiles')) return new Response(JSON.stringify([{user_id: USER, full_name: 'James Martin', role, active: true, archived_at: null}]));
    if (url.includes('/rest/v1/rpc/')) { const n = url.split('/rpc/')[1]; const v = rpcs[n]; return v instanceof Response ? v : new Response(JSON.stringify(v ?? {})); }
    if (url.includes('cos-fix-holds') || url.includes('cos-mhelp-')) return typeof opsReply === 'function' ? opsReply(JSON.parse(init.body).action) : opsReply instanceof Response ? opsReply : new Response(JSON.stringify(opsReply));
    return new Response('{}', {status: 404});
  };
  return {calls, handler: createFixList({getEnv: n => env[n], fetch})};
}
const post = body => new Request('https://x/', {method: 'POST', headers: {Authorization: 'Bearer t'}, body: JSON.stringify(body)});

test('a Service sign-in is refused before anything is read', async () => {
  const {calls, handler} = fake('service');
  assert.equal((await handler(post({action: 'read'}))).status, 403);
  assert.equal(calls.some(([u]) => u.includes('/rpc/') || u.includes('cos-fix-holds')), false);
});

test('no sign-in, no answer', async () => {
  const {handler} = fake('owner');
  const r = await handler(new Request('https://x/', {method: 'POST', body: '{"action":"read"}'}));
  assert.equal(r.status, 401);
});

test('read still answers when the mHelp holds cannot be reached', async () => {
  const {handler} = fake('owner', {cos_fix_recent_v1: [], cos_vendor_log_secret_v1: 'sec'}, new Response('{"error":"down"}', {status: 503}));
  const v = await (await handler(post({action: 'read'}))).json();
  assert.equal(v.contract, 'COS_FIX_LIST_V1');
  assert.equal(v.mhelpHolds, null);
  assert.ok(v.holdsError);
});

test('Owner can release a hold, IT can release a hold, and any other role cannot', async () => {
  const released = {contract: 'COS_FIX_HOLD_RELEASED_V1', productId: '1832148', unitNumber: 'Sniper 318', already: false};
  const rpcs = {cos_fix_recent_v1: [], cos_vendor_log_secret_v1: 'sec', cos_fix_log_v1: {id: 1}};
  const body = {action: 'release', productId: '1832148', unitNumber: 'Sniper 318'};
  for (const role of ['owner', 'it']) {
    const {calls, handler} = fake(role, rpcs, released);
    const r = await handler(post(body));
    assert.equal(r.status, 200, role);
    assert.deepEqual(await r.json(), released);
    const ops = calls.find(([u]) => u.includes('cos-fix-holds'));
    assert.ok(ops, role);
    assert.equal(ops[1].action, 'release');
    assert.equal(ops[1].productId, '1832148');
    assert.equal(ops[1].unitNumber, 'Sniper 318');
    assert.match(ops[1].by, role === 'owner' ? /\(Owner, Fix list\)$/ : /\(IT, Fix list\)$/);
  }
  for (const role of ['service', 'manager', 'admin', 'guest', '']) {
    const {calls, handler} = fake(role, rpcs, released);
    const r = await handler(post(body));
    assert.equal(r.status, 403, role || 'empty role');
    assert.equal(calls.some(([u]) => u.includes('cos-fix-holds') || u.includes('/rpc/')), false, role || 'empty role');
  }
});

test('release checks the account, releases the exact name, then logs it', async () => {
  const {calls, handler} = fake('owner', {cos_fix_recent_v1: [], cos_vendor_log_secret_v1: 'sec', cos_fix_log_v1: {id: 1}},
    {contract: 'COS_FIX_HOLD_RELEASED_V1', productId: '1832148', unitNumber: 'Sniper 318', already: false});
  const r = await handler(post({action: 'release', productId: '1832148', unitNumber: 'Sniper 318'}));
  assert.equal(r.status, 200);
  const order = calls.map(([u]) => u.split('/').pop());
  assert.ok(order.indexOf('cos_fix_recent_v1') < order.indexOf('cos-fix-holds'));
  const ops = calls.find(([u]) => u.includes('cos-fix-holds'))[1];
  assert.deepEqual(ops, {action: 'release', productId: '1832148', unitNumber: 'Sniper 318', by: 'James Martin (Owner, Fix list)'});
  assert.ok(order.includes('cos_fix_log_v1'));
});

test('an unapproved IT account is refused by the database, and nothing is released', async () => {
  const {calls, handler} = fake('it', {cos_fix_recent_v1: new Response(JSON.stringify({code: '42501', message: 'An active Owner or approved IT account is required'}), {status: 403})});
  const r = await handler(post({action: 'release', productId: '1832148', unitNumber: 'Sniper 318'}));
  assert.equal(r.status, 403);
  assert.equal(calls.some(([u]) => u.includes('cos-fix-holds')), false);
});

const LINK = {productId: '2223245', unitId: '9eef7ad6-c0b6-443a-bd09-fced09e39aec', deviceId: '545'};
test('tracker asks are exact, and only the Owner links (James, 15 Dec 2026)', () => {
  assert.deepEqual(readFixAsk({action: 'trackers'}), {action: 'trackers'});
  assert.deepEqual(readFixAsk({action: 'link_trackers', links: [LINK]}), {action: 'link_trackers', links: [LINK]});
  assert.equal(readFixAsk({action: 'link_trackers', links: []}), null);
  assert.equal(readFixAsk({action: 'link_trackers', links: [LINK, LINK]}), null);
  assert.equal(readFixAsk({action: 'link_trackers', links: [{...LINK, by: 'x'}]}), null);
  assert.equal(readFixAsk({action: 'link_trackers', links: Array.from({length: 201}, (_, i) => ({...LINK, productId: String(i + 1)}))}), null);
  assert.equal(mayLink({id: 'x', name: '', role: 'owner', active: true}), true);
  assert.equal(mayLink({id: 'x', name: '', role: 'it', active: true}), false);
  assert.equal(mayLink({id: 'x', name: '', role: 'owner', active: false}), false);
});

test('IT can read the tracker list but cannot link', async () => {
  const rpcs = {cos_fix_recent_v1: [], cos_vendor_log_secret_v1: 'sec', cos_fix_log_v1: {id: 1}};
  const a = fake('it', rpcs, {contract: 'COS_FIX_TRACKER_UNITS_V1', items: []});
  assert.equal((await a.handler(post({action: 'trackers'}))).status, 200);
  assert.deepEqual(a.calls.find(([u]) => u.includes('cos-fix-holds'))[1], {action: 'trackers'});
  const b = fake('it', rpcs, {saved: 1});
  assert.equal((await b.handler(post({action: 'link_trackers', links: [LINK]}))).status, 403);
  assert.equal(b.calls.some(([u]) => u.includes('cos-fix-holds') || u.includes('/rpc/')), false);
});

test('the Owner links: account checked first, links sent with the name, then logged', async () => {
  const {calls, handler} = fake('owner', {cos_fix_recent_v1: [], cos_vendor_log_secret_v1: 'sec', cos_fix_log_v1: {id: 1}},
    {contract: 'COS_FIX_TRACKER_LINKED_V1', saved: 1, savedProductIds: ['2223245'], refused: []});
  const r = await handler(post({action: 'link_trackers', links: [LINK]}));
  assert.equal(r.status, 200);
  const order = calls.map(([u]) => u.split('/').pop());
  assert.ok(order.indexOf('cos_fix_recent_v1') < order.indexOf('cos-fix-holds'));
  assert.deepEqual(calls.find(([u]) => u.includes('cos-fix-holds'))[1], {action: 'link_trackers', links: [LINK], by: 'James Martin (Owner, Fix list)'});
  const log = calls.find(([u]) => u.endsWith('cos_fix_log_v1'))[1];
  assert.equal(log.p_kind, 'tracker_link');
  assert.equal(log.p_result, 'applied');
  assert.equal(log.p_detail.saved, 1);
});

test('inventory authenticates the approved actor and checks complete current readback before returning only proof',async()=>{
  const sourceSha256='b'.repeat(64),summary={total:1,field:1,shop:0};
  const records=[{productId:'1',unitNumber:'Test unit',placement:'FIELD',lifecycle:'UNFLAGGED',customer:'Site'}];
  const rpcs={cos_fix_recent_v1:[],cos_vendor_log_secret_v1:'internal'};
  const source=action=>Response.json(action==='status'?{enabled:true,lastSuccessAt:new Date().toISOString(),sourceSha256}:
    action==='run'?{sourceActivated:true,state:'current',sourceSha256,summary}:
    {contract:'cos-mhelp-field-list-v1',complete:true,portalId:'224643',sourceSha256,records,recordCount:1});
  for(const role of ['owner','it']){
    const {handler,calls}=fake(role,rpcs,source);
    const v=await (await handler(post({action:'inventory'}))).json();
    assert.equal(v.contract,'COS_INVENTORY_CHECK_V1');assert.equal(v.total,1);assert.match(v.digest,/^[a-f0-9]{64}$/);
    assert.doesNotMatch(JSON.stringify(v),/internal|Test unit|Site/);
    assert.deepEqual(calls.filter(([url])=>url.includes('cos-mhelp-')).map(([,b])=>b.action),['run','list','status']);
    assert.ok(!calls.some(([url])=>url.includes('cos_fix_refresh_v1')));
  }
  for(const [role,rpc,status] of [['service',rpcs,403],['it',{cos_fix_recent_v1:Response.json({code:'42501'},{status:403})},403]]){
    const f=fake(role,rpc,source);assert.equal((await f.handler(post({action:'inventory'}))).status,status);
    assert.equal(f.calls.some(([url])=>url.includes('cos-mhelp-')),false);
  }
  assert.equal(readFixAsk({action:'inventory',force:true}),null);
  for(const problem of [{state:'paused'},{state:'deferred'},{state:'staged'},{state:'current',sourceActivated:false}]){
    const f=fake('owner',rpcs,problem);assert.equal((await f.handler(post({action:'inventory'}))).status,409);
  }
  for(const change of [{complete:false},{recordCount:2},{sourceSha256:'c'.repeat(64)},{records:[...records,...records]}]){
    const f=fake('owner',rpcs,async a=>a==='list'?Response.json({...await source(a).json(),...change}):source(a));
    assert.equal((await f.handler(post({action:'inventory'}))).ok,false);
  }
});

test('unit swap asks are exact (James, 1 Jan 2027)', () => {
  assert.deepEqual(readFixAsk({action: 'unit_swaps'}), {action: 'unit_swaps'});
  assert.deepEqual(readFixAsk({action: 'unit_swap_log', old: 'Spotter 292', new: ' Spotter 245 '}), {action: 'unit_swap_log', old: 'Spotter 292', new: 'Spotter 245', note: ''});
  assert.deepEqual(readFixAsk({action: 'unit_swap_log', old: 'SS048', new: 'SS HYBRID 252', note: 'Knights'}).note, 'Knights');
  assert.equal(readFixAsk({action: 'unit_swap_log', old: 'Spotter 245', new: 'spotter 245'}), null);
  assert.equal(readFixAsk({action: 'unit_swap_log', old: 'Spotter', new: 'Spotter 245'}), null);
  assert.equal(readFixAsk({action: 'unit_swap_log', old: 'Spotter 292', new: 'Spotter 245;drop'}), null);
  assert.equal(readFixAsk({action: 'unit_swap_log', old: 'Spotter 292', new: 'Spotter 245', note: 'x'.repeat(501)}), null);
  assert.equal(readFixAsk({action: 'unit_swap_log', old: 'Spotter 292', new: 'Spotter 245', extra: 1}), null);
  assert.deepEqual(readFixAsk({action: 'unit_swap_cancel', id: 7}), {action: 'unit_swap_cancel', id: 7});
  assert.equal(readFixAsk({action: 'unit_swap_cancel', id: '7'}), null);
  assert.equal(readFixAsk({action: 'unit_swap_cancel', id: 0}), null);
});

test('a unit swap is logged after the account check, with the person named, then noted in the Fix list log', async () => {
  const {calls, handler} = fake('it', {cos_fix_recent_v1: [], cos_unit_swap_log_v1: {id: 3, old_unit: 'SPOTTER 292', new_unit: 'SPOTTER 245'}});
  const r = await handler(post({action: 'unit_swap_log', old: 'Spotter 292', new: 'Spotter 245'}));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).contract, 'COS_UNIT_SWAP_LOGGED_V1');
  const order = calls.filter(([u]) => u.includes('/rpc/')).map(([u]) => u.split('/').pop());
  assert.deepEqual(order, ['cos_fix_recent_v1', 'cos_unit_swap_log_v1', 'cos_fix_log_v1']);
  const args = calls.find(([u]) => u.endsWith('cos_unit_swap_log_v1'))[1];
  assert.deepEqual(args, {p_old: 'Spotter 292', p_new: 'Spotter 245', p_by: 'James Martin (IT, Fix list)', p_note: null});
  assert.equal(calls.some(([u]) => u.includes('mhelpdesk')), false);
});

test('a unit swap the database refuses says why, and nothing else is written', async () => {
  const refuse = new Response(JSON.stringify({code: '22023', message: 'COS does not know the unit that went in (Spotter 999).'}), {status: 400});
  const {calls, handler} = fake('owner', {cos_fix_recent_v1: [], cos_unit_swap_log_v1: refuse});
  const r = await handler(post({action: 'unit_swap_log', old: 'Spotter 292', new: 'Spotter 999'}));
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /does not know the unit that went in/);
  assert.equal(calls.some(([u]) => u.endsWith('cos_fix_log_v1')), false);
});

test('a Service sign-in cannot read or log unit swaps', async () => {
  const {calls, handler} = fake('service');
  assert.equal((await handler(post({action: 'unit_swaps'}))).status, 403);
  assert.equal((await handler(post({action: 'unit_swap_log', old: 'Spotter 292', new: 'Spotter 245'}))).status, 403);
  assert.equal(calls.some(([u]) => u.includes('/rpc/')), false);
});
