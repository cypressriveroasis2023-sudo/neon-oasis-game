-- Shadow-only release; do not run on production until approved and exact live checks pass.
-- The existing notification trigger is deliberately not replaced. Native delivery is disabled.
-- Distinguish exact recorder endpoint outages from stale/missing saved JPEG evidence.
-- No external email, SMS, camera writes, recorder changes or inference.
create table if not exists app_private.cos_av_watch_gate_v1(
 singleton boolean primary key default true check(singleton), mode text not null default 'off' check(mode in ('off','shadow')),
 activated_at timestamptz, last_sweep_at timestamptz, last_sweep_result jsonb
);
-- Fail closed even on a database that previously evaluated the draft migration.
alter table app_private.cos_av_watch_gate_v1 add column if not exists last_sweep_result jsonb;
alter table app_private.cos_av_watch_gate_v1 drop constraint if exists cos_av_watch_shadow_only;
alter table app_private.cos_av_watch_gate_v1 add constraint cos_av_watch_shadow_only check(mode in ('off','shadow'));
insert into app_private.cos_av_watch_gate_v1(singleton) values(true) on conflict do nothing;
alter table app_private.cos_av_watch_gate_v1 enable row level security;
revoke all on app_private.cos_av_watch_gate_v1 from public,anon,authenticated;

create table if not exists app_private.cos_av_watch_events_v1(
 id bigint generated always as identity primary key,
 kind text not null check(kind in ('endpoint_outage','endpoint_unknown','snapshot_evidence_gap')),
 product_id text not null, device_id bigint not null, revision bigint not null, unit_key text not null,
 started_at timestamptz not null, first_observed_at timestamptz not null default now(), last_observed_at timestamptz not null,
 last_saved_at timestamptz, resolved_at timestamptz, resolution text,
 baseline boolean not null default false,
 unique(kind,product_id,device_id,revision,started_at)
);
create index if not exists cos_av_watch_open_v1 on app_private.cos_av_watch_events_v1(product_id,device_id,revision,kind) where resolved_at is null;
alter table app_private.cos_av_watch_events_v1 enable row level security;
revoke all on app_private.cos_av_watch_events_v1 from public,anon,authenticated;
create table if not exists app_private.cos_av_watch_notices_v1(
 event_id bigint not null references app_private.cos_av_watch_events_v1(id),
 recipient_user_id uuid not null, notice_kind text not null check(notice_kind in ('opened','resolved')),
 enqueued_at timestamptz not null default now(),app_notification_id uuid,
 primary key(event_id,recipient_user_id,notice_kind)
);
alter table app_private.cos_av_watch_notices_v1 enable row level security;
revoke all on app_private.cos_av_watch_notices_v1 from public,anon,authenticated;

-- Independently check exact mHelp placement and product identity; never join by name alone.
create or replace view app_private.cos_av_watch_field_v1 as
with active as (
 select d.*,count(*) over(partition by d.public_ip) as owners,count(*) over(partition by d.unit_key) as devices
 from public.camera_devices d where d.activation_state='active' and (d.device_model='Sniper' or d.device_type='CAMV')
), links as (
 select l.*,count(*) over(partition by l.unit_key) units,count(*) over(partition by l.mhelp_product_id) claims
 from app_private.cos_mhelp_unit_link l
)
select d.id,d.unit_key,d.mhelp_product_id product_id,d.connection_revision revision,host(d.public_ip) ip,
 greatest(d.public_ip_mapped_at,l.linked_at) as identity_since
from active d join links l on l.unit_key=d.unit_key and d.mhelp_product_id=l.mhelp_product_id
join app_private.cos_mhelp_field_list f on f.mhelp_product_id=l.mhelp_product_id
cross join app_private.cos_pulse_scope s
where d.owners=1 and d.devices=1 and l.units=1 and l.claims=1
 and d.monitoring_enabled and not coalesce(d.do_not_use,false) and d.connection_revision is not null
 and family(d.public_ip)=4 and d.source='2026_unit_tracker' and f.placement='FIELD'
 and f.lifecycle='UNFLAGGED' and f.hold_reason is null and f.refreshed_at>now()-interval '24 hours'
 and not(l.mhelp_product_id=any(s.held));
revoke all on app_private.cos_av_watch_field_v1 from public,anon,authenticated;

-- Native notifications and legacy trigger replacement are deferred. An exact event may
-- coexist with an existing legacy notice; shadow collection never creates a receipt or notification.
-- p_device: synchronous endpoint path only; NULL: independent scheduled sweep including saved-still evidence.
-- No API/Digest request here. Unknown is never interpreted as offline or recovery.
create or replace function app_private.cos_av_watch_collect_v1(p_device bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare g app_private.cos_av_watch_gate_v1%rowtype; r record; e record; t timestamptz:=now(); pic timestamptz;
 fresh boolean; answered boolean; down boolean; event_type text; start_at timestamptz; eid bigint; changes int:=0; baseline boolean; eligible int:=0; exact_answered int:=0; exact_down int:=0; unknown_count int:=0; receipt jsonb;
begin
 select * into g from app_private.cos_av_watch_gate_v1 where singleton;
 if g.mode is distinct from 'shadow' then return jsonb_build_object('ok',true,'disabled',true); end if;
 -- Serialize all collector invocations, independent of legacy health writes.
 if not pg_try_advisory_xact_lock(202612252) then return jsonb_build_object('ok',true,'busy',true); end if;
 for r in select f.*,h.overall_status,h.checked_at,h.first_failed_at,h.last_recovered_at,h.confirmed_outage,h.port_status
  from app_private.cos_av_watch_field_v1 f left join public.camera_health_current h on h.camera_device_id=f.id where p_device is null or f.id=p_device loop
  fresh:=coalesce(r.checked_at between t-interval '35 minutes' and t
   and (r.identity_since is null or r.checked_at>=r.identity_since)
   and r.port_status->'_connection'->>'revision'=r.revision::text
   and r.port_status->'_connection'->>'ip'=r.ip
   and r.port_status->'_connection'->>'status'=r.overall_status,false);
  answered:=fresh and r.overall_status='online';
  down:=fresh and r.overall_status='offline' and r.confirmed_outage is true and r.first_failed_at is not null and r.first_failed_at<=r.checked_at
    and (r.identity_since is null or r.first_failed_at>=r.identity_since);
  eligible:=eligible+1;
  if answered then exact_answered:=exact_answered+1;
  elsif down then exact_down:=exact_down+1;
  else unknown_count:=unknown_count+1; end if;
  -- Only exact, dated endpoint recovery can close an outage. Ack/read_at is unrelated.
  for e in update app_private.cos_av_watch_events_v1 set resolved_at=r.last_recovered_at,resolution='endpoint_recovered_video_unverified'
    where kind='endpoint_outage' and product_id=r.product_id and device_id=r.id and revision=r.revision
      and resolved_at is null and fresh and r.last_recovered_at is not null and r.last_recovered_at>=started_at and r.last_recovered_at<=r.checked_at
      and (answered or (down and r.last_recovered_at<r.first_failed_at))
    returning id loop
    changes:=changes+1;
  end loop;
  if fresh and (answered or down) then
   update app_private.cos_av_watch_events_v1 set resolved_at=r.checked_at,resolution='endpoint_reading_restored'
    where kind='endpoint_unknown' and product_id=r.product_id and device_id=r.id and revision=r.revision and resolved_at is null;
  end if;
  if down then
   event_type:='endpoint_outage'; start_at:=r.first_failed_at;
   baseline:=true;
   insert into app_private.cos_av_watch_events_v1(kind,product_id,device_id,revision,unit_key,started_at,last_observed_at,baseline)
    values(event_type,r.product_id,r.id,r.revision,r.unit_key,start_at,r.checked_at,baseline)
    on conflict do nothing returning id into eid;
   if found then changes:=changes+1;
   else update app_private.cos_av_watch_events_v1 v set last_observed_at=greatest(v.last_observed_at,r.checked_at)
    where v.kind='endpoint_outage' and v.product_id=r.product_id and v.device_id=r.id and v.revision=r.revision and v.started_at=start_at and v.resolved_at is null; end if;
  elsif not answered and p_device is null then
   event_type:='endpoint_unknown';
   select v.id into eid from app_private.cos_av_watch_events_v1 v where v.kind='endpoint_unknown' and v.product_id=r.product_id and v.device_id=r.id and v.revision=r.revision and v.resolved_at is null limit 1;
   if not found then
    insert into app_private.cos_av_watch_events_v1(kind,product_id,device_id,revision,unit_key,started_at,last_observed_at,baseline)
     values(event_type,r.product_id,r.id,r.revision,r.unit_key,t,t,true) returning id into eid;
    changes:=changes+1;
   else update app_private.cos_av_watch_events_v1 set last_observed_at=t where id=eid; end if;
  end if;
  if answered and p_device is null then
   -- Object metadata is saved JPEG evidence, not proof of an enumerated channel or playback.
   select max(o.updated_at) into pic from storage.objects o where o.bucket_id='camera-wall'
    and o.name in (select 'avigilon/'||r.id||'-'||pt||'.jpg' from unnest(array[1400,1500,1600,1700,1800,1900]) pt)
    and o.updated_at<=t and (r.identity_since is null or o.updated_at>=r.identity_since);
   if pic is not null and pic>=t-interval '30 minutes' then
    update app_private.cos_av_watch_events_v1 set resolved_at=pic,resolution='saved_jpeg_evidence_only',last_saved_at=pic
     where kind='snapshot_evidence_gap' and product_id=r.product_id and device_id=r.id and revision=r.revision and resolved_at is null and pic>=started_at;
   else
    select v.id into eid from app_private.cos_av_watch_events_v1 v where v.kind='snapshot_evidence_gap' and v.product_id=r.product_id and v.device_id=r.id and v.revision=r.revision and v.resolved_at is null limit 1;
    if not found then
     insert into app_private.cos_av_watch_events_v1(kind,product_id,device_id,revision,unit_key,started_at,last_observed_at,last_saved_at,baseline)
      values('snapshot_evidence_gap',r.product_id,r.id,r.revision,r.unit_key,t,t,pic,true) returning id into eid;
     changes:=changes+1;
    else update app_private.cos_av_watch_events_v1 set last_observed_at=t,last_saved_at=pic where id=eid; end if;
   end if;
  end if;
 end loop;
 receipt:=jsonb_build_object('ok',true,'newEventsOrRecoveries',changes,'mode',g.mode,
  'eligible',eligible,'exactAnswered',exact_answered,'exactDown',exact_down,'unknown',unknown_count,
  'coverageEmpty',p_device is null and eligible=0,'checkedAt',t);
 if p_device is null then update app_private.cos_av_watch_gate_v1 set last_sweep_at=t,last_sweep_result=receipt where singleton; end if;
 return receipt;
end $$;
revoke all on function app_private.cos_av_watch_collect_v1(bigint) from public,anon,authenticated;

-- Deliberately leave public.notify_camera_health_change and its trigger unchanged.
-- If this independent sweep fails, no legacy notice is suppressed and prior heartbeat remains.

-- Separate privileged read for the existing authenticated Edge Function, which already
-- checks Owner/IT. No public-role access or raw IPs; only exact current identities.
create or replace function public.cos_av_watch_read_v1()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('mode',g.mode,'lastSweepAt',g.last_sweep_at,'lastSweepResult',g.last_sweep_result,'events',coalesce((
  select jsonb_agg(to_jsonb(v) - 'baseline' order by v.started_at desc)
  from app_private.cos_av_watch_events_v1 v
  join app_private.cos_av_watch_field_v1 f on f.product_id=v.product_id and f.id=v.device_id and f.revision=v.revision
  where v.resolved_at is null
 ),'[]'::jsonb))
 from app_private.cos_av_watch_gate_v1 g where singleton
$$;
revoke all on function public.cos_av_watch_read_v1() from public,anon,authenticated;
grant execute on function public.cos_av_watch_read_v1() to service_role;
-- Active notification delivery is prohibited by cos_av_watch_shadow_only. A future migration must
-- reconcile legacy transition receipts and native episodes atomically before allowing activation.
