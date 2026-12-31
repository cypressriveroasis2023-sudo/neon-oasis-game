-- Unit pictures for Snipers and CAM Vs too (James Martin, 31 Dec 2026, 12:32 PM CT: "yes" to adding them).
-- Tech Check project goqrnolcvqnirjmzaeyk. Read only. Used only by the edge function cos-field-view (service_role).
-- No existing object, cron job or audit action changes.
-- A Sniper or CAM V has one camera_devices row for the whole unit; its cameras sit behind router ports 1400-1900 and their
-- pictures are kept by cos-camera-wall in camera-wall/avigilon/<id>-<port>.jpg (and Watchful backups). This lists those units
-- with where they are and the customer, as cos_wall_read_v1 does for the Alibi cameras.
create or replace function public.cos_field_avigilon_units_v1()
returns table(camera_device_id bigint, unit_key text, placement text, customer text)
language sql stable security definer set search_path to 'public', 'app_private' as $$
  select d.id, d.unit_key, pl.placement, pl.customer
  from public.camera_devices d
  left join lateral app_private.cos_camera_place_v1(d.id) pl on true
  where (d.device_model = 'Sniper' or d.device_type = 'CAMV')
    and d.activation_state is distinct from 'deactivated' and d.do_not_use is not true and d.unit_key is not null
  order by d.unit_key, d.id;
$$;
revoke all on function public.cos_field_avigilon_units_v1() from public, anon, authenticated;
grant execute on function public.cos_field_avigilon_units_v1() to service_role;

-- Rollback:
-- drop function if exists public.cos_field_avigilon_units_v1();
