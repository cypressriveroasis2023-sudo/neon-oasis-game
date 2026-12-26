// COS does it (James, 26 Dec 2026, "Do it all"): hand placements step aside, down units get a job, trucks get a reminder.
// The three SQL files on a blank PostgreSQL with stand-ins for what they read. Synthetic people and units only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const roles = 'create role anon; create role authenticated; create role service_role;';

test('a hand placement clears once mHelp agrees, and only then', async () => {
  const db = new PGlite();
  await db.exec(roles + `create schema cos_fleet_hand_edit_private; create schema cos_mhelp_placement_private;
    create table cos_fleet_hand_edit_private.unit_status_edit_log(id uuid primary key, seq bigint generated always as identity, organization_id uuid, unit_key text, field text, action text, value text, provider_value text, actor uuid, actor_name text, actor_role text, reason text, recorded_at timestamptz default clock_timestamp());
    create table cos_mhelp_placement_private.live_inventory_control(singleton boolean, enabled boolean, last_success_at timestamptz, active_source_sha256 text);
    create table cos_mhelp_placement_private.upload_batches(source_sha256 text primary key, admitted_at timestamptz, records jsonb);`);
  const hand = (unit, value, days) => db.query(`insert into cos_fleet_hand_edit_private.unit_status_edit_log(id,organization_id,unit_key,field,action,value,actor_name,actor_role,recorded_at) values(gen_random_uuid(),$1,$2,'placement','set',$3,'Synthetic Owner','owner',now()-make_interval(days=>$4))`, [U(1), unit, value, days]);
  await hand('SOLARSPOTTER 901', 'SHOP', 9); await hand('SPOTTER 902', 'SHOP', 9); await hand('SPOTTER 903', 'SHOP', 9); await hand('SPOTTER 904', 'SHOP', 9); await hand('RANGER 905', 'SHOP', 0);
  const list = o => JSON.stringify(Object.entries(o).flatMap(([n, p]) => [p].flat().map(x => ({unitNumber: n, placement: x}))));
  // 901: mHelp agreed 5 days ago, then moved on. 902 agrees now. 903 never agreed. 904 is two records. 905 was set just now.
  await db.query(`insert into cos_mhelp_placement_private.upload_batches values('old',now()-interval '5 days',$1),('now',now(),$2)`, [list({'Solar Spotter 901': 'SHOP', 'Spotter 903': 'FIELD'}), list({'Solar Spotter 901': 'FIELD', 'Spotter 902': 'SHOP', 'Spotter 903': 'FIELD', 'Spotter 904': ['SHOP', 'SHOP'], 'Ranger 905': 'SHOP'})]);
  await db.exec(`insert into cos_mhelp_placement_private.live_inventory_control values(true,true,now()-interval '2 hours','now')`);
  await db.exec(read('../db/hand-placement-follow.sql'));
  const run = async () => (await db.query('select cos_fleet_hand_edit_private.placement_follow_v1() n')).rows[0].n;
  const cleared = async () => (await db.query(`select unit_key from cos_fleet_hand_edit_private.unit_status_edit_log where action='clear' order by 1`)).rows.map(r => r.unit_key);
  assert.equal(await run(), 0, 'an old mHelp read proves nothing');
  await db.exec(`update cos_mhelp_placement_private.live_inventory_control set last_success_at=now()`);
  assert.equal(await run(), 1); assert.deepEqual(await cleared(), ['SPOTTER 902']);
  assert.equal(await run(), 0, 'cleared once');
  await db.exec(read('../db/hand-placement-follow-once.sql'));
  assert.deepEqual(await cleared(), ['RANGER 905', 'SOLARSPOTTER 901', 'SPOTTER 902']);
  const why = (await db.query(`select reason,actor_name from cos_fleet_hand_edit_private.unit_status_edit_log where action='clear' and unit_key='SOLARSPOTTER 901'`)).rows[0];
  assert.match(why.reason, /^mHelp agreed on /); assert.equal(why.actor_name, 'COS (automatic)');
});

async function techCheck() {
  const db = new PGlite();
  await db.exec(roles + `create schema app_private; create schema auth; create table auth.users(id uuid primary key);
    create table public.profiles(user_id uuid primary key, role text, active boolean default true, archived_at timestamptz, full_name text, username text, created_at timestamptz default now());
    insert into auth.users values('${U(1)}'),('${U(2)}'),('${U(3)}'),('${U(4)}'),('${U(5)}'),('${U(6)}');
    insert into public.profiles(user_id,role,full_name,username) values('${U(1)}','owner','Synthetic Owner','o'),('${U(2)}','it','Ada IT','a'),('${U(3)}','it','Bo IT','b'),('${U(4)}','it','Test IT','t'),('${U(5)}','service','Sam Service','s'),('${U(6)}','service','Test Service','service');
    create table public.camera_devices(id bigint primary key, unit_key text, source text, mhelp_product_id text, activation_state text default 'active', do_not_use boolean, place text default 'FIELD');
    create table app_private.cos_mhelp_unit_link(unit_key text, mhelp_product_id text);
    create table app_private.cos_pulse_latest(id bigint, observed timestamptz, star text, direct boolean);
    create table public.camera_health_current(camera_device_id bigint, overall_status text, checked_at timestamptz, confirmed_outage boolean);
    create function app_private.cos_camera_place_v1(p bigint) returns table(placement text, customer text) language sql stable as $$ select place,'Synthetic Site' from public.camera_devices where id=p $$;
    create function app_private.cos_overnight_compute(h int) returns jsonb language sql stable as $$ select jsonb_build_object('items',(select jsonb_agg(distinct jsonb_build_object('unitKey',unit_key,'downSince',now()-interval '5 hours','total',1,'cause','Check the battery first.')) from public.camera_devices)) $$;
    create table app_private.truck_restarts(id uuid, opened_at timestamptz); insert into app_private.truck_restarts values('${U(50)}',now()-interval '3 days');
    create table app_private.truck_restart_trucks(restart_id uuid, service_tech_id uuid, counted_at timestamptz);
    insert into app_private.truck_restart_trucks values('${U(50)}','${U(5)}',null);
    create table app_private.techcheck_notices(id uuid primary key default gen_random_uuid(), kind text not null constraint techcheck_notices_kind_check check (kind in ('handoff','return','move')), ref_id uuid not null, recipient uuid not null, title text, body text, created_at timestamptz default now(), texted_at timestamptz, text_status text, closed_at timestamptz, unique(kind,ref_id,recipient));
    create function app_private.techcheck_notice_open_v1(k text, r uuid, p uuid, t text, b text) returns void language sql as $$ insert into app_private.techcheck_notices(kind,ref_id,recipient,title,body) values(k,r,p,t,b) on conflict do nothing $$;`);
  const desk = read('../../docs/db-changes/20261223_work_desk.sql');
  await db.exec(desk); await db.exec(read('../../database-maintenance/cos-down-jobs-v1.sql')); await db.exec(read('../../database-maintenance/cos-down-jobs-v1.sql'));
  const one = async (q, p) => (await db.query(q, p)).rows[0];
  return {db, one, apply: async t => (await one('select public.cos_down_jobs_apply_v1($1) r', [JSON.stringify(t)])).r};
}

test('a down unit gets one job, mHelp comes first, and COS closes it when the unit is back', async () => {
  const {db, one, apply} = await techCheck();
  await db.exec(`insert into public.camera_devices(id,unit_key,source,mhelp_product_id,place) values(1,'RANGER 901','vigilant_control_center','901','FIELD'),(2,'SNIPER 902','equipment_master','902','FIELD'),(3,'SPOTTER 903','vigilant_control_center','903','FIELD'),(4,'RANGER 904','vigilant_control_center','904','SHOP'),(5,'SPOTTER 905','vigilant_control_center','905','FIELD');
    insert into app_private.cos_pulse_latest values(1,now(),'offline',false),(3,now(),'offline',null),(4,now(),'offline',false),(5,now()-interval '1 day','offline',false);
    insert into public.camera_health_current values(2,'offline',now(),true);`);
  // 903 only refuses COS's password, 904 is in the shop, 905 has an old reading: none of them is down.
  assert.deepEqual((await one('select public.cos_down_jobs_due_v1() d')).d.map(x => x.unit), ['RANGER 901', 'SNIPER 902']);
  const jobs = async () => (await db.query('select title,status,auto_note,tech_id,problem from public.cos_it_jobs order by created_at,title')).rows;
  let r = await apply({901: {ticket: null, read: true}, 902: {ticket: '#77 (Service)', read: true}});
  assert.deepEqual([r.opened, r.inMhelp], [1, 1]);
  let list = await jobs();
  assert.equal(list.length, 1); assert.equal(list[0].title, 'RANGER 901 is down'); assert.equal(list[0].tech_id, U(2));
  assert.match(list[0].problem, /^Down since .* at Synthetic Site\. Check the battery first\.$/); assert.match(list[0].auto_note, /No open mHelp ticket/);
  assert.deepEqual(await one(`select kind,text_status from app_private.techcheck_notices`), {kind: 'job', text_status: 'no_text'});
  assert.equal((await one('select public.cos_down_jobs_mhelp_v1() m')).m[0].unit, 'SNIPER 902');
  // The same run again opens nothing. The ticket closes with 902 still down and not read since: COS waits, then opens it for the other tech.
  r = await apply({901: {ticket: null, read: true}, 902: {ticket: null, read: false}}); assert.deepEqual([r.opened, r.waitingOnMhelp], [0, 1]);
  await db.exec(`update app_private.down_job_units set opened_at=now()-interval '5 hours' where unit_key='SNIPER 902'`);
  r = await apply({901: {ticket: null, read: true}, 902: {ticket: null, read: false}}); assert.equal(r.opened, 1);
  list = await jobs(); assert.equal(list.find(j => /902/.test(j.title)).tech_id, U(3)); assert.match(list.find(j => /902/.test(j.title)).auto_note, /has not read/);
  // The Owner takes 902 off: it stays off. 901 comes back, and closes after an hour up.
  await db.exec(`update public.cos_it_jobs set status='cancelled',closed_at=now()-interval '3 hours' where title like 'SNIPER 902%'; update app_private.cos_pulse_latest set direct=true where id=1`);
  r = await apply({}); assert.deepEqual([r.opened, r.closed], [0, 0]);
  await db.exec(`update app_private.down_job_units set back_since=now()-interval '61 minutes' where unit_key='RANGER 901'`);
  r = await apply({}); assert.equal(r.closed, 1);
  const done = (await jobs()).find(j => /901/.test(j.title)); assert.equal(done.status, 'done'); assert.match(done.auto_note, /^Back online .* COS closed this job\.$/);
  // Marked done by a tech while still down: it comes back as still down.
  await db.exec(`update app_private.cos_pulse_latest set direct=false where id=1`);
  await apply({901: {ticket: null, read: true}});
  await db.exec(`update public.cos_it_jobs set status='done',closed_at=now()-interval '3 hours' where status='open'`);
  r = await apply({901: {ticket: null, read: true}}); assert.equal(r.opened, 1);
  assert.ok((await jobs()).some(j => j.title === 'RANGER 901 is still down' && j.status === 'open'));
  for (const role of ['anon', 'authenticated']) assert.equal((await one(`select has_function_privilege('${role}','public.cos_down_jobs_apply_v1(jsonb)','execute') x`)).x, false);
});

test('a truck reminder goes once each workday morning until the truck is counted', async () => {
  const {db, one} = await techCheck();
  const remind = async at => (await one('select app_private.truck_count_remind_v1($1::timestamptz) n', [at])).n;
  assert.equal(await remind('2026-12-26T15:00:00Z'), 0, 'Saturday');
  assert.equal(await remind('2026-12-28T12:30:00Z'), 0, 'before 7 AM');
  assert.equal(await remind('2026-12-28T13:42:00Z'), 1);
  await db.exec(`update app_private.techcheck_notices set created_at='2026-12-28T13:42:00Z'`);
  assert.equal(await remind('2026-12-28T14:42:00Z'), 0, 'once a day');
  assert.deepEqual(await one('select recipient,title,closed_at from app_private.techcheck_notices'), {recipient: U(5), title: 'Count your truck today', closed_at: null});
  assert.equal(await remind('2026-12-29T13:42:00Z'), 1);
  await db.exec(`update app_private.truck_restart_trucks set counted_at=now()`);
  assert.equal((await one('select count(*)::int n from app_private.techcheck_notices where closed_at is null')).n, 0);
  assert.equal(await remind('2026-12-30T13:42:00Z'), 0);
});
