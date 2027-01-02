// The walk test's SQL record (docs/db-changes/20270101_walk_test.sql) on a blank PostgreSQL with stand-in tables. Synthetic rows only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const sql = readFileSync(new URL('../../docs/db-changes/20270101_walk_test.sql', import.meta.url), 'utf8');
const U = '00000000-0000-4000-8000-000000000001';

test('the walk test table locks out browsers, and a unit finds its Watchful site: card link first, then the newest confirmed list', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private;
    create table public.profiles (user_id uuid primary key); insert into public.profiles values ('${U}');
    create function app_private.cos_unit_norm_v1(t text) returns text language sql immutable as $$ select upper(regexp_replace(t, '[^a-zA-Z0-9]', '', 'g')) $$;
    create table app_private.sched_watchful (watchful_project_id text, watchful_name text, time_zone text, armed_by_day jsonb);
    create table public.holiday_site_units (unit_key text, site_label text, created_at timestamptz default now());
    create table public.holiday_watchful_sites (site_label text, watchful_project_id text, confirmed boolean, matched_at timestamptz default now());
    create function public.cos_unit_watchful_link_v1(p_unit text) returns jsonb language sql stable as $$ select case when p_unit = 'SPOTTER 901' then jsonb_build_object('id', 'w2') end $$;
    insert into app_private.sched_watchful values ('w1', 'Yard One', null, '{"1":["18:00:00-23:59:59"]}'), ('w2', 'Yard Two', 'America/Chicago', '{}'), ('w3', 'Not sure', null, '{}');
    insert into public.holiday_site_units values ('SPOTTER 900', 'one'), ('SPOTTER 901', 'one'), ('SPOTTER 902', 'maybe');
    insert into public.holiday_watchful_sites values ('one', 'w1', true), ('maybe', 'w3', false);`);
  await db.exec(sql);
  const one = async q => (await db.query(q)).rows[0], site = async u => (await one(`select public.cos_walk_site_v1('${u}') r`))?.r ?? null;
  assert.deepEqual(await site('spotter-900'), {id: 'w1', name: 'Yard One', zone: 'America/Chicago', armed: {1: ['18:00:00-23:59:59']}});
  assert.equal((await site('SPOTTER 901')).id, 'w2');
  assert.equal(await site('SPOTTER 902'), null);
  assert.deepEqual(await one(`select relrowsecurity r, (select count(*) from pg_policy p where p.polrelid = c.oid)::int p, has_table_privilege('authenticated', c.oid, 'select') a, has_function_privilege('authenticated', 'public.cos_walk_site_v1(text)', 'execute') f, has_function_privilege('service_role', 'public.cos_walk_site_v1(text)', 'execute') s from pg_class c where relname = 'cos_walk_tests'`), {r: true, p: 0, a: false, f: false, s: true});
  const r = await one(`insert into public.cos_walk_tests (unit_key, tech_id, tech_name, cams) values ('SPOTTER 900', '${U}', 'Sam', '[]') returning status, rev`);
  assert.deepEqual(r, {status: 'open', rev: 0});
  await assert.rejects(db.exec(`update public.cos_walk_tests set status = 'gone'`));
});
