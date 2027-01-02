// The IT day SQL record (docs/db-changes/20270101_it_day.sql) on a blank PostgreSQL with stand-ins for the Tech Check
// tables it reads: it lists what waits for IT, leaves out what is done or belongs to a tech who has left, and browsers
// cannot call it. Synthetic rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const read = name => readFileSync(new URL('../../docs/db-changes/' + name, import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('the IT day lists what the shop has waiting, and only that', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private;
    create table public.profiles (user_id uuid primary key, role text not null, active boolean not null default true, archived_at timestamptz, full_name text, username text);
    insert into public.profiles (user_id, role, active, archived_at, full_name, username) values ('${U(1)}', 'owner', true, null, 'Synthetic Owner', 'owner'), ('${U(3)}', 'service', true, null, 'Alex Tech', 'atech'),
      ('${U(4)}', 'service', true, null, 'Other Tech', 'otech'), ('${U(5)}', 'service', false, now(), 'Gone Tech', 'gtech'), ('${U(6)}', 'service', true, null, 'Test Service', 'testservice'),
      ('${U(7)}', 'service', true, null, '', 'ctech');
    create table app_private.techcheck_transfers (service_actor uuid, service_name text, it_name text, manifest jsonb, state text, updated_at timestamptz, purpose text);
    create table app_private.techcheck_ticketfree_returns_v1 (id uuid default gen_random_uuid(), service_tech_id uuid, service_tech_name text, family text, unit_tag text, used_family text, used_tag text, notes text, state text, submitted_at timestamptz);
    create table app_private.shelf_stock (family text, unit_tag text, removed_at timestamptz);
    create table app_private.shelf_waiting (family text, unit_tag text, needs jsonb, note text, noted_at timestamptz, done_at timestamptz);
    -- Stand-ins for the shelf's own two lists. The real ones carry more conditions (still free in the shop, not sent since).
    create function app_private.shelf_ready_v1() returns setof app_private.shelf_stock language sql stable as $$ select * from app_private.shelf_stock where removed_at is null $$;
    create function app_private.shelf_waiting_v1() returns setof app_private.shelf_waiting language sql stable as $$ select * from app_private.shelf_waiting where done_at is null $$;
    create table public.service_truck_units (service_tech_id uuid, equipment_type text, unit_tag text, status text);
    create table public.morning_checks (service_tech_id uuid, submitted_at timestamptz);
    create table app_private.service_daily_reports (service_tech_id uuid, check_date date, submitted_at timestamptz);
    create table app_private.truck_moves (to_tech uuid, from_name text, equipment_type text, unit_tag text, state text, created_at timestamptz);
    create function app_private.techcheck_repairs_open_v1() returns table(equipment_key text, family text, unit_tag text, source text, source_id uuid, since timestamptz, checked_in_by text, came_from text, problem text, failed jsonb)
      language sql stable as $$ select 'spotter:260', 'Spotter', '260', 'return', null::uuid, '2026-12-30T16:00:00Z'::timestamptz, 'Synthetic IT', 'Alex Tech', 'Camera 2 has no picture', '[]'::jsonb $$;`);
  await db.exec(read('20270101_field_jobs.sql'));
  await db.exec(read('20270101_my_day.sql'));
  await db.exec(read('20270101_it_day.sql'));
  await db.exec(`
    insert into app_private.techcheck_ticketfree_returns_v1 (service_tech_id, service_tech_name, family, unit_tag, used_family, used_tag, notes, state, submitted_at) values
      ('${U(3)}', 'Alex Tech', 'Spotter', '901', null, null, ' All good ', 'waiting_it', '2027-01-02T20:51:00Z'),
      ('${U(4)}', 'Other Tech', 'Solar Spotter', '905', 'Spotter', '903', null, 'identity_review', '2027-01-04T15:02:00Z'),
      ('${U(4)}', 'Other Tech', 'Ranger', '906', null, null, null, 'checked_in', '2027-01-03T15:02:00Z');
    insert into app_private.techcheck_transfers values ('${U(3)}', 'Alex Tech', 'Synthetic IT', '[{"family":"Spotter","unit_tag":"250"},{"family":"Sniper","unit_tag":"322"}]', 'awaiting_service', '2027-01-04T12:40:00Z', 'truck_replenishment'),
      ('${U(4)}', 'Other Tech', 'Synthetic IT', '[{"family":"Ranger","unit_tag":"902"}]', 'discrepancy', '2027-01-04T13:00:00Z', 'installation'),
      ('${U(4)}', 'Other Tech', 'Synthetic IT', '[{"family":"Ranger","unit_tag":"907"}]', 'accepted', '2027-01-03T13:00:00Z', 'installation');
    insert into app_private.shelf_stock values ('Ranger', '001', null), ('Ranger', '002', null), ('Ranger', '003', now()), ('Solar Spotter', '010', null);
    insert into app_private.shelf_waiting values ('Spotter', '253', '["SD card","SIM card"]', 'Cams 1, 3', '2027-01-03T16:00:00Z', null), ('Spotter', '254', '[]', 'fixed', '2027-01-02T16:00:00Z', now());
    insert into public.service_truck_units values ('${U(4)}', 'Solar Spotter', null, 'used_restock_due'), ('${U(4)}', 'Sniper', null, 'unassigned'), ('${U(4)}', 'Ranger', '025', 'assigned'), ('${U(5)}', 'Ranger', null, 'unassigned'),
      ('${U(6)}', 'Spotter', null, 'unassigned'), ('${U(7)}', 'Ranger', null, 'unassigned');
    insert into public.cos_field_jobs (id, day, ticket, tech_id, tech_name, kind, site, position, of_stops, plan) values ('${U(61)}', '2027-01-04', '90001', '${U(3)}', 'Alex Tech', 'pickup', 'Synthetic Water Plant', 1, 1, '[{"key":"before"}]');
    insert into public.cos_field_job_asks (job_id, kind, text, by_id) values ('${U(61)}', 'equipment', 'I need two ratchet straps', '${U(3)}'), ('${U(61)}', 'help', 'Gate is locked, what now?', '${U(3)}');
    insert into public.cos_field_job_asks (job_id, kind, text, by_id, answer, answered_at) values ('${U(61)}', 'equipment', 'One more battery', '${U(3)}', 'On the shelf for you', now());`);
  const d = (await db.query('select public.cos_it_day_v1() d')).rows[0].d;
  assert.deepEqual(d.take_in.map(r => [r.family, r.tag, r.from, r.used, r.note, r.review]), [['Spotter', '901', 'Alex Tech', null, 'All good', false], ['Solar Spotter', '905', 'Other Tech', 'Spotter 903', null, true]]);
  assert.deepEqual(d.unsigned.map(t => [t.what, t.to, t.why]), [['Spotter 250, Sniper 322', 'Alex Tech', 'truck_replenishment']]);
  assert.deepEqual(d.differences.map(t => [t.what, t.to]), [['Ranger 902', 'Other Tech']]);
  // A tech who has left and the test login are not trucks to fill; a filled spot is not listed. A tech with no name
  // saved reads by the sign-in name, as on the shelf page.
  assert.deepEqual(d.trucks, [{tech: 'Other Tech', type: 'Sniper', used: false, ready: 0}, {tech: 'Other Tech', type: 'Solar Spotter', used: true, ready: 1}, {tech: 'ctech', type: 'Ranger', used: false, ready: 2}]);
  // The shelf wants one of each kind per real Service tech, and never fewer than 2 (three real techs here).
  assert.equal(d.want, 3);
  assert.deepEqual(d.shelf, [{family: 'Sniper', ready: 0}, {family: 'Ranger', ready: 2}, {family: 'Spotter', ready: 0}, {family: 'Solar Spotter', ready: 1}]);
  assert.deepEqual(d.not_ready.map(w => [w.family, w.tag, w.needs, w.note]), [['Spotter', '253', ['SD card', 'SIM card'], 'Cams 1, 3']]);
  assert.deepEqual(d.repairs.map(q => [q.family, q.tag, q.problem, q.from]), [['Spotter', '260', 'Camera 2 has no picture', 'Alex Tech']]);
  assert.deepEqual(d.asks.map(a => [a.text, a.tech, a.site, a.ticket]), [['I need two ratchet straps', 'Alex Tech', 'Synthetic Water Plant', '90001']]);
  const priv = (await db.query(`select has_function_privilege('authenticated', 'public.cos_it_day_v1()', 'execute') a, has_function_privilege('anon', 'public.cos_it_day_v1()', 'execute') b, has_function_privilege('service_role', 'public.cos_it_day_v1()', 'execute') c`)).rows[0];
  assert.deepEqual(priv, {a: false, b: false, c: true});
  // Nothing waiting reads as empty lists, never as null.
  await db.exec(`delete from app_private.techcheck_ticketfree_returns_v1; delete from app_private.techcheck_transfers; delete from public.service_truck_units; delete from app_private.shelf_waiting; delete from public.cos_field_job_asks;`);
  const none = (await db.query('select public.cos_it_day_v1() d')).rows[0].d;
  assert.deepEqual([none.take_in, none.unsigned, none.differences, none.trucks, none.not_ready, none.asks], [[], [], [], [], [], []]);
  await db.exec(`update public.profiles set active = false where role = 'service'`);
  assert.equal((await db.query('select public.cos_it_day_v1() d')).rows[0].d.want, 2);
});
