-- The firmware each Victron device on a Helios runs, for the unit console's Details tab. Read only:
-- COS shows the version and never updates a device (updates stay in Victron's VRM portal).
--
-- Additive, on top of 20261226_cos_vrm_extra_readings.sql (already live). One new table and one new function;
-- cos_vrm_extra_read() is replaced with the same answer plus a `devices` list per unit, so its other fields
-- and its callers are unchanged. Nothing is ever sent to Victron.

create table if not exists cos_vrm_private.device_firmware (
  installation_id bigint not null,
  service text not null,
  instance integer not null,
  version text not null,
  product text,
  observed_at timestamptz not null,
  checked_at timestamptz not null default now(),
  primary key (installation_id, service, instance)
);
alter table cos_vrm_private.device_firmware enable row level security;
revoke all on cos_vrm_private.device_firmware from public, anon, authenticated;

-- Save one batch: one row per device. Anything that is not a short plain version for a known Helios is skipped.
create or replace function public.cos_vrm_firmware_save(p_rows jsonb)
returns integer language plpgsql security definer set search_path to '' as $function$
declare r jsonb; kept integer := 0; v_id bigint; v_at timestamptz;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then raise exception 'Invalid firmware batch'; end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    begin
      if jsonb_typeof(r) is distinct from 'object' or (select count(*) from jsonb_object_keys(r)) <> 6
        or not (r ?& array['installationId','service','instance','version','product','observedAt'])
        or jsonb_typeof(r->'installationId') is distinct from 'number' or r->>'installationId' !~ '^[1-9][0-9]{0,15}$'
        or jsonb_typeof(r->'instance') is distinct from 'number' or r->>'instance' !~ '^[0-9]{1,4}$' or (r->>'instance')::integer > 1000
        or jsonb_typeof(r->'service') is distinct from 'string'
        or not ((r->>'service') = any(array['solarcharger','battery','bms','vebus','inverter','multi','platform']))
        or jsonb_typeof(r->'version') is distinct from 'string' or (r->>'version') !~ '^[0-9A-Za-z][0-9A-Za-z .~_+-]{0,23}$'
        or jsonb_typeof(r->'product') not in ('string','null')
        or jsonb_typeof(r->'product') = 'string' and (r->>'product') !~ '^[0-9A-Za-z][0-9A-Za-z .~_+-]{0,23}$'
        or jsonb_typeof(r->'observedAt') is distinct from 'string' or length(r->>'observedAt') > 40 then
        continue;
      end if;
      v_id := (r->>'installationId')::bigint; v_at := (r->>'observedAt')::timestamptz;
      if v_at < '2000-01-01'::timestamptz or v_at > now() + interval '5 minutes'
        or not exists(select 1 from cos_vrm_private.installations i where i.installation_id = v_id and i.name ~* '^HELIOS[[:space:]]+[0-9]{1,3}$') then
        continue;
      end if;
      insert into cos_vrm_private.device_firmware as f(installation_id, service, instance, version, product, observed_at, checked_at)
        values (v_id, r->>'service', (r->>'instance')::integer, r->>'version', r->>'product', v_at, now())
        on conflict (installation_id, service, instance) do update
          set version = case when excluded.observed_at >= f.observed_at then excluded.version else f.version end,
              product = coalesce(excluded.product, f.product),
              observed_at = greatest(f.observed_at, excluded.observed_at), checked_at = now();
      kept := kept + 1;
    exception when others then
      null;
    end;
  end loop;
  return kept;
end $function$;
revoke all on function public.cos_vrm_firmware_save(jsonb) from public, anon, authenticated;
grant execute on function public.cos_vrm_firmware_save(jsonb) to service_role;

-- The same read as before, plus `devices` per unit: each device's firmware and, when three or more Helios
-- devices of the same kind and model report, the version most of them run (`common`).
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
        'acLoad', coalesce(a.value, o.value), 'acLoadAt', floor(extract(epoch from coalesce(a.observed_at, o.observed_at)))::bigint,
        'devices', coalesce((
          select jsonb_agg(jsonb_build_object('service', f.service, 'instance', f.instance, 'version', f.version,
              'common', c.common, 'at', floor(extract(epoch from f.observed_at))::bigint) order by f.service, f.instance)
          from cos_vrm_private.device_firmware f
          left join lateral (
            -- What most Helios devices of this same kind and model run. Needs three or more to mean anything.
            select mode() within group (order by g.version) as common
            from cos_vrm_private.device_firmware g
            join cos_vrm_private.installations gi on gi.installation_id = g.installation_id and gi.name ~* '^HELIOS[[:space:]]+[0-9]{1,3}$'
            where f.product is not null and g.service = f.service and g.product = f.product and g.checked_at > now() - interval '7 days'
            having count(*) >= 3) c on true
          where f.installation_id = u.installation_id and f.checked_at > now() - interval '7 days'), '[]'::jsonb)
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
