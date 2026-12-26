-- Victron readings the Helios console shows that are not the solar charger's:
-- battery temperature, the inverter / charger's state, and AC loads.
--
-- Additive only. The Victron fleet sync, the solar-charger tables (mppt_latest, mppt_history, mppt_paths_seen)
-- and their functions are not changed. The solar-charger reader (cos-vrm-mppt-sync) already downloads each
-- unit's whole Victron list; it now also hands these readings to cos_vrm_extra_save. Numbers only: a Victron
-- service and path name, a value and Victron's timestamp. Nothing is ever sent to Victron.

create table if not exists cos_vrm_private.extra_latest (
  installation_id bigint not null,
  service text not null,
  instance integer not null,
  path text not null,
  value numeric not null,
  observed_at timestamptz not null,
  checked_at timestamptz not null default now(),
  primary key (installation_id, service, instance, path)
);
-- One row per Helios: which kinds of device reported on it at the last read, so the console can say
-- "no inverter on this unit" instead of showing a blank it cannot explain.
create table if not exists cos_vrm_private.extra_units (
  installation_id bigint primary key,
  services text[] not null,
  checked_at timestamptz not null default now()
);
-- Names only (no values): which readings these devices publish, so new ones can be added on evidence.
create table if not exists cos_vrm_private.extra_paths_seen (
  service text not null,
  path text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (service, path)
);
alter table cos_vrm_private.extra_latest enable row level security;
alter table cos_vrm_private.extra_units enable row level security;
alter table cos_vrm_private.extra_paths_seen enable row level security;
revoke all on cos_vrm_private.extra_latest, cos_vrm_private.extra_units, cos_vrm_private.extra_paths_seen from public, anon, authenticated;

-- Save one batch. A row that is not exactly a known reading for a known Helios is skipped, never guessed.
-- Returns how many readings were kept.
create or replace function public.cos_vrm_extra_save(p_rows jsonb, p_units jsonb, p_paths jsonb)
returns integer language plpgsql security definer set search_path to '' as $function$
declare
  r jsonb; kept integer := 0; v_id bigint; v_instance integer; v_value numeric; v_at timestamptz; v_services text[];
  known constant text[] := array['system /Dc/Battery/Temperature','system /SystemState/State',
    'system /Ac/Consumption/L1/Power','system /Ac/Consumption/L2/Power','system /Ac/Consumption/L3/Power',
    'battery /Dc/0/Temperature',
    'vebus /State','vebus /Mode','vebus /Ac/Out/L1/P',
    'inverter /State','inverter /Mode','inverter /Ac/Out/L1/P',
    'multi /State','multi /Mode','multi /Ac/Out/L1/P'];
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 2000
    or jsonb_typeof(p_units) is distinct from 'array' or jsonb_array_length(p_units) > 200
    or jsonb_typeof(p_paths) is distinct from 'array' or jsonb_array_length(p_paths) > 400 then
    raise exception 'Invalid extra batch';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      if jsonb_typeof(r) is distinct from 'object' or (select count(*) from jsonb_object_keys(r)) <> 6
        or not (r ?& array['installationId','service','instance','path','value','observedAt'])
        or jsonb_typeof(r->'installationId') is distinct from 'number' or r->>'installationId' !~ '^[1-9][0-9]{0,15}$'
        or jsonb_typeof(r->'instance') is distinct from 'number' or r->>'instance' !~ '^[0-9]{1,4}$'
        or jsonb_typeof(r->'service') is distinct from 'string' or jsonb_typeof(r->'path') is distinct from 'string'
        or not ((r->>'service') || ' ' || (r->>'path') = any(known))
        or jsonb_typeof(r->'value') is distinct from 'number'
        or jsonb_typeof(r->'observedAt') is distinct from 'string' or length(r->>'observedAt') > 40 then
        continue;
      end if;
      v_id := (r->>'installationId')::bigint; v_instance := (r->>'instance')::integer;
      v_value := (r->>'value')::numeric; v_at := (r->>'observedAt')::timestamptz;
      if v_instance > 1000 or abs(v_value) > 100000 or v_at < '2000-01-01'::timestamptz or v_at > now() + interval '5 minutes'
        or not exists(select 1 from cos_vrm_private.installations i where i.installation_id = v_id and i.name ~* '^HELIOS[[:space:]]+[0-9]{1,3}$') then
        continue;
      end if;
      insert into cos_vrm_private.extra_latest as l(installation_id, service, instance, path, value, observed_at, checked_at)
        values (v_id, r->>'service', v_instance, r->>'path', v_value, v_at, now())
        on conflict (installation_id, service, instance, path) do update
          set value = case when excluded.observed_at >= l.observed_at then excluded.value else l.value end,
              observed_at = greatest(l.observed_at, excluded.observed_at), checked_at = now();
      kept := kept + 1;
    exception when others then
      -- One unreadable row never loses the rest of the batch.
      null;
    end;
  end loop;
  for r in select value from jsonb_array_elements(p_units) loop
    begin
      if jsonb_typeof(r) is distinct from 'object' or (select count(*) from jsonb_object_keys(r)) <> 2
        or not (r ?& array['installationId','services'])
        or jsonb_typeof(r->'installationId') is distinct from 'number' or r->>'installationId' !~ '^[1-9][0-9]{0,15}$'
        or jsonb_typeof(r->'services') is distinct from 'array' or jsonb_array_length(r->'services') > 30
        or exists(select 1 from jsonb_array_elements(r->'services') s where jsonb_typeof(s.value) is distinct from 'string' or (s.value #>> '{}') !~ '^[a-z]{2,24}$') then
        continue;
      end if;
      v_id := (r->>'installationId')::bigint;
      if not exists(select 1 from cos_vrm_private.installations i where i.installation_id = v_id and i.name ~* '^HELIOS[[:space:]]+[0-9]{1,3}$') then continue; end if;
      v_services := coalesce((select array_agg(distinct s.value #>> '{}' order by s.value #>> '{}') from jsonb_array_elements(r->'services') s), '{}'::text[]);
      insert into cos_vrm_private.extra_units as u(installation_id, services, checked_at) values (v_id, v_services, now())
        on conflict (installation_id) do update set services = excluded.services, checked_at = now();
    exception when others then
      null;
    end;
  end loop;
  for r in select value from jsonb_array_elements(p_paths) loop
    if jsonb_typeof(r) = 'object' and jsonb_typeof(r->'service') = 'string' and jsonb_typeof(r->'path') = 'string'
      and (r->>'service') ~ '^[a-z]{2,24}$' and (r->>'path') ~ '^/[A-Za-z0-9/]{1,60}$' then
      if exists(select 1 from cos_vrm_private.extra_paths_seen s where s.service = r->>'service' and s.path = r->>'path') then
        update cos_vrm_private.extra_paths_seen s set last_seen_at = now() where s.service = r->>'service' and s.path = r->>'path';
      elsif (select count(*) from cos_vrm_private.extra_paths_seen) < 800 then
        insert into cos_vrm_private.extra_paths_seen(service, path) values (r->>'service', r->>'path') on conflict do nothing;
      end if;
    end if;
  end loop;
  return kept;
end $function$;
revoke all on function public.cos_vrm_extra_save(jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.cos_vrm_extra_save(jsonb, jsonb, jsonb) to service_role;

-- One row per Helios that has been read. Times are epoch seconds; the page applies its own 45-minute cutoff.
--   batteryTemp:   the system's battery temperature, else a battery monitor's (newest wins, the system on a tie)
--   inverterState: the inverter / charger's own state, when one reports on the unit
--   systemState:   Victron's system state (what its console prints on a unit with no inverter)
--   acLoad:        AC consumption added over the phases, else the inverter's AC output
create or replace function public.cos_vrm_extra_read()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('units', coalesce((
    select jsonb_agg(x.unit order by x.name, x.installation_id) from (
      select i.name, i.installation_id, jsonb_build_object(
        'installationId', i.installation_id, 'name', i.name,
        'checkedAt', floor(extract(epoch from u.checked_at))::bigint,
        'hasInverter', u.services && array['vebus','inverter','multi'],
        'batteryTemp', t.value, 'batteryTempAt', floor(extract(epoch from t.observed_at))::bigint,
        'inverterState', s.value, 'inverterMode', m.value, 'inverterAt', floor(extract(epoch from s.observed_at))::bigint,
        'systemState', y.value, 'systemStateAt', floor(extract(epoch from y.observed_at))::bigint,
        'acLoad', coalesce(a.value, o.value), 'acLoadAt', floor(extract(epoch from coalesce(a.observed_at, o.observed_at)))::bigint
      ) as unit
      from cos_vrm_private.extra_units u
      join cos_vrm_private.installations i on i.installation_id = u.installation_id
      left join lateral (
        select l.value, l.observed_at from cos_vrm_private.extra_latest l
        where l.installation_id = u.installation_id
          and (l.service = 'system' and l.path = '/Dc/Battery/Temperature' or l.service = 'battery' and l.path = '/Dc/0/Temperature')
        order by l.observed_at desc, (l.service = 'system') desc, l.instance limit 1) t on true
      left join lateral (
        select l.value, l.observed_at, l.service, l.instance from cos_vrm_private.extra_latest l
        where l.installation_id = u.installation_id and l.service in ('vebus','inverter','multi') and l.path = '/State'
        order by l.observed_at desc, l.service, l.instance limit 1) s on true
      left join lateral (
        select l.value from cos_vrm_private.extra_latest l
        where l.installation_id = u.installation_id and l.service = s.service and l.instance = s.instance and l.path = '/Mode') m on true
      left join lateral (
        select l.value, l.observed_at from cos_vrm_private.extra_latest l
        where l.installation_id = u.installation_id and l.service = 'system' and l.path = '/SystemState/State'
        order by l.observed_at desc, l.instance limit 1) y on true
      left join lateral (
        select sum(l.value) as value, max(l.observed_at) as observed_at from cos_vrm_private.extra_latest l
        where l.installation_id = u.installation_id and l.service = 'system' and l.path like '/Ac/Consumption/L_/Power'
          and l.observed_at > (select max(n.observed_at) from cos_vrm_private.extra_latest n
            where n.installation_id = u.installation_id and n.service = 'system' and n.path like '/Ac/Consumption/L_/Power') - interval '20 minutes'
        having count(*) > 0) a on true
      left join lateral (
        select l.value, l.observed_at from cos_vrm_private.extra_latest l
        where l.installation_id = u.installation_id and l.service in ('vebus','inverter','multi') and l.path = '/Ac/Out/L1/P'
        order by l.observed_at desc, l.service, l.instance limit 1) o on true
      where i.name ~* '^HELIOS[[:space:]]+[0-9]{1,3}$'
    ) x), '[]'::jsonb));
$function$;
revoke all on function public.cos_vrm_extra_read() from public, anon, authenticated;
grant execute on function public.cos_vrm_extra_read() to service_role;
