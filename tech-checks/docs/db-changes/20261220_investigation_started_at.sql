-- 2026-12-20  Investigations: "Working for" counts from the last start or resume (James: "A").
-- Tech Check goqrnolcvqnirjmzaeyk. Additive: one column, one trigger. Apply BEFORE deploying the
-- cos-investigations change that reads started_at (that change falls back to created_at if null).
-- APPLIED 20 Dec ~17:47 UTC as migration cos_investigation_started_at_v1.
-- No backfill: any UPDATE fires app_private.investigation_guard, which bumps revision and
-- updated_at (and investigation_event). A first try with a backfill was refused by the guard.
alter table public.cos_investigations add column if not exists started_at timestamptz;
alter table public.cos_investigations alter column started_at set default now();

create or replace function app_private.cos_investigation_started_at() returns trigger
language plpgsql as $$
begin
  -- A resume (owner's note) moves a stopped case back to queued: restart the clock there.
  if new.status = 'queued' and old.status in ('ready','failed','needs_input') then
    new.started_at := now();
  end if;
  return new;
end $$;
revoke all on function app_private.cos_investigation_started_at() from public;

drop trigger if exists cos_investigation_started_at on public.cos_investigations;
create trigger cos_investigation_started_at before update of status on public.cos_investigations
  for each row execute function app_private.cos_investigation_started_at();

-- The speed-test case was resumed at 11:23:15 AM CT, before this existed.
-- Triggers off for this one row only, so its revision (9) and updated_at stay as they were.
alter table public.cos_investigations disable trigger user;
update public.cos_investigations set started_at = '2026-12-20 17:23:15.233638+00'
 where id = 'aede5e5f-b6af-4228-b7be-df260d953811';
alter table public.cos_investigations enable trigger user;

-- Rollback (after redeploying cos-investigations without started_at):
-- drop trigger if exists cos_investigation_started_at on public.cos_investigations;
-- drop function if exists app_private.cos_investigation_started_at();
-- alter table public.cos_investigations drop column if exists started_at;
