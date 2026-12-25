-- Tech Check (goqrnolcvqnirjmzaeyk). Applied 24 Dec 2026 ~22:55 UTC (migration cos_nvr_channel_pictures_v1) on James's
-- "Test one, then the rest" (4:54 PM CT), all but the job at the end. Function cos-nvr-pictures v1 deployed right after.
-- Test, SPOTTER 264 (not on a holiday schedule): cameras 2, 3 and 4 each gave a picture (59, 62 and 79 KB), 22:55-22:57 UTC.
-- 25 Dec 00:05 UTC, migration cos_nvr_batch_v1_materialized: the first five timed runs (6:00-6:04 PM CT) hit the 8 second limit
-- in cos_nvr_batch_v1 and took nothing; it now takes 0.4 s. The function below is the corrected one.
-- James, 24 Dec 2026, 4:00 PM CT: "i want the nvr units to show all 4 cameras like the other do on cos in the camera
-- card when opend up."
-- A recorder (ALI-NR*) is one row in camera_devices, so the video wall keeps one picture for it: its camera 1. This keeps
-- a picture of cameras 2, 3 and 4 as well, for the unit card only. Camera 1 stays the wall's own picture. Nothing that
-- exists is changed: one new table, one view, five functions and one job. All 66 recorders the nightly SD check read on
-- 21-23 Dec 2026 have cameras on channels 1 to 4 and no others.

create table app_private.nvr_channel_pictures (
 recorder bigint not null, channel integer not null check (channel between 2 and 4),
 tried_at timestamptz, taken_at timestamptz, ok boolean not null default false, error text, bytes integer,
 primary key (recorder, channel)
);
alter table app_private.nvr_channel_pictures enable row level security;
revoke all on app_private.nvr_channel_pictures from public, anon, authenticated;

-- Cameras 2 to 4 of every recorder that is its unit's only device (a unit with its own camera rows keeps its card as it is).
create view app_private.nvr_channels as
with devices as (
 select d.*, count(*) over (partition by d.unit_key) as unit_devices
 from public.camera_devices d
 where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated' and d.unit_key is not null
)
select d.id as recorder, c.channel, d.unit_key, d.device_name,
 replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', '') as host,
 app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp') as port
from devices d cross join generate_series(2, 4) as c(channel)
where d.device_model ilike 'ALI-NR%' and d.unit_devices = 1;
revoke all on app_private.nvr_channels from public, anon, authenticated;

-- One camera behind one recorder, with the password that recorder is known to take (camera_login_hints; 0 = the stored one).
create function public.cos_nvr_target_v1(p_recorder bigint, p_channel integer)
returns table(recorder bigint, channel integer, host text, port integer, password_index integer)
language sql stable security definer set search_path = '' as $$
 select n.recorder, n.channel, n.host, n.port, coalesce(h.password_index, 0)::integer
 from app_private.nvr_channels n left join public.camera_login_hints h on h.camera_device_id = n.recorder
 where n.recorder = p_recorder and n.channel = p_channel and n.host ~ '^\d{1,3}(\.\d{1,3}){3}$'
$$;

-- The next recorders whose cameras 2 to 4 are due, one line per recorder. Field only: the same verified list as the picture
-- rotation. A recorder is asked at least a minute after the rotation asked for its camera 1 and before that is due again,
-- so the two never ask one recorder at once. After a refused password it rests 6 hours.
-- Nothing is asked in the minutes the holiday jobs sign in to recorders (:07 and :37, and the 5:31 PM and 7:05 AM runs).
create function public.cos_nvr_batch_v1(p_limit integer default 6)
returns table(recorder bigint, host text, port integer, password_index integer, channels integer[])
language plpgsql security definer set search_path = '' as $$
declare central time := (now() at time zone 'America/Chicago')::time; m integer := extract(minute from now());
begin
 if m between 5 and 9 or m between 35 and 39 or central between time '17:28' and time '18:00'
   or central between time '07:00' and time '07:35' then return; end if;
 if not exists (select from app_private.cos_picture_scope s where s.enabled) then return; end if;
 if not pg_try_advisory_xact_lock(923206042) then return; end if;
 return query
 -- both views are read once, first: joined straight in, the planner ran them again for every row and passed the 8 second limit
 with targets as materialized (select t.id, t.binding from app_private.cos_pulse_targets t),
 cams as materialized (
  select v.recorder, v.channel, v.host, v.port from app_private.nvr_channels v where v.host ~ '^\d{1,3}(\.\d{1,3}){3}$'
 ), due as (
  select n.recorder, n.host, n.port, array_agg(n.channel order by n.channel) as channels, min(p.tried_at) as oldest,
   bool_or(p.tried_at is null) as fresh
  from cams n
  join targets t on t.id = n.recorder
  left join app_private.cos_pulse_latest x on x.id = t.id and x.binding = t.binding
  left join app_private.nvr_channel_pictures p on p.recorder = n.recorder and p.channel = n.channel
  left join app_private.cos_picture_lease l on l.device = n.recorder and l.port = 0
  where not coalesce(x.observed > now() - interval '150 seconds' and x.direct is false and x.star = 'offline' and x.misses = 2, false)
   and (p.tried_at is null or p.tried_at <= now() - interval '14 minutes 50 seconds')
   and (l.requested is null or l.requested < now() - interval '60 seconds'
     and (l.requested > now() - interval '14 minutes' or l.requested < now() - interval '16 minutes'))
   and not exists (select from app_private.nvr_channel_pictures r where r.recorder = n.recorder
     and r.error ilike '%password%' and r.tried_at > now() - interval '6 hours')
  group by n.recorder, n.host, n.port
 ), chosen as materialized (
  select d.* from due d order by d.fresh desc, d.oldest nulls first, d.recorder limit least(8, greatest(1, p_limit))
 ), claimed as (
  -- port 2 to 4 of the shared lease is the recorder's camera number (cameras use 0, Avigilon 1400 to 1900)
  insert into app_private.cos_picture_lease as b (device, port, requested)
  select c.recorder, k, clock_timestamp() from chosen c cross join unnest(c.channels) k
  on conflict on constraint cos_picture_lease_pkey do update set requested = excluded.requested
  where b.requested < excluded.requested - interval '90 seconds'
  returning b.device, b.port
 )
 select c.recorder, c.host, c.port, coalesce(h.password_index, 0)::integer, array_agg(k.port order by k.port)
 from chosen c join claimed k on k.device = c.recorder left join public.camera_login_hints h on h.camera_device_id = c.recorder
 group by c.recorder, c.host, c.port, h.password_index;
end $$;

-- An open card asking for one camera on its timer: the same rules as cos_wall_card_claim_v1.
create function public.cos_nvr_card_claim_v1(p_recorder bigint, p_channel integer, p_pid text)
returns text language plpgsql security definer set search_path = '' as $$
declare last_pic timestamptz;
begin
 if p_pid is null or p_pid !~ '^[0-9]+$' or p_channel is null or p_channel not between 2 and 4
   or not exists (select from app_private.cos_picture_scope s where s.enabled or s.pilot = p_pid)
   or not exists (select from app_private.cos_pulse_targets t where t.id = p_recorder and t.pid = p_pid)
   or not exists (select from app_private.nvr_channels n where n.recorder = p_recorder and n.channel = p_channel)
 then return 'denied'; end if;
 if exists (select from app_private.nvr_channel_pictures r where r.recorder = p_recorder
   and r.error ilike '%password%' and r.tried_at > now() - interval '6 hours') then return 'paused'; end if;
 select p.taken_at into last_pic from app_private.nvr_channel_pictures p where p.recorder = p_recorder and p.channel = p_channel;
 if last_pic > now() - interval '45 seconds' then return 'saved'; end if;
 insert into app_private.cos_picture_lease as l values (p_recorder, p_channel, clock_timestamp())
 on conflict (device, port) do update set requested = excluded.requested
 where l.requested < excluded.requested - interval '45 seconds';
 return case when found then 'capture' else 'busy' end;
end $$;

-- A failed try keeps the last good picture's own time, so an old picture is never shown as a new one.
create function public.cos_nvr_save_v1(p_rows jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
 insert into app_private.nvr_channel_pictures as p (recorder, channel, tried_at, taken_at, ok, error, bytes)
 select (r->>'recorder')::bigint, (r->>'channel')::integer, now(), case when (r->>'ok')::boolean then now() end,
  (r->>'ok')::boolean, r->>'error', (r->>'bytes')::integer
 from jsonb_array_elements(p_rows) r
 on conflict (recorder, channel) do update set tried_at = excluded.tried_at, taken_at = coalesce(excluded.taken_at, p.taken_at),
  ok = excluded.ok, error = excluded.error, bytes = coalesce(excluded.bytes, p.bytes);
 get diagnostics n = row_count;
 return n;
end $$;

-- Every such camera for the card, with the newest JPEG a phone already made of it (kept by cos-camera-wall as
-- thumbs/<id>-<seconds>.jpg; id = 1,000,000 + recorder x 100 + channel, the Camera Desk's own numbering).
create function public.cos_nvr_read_v1()
returns table(id bigint, recorder bigint, channel integer, unit_key text, placement text, customer text,
 taken_at timestamptz, tried_at timestamptz, ok boolean, error text, thumb text, thumb_at timestamptz)
language sql stable security definer set search_path = '' as $$
 with thumbs as (
  select distinct on (1) split_part(split_part(o.name, '/', 2), '-', 1)::bigint as id, o.name,
   to_timestamp(split_part(split_part(o.name, '-', 2), '.', 1)::bigint) as at
  from storage.objects o where o.bucket_id = 'camera-wall' and o.name ~ '^thumbs/1\d{6}-\d{10}\.jpg$'
  order by 1, 3 desc
 )
 select 1000000 + n.recorder * 100 + n.channel, n.recorder, n.channel, n.unit_key, pl.placement, pl.customer,
  p.taken_at, p.tried_at, coalesce(p.ok, false), p.error, h.name, h.at
 from app_private.nvr_channels n
 left join app_private.nvr_channel_pictures p on p.recorder = n.recorder and p.channel = n.channel
 left join lateral app_private.cos_camera_place_v1(n.recorder) pl on true
 left join thumbs h on h.id = 1000000 + n.recorder * 100 + n.channel
 order by n.unit_key, n.recorder, n.channel
$$;

revoke all on function public.cos_nvr_target_v1(bigint, integer), public.cos_nvr_batch_v1(integer),
 public.cos_nvr_card_claim_v1(bigint, integer, text), public.cos_nvr_save_v1(jsonb), public.cos_nvr_read_v1() from public, anon, authenticated;
grant execute on function public.cos_nvr_target_v1(bigint, integer), public.cos_nvr_batch_v1(integer),
 public.cos_nvr_card_claim_v1(bigint, integer, text), public.cos_nvr_save_v1(jsonb), public.cos_nvr_read_v1() to service_role;

-- LAST, only after cos-nvr-pictures is deployed and one recorder has been checked by hand: every minute, up to 6 recorders.
-- select cron.schedule('cos-nvr-pictures', '* * * * *', $job$
--   select net.http_post(
--     url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-nvr-pictures?forceFunctionRegion=us-east-1',
--     headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1',
--       'x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
--     body:='{"action":"rotate"}'::jsonb, timeout_milliseconds:=10000)
--   where now() >= timestamptz '2026-12-24 18:00 America/Chicago';   -- scheduled 5:01 PM CT, starts by itself at 6 PM
-- $job$);

-- Rollback (the card then shows camera 1 only, as before):
-- select cron.unschedule('cos-nvr-pictures');
-- drop function public.cos_nvr_read_v1(), public.cos_nvr_save_v1(jsonb), public.cos_nvr_card_claim_v1(bigint, integer, text),
--  public.cos_nvr_batch_v1(integer), public.cos_nvr_target_v1(bigint, integer);
-- drop view app_private.nvr_channels; drop table app_private.nvr_channel_pictures;
-- delete from app_private.cos_picture_lease where port between 2 and 4;
-- Leftover pictures: camera-wall/nvr/*.mp4 and camera-wall/thumbs/1xxxxxx-*.jpg (private bucket).
