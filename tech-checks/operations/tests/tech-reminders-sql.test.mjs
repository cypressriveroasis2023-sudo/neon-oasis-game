import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('reminders: only what is missing, once a round, weekdays, only with the switch on', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private; create schema cron;
    create function cron.schedule(text,text,text) returns bigint language sql as 'select 1';
    create table public.profiles(user_id uuid primary key, full_name text, username text, active boolean default true, archived_at timestamptz, role text);
    create table app_private.techcheck_tech_phones(user_id uuid, phone text);
    create table public.morning_checks(service_tech_id uuid, submitted_at timestamptz);
    create table app_private.service_daily_reports(service_tech_id uuid, check_date date);
    create table public.cos_ai_switch(feature text primary key, enabled boolean);
    insert into public.profiles values('00000000-0000-0000-0000-000000000001','Josh Test','j',true,null,'service');
    insert into app_private.techcheck_tech_phones values('00000000-0000-0000-0000-000000000001','+15555550100');`);
  await db.exec(await readFile(new URL('../../docs/db-changes/20261230_tech_reminders.sql', import.meta.url), 'utf8'));
  const due = async (dry, at) => (await db.query('select * from public.cos_tech_reminders_due_v1($1,$2)', [dry, at])).rows;
  const eight = '2026-12-30T14:05:00Z';
  assert.equal((await due(false, eight)).length, 0); // switch off
  await db.exec("update public.cos_ai_switch set enabled=true");
  assert.equal((await due(false, '2026-12-30T13:05:00Z')).length, 0); // 7 AM
  assert.equal((await due(false, '2027-01-02T14:05:00Z')).length, 0); // Saturday
  assert.equal((await due(false, eight)).length, 1);
  assert.equal((await due(false, eight)).length, 0); // once a round
  await db.exec("insert into public.morning_checks values('00000000-0000-0000-0000-000000000001','2026-12-30T14:30:00Z')");
  const nine = await due(false, '2026-12-30T15:05:00Z');
  assert.deepEqual([nine[0].inspection, nine[0].stock], [false, true]);
  await db.exec("insert into app_private.service_daily_reports values('00000000-0000-0000-0000-000000000001','2026-12-30')");
  assert.equal((await due(false, '2026-12-30T22:05:00Z')).length, 0); // nothing left
});
