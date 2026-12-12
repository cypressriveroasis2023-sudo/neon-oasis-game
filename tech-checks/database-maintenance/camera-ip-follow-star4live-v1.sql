-- Tech Check goqrnolcvqnirjmzaeyk. James Martin, 11 Dec 2026: "when vcc reads the cameras it updates the active ip
-- address" (SPOTTER 261 got a new SIM: 38.246.194.24, COS still had 166.203.205.187).
-- When the Star4Live/VCC read (camera-provider-reconcile, cron job 4, every 15 min) writes a camera row that VCC
-- reports ONLINE with a public IP different from the saved one, the saved public_ip follows it.
--   * Star4Live cameras only: never Sniper / CAM V (their endpoints go through camera_inventory_audit) or Reconeyez.
--   * Only while VCC says Online: the camera itself reported that address.
--   * A public IPv4 only (no 10/8, 172.16/12, 192.168/16, 100.64/10, 127/8, 0/8).
--   * Skipped when another unit's Online camera reports the same IP (logged as 'shared_ip').
--   * No camera_inventory_audit row: camera_connection_invalidate_v1 (BEFORE UPDATE, runs after this one by name)
--     bumps connection_revision, clears old port results and writes camera_health_history 'saved_connection_changed'.
-- The InHand router's address is NOT used: a linked router can be the old one (SPOTTER 261's linked router is offline
-- since 9 Dec and its last address now belongs to SOLARSPOTTER 011).

create table if not exists app_private.camera_ip_follow_log (
  id bigserial primary key,
  camera_device_id bigint not null,
  unit_key text,
  old_ip inet,
  new_ip inet,
  applied boolean not null,
  reason text not null,
  at timestamptz not null default clock_timestamp()
);
revoke all on app_private.camera_ip_follow_log from public, anon, authenticated;

create or replace function app_private.camera_ip_follow_star4live_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_ip text := new.source_metadata->>'publicIp';
  v_new inet;
  v_shared text;
begin
  if coalesce(new.vigilant_status,'') <> 'Online'
     or lower(coalesce(new.monitoring_profile,'')) in ('sniper','camv','reconeyez')
     or coalesce(new.activation_state,'') = 'deactivated'
     or v_ip is null or v_ip !~ '^\d{1,3}(\.\d{1,3}){3}$' then
    return new;
  end if;
  begin v_new := v_ip::inet; exception when others then return new; end;
  if v_new << '10.0.0.0/8'::inet or v_new << '172.16.0.0/12'::inet or v_new << '192.168.0.0/16'::inet
     or v_new << '100.64.0.0/10'::inet or v_new << '127.0.0.0/8'::inet or v_new << '0.0.0.0/8'::inet then
    return new;
  end if;
  if new.public_ip is not distinct from v_new then return new; end if;
  -- Only act when this read is new evidence (the reconcile rewrites source_metadata every run).
  if tg_op = 'UPDATE' and old.public_ip is distinct from new.public_ip then return new; end if;
  select string_agg(distinct o.unit_key, ', ') into v_shared
    from public.camera_devices o
   where o.id <> new.id and o.unit_key is distinct from new.unit_key
     and coalesce(o.activation_state,'') <> 'deactivated' and o.vigilant_status = 'Online'
     and o.source_metadata->>'publicIp' = v_ip;
  if v_shared is not null then
    if not exists (select 1 from app_private.camera_ip_follow_log l where l.camera_device_id = new.id and l.new_ip = v_new
                   and l.reason like 'shared_ip%' and l.at > now() - interval '1 day') then
      insert into app_private.camera_ip_follow_log(camera_device_id, unit_key, old_ip, new_ip, applied, reason)
      values (new.id, new.unit_key, new.public_ip, v_new, false, 'shared_ip with '||v_shared);
    end if;
    return new;
  end if;
  insert into app_private.camera_ip_follow_log(camera_device_id, unit_key, old_ip, new_ip, applied, reason)
  values (new.id, new.unit_key, new.public_ip, v_new, true, 'star4live_online');
  new.public_ip := v_new;
  return new;
end $$;
revoke all on function app_private.camera_ip_follow_star4live_v1() from public, anon, authenticated;

-- Named to run before camera_connection_invalidate_v1 (BEFORE triggers fire in name order).
drop trigger if exists camera_a_ip_follow_star4live_v1 on public.camera_devices;
create trigger camera_a_ip_follow_star4live_v1
  before update of source_metadata, vigilant_status on public.camera_devices
  for each row execute function app_private.camera_ip_follow_star4live_v1();

-- Read for Owner / IT checks: what moved in the last N days.
create or replace function public.cos_camera_ip_follow_recent_v1(p_days integer default 7)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('unit', l.unit_key, 'camera', l.camera_device_id, 'from', host(l.old_ip),
           'to', host(l.new_ip), 'applied', l.applied, 'reason', l.reason, 'at', l.at) order by l.at desc), '[]'::jsonb)
    from app_private.camera_ip_follow_log l
   where l.at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 60)));
$$;
revoke all on function public.cos_camera_ip_follow_recent_v1(integer) from public, anon, authenticated;
grant execute on function public.cos_camera_ip_follow_recent_v1(integer) to service_role;

-- Rollback (stops the following; IPs already moved stay, each one's old value is in the log):
--   drop trigger if exists camera_a_ip_follow_star4live_v1 on public.camera_devices;
--   drop function if exists app_private.camera_ip_follow_star4live_v1();
--   drop function if exists public.cos_camera_ip_follow_recent_v1(integer);
-- To put the old IPs back as well:
--   update public.camera_devices d set public_ip = f.old_ip
--     from (select distinct on (camera_device_id) camera_device_id, old_ip from app_private.camera_ip_follow_log
--           where applied order by camera_device_id, at) f where d.id = f.camera_device_id;
