import {test, before, beforeEach, after} from 'node:test';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';

const actor = randomUUID();
let db;
const value = async (sql, args = []) => (await db.query('select ' + sql + ' as v', args)).rows[0].v;
const details = (unit = 'Demo 01', product = null) => value('public.cos_vendor_details_v1($1,$2)', [unit, product]);
const save = (eye, unit = 'Demo 01') => value('public.cos_vendor_account_set_v1($1,$2,$3)', [unit, eye, actor]);
const claim = async (kind, eye = 'EYE10001') => {
  const id = randomUUID();
  const vals = {unit: 'Demo 01', new_unit: 'Demo 02', eye};
  const result = await value("public.cos_vendor_claim_v1($1,$2,'Demo 01',$3,'{}',$4)", [id, kind, JSON.stringify(vals), actor]);
  assert.equal(result.state, 'new');
  return id;
};
const finish = id => value("public.cos_vendor_finish_v1($1,'sent','test','skipped',null)", [id]);
const swap = (id, user = actor) => value('public.cos_vendor_swap_v1($1,$2)', [id, user]);
const close = (id, eye = null) => value('public.cos_vendor_close_v1($1,$2,null,$3)', [id, actor, eye]);

before(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private;
    create table public.profiles(user_id uuid primary key, role text, active boolean, archived_at timestamptz,
      full_name text, username text, notification_email text);
    create function app_private.cos_verified_fleet_actor(p uuid) returns boolean language sql as $$
      select exists(select 1 from public.profiles where user_id=p and active and archived_at is null and role in ('owner','it')) $$;
    create table public.camera_devices(unit_key text, mhelp_product_id text, device_name text, device_serial text,
      device_model text, device_type text, public_ip inet, source_metadata jsonb, activation_state text default 'active',
      do_not_use boolean, eyeforce_id text, eyeforce_link_status text);
    create table app_private.cos_mhelp_unit_link(unit_key text primary key, mhelp_product_id text unique);
    create table app_private.cos_mhelp_field_list(mhelp_product_id text primary key, customer text, source_address text,
      placement text default 'FIELD', lifecycle text default 'UNFLAGGED', hold_reason text);`);
  for (const v of [1,2,3,4,4,5,5,6,6]) {
    await db.exec(readFileSync(new URL('../../database-maintenance/cos-vendor-requests-v'+v+'.sql', import.meta.url),'utf8'));
  }
});
after(async () => db?.close());
beforeEach(async () => {
  await db.exec(`truncate app_private.vendor_assignment_notes, public.profiles, public.camera_devices, app_private.cos_mhelp_unit_link, app_private.cos_mhelp_field_list,
      app_private.vendor_verified_accounts, app_private.vendor_unit_accounts, app_private.vendor_unit_account_log, app_private.vendor_requests;
    insert into app_private.cos_mhelp_unit_link values ('DEMO 01','101'),('DEMO 02','102');
    insert into app_private.cos_mhelp_field_list(mhelp_product_id,customer,source_address)
      values ('101','Example','1 Road'),('102','Example','1 Road'),('103','Example','2 Road');
    insert into app_private.vendor_verified_accounts(unit_key,product,customer,address,eye,evidence_ref,site)
      values ('DEMO01','101','Example','1 Road','EYE10001','synthetic/test','Example North');`);
  await db.query("insert into public.profiles values($1,'it',true,null,'Pat','pat',' PaT@EXAMPLE.TEST ')", [actor]);
});

test('only the service can read the normalized active company address and private evidence is not exposed', async () => {
  assert.deepEqual(await value('public.cos_vendor_actor_v1($1)', [actor]), {owner:false,fleet:true,name:'Pat',email:'pat@example.test'});
  await db.exec("update public.profiles set archived_at=now()");
  assert.equal((await value('public.cos_vendor_actor_v1($1)', [actor])).email,null);
  for (const role of ['anon','authenticated']) {
    for (const f of ['cos_vendor_details_v1(text,text)','cos_vendor_swap_v1(uuid,uuid)','cos_vendor_actor_v1(uuid)']) {
      assert.equal(await value("has_function_privilege($1,$2,'EXECUTE')", [role, 'public.'+f]),false);
      assert.equal(await value("has_function_privilege('service_role',$1,'EXECUTE')", ['public.'+f]),true);
    }
    assert.equal(await value("has_table_privilege($1,'app_private.vendor_verified_accounts','SELECT')",[role]),false);
  }
});

test('exact assignment only, with shared-site count and no guesses for other units or jobs', async () => {
  const d = await details('Demo-01','101');
  assert.deepEqual({...d,at:null},{product:'101',customer:'Example',address:'1 Road',site:'Example North',
    job:null,sim:null,shared:2,eye:'EYE10001',how:'verified_site',by:null,at:null,issue:null});
  assert.ok(d.at);
  assert.equal((await details('Demo 02')).eye,null);
  assert.equal((await details('Unknown','101')).eye,null);
  assert.equal((await details('Demo 01','102')).customer,null);
  assert.match((await details('Demo 01','102')).issue,/conflict/);
  await db.exec("insert into public.camera_devices(unit_key,mhelp_product_id) values ('DEMO 01','103')");
  assert.match((await details()).issue,/conflict/);
});

test('field moves, shop, lifecycle flags and mHelp holds suppress verified and hand-saved accounts', async () => {
  assert.equal((await save('EYE10001')).how,'hand');
  for (const assignment of ["source_address='Other'", "customer='Other'", "placement='SHOP'", "hold_reason='check'", "lifecycle='DO_NOT_USE'"]) {
    await db.exec('begin; update app_private.cos_mhelp_field_list set '+assignment+" where mhelp_product_id='101'");
    assert.equal((await details()).eye,null);
    assert.deepEqual(await value("public.cos_vendor_account_v1('demo 01')"),{eye:null});
    await db.exec('rollback');
  }
  await db.exec("update app_private.cos_mhelp_unit_link set mhelp_product_id='103' where unit_key='DEMO 01'");
  assert.equal((await details()).eye,null);
});

test('pending, stale, and conflicting cameras cannot supply a number, and clear does not revive a fallback', async () => {
  await db.exec(`insert into public.camera_devices(unit_key,eyeforce_id,eyeforce_link_status,activation_state) values
    ('DEMO 01','EYE99999','pending','active'),('DEMO 01','EYE99999','confirmed','deactivated'),
    ('DEMO 02','EYE99999','pending','active');`);
  assert.equal((await details()).eye,'EYE10001');
  assert.equal((await details('Demo 02')).eye,null);
  assert.ok((await save('EYE99999')).issue);
  await db.exec("update public.camera_devices set eyeforce_link_status='confirmed' where unit_key='DEMO 01'");
  assert.equal((await details()).eye,null);
  assert.match((await details()).issue,/Conflicting/);
  assert.equal((await save('')).eye,null);
  assert.equal((await details()).eye,null);
  assert.equal(await value('(select count(*) from app_private.vendor_unit_account_log where eye is null)'),1);
});

test('late confirmation cannot attach or clear an account on a new assignment', async () => {
  const remove = await claim('monitor_remove');
  await finish(remove);
  await db.exec("update app_private.cos_mhelp_field_list set customer='Other' where mhelp_product_id='101'");
  const add = await claim('monitor_add');
  await finish(add);
  await db.exec("update app_private.cos_mhelp_field_list set customer='Third' where mhelp_product_id='101'");
  await save('EYE20002');
  assert.equal((await close(remove)).ok,false);
  assert.equal((await close(add,'EYE30003')).ok,false);
  assert.equal((await details()).eye,'EYE20002');
  assert.equal(await value('(select count(*) from app_private.vendor_requests where closed_at is null)'),2);
});

test('successful add and removal confirmations still work and are idempotent', async () => {
  const remove = await claim('monitor_remove');
  await finish(remove);
  assert.equal((await close(remove)).ok,true);
  assert.equal((await details()).eye,null);
  const add = await claim('monitor_add');
  await finish(add);
  assert.equal((await close(add,'EYE30003')).ok,true);
  assert.equal((await close(add,'EYE40004')).already,true);
  assert.equal((await details()).eye,'EYE30003');
});

test('only a sent, same-actor swap can atomically move the number, and replay changes nothing', async () => {
  const id = await claim('monitor_swap');
  assert.equal((await swap(id)).ok,false);
  await finish(id);
  assert.equal((await swap(id,randomUUID())).ok,false);
  assert.equal((await swap(id)).ok,true);
  assert.equal((await details()).eye,null);
  assert.equal((await details('Demo 02')).eye,'EYE10001');
  await save('EYE20002');
  assert.equal((await swap(id)).ok,true);
  assert.equal((await details()).eye,'EYE20002');
});

test('a conflicting destination or a reassignment during send leaves both sides of a swap alone', async () => {
  const id = await claim('monitor_swap');
  await finish(id);
  await save('EYE80008','Demo 02');
  assert.equal((await swap(id)).ok,false);
  assert.equal((await details()).eye,'EYE10001');
  assert.equal((await details('Demo 02')).eye,'EYE80008');
  await db.exec("update app_private.cos_mhelp_field_list set source_address='New' where mhelp_product_id='102'");
  assert.equal((await swap(id)).ok,false);
  assert.equal((await details()).eye,'EYE10001');
  assert.equal((await details('Demo 02')).eye,null);
});

test('Recon card reads, form cameras and saves share one exact key, even with a site suffix', async () => {
  await db.exec(`insert into app_private.cos_mhelp_unit_link values ('RII-005 - Example Yard','103');
    insert into public.camera_devices(unit_key,device_name) values ('RII-005 - Example Yard','Office'), ('RII-0050','Other');
    update app_private.cos_mhelp_field_list set customer='Example - Gate Code 1234: Example Yard',source_address='2 Road - GATE 5678#' where mhelp_product_id='103';
    insert into app_private.vendor_verified_accounts(unit_key,product,customer,address,eye,evidence_ref,site)
    select 'RII005EXAMPLEYARD','103',customer,source_address,'EYE90001','synthetic/rii','Example Yard' from app_private.cos_mhelp_field_list where mhelp_product_id='103'`);
  const d = await details('RII-005','103');
  assert.equal(d.eye,'EYE90001');
  assert.equal(d.customer, 'Example: Example Yard');
  assert.equal(d.address, '2 Road');
  assert.equal((await details('RII-005','101')).eye,null);
  assert.deepEqual((await value("public.cos_vendor_unit_cameras_v1('RII-005')")).map(x=>x.name),['Office']);
  await save('', 'RII-005');
  assert.equal((await details('RII-005 - Example Yard')).eye,null);
  await save('EYE90002','RII-005');
  assert.equal((await details('RII-005 - Example Yard')).eye,'EYE90002');
  await db.exec("insert into public.camera_devices(unit_key,device_name) values ('RII-005 - Another Yard','Gate')");
  assert.equal((await details('RII-005')).eye,null);
  assert.deepEqual(await value("public.cos_vendor_unit_cameras_v1('RII-005')"),[]);
});

test('past site numbers are only hints, never a live account or inherited on a move', async () => {
  await db.exec(`insert into app_private.vendor_assignment_notes(unit_key,product,customer,address,note,evidence_ref)
    values ('DEMO02','102','Example','1 Road','EYE12345 was cancelled.','synthetic/history')`);
  const d = await details('Demo 02');
  assert.equal(d.review, 'EYE12345 was cancelled.');
  assert.equal(d.eye, null);
  assert.deepEqual(await value("public.cos_vendor_account_v1('Demo 02')"),{eye:null});
  assert.equal(await value("has_table_privilege('authenticated','app_private.vendor_assignment_notes','SELECT')"),false);
  await db.exec("update app_private.cos_mhelp_field_list set source_address='Updated' where mhelp_product_id='102'");
  assert.equal((await details('Demo 02')).review,undefined);
  await db.exec("update app_private.cos_mhelp_field_list set source_address='1 Road' where mhelp_product_id='102'");
  await save('EYE20002','Demo 02');
  assert.equal((await details('Demo 02')).review,undefined);
  await save('', 'Demo 02');
  assert.equal((await details('Demo 02')).review,undefined);
});
