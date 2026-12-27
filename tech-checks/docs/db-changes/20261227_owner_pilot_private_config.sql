-- Non-secret owner-only commissioning configuration, through the authorized DB management connector.
-- Not an access grant or normal staff feature toggle. Install OFF. Only administrator writes.
create table app_private.staff_owner_pilot_config (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 approved_at timestamptz,
 expires_at timestamptz,
 check(not enabled or (approved_at is not null and expires_at is not null
       and expires_at>approved_at and expires_at<=approved_at+interval '2 hours'))
);
insert into app_private.staff_owner_pilot_config default values;
alter table app_private.staff_owner_pilot_config enable row level security;
revoke all on app_private.staff_owner_pilot_config from public,anon,authenticated,service_role;
create or replace function public.cos_staff_owner_pilot_config_v1()
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select enabled and approved_at<=now() and expires_at>now()
   from app_private.staff_owner_pilot_config where singleton),false)
$$;
revoke all on function public.cos_staff_owner_pilot_config_v1() from public,anon,authenticated;
grant execute on function public.cos_staff_owner_pilot_config_v1() to service_role;
-- Owner approval records a short-lived activation separately through the authorized administrator;
-- provider subscription must be removed while still in pilot mode, then disable configuration.
-- A lost/expired flag never re-enables customer processing because of the persisted pilot marker.
