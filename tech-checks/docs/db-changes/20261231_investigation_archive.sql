-- APPLIED 31 Dec 2026 (migration cos_investigation_archive_v1; cron job 78).
-- Investigations: clear a case out to an archive, kept 90 days, then deleted for good.
-- James, 31 Dec 2026 10:22 AM CT: "i want to be able to cancel an investigation also or clear it out
-- but it can archive for a certain time."
-- Tech Check (goqrnolcvqnirjmzaeyk). Additive: one table, two service_role functions, one cron job.
-- public.cos_investigations, its guard and its triggers are NOT changed: archiving never edits a case,
-- so an approved or cancelled case (locked by investigation_guard) can still be cleared out.
-- The purge removes the case's files in Storage first (cos-investigations function, action 'purge'),
-- then calls cos_investigation_purge_v1, which deletes the rows.

begin;

create table public.cos_investigation_archive (
  case_id uuid primary key references public.cos_investigations(id) on delete cascade,
  archived_at timestamptz not null default now(),
  archived_by uuid not null,
  purge_after timestamptz not null,
  check (purge_after > archived_at)
);
alter table public.cos_investigation_archive enable row level security;
revoke all on public.cos_investigation_archive from public, anon, authenticated;
grant select, insert, delete on public.cos_investigation_archive to service_role;
create index cos_investigation_archive_purge on public.cos_investigation_archive (purge_after);

-- Archived cases whose 90 days are up, oldest first.
create or replace function public.cos_investigation_purge_due_v1(p_limit int default 5)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select case_id from public.cos_investigation_archive
   where purge_after < now()
   order by purge_after
   limit greatest(1, least(coalesce(p_limit, 5), 20));
$$;

-- Deletes one archived case whose time is up, and every row that points at it.
-- Frames and native-review attempts go by their own ON DELETE CASCADE; history, the archive
-- selection and the alert marks are cleared here. Refuses (false) anything not archived and due.
create or replace function public.cos_investigation_purge_v1(p_case uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select from public.cos_investigation_archive
                  where case_id = p_case and purge_after < now()) then
    return false;
  end if;
  delete from public.cos_investigation_history where case_id = p_case;
  delete from app_private.investigation_archive_selection where case_id = p_case;
  delete from app_private.investigation_alert_seen where case_id = p_case;
  delete from public.cos_investigations where id = p_case;
  return true;
end $$;

revoke all on function public.cos_investigation_purge_due_v1(int) from public, anon, authenticated;
revoke all on function public.cos_investigation_purge_v1(uuid) from public, anon, authenticated;
grant execute on function public.cos_investigation_purge_due_v1(int) to service_role;
grant execute on function public.cos_investigation_purge_v1(uuid) to service_role;

commit;

-- Cron (after the function is deployed): once a day at 3:21 AM CST (09:21 UTC; minute 21 is shared
-- with job 3, a light read). Calls only while something is due.
-- select cron.schedule('cos-investigation-archive-purge', '21 9 * * *', $c$
--   select net.http_post(
--     url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-investigations?forceFunctionRegion=us-east-1',
--     headers:=jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',
--       (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
--     body:='{"action":"purge"}'::jsonb, timeout_milliseconds:=140000)
--   where exists (select from public.cos_investigation_archive where purge_after < now());
-- $c$);

-- Rollback (restores every archived case to the list; nothing is lost while within 90 days):
-- select cron.unschedule('cos-investigation-archive-purge');
-- drop function public.cos_investigation_purge_v1(uuid);
-- drop function public.cos_investigation_purge_due_v1(int);
-- drop table public.cos_investigation_archive;
