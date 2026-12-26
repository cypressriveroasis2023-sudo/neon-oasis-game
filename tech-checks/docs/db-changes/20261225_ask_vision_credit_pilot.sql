-- Non-secret, time-bounded opt-in; does not enable the pilot or change billing.
create table if not exists public.cos_ask_vision_credit_pilot (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  expires_at timestamptz not null default '2027-01-02T00:00:00Z'
    check (expires_at <= '2027-01-02T00:00:00Z'::timestamptz),
  updated_at timestamptz not null default now()
);
alter table public.cos_ask_vision_credit_pilot enable row level security;
revoke all on table public.cos_ask_vision_credit_pilot from public,anon,authenticated,service_role;
grant select on table public.cos_ask_vision_credit_pilot to service_role;
insert into public.cos_ask_vision_credit_pilot(singleton,enabled) values(true,false)
on conflict(singleton) do nothing;
