// Run: node --experimental-strip-types --test tech-checks/supabase/functions/cos-fix-holds/index_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readHoldAsk, createFixHolds} from './index.ts';

test('requests are exact', () => {
  assert.deepEqual(readHoldAsk({action: 'list'}), {action: 'list'});
  assert.equal(readHoldAsk({action: 'list', x: 1}), null);
  assert.deepEqual(readHoldAsk({action: 'release', productId: ' 1832148 ', unitNumber: 'Sniper 318', by: 'James Martin'}),
    {action: 'release', productId: '1832148', unitNumber: 'Sniper 318', by: 'James Martin'});
  // The name is kept exactly as sent: a release is for an exact name.
  assert.equal(readHoldAsk({action: 'release', productId: '1832148', unitNumber: ' Sniper 318', by: 'J'}).unitNumber, ' Sniper 318');
  assert.equal(readHoldAsk({action: 'release', productId: 'abc', unitNumber: 'X', by: 'J'}), null);
  assert.equal(readHoldAsk({action: 'release', productId: '1', unitNumber: '', by: 'J'}), null);
  assert.equal(readHoldAsk({action: 'release', productId: '1', unitNumber: 'X', by: ''}), null);
  assert.equal(readHoldAsk({action: 'release', productId: '1', unitNumber: 'X\n', by: 'J'}), null);
  assert.equal(readHoldAsk({action: 'delete'}), null);
  assert.equal(readHoldAsk(null), null);
});

const env = {SUPABASE_URL: 'https://tughscoxralhofrckvxy.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k'};
const post = (body, secret = 's') => new Request('https://x/', {method: 'POST', headers: {'x-camera-cron-secret': secret}, body: JSON.stringify(body)});

test('the secret is checked before anything is read', async () => {
  let called = 0;
  const h = createFixHolds({getEnv: n => env[n], verify: async () => false, fetch: async () => { called++; return new Response('{}'); }});
  assert.equal((await h(post({action: 'list'}))).status, 403);
  assert.equal((await h(post({action: 'list'}, ''))).status, 403);
  assert.equal(called, 0);
});

test('release calls the release function with the exact name, and passes a refusal on', async () => {
  const seen = [];
  const h = createFixHolds({getEnv: n => env[n], verify: async () => true, fetch: async (url, init) => {
    seen.push([String(url), JSON.parse(init.body)]);
    return new Response(JSON.stringify({message: 'mHelp now names A# 1 "Y", not "X". Look again before you continue.'}), {status: 400});
  }});
  const r = await h(post({action: 'release', productId: '1', unitNumber: 'X', by: 'James Martin (Owner)'}));
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /Look again/);
  assert.equal(seen[0][0], 'https://tughscoxralhofrckvxy.supabase.co/rest/v1/rpc/cos_fix_hold_release_v1');
  assert.deepEqual(seen[0][1], {p_product_id: '1', p_unit_number: 'X', p_approved_by: 'James Martin (Owner)'});
});

test('refuses on the wrong project', async () => {
  const h = createFixHolds({getEnv: n => n === 'SUPABASE_URL' ? 'https://other.supabase.co' : 'k', verify: async () => true});
  assert.equal((await h(post({action: 'list'}))).status, 503);
});

test('tracker links are exact (James, 15 Dec 2026)', async () => {
  const u = '9eef7ad6-c0b6-443a-bd09-fced09e39aec', ok = {productId: '2223245', unitId: u, deviceId: '545'};
  assert.deepEqual(readHoldAsk({action: 'trackers'}), {action: 'trackers'});
  assert.deepEqual(readHoldAsk({action: 'link_trackers', links: [ok], by: 'James Martin (Owner, Fix list)'}),
    {action: 'link_trackers', links: [ok], by: 'James Martin (Owner, Fix list)'});
  assert.equal(readHoldAsk({action: 'link_trackers', links: [], by: 'J'}), null);
  assert.equal(readHoldAsk({action: 'link_trackers', links: [ok, ok], by: 'J'}), null);
  assert.equal(readHoldAsk({action: 'link_trackers', links: [{...ok, deviceId: '1 OR 1'}], by: 'J'}), null);
  assert.equal(readHoldAsk({action: 'link_trackers', links: [{...ok, extra: 1}], by: 'J'}), null);
  assert.equal(readHoldAsk({action: 'link_trackers', links: [ok], by: ''}), null);
  const calls = [];
  const h = createFixHolds({getEnv: n => env[n], verify: async () => true, fetch: async (url, init) => { calls.push([url, JSON.parse(init.body)]); return new Response('{"saved":1}'); }});
  assert.equal((await h(post({action: 'link_trackers', links: [ok], by: 'James'}))).status, 200);
  assert.match(calls[0][0], /cos_fix_tracker_link_v1$/);
  assert.deepEqual(calls[0][1], {p_links: [ok], p_approved_by: 'James'});
});
