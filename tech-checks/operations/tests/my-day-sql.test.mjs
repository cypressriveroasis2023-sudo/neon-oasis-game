// The My day SQL record (docs/db-changes/20270101_my_day.sql) on a blank PostgreSQL with stand-ins for the Tech Check
// tables it reads: it answers one tech's day and nobody else's, and browsers cannot call it. Synthetic rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const read = name => readFileSync(new URL('../../docs/db-changes/' + name, import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('my day reads one tech\u2019s checks, what waits for his signature and what he sent back', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private;
    create table public.profiles (user_id uuid primary key, role text not null, active boolean not null default true, archived_at timestamptz, full_name text);
    insert into public.profiles (user_id, role) values ('${U(1)}', 'owner'), ('${U(3)}', 'service'), ('${U(4)}', 'service');
    create table public.morning_checks (service_tech_id uuid, submitted_at timestamptz);
    create table app_private.service_daily_reports (service_tech_id uuid, check_date date, submitted_at timestamptz);
    create table app_private.techcheck_transfers (service_actor uuid, it_name text, manifest jsonb, state text, updated_at timestamptz, purpose text);
    create table app_private.truck_moves (to_tech uuid, from_name text, equipment_type text, unit_tag text, state text, created_at timestamptz);
    create table app_private.techcheck_ticketfree_returns_v1 (service_tech_id uuid, family text, unit_tag text, state text, submitted_at timestamptz);`);
  await db.exec(read('20270101_field_jobs.sql'));
  await db.exec(read('20270101_my_day.sql'));
  await db.exec(`
    insert into public.morning_checks values ('${U(3)}', '2027-01-04T12:52:00Z'), ('${U(3)}', '2027-01-03T12:50:00Z'), ('${U(4)}', '2027-01-04T13:00:00Z');
    insert into app_private.service_daily_reports values ('${U(4)}', '2027-01-04', '2027-01-04T13:05:00Z');
    insert into app_private.techcheck_transfers values ('${U(3)}', 'Synthetic IT', '[{"family":"Spotter","unit_tag":"950"},{"family":"Solar Spotter","unit_tag":"951"}]', 'awaiting_service', '2027-01-04T12:40:00Z', 'truck_replenishment'),
      ('${U(3)}', 'Synthetic IT', '[{"family":"Ranger","unit_tag":"952"}]', 'accepted', '2027-01-03T12:40:00Z', 'truck_replenishment'), ('${U(4)}', 'Synthetic IT', '[{"family":"Sniper","unit_tag":"953"}]', 'awaiting_service', '2027-01-04T12:41:00Z', 'installation');
    insert into app_private.truck_moves values ('${U(3)}', 'Other Tech', 'Ranger', '954', 'waiting', '2027-01-04T12:45:00Z'), ('${U(3)}', 'Other Tech', 'Ranger', '955', 'accepted', '2027-01-04T12:46:00Z');
    insert into app_private.techcheck_ticketfree_returns_v1 values ('${U(3)}', 'Ranger', '015', 'waiting_it', now() - interval '1 day'), ('${U(3)}', 'Spotter', '777', 'checked_in', now() - interval '2 days'),
      ('${U(3)}', 'Spotter', '700', 'checked_in', now() - interval '30 days'), ('${U(4)}', 'Sniper', '800', 'waiting_it', now());`);
  const day = async tech => (await db.query(`select public.cos_my_day_v1('${tech}', '2027-01-04') d`)).rows[0].d;
  const mine = await day(U(3));
  assert.equal(Date.parse(mine.inspection), Date.parse('2027-01-04T12:52:00Z'));
  assert.equal(mine.stock, null);
  assert.deepEqual(mine.take_in.map(t => [t.what, t.from, t.why]), [['Spotter 950, Solar Spotter 951', 'Synthetic IT', 'truck_replenishment'], ['Ranger 954', 'Other Tech', 'truck_to_truck']]);
  assert.deepEqual(mine.returned.map(r => [r.family, r.tag, r.state]), [['Spotter', '777', 'checked_in'], ['Ranger', '015', 'waiting_it']]);
  const other = await day(U(4));
  assert.deepEqual([other.take_in.length, other.returned.length, other.stock !== null], [1, 1, true]);
  const priv = (await db.query(`select has_function_privilege('authenticated', 'public.cos_my_day_v1(uuid,date)', 'execute') a, has_function_privilege('anon', 'public.cos_my_day_v1(uuid,date)', 'execute') b, has_function_privilege('service_role', 'public.cos_my_day_v1(uuid,date)', 'execute') c,
    has_table_privilege('authenticated', 'public.cos_field_job_asks', 'select') d, (select relrowsecurity from pg_class where relname = 'cos_field_job_asks') e`)).rows[0];
  assert.deepEqual(priv, {a: false, b: false, c: true, d: false, e: true});
  // An answer always carries its time.
  const job = (await db.query(`insert into public.cos_field_jobs (day, ticket, tech_id, tech_name, kind, site, position, of_stops, plan) values ('2027-01-04', '90001', '${U(3)}', 'T', 'pickup', 'S', 1, 1, '[{"key":"before"}]') returning id`)).rows[0].id;
  await db.query(`insert into public.cos_field_job_asks (job_id, kind, text, by_id) values ('${job}', 'help', 'Gate is locked', '${U(3)}')`);
  await assert.rejects(db.query(`update public.cos_field_job_asks set answer = 'Call the super'`));
  await db.query(`update public.cos_field_job_asks set answer = 'Call the super', answered_at = now(), answered_by = '${U(1)}'`);
});
