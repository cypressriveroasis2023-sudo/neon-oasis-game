-- COS daily SD card check (James, 11 Dec 2026): "I have all of my stored video on sd card currently for my entire fleet.
-- I need a good way to check this and get a daily report ... 0 footage ... would be a service call."
-- Chose: SD report first; email + board tab; replaces his Windows "COS SD" task once it works.
-- Read-only at the cameras (cos-sd-check edge function). These tables only hold what was read.

create table if not exists app_private.sd_check_results (
  day date not null,                       -- the Central calendar day whose recording is measured
  camera_device_id bigint not null,
  unit_key text not null,
  camera text not null,
  placement text,                          -- FIELD / SHOP from mHelp, null when COS could not match the unit
  customer text,
  checked_at timestamptz not null default now(),
  attempts int not null default 1,
  reached boolean not null,
  error text,
  sd_num int,
  sd_status int,
  total_mb bigint,
  free_mb bigint,
  recorded_s int,                          -- seconds of that day on the card (union of segments)
  segments int,
  motion_events int,
  week_old boolean,                        -- footage exists 7 days before that day
  verdict text not null check (verdict in ('red','amber','green','grey')),
  reason text,
  primary key (day, camera_device_id)
);
create table if not exists app_private.sd_check_mail (
  day date primary key,
  sent_at timestamptz not null default now(),
  gmail_id text,
  counts jsonb
);
alter table app_private.sd_check_results enable row level security;
alter table app_private.sd_check_mail enable row level security;

-- The cameras still to check for a day: active Alibi cameras with an address COS can reach, field units first.
create or replace function public.cos_sd_targets_v1(p_day date, p_limit int default 40)
returns table (camera_device_id bigint, unit_key text, camera text, serial text, host text, port int, placement text, customer text)
language sql security definer set search_path = public, app_private as $$
  with cams as (
    select d.id, d.unit_key, d.device_name, d.device_serial,
           replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', '') as host,
           (split_part(d.source_metadata->>'localIp', '.', 4))::int * 100 as port,
           d.mhelp_product_id
    from public.camera_devices d
    where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated'
      and d.unit_key is not null and d.source_metadata->>'localIp' ~ '\.(14|15|16|17)$'
  ), placed as (
    select c.*, coalesce(f1.placement, f2.placement) as placement, coalesce(f1.customer, f2.customer) as customer
    from cams c
    left join app_private.cos_mhelp_field_list f1 on f1.mhelp_product_id = c.mhelp_product_id
    left join lateral (select f.placement, f.customer from app_private.cos_mhelp_field_list f
                       where upper(regexp_replace(f.unit_number, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(c.unit_key, '[^A-Za-z0-9]', '', 'g'))
                       limit 1) f2 on f1.mhelp_product_id is null
  )
  select p.id, p.unit_key, p.device_name, p.device_serial, p.host, p.port, p.placement, p.customer
  from placed p
  left join app_private.sd_check_results r on r.day = p_day and r.camera_device_id = p.id
  where p.host ~ '^\d{1,3}(\.\d{1,3}){3}$'
    and (r.camera_device_id is null or (not r.reached and r.attempts < 2 and r.checked_at < now() - interval '20 minutes'))
  order by (p.placement = 'FIELD') desc nulls last, r.camera_device_id nulls first, p.unit_key, p.port
  limit greatest(1, least(p_limit, 2000));
$$;

create or replace function public.cos_sd_save_v1(p_day date, p_rows jsonb)
returns int language plpgsql security definer set search_path = public, app_private as $$
declare n int;
begin
  insert into app_private.sd_check_results as t (day, camera_device_id, unit_key, camera, placement, customer, checked_at, reached, error,
      sd_num, sd_status, total_mb, free_mb, recorded_s, segments, motion_events, week_old, verdict, reason)
  select p_day, (r->>'camera_device_id')::bigint, r->>'unit_key', r->>'camera', r->>'placement', r->>'customer', now(),
         (r->>'reached')::boolean, r->>'error', (r->>'sd_num')::int, (r->>'sd_status')::int, (r->>'total_mb')::bigint, (r->>'free_mb')::bigint,
         (r->>'recorded_s')::int, (r->>'segments')::int, (r->>'motion_events')::int, (r->>'week_old')::boolean, r->>'verdict', r->>'reason'
  from jsonb_array_elements(p_rows) r
  on conflict (day, camera_device_id) do update set
    checked_at = excluded.checked_at, attempts = t.attempts + 1, reached = excluded.reached, error = excluded.error,
    sd_num = excluded.sd_num, sd_status = excluded.sd_status, total_mb = excluded.total_mb, free_mb = excluded.free_mb,
    recorded_s = excluded.recorded_s, segments = excluded.segments, motion_events = excluded.motion_events,
    week_old = excluded.week_old, verdict = excluded.verdict, reason = excluded.reason, placement = excluded.placement, customer = excluded.customer;
  get diagnostics n = row_count;
  return n;
end $$;

-- The day's report: every camera checked, worst first, plus how many were not checked yet.
create or replace function public.cos_sd_report_v1(p_day date default null)
returns jsonb language sql security definer set search_path = public, app_private as $$
  with d as (select coalesce(p_day, (select max(day) from app_private.sd_check_results)) as day),
  rows as (
    select r.* from app_private.sd_check_results r, d where r.day = d.day
  )
  select jsonb_build_object(
    'day', (select day from d),
    'checkedAt', (select max(checked_at) from rows),
    'counts', jsonb_build_object(
      'red', (select count(*) from rows where verdict = 'red'),
      'amber', (select count(*) from rows where verdict = 'amber'),
      'green', (select count(*) from rows where verdict = 'green'),
      'grey', (select count(*) from rows where verdict = 'grey'),
      'notChecked', (select count(*) from public.cos_sd_targets_v1((select day from d), 2000)) ),
    'mailed', (select to_jsonb(m) - 'counts' from app_private.sd_check_mail m, d where m.day = d.day),
    'cameras', coalesce((select jsonb_agg(jsonb_build_object(
        'id', camera_device_id, 'unit', unit_key, 'camera', camera, 'placement', placement, 'customer', customer,
        'verdict', verdict, 'reason', reason, 'reached', reached, 'error', error, 'recordedS', recorded_s, 'segments', segments,
        'motion', motion_events, 'weekOld', week_old, 'sdNum', sd_num, 'sdStatus', sd_status, 'totalMb', total_mb, 'freeMb', free_mb,
        'at', checked_at)
      order by array_position(array['red','amber','grey','green'], verdict), (placement = 'FIELD') desc nulls last, unit_key, camera) from rows), '[]'::jsonb)
  );
$$;

create or replace function public.cos_sd_mail_mark_v1(p_day date, p_gmail text, p_counts jsonb)
returns void language sql security definer set search_path = public, app_private as $$
  insert into app_private.sd_check_mail (day, gmail_id, counts) values (p_day, p_gmail, p_counts)
  on conflict (day) do nothing;
$$;

revoke all on function public.cos_sd_targets_v1(date, int), public.cos_sd_save_v1(date, jsonb), public.cos_sd_report_v1(date),
  public.cos_sd_mail_mark_v1(date, text, jsonb) from public, anon, authenticated;
grant execute on function public.cos_sd_targets_v1(date, int), public.cos_sd_save_v1(date, jsonb), public.cos_sd_report_v1(date),
  public.cos_sd_mail_mark_v1(date, text, jsonb) to service_role;

-- Rollback:
-- drop function if exists public.cos_sd_targets_v1(date,int), public.cos_sd_save_v1(date,jsonb), public.cos_sd_report_v1(date), public.cos_sd_mail_mark_v1(date,text,jsonb);
-- drop table if exists app_private.sd_check_mail, app_private.sd_check_results;
