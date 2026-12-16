-- REVIEW ONLY. No cron, permission, or camera changes to existing objects.
-- Install alongside v1 before pinning the v2 wall. v1 remains usable for rollback.
begin;

-- An Avigilon tracker row identifies a unit, not a recording. An empty map is a
-- supported configuration. Never derive a recorder/channel from the picture URL.
create table app_private.drop_replay_targets (
  device_id bigint not null,
  product_id text not null,
  revision bigint not null,
  device_ip inet not null,
  channel smallint not null check (channel between 1 and 64),
  serial text not null check (length(btrim(serial)) between 1 and 128),
  recording_token text not null check (recording_token ~ '^[A-Za-z0-9_.:-]{1,64}$'),
  replay_host inet not null,
  web_port integer not null check (web_port in (80, 81, 1400, 1500, 1600, 1700, 1800, 1900)),
  rtsp_port integer not null check (rtsp_port between 1 and 65535),
  login_index smallint not null default 0 check (login_index in (0,1)),
  valid_from timestamptz not null, -- earliest time for which this mapping is proven
  approved_at timestamptz not null default now(),
  approved_by text not null check (btrim(approved_by) <> ''),
  primary key(device_id,channel),
  unique(serial, recording_token)
);

create table app_private.drop_jobs (
  id bigserial primary key,
  device_id bigint not null, unit_key text not null, product_id text not null,
  camera text not null, source text not null, channel integer not null default 0,
  channel_serial text, binding jsonb not null,
  dropped_at timestamptz not null, detected_at timestamptz not null, back_at timestamptz,
  state text not null default 'waiting'
    check (state in ('waiting','failed','gave_up','pulled','no_video','expanded')),
  attempts int not null default 0, retry_at timestamptz not null default now(),
  lease uuid, lease_until timestamptz, reason text, last_code text,
  begin_unix numeric, seconds numeric, bytes bigint, path text unique,
  unique(device_id,dropped_at,channel)
);
alter table app_private.drop_jobs enable row level security;
alter table app_private.drop_replay_targets enable row level security;
revoke all on app_private.drop_jobs, app_private.drop_replay_targets from public, anon, authenticated;
revoke all on sequence app_private.drop_jobs_id_seq from public, anon, authenticated;

-- Resolve only exact, unheld FIELD products. Freeze endpoint, verification and
-- channel data in each job. Recheck this same binding at claim AND completion.
create view app_private.drop_devices as
select d.id, d.unit_key, f.mhelp_product_id as product_id,
  coalesce(nullif(trim(d.device_name),''),d.unit_key) as camera, d.device_model,
  d.connection_revision, host(d.public_ip) as device_ip, d.device_serial,
  d.source_status, d.source_last_seen_at,
  case when d.source_metadata->>'latestOnline' ~ '^[0-9]{9,11}$'
       then to_timestamp((d.source_metadata->>'latestOnline')::bigint) end as last_contact,
  -- The proven port takes priority even on nonstandard LAN addresses.
  -- A null fallback prevents inferring a port from an unfamiliar suffix.
  case when d.source='vigilant_control_center' then app_private.cos_camera_port_v1(d.id,
       case when d.source_metadata->>'localIp' ~ '^([0-9]{1,3}[.]){3}(14|15|16|17|19)$'
            then d.source_metadata->>'localIp' end) end as port,
  case when d.monitoring_profile in ('sniper','camv') then 'avigilon'
       when d.monitoring_profile='reconeyez' then 'unsupported'
       when d.device_type='NVR' or d.device_model ~* '^ALI-(NR|HR)' then 'recorder'
       else 'alibi' end as source
from public.camera_devices d
left join app_private.cos_mhelp_unit_link l on l.unit_key=d.unit_key
join app_private.cos_mhelp_field_list f
  on f.mhelp_product_id=coalesce(l.mhelp_product_id::text,d.mhelp_product_id)
where f.placement='FIELD' and f.mhelp_product_id ~ '^[1-9][0-9]*$' and f.hold_reason is null
  and (d.mhelp_product_id is null or d.mhelp_product_id=f.mhelp_product_id)
  and not exists (select 1 from app_private.cos_mhelp_unit_link other
                  where other.mhelp_product_id::text=f.mhelp_product_id and other.unit_key<>d.unit_key)
  and d.activation_state='active' and d.monitoring_enabled and d.do_not_use is not true
  and nullif(trim(d.unit_key),'') is not null
  and (d.monitoring_profile in ('sniper','camv','reconeyez') or
       (d.device_model ilike 'ALI-%' and d.source='vigilant_control_center'
        and d.source_metadata->>'identityStatus'='verified'
        and nullif(trim(d.device_serial),'') is not null
        and host(d.public_ip)=replace(d.source_metadata->>'publicIp','/32','')));

create view app_private.drop_routes as
select d.*, coalesce(a.channel,0) as route_channel, a.valid_from,
  jsonb_build_object('device',d.id,'product',d.product_id,'unit',d.unit_key,
    'revision',d.connection_revision,'ip',d.device_ip,'model',d.device_model,'source',d.source,
    'serial',coalesce(a.serial,d.device_serial),'host',coalesce(host(a.replay_host),d.device_ip),
    'port',coalesce(a.web_port,d.port),'rtsp_port',a.rtsp_port,'recording_token',a.recording_token,
    'login_index',a.login_index,'approved_at',a.approved_at,'valid_from',a.valid_from) as binding
from app_private.drop_devices d
left join app_private.drop_replay_targets a
  on d.source='avigilon' and a.device_id=d.id and a.product_id=d.product_id
 and a.revision=d.connection_revision and host(a.device_ip)=d.device_ip and a.approved_at<=now();
revoke all on app_private.drop_devices, app_private.drop_routes from public,anon,authenticated;

-- Star4Live overwrites its lastOnline value on recovery. Capture the original
-- contact time even if both observations occur between scheduled Wall runs.
create function app_private.observe_vcc_drop(p_device bigint) returns void
language plpgsql set search_path='' as $$
begin
  insert into app_private.drop_jobs(device_id,unit_key,product_id,camera,source,binding,dropped_at,detected_at)
  select r.id,r.unit_key,r.product_id,r.camera,r.source,r.binding,r.last_contact,r.source_last_seen_at
  from app_private.drop_routes r
  where (p_device is null or r.id=p_device) and r.source in ('recorder','alibi') and r.source_status='offline'
    and r.source_last_seen_at between now()-interval '45 minutes' and now()
    and r.last_contact between now()-interval '30 days' and r.source_last_seen_at
    and not exists (select 1 from app_private.camera_drop_clips old where old.camera_device_id=r.id
                    and old.dropped_at=r.last_contact and old.state='pulled')
  on conflict do nothing;

  update app_private.drop_jobs j set back_at=r.source_last_seen_at
  from app_private.drop_routes r where (p_device is null or r.id=p_device) and r.id=j.device_id and r.binding=j.binding
    and j.back_at is null and j.source in ('recorder','alibi') and r.source_status='online'
    and r.source_last_seen_at between now()-interval '45 minutes' and now()
    and r.source_last_seen_at>j.detected_at;

end $$;
revoke all on function app_private.observe_vcc_drop(bigint) from public,anon,authenticated;

-- No network operation or camera change in the source transaction. The queue
-- poll also reconciles current state if a capture could not be written.
create function app_private.note_vcc_transition() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform app_private.observe_vcc_drop(new.id);
  return null;
exception when others then
  raise warning 'COS outage capture deferred for device % (SQLSTATE %)',new.id,sqlstate;
  return null;
end $$;
revoke all on function app_private.note_vcc_transition() from public,anon,authenticated;
create trigger cos_drop_vcc_transition_v2
after update of source_status,source_metadata on public.camera_devices
for each row when (
  new.source='vigilant_control_center' and new.source_status in ('online','offline')
  and (new.source_status is distinct from old.source_status or
       (new.source_status='offline' and (new.source_metadata->>'latestOnline')
          is distinct from (old.source_metadata->>'latestOnline')))
) execute function app_private.note_vcc_transition();

-- Transitions, not current state alone. Catch TCP outages that ended between
-- Wall runs. Exclude old connection revisions, technical errors and unknowns.
create function app_private.detect_drops() returns void
language plpgsql set search_path='' as $$
begin
  -- Retain still-pending v1 jobs through cutover even when the source already came back.
  insert into app_private.drop_jobs(device_id,unit_key,product_id,camera,source,binding,dropped_at,detected_at)
  select r.id,r.unit_key,r.product_id,r.camera,r.source,r.binding,c.dropped_at,c.created_at
  from app_private.camera_drop_clips c join app_private.drop_routes r
    on r.id=c.camera_device_id and r.unit_key=c.unit_key and r.camera=c.camera
  where c.state='waiting' and r.source in ('alibi','recorder')
    and c.dropped_at between now()-interval '7 days' and now()
  on conflict do nothing;

  perform app_private.observe_vcc_drop(null);

  with readings as (
    select h.camera_device_id, h.observed_at, min(h.status) as status, min(h.detail->>'previous_status') as prev
    from public.camera_health_history h join app_private.drop_devices d on d.id=h.camera_device_id
    where h.observed_at between now()-interval '30 days' and now()
      and ((d.source='avigilon' and h.check_source='automatic_tcp_sweep'
           and h.detail->>'public_ip_used'=d.device_ip
           and h.detail->>'connection_revision'=d.connection_revision::text)
        or (d.source='unsupported' and h.check_source='reconeyez_webhook'))
      and h.status in ('offline','online')
    group by h.camera_device_id,h.observed_at
    having count(distinct h.status)=1
  ), changes as (
    select *, lag(status) over (partition by camera_device_id order by observed_at) as prior
    from readings
  ), events as (
    select *,lead(status) over w as next_status,lead(observed_at) over w as next_at
    from changes where prior is distinct from status
    window w as (partition by camera_device_id order by observed_at)
  )
  insert into app_private.drop_jobs(device_id,unit_key,product_id,camera,source,channel,binding,
      dropped_at,detected_at,back_at,state,reason)
  select r.id,r.unit_key,r.product_id,r.camera ||
      case when r.route_channel>0 then ' · Cam '||r.route_channel else '' end,
    r.source,r.route_channel,r.binding,e.observed_at,e.observed_at,
    case when e.next_status='online' then e.next_at end,
    case when r.source='unsupported' or r.route_channel=0 or r.valid_from>e.observed_at-interval '20 minutes'
         then 'failed' else 'waiting' end,
    case when r.source='unsupported' then 'This detector supplies pictures only.'
         when r.route_channel=0 or r.valid_from>e.observed_at-interval '20 minutes'
         then 'No verified recording channel for this outage.' end
  from events e join app_private.drop_routes r on r.id=e.camera_device_id
  where e.status='offline' and e.prev='online'
    and not exists (select 1 from app_private.drop_jobs known where known.device_id=r.id
      and known.dropped_at=e.observed_at and known.channel=r.route_channel
      and (known.back_at is not null or e.next_status is distinct from 'online'))
  on conflict(device_id,dropped_at,channel) do update set back_at=excluded.back_at
    where drop_jobs.back_at is null and excluded.back_at is not null and drop_jobs.binding=excluded.binding;

  update app_private.drop_jobs j set state='gave_up',reason=coalesce(reason,
    case when attempts>=7 then 'Retry limit reached.' else 'The automatic retrieval period ended.' end),
    lease=null,lease_until=null
  where state='waiting' and (lease_until is null or lease_until<=now())
    and (attempts>=7 or dropped_at < now()-interval '30 days');
  update app_private.drop_jobs j set state='failed',reason='The camera or its approved connection changed.',
    lease=null,lease_until=null
  where j.state='waiting' and not exists
    (select 1 from app_private.drop_routes r where r.id=j.device_id and r.binding=j.binding);
end $$;
revoke all on function app_private.detect_drops() from public,anon,authenticated;

-- A single leased session across overlapping cron runs. Authentication failures
-- stop siblings too. Independent approved recorders may be reached during a drop.
create function public.cos_drop_clips_claim_v2() returns jsonb
language plpgsql security definer set search_path='' as $$
declare j app_private.drop_jobs; hint int;
begin
  if not pg_try_advisory_xact_lock(47768,2) then return null; end if;
  perform app_private.detect_drops();
  if exists(select 1 from app_private.drop_jobs where lease_until>now()) then return null; end if;
  select q.* into j from app_private.drop_jobs q
  join app_private.drop_routes r on r.id=q.device_id and r.binding=q.binding
  left join public.camera_health_current h on h.camera_device_id=q.device_id
  where q.state='waiting' and q.retry_at<=now()
    and (q.lease_until is null or q.lease_until<=now())
    and ((q.source in ('recorder','alibi') and q.back_at is not null
          and r.source_status='online' and r.source_last_seen_at between now()-interval '45 minutes' and now())
      or (q.source='avigilon' and q.channel>0 and
           ((q.binding->>'host'<>r.device_ip and (q.back_at is not null or q.attempts<3))
            or (q.back_at is not null and h.overall_status='online' and h.checked_at>=q.back_at
                and h.checked_at between now()-interval '45 minutes' and now()))))
    and not exists (select 1 from app_private.drop_jobs denied
      where denied.device_id=q.device_id and denied.last_code='auth'
        and denied.retry_at>now())
  order by q.retry_at,q.id for update of q skip locked limit 1;
  if not found then return null; end if;
  update app_private.drop_jobs set attempts=attempts+1,lease=gen_random_uuid(),
    lease_until=now()+interval '2 minutes',retry_at=now()+interval '5 minutes'
    where id=j.id returning * into j;
  if j.source<>'avigilon' then
    select password_index into hint from public.camera_login_hints where camera_device_id=j.device_id;
  end if;
  return j.binding || jsonb_build_object('id',j.id,'lease',j.lease,'camera_device_id',j.device_id,
    'channel',j.channel,'channel_serial',j.channel_serial,'camera',j.camera,'dropped_at',j.dropped_at,
    'attempts',j.attempts,'previous',j.last_code,'hint',hint);
end $$;

-- The media object is immutable per claim. A late worker cannot overwrite a
-- newer clip. Publish its metadata and job in one transaction, once only.
create function public.cos_drop_clip_save_v2(p_row jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  j app_private.drop_jobs; item jsonb; start_s numeric; duration numeric; media text;
  result text := p_row->>'state'; code text := p_row->>'code'; msg text;
begin
  select * into j from app_private.drop_jobs where id=(p_row->>'id')::bigint
    and state='waiting' and lease=(p_row->>'lease')::uuid and lease_until>now() for update;
  if not found then return false; end if;
  if not exists(select 1 from app_private.drop_routes r where r.id=j.device_id and r.binding=j.binding) then
    update app_private.drop_jobs set state='failed',reason='The camera or its approved connection changed.',
      lease=null,lease_until=null where id=j.id;
    return false;
  end if;
  if result='expanded' then
    if j.source<>'recorder' or j.channel<>0 or coalesce(jsonb_array_length(p_row->'channels'),0) not between 1 and 32
      then return false; end if;
    for item in select value from jsonb_array_elements(p_row->'channels') loop
      if (item->>'channel')::integer not between 1 and 32 or nullif(btrim(item->>'serial'),'') is null
        then raise exception 'Invalid recorder channel'; end if;
      insert into app_private.drop_jobs(device_id,unit_key,product_id,camera,source,channel,channel_serial,binding,
          dropped_at,detected_at,back_at)
        values(j.device_id,j.unit_key,j.product_id,j.camera||' · Cam '||(item->>'channel'),j.source,
          (item->>'channel')::integer,item->>'serial',j.binding,j.dropped_at,j.detected_at,j.back_at);
    end loop;
  elsif result='pulled' then
    start_s := (p_row->>'beginUnix')::numeric;
    duration := (p_row->>'seconds')::numeric;
    media := format('drops/v2/%s/%s/%s.mp4',j.device_id,j.id,j.lease);
    if j.source='recorder' and j.channel=0 or media is distinct from (p_row->>'path')
       or duration is null or duration<=0 or duration>30 or start_s is null
       or start_s<extract(epoch from j.dropped_at)-1200 or start_s+duration>extract(epoch from j.dropped_at)
       or not exists(select 1 from storage.objects o where o.bucket_id='incident-review' and o.name=media
          and o.metadata->>'mimetype'='video/mp4' and (o.metadata->>'size')::bigint=(p_row->>'bytes')::bigint
          and (p_row->>'bytes')::bigint between 1 and 9437184)
       then return false; end if;
    insert into public.incident_review_clips(camera_device_id,camera,begin_unix,seconds,path,bytes,case_label)
      values(j.device_id,j.camera,floor(start_s)::bigint,duration,media,(p_row->>'bytes')::bigint,'before-offline');
  elsif result='no_video' and j.source in ('alibi','recorder') then
    -- Only an explicit, complete empty index twice. Allow the recorder time to finalize.
    msg := 'The recording index was empty for the previous 20 minutes.';
    code := 'empty';
    if j.last_code is distinct from 'empty' then
      if j.attempts<7 then result := 'waiting';
      else result := 'failed'; msg := 'COS could not confirm the empty recording index.'; end if;
    end if;
  elsif result='failed' then
    msg := case code
      when 'identity' then 'The recording source could not be verified.'
      when 'unsupported' then 'This source has no supported playback route.'
      when 'auth' then 'Stored playback login refused.'
      when 'credentials' then 'No verified playback login is available.'
      when 'memory' then 'Recording exceeded the memory limit.'
      when 'incomplete' then 'The recording list was incomplete.'
      when 'timing' then 'The recording time could not be verified.'
      when 'storage' then 'COS could not save the recording.'
      else 'Playback did not return usable video.' end;
    if j.attempts<7 and coalesce(code,'transfer') not in ('identity','unsupported','auth','credentials')
      then result := 'waiting'; end if;
  else return false;
  end if;
  update app_private.drop_jobs set state=result, reason=msg, last_code=code, lease=null,lease_until=null,
    retry_at=now()+case when code='auth' then interval '24 hours'
                        else make_interval(mins=>least(360,5*(1<<(j.attempts-1)))) end,
    begin_unix=start_s, seconds=duration, path=media,
    bytes=case when result='pulled' then (p_row->>'bytes')::bigint end
  where id=j.id;
  return true;
end $$;

-- Return only existing private objects. One-frame Wall MP4s, picture URLs,
-- expired videos and rows with failed saves cannot become verified playback.
create function public.cos_drop_clips_read_v2() returns setof jsonb
language sql stable security definer set search_path='' as $$
  with recent as (
    select coalesce(j.back_at,j.dropped_at) as dt, jsonb_build_object('id',j.id,'cameraId',j.device_id,'unit',j.unit_key,
      'camera',j.camera,'productId',j.product_id,'droppedAt',j.dropped_at,'backAt',j.back_at,
      'detectedAt',j.detected_at,'source',j.source,'beginUnix',j.begin_unix,'seconds',j.seconds,
      'partial',coalesce(j.seconds<29.9 or j.begin_unix+j.seconds<floor(extract(epoch from j.dropped_at))-0.1,false),
      'verified',o.name is not null,'path',o.name,
      'state',case when j.state='pulled' and o.name is null then 'failed' else j.state end,
      'error',case when j.state='pulled' and o.name is null then 'The saved video is unavailable.' else j.reason end
    ) as payload
    from app_private.drop_jobs j
    left join storage.objects o on j.state='pulled' and o.bucket_id='incident-review' and o.name=j.path
      and o.metadata->>'mimetype'='video/mp4' and o.metadata->>'size'=j.bytes::text
    where j.state<>'expanded' and (j.state='waiting' or coalesce(j.back_at,j.dropped_at)>now()-interval '14 days')
      and not (j.source='avigilon' and j.channel=0 and exists
        (select 1 from app_private.drop_jobs sibling where sibling.device_id=j.device_id
          and sibling.dropped_at=j.dropped_at and sibling.channel>0))
    union all
    select coalesce(c.back_at,c.dropped_at), jsonb_build_object('id',c.id,'cameraId',c.camera_device_id,'unit',c.unit_key,
      'camera',c.camera,'droppedAt',c.dropped_at,'backAt',c.back_at,'seconds',c.seconds,'path',o.name,
      'state',case when c.state='pulled' and o.name is null then 'failed' else c.state end,
      'error',case when c.state='pulled' and o.name is null then 'The saved video is unavailable.' end)
    from app_private.camera_drop_clips c
    left join storage.objects o on c.state='pulled' and o.bucket_id='incident-review' and o.name=c.path
      and o.name like 'drops/%' and o.metadata->>'mimetype'='video/mp4' and o.metadata->>'size'=c.bytes::text
    where c.dropped_at>now()-interval '14 days' and not exists
      (select 1 from app_private.drop_jobs j where j.device_id=c.camera_device_id and j.dropped_at=c.dropped_at)
  ) select payload from recent order by dt desc, payload->>'camera' limit 300;
$$;
revoke all on function public.cos_drop_clips_claim_v2(), public.cos_drop_clip_save_v2(jsonb),
  public.cos_drop_clips_read_v2() from public,anon,authenticated;
grant execute on function public.cos_drop_clips_claim_v2(), public.cos_drop_clip_save_v2(jsonb),
  public.cos_drop_clips_read_v2() to service_role;
commit;
