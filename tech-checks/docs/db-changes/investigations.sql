-- Tech Check. Private owner queue. Rollback: unschedule cos-investigations, remove the tab
-- and withdraw the function. Preserve the records and private bucket for the owner.
-- No changes to fleet placement, recording settings, provider schedules or contact lists.
create table public.cos_investigations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  request_id uuid not null,
  unique (owner_id, request_id),
  email text not null check(char_length(email) between 5 and 20000),
  notes jsonb not null default '[]',
  title text not null default 'New investigation',
  status text not null default 'queued' check(status in ('queued','running','needs_input','ready','approved','cancelled','failed')),
  phase text not null default 'intake' check(phase in ('intake','sources','search','collect','review','done')),
  stage text not null default 'Waiting for GPT to read the request',
  progress int not null default 0 check(progress between 0 and 100),
  revision int not null default 1,
  question text,
  work jsonb not null default '{}',
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lease_until timestamptz,
  attempts int not null default 0,
  check((status='approved')=(approved_at is not null)),
  check(status not in ('approved','ready') or (phase='done' and work ? 'report' and progress=100))
);
create index investigation_pending on public.cos_investigations(updated_at) where status in ('queued','running');
create table public.cos_investigation_frames (
  case_id uuid references public.cos_investigations(id) on delete cascade,
  frame_id uuid not null, fetched_chars int not null default 0, jpeg text not null check(length(jpeg) between 4 and 3000000),
  primary key (case_id,frame_id), created_at timestamptz not null default now()
);
create table public.cos_investigation_history (
  case_id uuid references public.cos_investigations(id), revision int, owner_id uuid not null,
  stage text not null, status text not null, at timestamptz not null default now(),
  snapshot jsonb, primary key(case_id, revision)
);
alter table public.cos_investigations enable row level security;
alter table public.cos_investigation_history enable row level security;
alter table public.cos_investigation_frames enable row level security;
revoke all on public.cos_investigations, public.cos_investigation_history, public.cos_investigation_frames from public, anon, authenticated, service_role;
grant select,insert,update on public.cos_investigations to service_role;
grant select,insert,delete on public.cos_investigation_frames to service_role;
grant insert on public.cos_investigation_history to service_role;
insert into storage.buckets (id,name,public,allowed_mime_types) values
('cos-investigations','cos-investigations',false,array['image/jpeg','video/mp4']);

-- Bind once, outside the published bundle. A display name, reassigned email or
-- another owner role cannot inherit the submitting owner's investigations.
create table public.cos_investigator_owner (
  singleton boolean primary key default true check(singleton),
  user_id uuid not null references auth.users(id)
);
alter table public.cos_investigator_owner enable row level security;
revoke all on public.cos_investigator_owner from public,anon,authenticated,service_role;
grant select on public.cos_investigator_owner to service_role;
insert into public.cos_investigator_owner(user_id) values
  (current_setting('cos.investigator_owner_id')::uuid);
create function app_private.investigation_owner(p uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles a join auth.users u on u.id=a.user_id
  where a.user_id=p and a.active and a.role='owner' and a.archived_at is null
  and u.email_confirmed_at is not null and exists (select from public.cos_investigator_owner x where x.user_id=p)
  and (u.banned_until is null or u.banned_until<now()) and u.deleted_at is null)
$$;
revoke all on function app_private.investigation_owner(uuid) from public, anon, authenticated;
create function app_private.investigation_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not app_private.investigation_owner(new.owner_id) then raise exception 'Owner unavailable'; end if;
 if tg_op='UPDATE' then
   if old.status in ('cancelled','approved') or new.owner_id<>old.owner_id or new.id<>old.id or
      new.email<>old.email or new.request_id<>old.request_id or
      (new.status='approved' and (old.status<>'ready' or old.work<>new.work)) then
     raise exception 'Invalid investigation change';
   end if;
   new.revision:=old.revision+1; new.updated_at:=clock_timestamp();
 end if;
 return new;
end $$;
create function app_private.investigation_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or old.status<>new.status or new.stage<>old.stage then
  insert into public.cos_investigation_history(case_id,revision,owner_id,stage,status,snapshot)
  values(new.id,new.revision,new.owner_id,new.stage,new.status,
    case when new.status in ('needs_input','failed','ready','approved','cancelled') then new.work end);
 end if;
 if new.status in ('needs_input','failed','ready') and new.status is distinct from old.status then
  insert into public.app_notifications(recipient_user_id,kind,title,body)
  values(new.owner_id,'owner_action',
    case when new.status='ready' then 'Investigation ready for approval' else 'Investigation needs your attention' end,
    'Open Investigations in COS to review case '||left(new.id::text,8)||'.');
 end if;
 if new.status in ('approved','cancelled','ready','failed','needs_input') then
   delete from public.cos_investigation_frames where case_id=new.id;
 end if;
 return new;
end $$;
revoke all on function app_private.investigation_guard(), app_private.investigation_event() from public, anon, authenticated;
create trigger investigation_guard before insert or update on public.cos_investigations
for each row execute function app_private.investigation_guard();
create trigger investigation_event after insert or update on public.cos_investigations
for each row execute function app_private.investigation_event();

-- One server-side step at a time. Reclaim abandoned leases and reject stale completions.
create function public.cos_investigation_claim() returns jsonb
language plpgsql security definer set search_path='' as $$
declare j public.cos_investigations;
begin
 if not pg_try_advisory_xact_lock(621216072) then return null; end if;
 if exists(select from public.cos_investigations where lease_until>now() and status='running') then return null; end if;
 select * into j from public.cos_investigations where status='running' and phase in ('sources','search','collect')
   and app_private.investigation_owner(owner_id) order by updated_at for update skip locked limit 1;
 if not found then return null; end if;
 if j.attempts>=3 then
   update public.cos_investigations set status='failed',phase='done',stage='Collection interrupted',
    question='The collector repeatedly timed out. Retry this case or narrow the time range.',lease_until=null where id=j.id;
   return null;
 end if;
 update public.cos_investigations set lease_until=now()+interval '180 seconds',attempts=attempts+1 where id=j.id returning * into j;
 return to_jsonb(j);
end $$;
revoke all on function public.cos_investigation_claim() from public, anon, authenticated;
grant execute on function public.cos_investigation_claim() to service_role;
