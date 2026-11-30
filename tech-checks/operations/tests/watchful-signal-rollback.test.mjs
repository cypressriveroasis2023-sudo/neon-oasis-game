import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

// The r5 rollback puts Tech Check back exactly as GB-24 v1 left it (functions, views, tables, columns, triggers,
// constraints, grants), and the r5 change applies cleanly again afterwards.
const dir = new URL('../../database-maintenance/', import.meta.url);
const read = f => readFileSync(new URL(f, dir), 'utf8');
const base = `create role anon; create role authenticated; create role service_role;
  create schema auth; create schema storage; create schema app_private;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
  create type public.app_role as enum ('pending','it','service','owner');
  create table public.profiles(user_id uuid primary key, role public.app_role, active boolean default true, archived_at timestamptz, full_name text, username text);
  create table public.camera_devices(id bigserial primary key, unit_key text, device_name text, device_type text, device_model text, tech_check_unit_type text, do_not_use boolean default false, activation_state text);
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);`;
async function snapshot(db) {
  const q = async s => (await db.query(s)).rows;
  return {
    functions: await q(`select n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' f, pg_get_functiondef(p.oid) d, coalesce(p.proacl::text, '') acl
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app_private','public') and p.proname like 'ws\\_%' order by 1`),
    views: await q(`select schemaname || '.' || viewname v, definition from pg_views where schemaname = 'app_private' order by 1`),
    columns: await q(`select table_name, column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = 'app_private' order by 1, 2`),
    triggers: await q(`select c.relname, t.tgname, pg_get_triggerdef(t.oid) d from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'app_private' and not t.tgisinternal order by 1, 2`),
    constraints: await q(`select conrelid::regclass::text r, conname, pg_get_constraintdef(oid) d from pg_constraint where connamespace = 'app_private'::regnamespace order by 1, 2`),
    tableGrants: await q(`select table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema = 'app_private' order by 1, 2, 3`),
  };
}
test('rollback restores GB-24 v1 exactly; r5 applies again after it', async () => {
  const db = new PGlite();
  await db.exec(base); await db.exec(read('watchful-setup-check-v1.sql'));
  const v1 = await snapshot(db);
  await db.exec(read('watchful-signal-check-v2.sql'));
  const v2 = await snapshot(db);
  assert.notDeepEqual(v2.functions, v1.functions);
  await db.exec("select set_config('test.actor', '', false)");
  await db.exec(read('watchful-signal-check-v2-rollback.sql'));
  const back = await snapshot(db);
  for (const k of Object.keys(v1)) assert.deepEqual(back[k], v1[k], k + ' back to v1');
  await db.exec(read('watchful-signal-check-v2.sql'));
  assert.deepEqual((await snapshot(db)).functions.map(f => f.f), v2.functions.map(f => f.f));
  await db.close();
});
test('rollback stops, changing nothing, if a closed Pickup or an archived placement exists', async () => {
  const db = new PGlite();
  await db.exec(base); await db.exec(read('watchful-setup-check-v1.sql')); await db.exec(read('watchful-signal-check-v2.sql'));
  await db.exec("insert into app_private.ws_unit_placement(unit_key, placement) values ('FX 1', 'archived')");
  await assert.rejects(db.exec(read('watchful-signal-check-v2-rollback.sql')), /Rollback stopped/);
  await db.exec('rollback');
  assert.equal((await db.query("select count(*)::int n from pg_proc where proname = 'ws_signal_daily_check'")).rows[0].n, 1, 'nothing was changed');
  await db.close();
});
