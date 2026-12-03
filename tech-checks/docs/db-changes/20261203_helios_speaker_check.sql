-- CAPTURES EXISTING LIVE STATE. NOT A MIGRATION. DO NOT APPLY.
--
-- Tech Check (Cameras On Site) project goqrnolcvqnirjmzaeyk.
-- Read only, 2026-12-03, after cron job 21 had already run.
-- These objects are already live. Running this file would rewrite them.
-- It is not under tech-checks/supabase/migrations/ because that folder is
-- pinned by the verify workflow: a new file there fails CI.
--
-- No camera_inventory_audit row, no new audit action, equipment_master
-- untouched. camera_devices is read, not written.
--
-- Cron job 21 (recorded, not scheduled by this file)
--   jobname  cos-helios-speaker-check
--   schedule 22,52 * * * *
--   active   true
--   database postgres / user postgres / nodename localhost
--   command (the vault lookup stays a lookup; the secret value is not here):
--     select net.http_post(
--       url := 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-helios-speaker-check',
--       headers := jsonb_build_object(
--         'Content-Type', 'application/json',
--         'x-region', 'us-east-1',
--         'x-camera-cron-secret',
--         (select decrypted_secret from vault.decrypted_secrets
--           where name = 'camera_health_cron_secret')),
--       body := '{}'::jsonb,
--       timeout_milliseconds := 60000);
--
-- Live function-definition md5 (md5 of pg_get_functiondef, 2026-12-03):
--   cos_helios_speaker_save_v1(jsonb)  badc3c241377bf1becfc9e738c2db157
--   cos_helios_speaker_targets_v1()    bf0512d8efb6a5fffb0f7d99c0b17b03
--   cos_helios_speakers_v1()           8ab16457a8b3f6e19ce69aa282f4689f
--
-- Edge function cos-helios-speaker-check, deployed version 1, verify_jwt off,
-- bundle sha256 25f7f34ad8105df0d2cbf8f8fd46748e82f9c403a2e73395d46500fbac2784f1.
-- Source: tech-checks/supabase/functions/cos-helios-speaker-check/index.ts
--
-- Undo is one guarded transaction in 20261203_helios_speaker_check.md.
-- Do not run it from this file. It unschedules only this command's md5,
-- refuses a later function body, and was not run.
-- Do not drop vault secret camera_health_cron_secret: the camera sweep uses it.
-- A screen that reads these results shows ok:false as
-- "Speaker not answering / Unknown", never Offline, and a shop unit is not an outage.

create sequence app_private.helios_speaker_checks_id_seq
  as bigint
  start with 1 increment by 1 minvalue 1 maxvalue 9223372036854775807
  cache 1 no cycle;

create table app_private.helios_speaker_checks (
  id bigint not null default nextval('app_private.helios_speaker_checks_id_seq'::regclass),
  unit_key text not null,
  public_ip text not null,
  port integer not null default 1700,
  ok boolean not null,
  ms integer,
  error text,
  checked_at timestamptz not null default now(),
  constraint helios_speaker_checks_pkey primary key (id)
);

alter sequence app_private.helios_speaker_checks_id_seq
  owned by app_private.helios_speaker_checks.id;

create index helios_speaker_checks_unit_at
  on app_private.helios_speaker_checks (unit_key, checked_at desc);

-- Live privileges: owner postgres only on the table (no RLS).
-- Execute on the three functions: postgres and service_role. Not anon, not authenticated.
revoke all on table app_private.helios_speaker_checks from public, anon, authenticated, service_role;

create or replace function public.cos_helios_speaker_targets_v1()
 returns table(unit_key text, public_ip text)
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select d.unit_key, min(host(d.public_ip)) as public_ip
    from public.camera_devices d
   where d.unit_key ilike 'helios%'
     and d.public_ip is not null
     and coalesce(d.activation_state,'') <> 'deactivated'
     and lower(coalesce(d.organization,'')) <> 'root'
   group by d.unit_key
$function$;

create or replace function public.cos_helios_speaker_save_v1(p_rows jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'app_private', 'pg_temp'
as $function$
declare n integer;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'bad rows'; end if;
  insert into app_private.helios_speaker_checks(unit_key, public_ip, port, ok, ms, error)
  select left(r->>'unit_key',80), left(r->>'public_ip',45), 1700, (r->>'ok')::boolean,
         nullif(r->>'ms','')::integer, left(r->>'error',200)
    from jsonb_array_elements(p_rows) r
   where coalesce(r->>'unit_key','') ilike 'helios%' and coalesce(r->>'public_ip','') ~ '^\d{1,3}(\.\d{1,3}){3}$';
  get diagnostics n = row_count;
  delete from app_private.helios_speaker_checks where checked_at < now() - interval '8 days';
  return n;
end $function$;

create or replace function public.cos_helios_speakers_v1()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public', 'app_private', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'unit', l.unit_key, 'ip', l.public_ip, 'port', l.port, 'ok', l.ok, 'ms', l.ms, 'at', l.checked_at,
           'lastOk', (select max(c.checked_at) from app_private.helios_speaker_checks c where c.unit_key = l.unit_key and c.ok))
         order by l.unit_key), '[]'::jsonb)
    from (select distinct on (unit_key) * from app_private.helios_speaker_checks order by unit_key, checked_at desc) l
$function$;

revoke all on function public.cos_helios_speaker_targets_v1() from public;
revoke all on function public.cos_helios_speaker_save_v1(jsonb) from public;
revoke all on function public.cos_helios_speakers_v1() from public;
grant execute on function public.cos_helios_speaker_targets_v1() to service_role;
grant execute on function public.cos_helios_speaker_save_v1(jsonb) to service_role;
grant execute on function public.cos_helios_speakers_v1() to service_role;
