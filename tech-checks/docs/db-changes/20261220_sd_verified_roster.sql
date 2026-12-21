-- Nightly SD checks. Apply before publishing the reader. No new cron job.
-- Record evidence on the same row as the check. Existing rows stay unverified.
-- Rollback: restore the prior cos-sd-check loader first. The new roster can
-- then be dropped, leaving the nullable audit data in place for review.
-- To remove the column too, reinstate the previous cos_sd_save_v1 definition
-- from the backup below before dropping audit. Do not discard evidence on rollback.
alter table app_private.sd_check_results add column audit jsonb;

-- Make the existing upsert atomic for evidence, assignment and measurements.
-- Fail closed if someone changed the saver during release.
do $migration$
declare old_sql text := pg_get_functiondef('public.cos_sd_save_v1(date,jsonb)'::regprocedure);
        s text;
begin
  if md5(old_sql) <> '8507ee95d4a18de0a73b0b62aaa7f38d' then raise exception 'SD save function changed'; end if;
  create table app_private.sd_save_backup_20261220 as select old_sql as definition;
  revoke all on app_private.sd_save_backup_20261220 from public, anon, authenticated;
  s := replace(old_sql, 'oldest_at, gaps)', 'oldest_at, gaps, audit)');
  s := replace(s, $a$then r->'gaps' end$a$, $b$then r->'gaps' end, r->'audit'$b$);
  s := replace(s, 'checked_at = excluded.checked_at,', 'checked_at = excluded.checked_at, unit_key = excluded.unit_key, camera = excluded.camera, audit = excluded.audit,');
  if s not like '%gaps, audit)%' or s not like $c$%end, r->'audit'%$c$ or s not like '%audit = excluded.audit,%' then
    raise exception 'SD evidence not attached';
  end if;
  execute s;
end $migration$;

-- Exact mHelp link or stored Product ID. Show holds but never contact them.
-- A verified non-standard port must belong to this endpoint, never a guessed address.
create function public.cos_sd_roster_v3(p_day date)
returns table(camera_device_id bigint, unit_key text, camera text, serial text,
 host text, port integer, placement text, customer text, kind text, product text,
 hold text, provider text, seen_at timestamptz, attempted_at timestamptz, attempts integer,
 retry boolean, audit jsonb, gaps jsonb)
language sql stable security definer set search_path = ''
as $function$
with inventory as (
 select d.id, d.unit_key, d.device_name, nullif(btrim(d.device_serial),'') sn,
    replace(coalesce(nullif(d.source_metadata->>'publicIp',''),host(d.public_ip)), '/32','') ip,
    d.source_metadata->>'localIp' lan,
    d.device_model ilike any(array['ALI-NR%','ALI-HR%']) rec,
    d.source_status, d.source_last_seen_at,
    coalesce(a.placement,f.placement) place, coalesce(a.customer,f.customer) client,
    coalesce(a.mhelp_product_id,f.mhelp_product_id)::text product,
    (a.mhelp_product_id is not null and f.mhelp_product_id is not null and a.mhelp_product_id <> f.mhelp_product_id) conflict,
    b.port verified_port, b.host verified_host
 from public.camera_devices d
 left join app_private.cos_mhelp_unit_link l on upper(l.unit_key) = upper(d.unit_key)
 left join app_private.cos_mhelp_field_list a on a.mhelp_product_id = l.mhelp_product_id::text
 left join app_private.cos_mhelp_field_list f on f.mhelp_product_id = d.mhelp_product_id
 left join lateral (
   select h.port, h.host from public.holiday_schedule_baselines h
   where h.camera_device_id = d.id and h.baseline_verified and h.port in (80,81,1400,1500,1600,1700,1900)
   order by h.baseline_captured_at desc nulls last, h.id desc limit 1
 ) b on true
 where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated' and d.unit_key is not null
), resolved as (
 select i.*,
   case when verified_host=ip then verified_port
        when lan ~ '\.19$' and rec then 81
        when lan ~ '\.(14|15|16|17)$' and not rec then right(lan,2)::int*100 end endpoint_port,
   count(*) over (partition by sn) serial_uses
 from inventory i
), candidates as (
 select k.*,count(*) filter(where place='FIELD') over(partition by ip,endpoint_port) field_uses
 from resolved k
)
select c.id,c.unit_key,c.device_name,c.sn,c.ip,c.endpoint_port,c.place,c.client,
 case when c.rec then 'recorder' else 'camera' end,c.product,
 case when c.conflict or c.product is null or c.place is null then 'Placement needs verification'
      when c.sn is null or c.serial_uses<>1 then 'Device serial needs verification'
      when c.ip is null or c.ip !~ '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' or c.endpoint_port is null
        or (c.rec and c.endpoint_port<>81) or (not c.rec and c.endpoint_port not in (80,1400,1500,1600,1700)) then 'Connection needs verification'
      when c.field_uses>1 or (c.place='SHOP' and c.field_uses>0) then 'Shared connection needs verification' end,
 c.source_status,c.source_last_seen_at,r.checked_at,coalesce(r.attempts,0),
 (r.camera_device_id is null or (not r.reached and r.attempts<2 and r.checked_at<now()-interval '20 minutes'
     and coalesce(r.error,'') !~* 'login refused|serial mismatch|HTTP 401|HTTP 403')),
 r.audit,r.gaps
from candidates c left join app_private.sd_check_results r on r.camera_device_id=c.id and r.day=p_day
order by (c.place='FIELD') desc nulls last, r.camera_device_id nulls first, c.unit_key, c.endpoint_port,c.id;
$function$;
revoke all on function public.cos_sd_roster_v3(date) from public, anon, authenticated;
grant execute on function public.cos_sd_roster_v3(date) to service_role;
