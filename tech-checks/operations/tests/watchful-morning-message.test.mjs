import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

// The 7 AM Watchful message: once a Central day, after 07:00, only when there is something to act on,
// hooked into the router-down alert job's answer and fully removed by its rollback.
const file = name => readFileSync(new URL('../../database-maintenance/' + name, import.meta.url), 'utf8');
const owner = '00000000-0000-4000-8000-0000000000c1', it = '00000000-0000-4000-8000-0000000000b1', svc = '00000000-0000-4000-8000-0000000000a1';
test('7 AM message: silent when nothing to do, once a day, then removed by rollback', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema storage; create schema app_private;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
    create type public.app_role as enum ('pending','it','service','owner');
    create table public.profiles(user_id uuid primary key, role public.app_role, active boolean default true, archived_at timestamptz, full_name text, username text);
    create table public.camera_devices(id bigserial primary key, unit_key text, device_name text, device_type text, device_model text, tech_check_unit_type text, do_not_use boolean, activation_state text);
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
    alter table storage.objects enable row level security;
    create table public.app_notifications(id bigserial, recipient_user_id uuid, kind text, title text, body text, unit_tag text);
    insert into public.profiles(user_id, role, full_name) values ('${owner}','owner','James'),('${it}','it','Teddy'),('${svc}','service','Josh');
    create function public.cos_mhelp_auth_alerts_safe_v1() returns jsonb language sql as $$select '[]'::jsonb$$;
    create function public.cos_sweep_watchdog_alerts_safe_v1() returns jsonb language sql as $$select '[]'::jsonb$$;
    create function public.cos_router_down_alerts_v1() returns jsonb language plpgsql as $f$
    begin
      if current_setting('test.stale', true) = '1' then
        return jsonb_build_object('ok', false, 'reason', 'no fresh InHand pull', 'alerts', public.cos_mhelp_auth_alerts_safe_v1() || public.cos_sweep_watchdog_alerts_safe_v1());
      end if;
      return jsonb_build_object('ok', true, 'alerts', '[]'::jsonb || public.cos_mhelp_auth_alerts_safe_v1() || public.cos_sweep_watchdog_alerts_safe_v1());
    end $f$;`);
  await db.exec(file('watchful-setup-check-v1.sql'));
  await db.exec(file('watchful-morning-message-v1.sql'));
  const def = async () => (await db.query("select pg_get_functiondef('public.cos_router_down_alerts_v1()'::regprocedure) d")).rows[0].d;
  assert.equal((await def()).split('ws_morning_alerts_safe_v1').length - 1, 2, 'hooked on both answers');
  await db.exec(file('watchful-morning-message-v1.sql'));
  assert.equal((await def()).split('ws_morning_alerts_safe_v1').length - 1, 2, 'applying twice changes nothing');

  const at = async t => (await db.query('select public.ws_morning_alerts_v1($1::timestamptz) v', [t])).rows[0].v;
  const notes = async () => Number((await db.query('select count(*) n from public.app_notifications')).rows[0].n);
  // 6:50 AM Central (12:50 UTC): too early
  assert.deepEqual(await at('2026-11-29T12:50:00Z'), []);
  assert.equal((await db.query('select count(*) n from app_private.ws_morning_watch')).rows[0].n, 0);
  // 7:11 AM: nothing to act on -> no message, but the day is done and a digest is saved
  assert.deepEqual(await at('2026-11-29T13:11:00Z'), []);
  assert.equal(Number((await db.query('select count(*) n from app_private.ws_digests')).rows[0].n), 1);
  assert.equal(await notes(), 0);
  // a watched camera with no Watchful reading appears later the same day: still nothing until tomorrow
  await db.query("insert into app_private.ws_unit_cameras(unit_key, site_name, position, camera_name, live_since) values ('SPOTTER 236','District West',1,'Spotter 236HD ch1', now() - interval '20 days')");
  assert.deepEqual(await at('2026-11-29T15:41:00Z'), []);
  // next morning: one message to Owner + IT, phone and in-app
  const out = await at('2026-11-30T13:11:00Z');
  assert.equal(out.length, 1);
  assert.match(out[0].title, /^Watchful this morning: /);
  assert.match(out[0].body, /Open Tech Check > Watchful setup check\.$/);
  assert.ok(!/offline\b(?! )/i.test(out[0].body.replace('not the same as offline', '')), 'never calls a camera offline');
  console.log('# morning message: ' + out[0].title + ' | ' + out[0].body);
  assert.equal(out[0].kind, 'down'); assert.equal(out[0].unit, null);
  assert.equal(await notes(), 2, 'Owner and IT, not Service');
  assert.deepEqual(await at('2026-11-30T13:41:00Z'), [], 'once a day');
  // through the router job, the stale-pull early return included
  await db.exec("select set_config('test.stale','1',false)");
  const viaJob = (await db.query("select public.cos_router_down_alerts_v1() v")).rows[0].v;
  assert.ok(Array.isArray(viaJob.alerts), 'the router job still answers, with the morning check inside it');

  await db.exec(file('watchful-morning-message-v1-rollback.sql'));
  assert.equal((await def()).includes('ws_morning_alerts_safe_v1'), false, 'unhooked');
  assert.ok((await def()).includes('cos_sweep_watchdog_alerts_safe_v1'), 'camera-check alert kept');
  assert.equal((await db.query("select count(*) n from pg_proc where proname like 'ws_morning_alerts%'")).rows[0].n, 0);
  assert.equal((await db.query("select public.cos_router_down_alerts_v1() v")).rows[0].v.reason, 'no fresh InHand pull', 'router job still answers');
  await db.close();
});
