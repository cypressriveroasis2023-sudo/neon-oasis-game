-- Before it went offline, in three 10-second pieces (James, 18 Dec 2026: "Fix and put it live").
-- One 30 s pull ran the function out of CPU time (HTTP 546 about 23 s in), so the save never ran and the clip gave up
-- after 3 tries. Each piece is now pulled in its own call and saved as soon as it is done.
alter table app_private.camera_drop_clips add column if not exists pieces jsonb not null default '[]'::jsonb;

-- Same as cos_drop_clips_due_v1, plus `piece` (the next piece to pull, 1 to 3). A clip with pieces saved that runs out of
-- tries, or passes 7 days, keeps what it has (state pulled) instead of giving up.
create or replace function public.cos_drop_clips_due_v2(p_limit integer default 2)
returns table(id bigint, camera_device_id bigint, unit_key text, camera text, host text, port integer, dropped_at timestamptz, piece integer)
language plpgsql security definer set search_path = public, app_private, pg_temp as $fn$
begin
  insert into app_private.camera_drop_clips (camera_device_id, unit_key, camera, dropped_at)
  select d.id, d.unit_key, d.device_name, to_timestamp((d.source_metadata->>'latestOnline')::bigint)
  from public.camera_devices d
  left join lateral app_private.cos_camera_place_v1(d.id) pl on true
  where d.device_model ilike 'ALI-%' and d.activation_state is distinct from 'deactivated' and d.unit_key is not null
    and d.device_model !~* '^ALI-(PT|PZ)'
    and d.source_status = 'offline' and coalesce(pl.placement, '') <> 'SHOP' and pl.placement is not null
    and d.source_metadata->>'latestOnline' ~ '^\d{9,11}$'
    and to_timestamp((d.source_metadata->>'latestOnline')::bigint) between now() - interval '3 days' and now() - interval '3 minutes'
  on conflict on constraint camera_drop_clips_camera_device_id_dropped_at_key do nothing;

  update app_private.camera_drop_clips c set state = 'pulled', error = null
  where c.state = 'waiting' and jsonb_array_length(c.pieces) > 0 and (c.dropped_at < now() - interval '7 days' or c.attempts >= 3);
  update app_private.camera_drop_clips c set state = 'gave_up', error = coalesce(c.error, case when c.attempts >= 3 then 'Could not pull it after 3 tries' else 'Not back online within 7 days' end)
  where c.state = 'waiting' and (c.dropped_at < now() - interval '7 days' or c.attempts >= 3);

  update app_private.camera_drop_clips c set back_at = coalesce(c.back_at, now())
  from public.camera_devices d where d.id = c.camera_device_id and c.state = 'waiting' and d.source_status = 'online';

  return query
  with due as (
    select c.id from app_private.camera_drop_clips c join public.camera_devices d on d.id = c.camera_device_id
    where c.state = 'waiting' and d.source_status = 'online' and c.back_at is not null
      and (c.tried_at is null or c.tried_at < now() - interval '20 minutes')
      and coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)) ~ '^\d{1,3}(\.\d{1,3}){3}'
    order by c.dropped_at desc
    limit greatest(1, least(p_limit, 6))
    for update of c skip locked
  ), claimed as (
    update app_private.camera_drop_clips c set attempts = c.attempts + 1, tried_at = now()
    from due where c.id = due.id returning c.*
  )
  select c.id, c.camera_device_id, c.unit_key, c.camera,
    replace(coalesce(nullif(d.source_metadata->>'publicIp',''), host(d.public_ip)), '/32', ''),
    app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp'), c.dropped_at,
    jsonb_array_length(c.pieces) + 1
  from claimed c join public.camera_devices d on d.id = c.camera_device_id;
end $fn$;
revoke all on function public.cos_drop_clips_due_v2(integer) from public, anon, authenticated;
grant execute on function public.cos_drop_clips_due_v2(integer) to service_role;

-- One piece's result. p_row: {id, piece, state: 'piece' | 'no_video' | 'failed', error, path, bytes, seconds}.
-- A saved piece resets the tries, so each piece gets its own 3. Returns the clip's state after the save.
create or replace function public.cos_drop_clip_piece_save_v1(p_row jsonb)
returns text language plpgsql security definer set search_path = public, app_private, pg_temp as $fn$
declare c app_private.camera_drop_clips; n int := (p_row->>'piece')::int; st text := coalesce(p_row->>'state', 'failed');
begin
  select * into c from app_private.camera_drop_clips where id = (p_row->>'id')::bigint for update;
  if not found then return null; end if;
  if c.state <> 'waiting' then return c.state; end if;
  if n is distinct from jsonb_array_length(c.pieces) + 1 then return c.state; end if;   -- a repeat or an old answer
  if st = 'piece' then
    c.pieces := c.pieces || jsonb_build_array(jsonb_build_object('n', n, 'path', p_row->>'path',
      'bytes', (p_row->>'bytes')::bigint, 'seconds', (p_row->>'seconds')::numeric));
    update app_private.camera_drop_clips x set pieces = c.pieces, attempts = 0, error = null,
      path = coalesce(x.path, p_row->>'path'),
      bytes = (select sum((e->>'bytes')::bigint) from jsonb_array_elements(c.pieces) e),
      seconds = (select sum((e->>'seconds')::numeric) from jsonb_array_elements(c.pieces) e),
      state = case when n >= 3 then 'pulled' else 'waiting' end
    where x.id = c.id returning x.state into st;
    return st;
  end if;
  if st = 'no_video' then          -- nothing more on the card: keep what was pulled
    st := case when jsonb_array_length(c.pieces) > 0 then 'pulled' else 'no_video' end;
  else
    st := case when c.attempts < 3 then 'waiting' when jsonb_array_length(c.pieces) > 0 then 'pulled' else 'failed' end;
  end if;
  update app_private.camera_drop_clips x set state = st,
    error = case when st = 'pulled' then null else p_row->>'error' end where x.id = c.id;
  return st;
end $fn$;
revoke all on function public.cos_drop_clip_piece_save_v1(jsonb) from public, anon, authenticated;
grant execute on function public.cos_drop_clip_piece_save_v1(jsonb) to service_role;

-- The read adds `pieces` (path and seconds of each); `path` stays the first piece, so an older reader still works.
create or replace function public.cos_drop_clips_read_v1()
returns setof jsonb language sql stable security definer set search_path = public, app_private, pg_temp as $fn$
  select jsonb_build_object('id', c.id, 'cameraId', c.camera_device_id, 'unit', c.unit_key, 'camera', c.camera,
    'droppedAt', c.dropped_at, 'backAt', c.back_at, 'state', c.state, 'error', c.error, 'path', c.path, 'seconds', c.seconds,
    'pieces', (select coalesce(jsonb_agg(jsonb_build_object('path', e->>'path', 'seconds', (e->>'seconds')::numeric) order by (e->>'n')::int), '[]'::jsonb)
               from jsonb_array_elements(c.pieces) e))
  from app_private.camera_drop_clips c
  where c.dropped_at > now() - interval '14 days'
  order by c.dropped_at desc limit 300
$fn$;

-- Edge function: Tech Check cos-camera-wall v35 (18 Dec 2026) pulls each piece in its own {action:'drop_piece'} call;
-- the cron 'drops' run (job 44) hands the pieces out one at a time.
-- Rollback:
--   redeploy cos-camera-wall v34 (repo index.ts at 095f13d), then
--   drop function if exists public.cos_drop_clip_piece_save_v1(jsonb);
--   drop function if exists public.cos_drop_clips_due_v2(integer);
--   restore cos_drop_clips_read_v1 from 095f13d (same, without 'pieces');
--   alter table app_private.camera_drop_clips drop column if exists pieces;
