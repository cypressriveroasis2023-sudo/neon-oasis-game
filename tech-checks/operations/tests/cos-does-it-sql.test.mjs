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
    create table app_private.nvr_channel_pictures(recorder bigint, channel integer, taken_at timestamptz);
    create table app_private.truck_restarts(id uuid, opened_at timestamptz); insert into app_private.truck_restarts values('${U(50)}',now()-interval '3 days');
    create table app_private.truck_restart_trucks(restart_id uuid, service_tech_id uuid, counted_at timestamptz);
    insert into app_private.truck_restart_trucks values('${U(50)}','${U(5)}',null);
    create table app_private.techcheck_notices(id uuid primary key default gen_random_uuid(), kind text not null constraint techcheck_notices_kind_check check (kind in ('handoff','return','move')), ref_id uuid not null, recipient uuid not null, title text, body text, created_at timestamptz default now(), texted_at timestamptz, text_status text, closed_at timestamptz, unique(kind,ref_id,recipient));
    create function app_private.techcheck_notice_open_v1(k text, r uuid, p uuid, t text, b text) returns void language sql as $$ insert into app_private.techcheck_notices(kind,ref_id,recipient,title,body) values(k,r,p,t,b) on conflict do nothing $$;`);
  const desk = read('../../docs/db-changes/20261223_work_desk.sql');
  await db.exec(desk); for (let i = 0; i < 2; i++) for (const f of ['cos-down-jobs-v1', 'cos-job-review-v1']) await db.exec(read(`../../database-maintenance/${f}.sql`));
  const one = async (q, p) => (await db.query(q, p)).rows[0];
  return {db, one, apply: async t => (await one('select public.cos_down_jobs_apply_v1($1) r', [JSON.stringify(t)])).r};
}

test('a down unit gets one job, mHelp comes first, and stays open when the unit is back', async () => {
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
  const done = (await jobs()).find(j => /901/.test(j.title)); assert.equal(done.status, 'open'); assert.match(done.auto_note, /^Back online .*\.$/);
  assert.ok((await one(`select back_at from public.cos_it_jobs where title='RANGER 901 is down'`)).back_at);
  // Down again before it was closed: the same job carries on. Closed while still down: it comes back as still down.
  await db.exec(`update app_private.cos_pulse_latest set direct=false where id=1`);
  r = await apply({901: {ticket: null, read: true}}); assert.equal(r.opened, 0);
  assert.match((await jobs()).find(j => /901/.test(j.title)).auto_note, /^Went down again/);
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

test('COS closes a job only on complete notes and an hour of every camera online', async () => {
  const {db, one} = await techCheck();
  const review = async (at = null) => (await one('select app_private.cos_job_review_v1(coalesce($1::timestamptz,now())) r', [at])).r;
  const job = async (n, unit) => { await db.query(`insert into public.cos_it_jobs(id,tech_id,title,do_today,unit,created_by,created_at) values($1,$2,$3,'Fix it',$4,$5,now()-interval '2 days')`, [U(n), U(2), unit + ' job', unit, U(1)]); };
  const report = (n, o = {}) => db.query(`insert into public.cos_it_job_reports(job_id,day,by_id,result,found_text,did,created_at,need_manager,need_text) values($1,current_date-$6::int,$2,$3,$4,$5,now()-make_interval(mins=>$7),$8,$9)`, [U(n), U(2), o.result ?? 'done', o.found ?? 'Battery was dead', o.did ?? 'Replaced the battery', o.days ?? 0, o.mins ?? 10, !!o.help, o.help ?? '']);
  const get = n => one('select * from public.cos_it_jobs where id=$1', [U(n)]);
  const upHour = n => db.query(`update public.cos_it_jobs set cams_up_since=now()-interval '61 minutes',cams_seen_at=now()-interval '5 minutes' where id=$1`, [U(n)]);
  await db.exec(`insert into public.camera_devices(id,unit_key,source,place) values(1,'RANGER 901','vigilant_control_center','FIELD'),(2,'RANGER 901','vigilant_control_center','FIELD'),(3,'SPOTTER 902','vigilant_control_center','FIELD'),(4,'SPOTTER 903','vigilant_control_center','SHOP');
    insert into app_private.cos_pulse_latest values(1,now(),'online',true),(2,now(),'offline',true),(3,now(),'online',true),(4,now(),'online',true);
    insert into app_private.nvr_channel_pictures values(3,2,now()-interval '10 minutes'),(3,3,now()-interval '5 hours'),(3,4,null);`);
  const quiet = {closed: 0, sentBack: 0, askedJames: 0, reminded: 0};

  // A manual job, unit typed another way. One camera has only an open port: no hour is counted, nothing closes, nobody is blamed.
  await job(101, 'Ranger-901'); await report(101);
  assert.deepEqual(await review(), quiet); assert.equal((await get(101)).cams_up_since, null);
  await db.exec(`update app_private.cos_pulse_latest set star='online' where id=2`);
  assert.deepEqual(await review(), quiet); assert.ok((await get(101)).cams_up_since, 'the hour starts');
  assert.deepEqual(await review(), quiet, 'not an hour yet');
  await upHour(101);
  assert.equal((await review()).closed, 1);
  const shut = await get(101); assert.deepEqual([shut.status, shut.auto_closed, shut.closed_by], ['done', true, null]);
  assert.match(shut.review_note, /^Closed by COS: the notes are complete, and all 2 cameras have been online since /);

  // Up for an hour is not enough: no report, not done, thin notes, or a question for James all keep it open.
  for (const [n, o] of [[102, null], [103, {result: 'not_done'}], [104, {found: 'It was down', did: 'Fixed it, all good now'}], [105, {help: 'A new pole'}]]) { await job(n, 'RANGER 901'); if (o) await report(n, o); await upHour(n); }
  let r = await review(); assert.deepEqual([r.closed, r.sentBack], [0, 1]);
  for (const n of [102, 103, 104, 105]) assert.equal((await get(n)).status, 'open');
  assert.equal((await get(104)).sent_back_note, 'Your notes do not say what was wrong or what you did to fix it. Add it and send the report again.');
  assert.equal((await one(`select count(*)::int n from app_private.techcheck_notices where kind='notes' and closed_at is null`)).n, 1);
  assert.deepEqual(await review(), quiet, 'sent back once, not every run');
  await db.query(`update public.cos_it_job_reports set found_text='Battery was dead',did='Replaced the battery',created_at=now()+interval '1 second' where job_id=$1`, [U(104)]);
  assert.equal((await review()).closed, 1, 'better notes close it');
  assert.equal((await one(`select count(*)::int n from app_private.techcheck_notices where kind='notes' and closed_at is null`)).n, 0);

  // A camera drops: the hour is lost, the report goes back once after two hours, and the second time James is asked.
  await job(106, 'RANGER 901'); await report(106, {mins: 30}); await upHour(106);
  await db.exec(`update app_private.cos_pulse_latest set star='offline',direct=false where id=2`);
  assert.deepEqual(await review(), quiet); assert.equal((await get(106)).cams_up_since, null);
  await db.query(`update public.cos_it_job_reports set created_at=now()-interval '121 minutes' where job_id=$1`, [U(106)]);
  assert.equal((await review()).sentBack, 1); assert.match((await get(106)).sent_back_note, /COS still shows 1 of 2 cameras off/);
  await db.query(`update public.cos_it_jobs set sent_back_at=now()-interval '5 hours' where id=$1`, [U(106)]);
  r = await review(); assert.deepEqual([r.sentBack, r.askedJames], [0, 1]); assert.match((await get(106)).needs_owner_why, /^Ada has reported this done twice\. COS still shows 1 of 2 cameras off\.$/);
  assert.equal((await review()).askedJames, 0, 'asked once');
  // The camera comes back by itself: still closed on the evidence, and the question goes away.
  await db.exec(`update app_private.cos_pulse_latest set star='online',direct=true where id=2`); await upHour(106);
  assert.equal((await review()).closed, 1); assert.equal((await get(106)).needs_owner_at, null);

  // A recorder's own cameras count: channel 3 has had no picture for hours (not proven, not blamed), channel 4 never existed.
  assert.deepEqual(await one(`select * from app_private.job_unit_cameras_v1('SPOTTER 902')`), {cams: 3, sure: 2, down: 0});
  // No unit, or one in the shop: COS cannot check it, so it asks and never closes.
  await job(107, ''); await report(107); await job(108, 'SPOTTER 903'); await report(108);
  assert.equal((await review()).askedJames, 2);
  assert.match((await get(107)).needs_owner_why, /names no unit/); assert.match((await get(108)).needs_owner_why, /no camera reading for SPOTTER 903/);
  // A gap in the readings starts the hour again.
  await job(109, 'RANGER 901'); await report(109); await db.query(`update public.cos_it_jobs set cams_up_since=now()-interval '3 hours',cams_seen_at=now()-interval '40 minutes' where id=$1`, [U(109)]);
  assert.equal((await review()).closed, 0);
});

test('one reminder a workday at 4 PM for missing notes, and James hears after two go unanswered', async () => {
  const {db, one} = await techCheck();
  const review = async at => (await one('select app_private.cos_job_review_v1($1::timestamptz) r', [at])).r;
  for (const [n, t] of [[201, 'RANGER 901 is down'], [202, 'SPOTTER 902 is down']]) await db.query(`insert into public.cos_it_jobs(id,tech_id,title,do_today,unit,created_by,created_at) values($1,$2,$3,'Fix it','X',$4,'2026-12-25T15:00:00Z')`, [U(n), U(2), t, U(1)]);
  assert.equal((await review('2026-12-26T22:30:00Z')).reminded, 0, 'Saturday');
  assert.equal((await review('2026-12-28T21:00:00Z')).reminded, 0, '3 PM');
  assert.equal((await review('2026-12-28T22:00:00Z')).reminded, 1);
  assert.equal((await review('2026-12-28T22:05:00Z')).reminded, 0, 'once a day');
  const n = await one(`select title,body from app_private.techcheck_notices where kind='notes'`);
  assert.equal(n.title, '2 jobs need your notes'); assert.match(n.body, /RANGER 901 is down, SPOTTER 902 is down/); assert.ok(n.body.length <= 220, 'the whole reminder fits in the text');
  // One is answered next day: only the other is reminded, and after three more hours James hears about that one.
  await db.query(`insert into public.cos_it_job_reports(job_id,day,by_id,result,did,left_text,created_at) values($1,'2026-12-29',$2,'not_done','Went to the site','Needs a pole','2026-12-29T20:00:00Z')`, [U(202), U(2)]);
  let r = await review('2026-12-29T22:00:00Z'); assert.deepEqual([r.reminded, r.askedJames], [1, 0]);
  assert.equal((await one(`select title from app_private.techcheck_notices where kind='notes' order by title desc limit 1`)).title, 'Your job notes are missing');
  assert.equal((await review('2026-12-30T00:00:00Z')).askedJames, 0, 'two hours');
  assert.equal((await review('2026-12-30T01:01:00Z')).askedJames, 1);
  const rows = (await db.query('select title,needs_owner_why w,reminders from public.cos_it_jobs order by title')).rows;
  assert.deepEqual(rows, [{title: 'RANGER 901 is down', w: 'Ada has not answered two reminders for the notes on this job.', reminders: 2}, {title: 'SPOTTER 902 is down', w: null, reminders: 0}]);
});

test('the phone page, the function and the database agree on what a note must say', async () => {
  const {one} = await techCheck();
  const {says} = await import('../../supabase/functions/cos-work-desk/rules.ts');
  for (const [text, want] of [['', false], ['done', false], ['Fixed it, all good now', false], ['camera is back online', false], ['battery battery', false], ['Battery was dead', true], ['Rebooted router', true], ['Bad SIM', true], ['Power cycled', true], ['Replaced the drive, playback works', true], ['No issue', false]]) {
    assert.equal(says(text), want, text); assert.equal((await one('select app_private.job_says_v1($1) x', [text])).x, want, text);
  }
});
