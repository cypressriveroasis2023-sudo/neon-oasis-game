-- Additive, isolated Ask Vision work conversations. Existing owner-private Vision is unchanged.
create table public.cos_ask_vision_turns (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  thread_id uuid not null,
  actor_id uuid not null references auth.users(id) on delete restrict,
  actor_name text not null,
  actor_role text not null check (actor_role in ('it','owner')),
  prompt text not null check (char_length(prompt) between 1 and 12000),
  image_data text check (image_data is null or char_length(image_data) <= 2800000),
  status text not null default 'queued' check (status in ('queued','running','completed','failed')),
  answer text,
  failure text,
  model text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(actor_id,request_id)
);
create index cos_ask_vision_thread_idx on public.cos_ask_vision_turns(actor_id,thread_id,created_at);
create index cos_ask_vision_recent_idx on public.cos_ask_vision_turns(created_at desc);
create unique index cos_ask_vision_one_active on public.cos_ask_vision_turns(actor_id) where status in ('queued','running');

create table public.cos_ask_vision_events (
  id bigint generated always as identity primary key,
  turn_id uuid not null references public.cos_ask_vision_turns(id) on delete restrict,
  kind text not null check (kind in ('submitted','started','model_request','tool_started','tool_result','completed','failed')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index cos_ask_vision_event_turn_idx on public.cos_ask_vision_events(turn_id,id);
-- No direct client-side access, including authenticated owner. All access is through the
-- new Edge endpoint which validates Supabase Auth, active profile, and bound owner.
alter table public.cos_ask_vision_turns enable row level security;
alter table public.cos_ask_vision_events enable row level security;
revoke all on public.cos_ask_vision_turns,public.cos_ask_vision_events from public,anon,authenticated;
grant select,insert,update on public.cos_ask_vision_turns to service_role;
grant select,insert on public.cos_ask_vision_events to service_role;
grant usage,select on sequence public.cos_ask_vision_events_id_seq to service_role;

-- Database transition audit is atomic with the turn. A user cannot forge messages or change status.
create function public.cos_ask_vision_record_transition() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.cos_ask_vision_events(turn_id,kind,detail)
    values(new.id,'submitted',jsonb_build_object('actor_role',new.actor_role,'has_image',new.image_data is not null));
  elsif new.status is distinct from old.status then
    insert into public.cos_ask_vision_events(turn_id,kind,detail)
    values(new.id,case new.status when 'running' then 'started' else new.status end,
      jsonb_strip_nulls(jsonb_build_object('model',new.model,'failure',new.failure)));
  end if;
  return new;
end $$;
revoke all on function public.cos_ask_vision_record_transition() from public,anon,authenticated;
grant execute on function public.cos_ask_vision_record_transition() to service_role;
create trigger cos_ask_vision_status_audit after insert or update of status on public.cos_ask_vision_turns
for each row execute function public.cos_ask_vision_record_transition();

-- Distinct employee-visible knowledge approval; existing owner entries default to private.
alter table public.vision_knowledge_entries add column if not exists it_visible boolean not null default false;
comment on column public.vision_knowledge_entries.it_visible is 'Owner-approved for employee Ask Vision grounding; never implicitly share existing private rules.';
