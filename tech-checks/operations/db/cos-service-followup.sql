-- Review-only migration: never changes camera health, mHelp tickets or appointments.
-- The service RPC is called exclusively after server-side Owner/IT authentication.
BEGIN;
create table app_private.cos_service_followup (
 id uuid primary key default gen_random_uuid(),
 product_id text not null, unit_key text not null,
 scope text not null check(scope in ('unit','camera')),
 camera_id bigint, camera_label text, affected bigint[] not null default '{}', expected_camera_count integer not null default 0 check(expected_camera_count>=0),
 status text not null check(status in ('Needs action','Contacted','Waiting on customer','Waiting on IT','Scheduled','Pickup pending')),
 owner text not null default '', note text not null default '', ticket text not null default '',
 appointment_at timestamptz, opened_at timestamptz not null default now(),
 updated_at timestamptz not null default now(), updated_by text not null, actor_id uuid,
 closed_at timestamptz, close_reason text, revision integer not null default 1,
 check((scope='unit' and camera_id is null) or (scope='camera' and camera_id is not null)),
 check(status<>'Scheduled' or appointment_at is not null)
);
create unique index cos_service_followup_active on app_private.cos_service_followup(product_id,scope,coalesce(camera_id,0)) where closed_at is null;
create table app_private.cos_service_followup_history (
 episode_id uuid not null references app_private.cos_service_followup(id),
 revision integer not null, snapshot jsonb not null,
 primary key(episode_id,revision)
);
alter table app_private.cos_service_followup enable row level security;
alter table app_private.cos_service_followup_history enable row level security;
revoke all on app_private.cos_service_followup, app_private.cos_service_followup_history from public,anon,authenticated;
-- An exact unit registry binding, or a camera's explicitly stored Product ID, is
-- mandatory. A matching display label, name-only search and router status don't qualify.
create function app_private.cos_followup_bound(p_product text,p_unit text) returns boolean
language sql stable set search_path='' as $$
 select p_product ~ '^[1-9][0-9]{0,14}$' and
 (exists(select 1 from app_private.cos_mhelp_unit_link l where l.mhelp_product_id=p_product and l.unit_key=p_unit)
  or exists(select 1 from public.camera_devices d where d.mhelp_product_id=p_product and d.unit_key=p_unit))
 and not exists(select 1 from app_private.cos_mhelp_unit_link l where (l.unit_key=p_unit and l.mhelp_product_id<>p_product) or (l.mhelp_product_id=p_product and l.unit_key<>p_unit))
 and not exists(select 1 from public.camera_devices d where d.activation_state='active' and d.unit_key=p_unit and nullif(d.mhelp_product_id,'') is not null and d.mhelp_product_id<>p_product)
$$;
create function app_private.cos_followup_cameras(p_product text,p_unit text)
returns table(id bigint,label text) language sql stable set search_path='' as $$
 select d.id, coalesce(nullif(d.device_name,''),'Camera #'||d.id)
 from public.camera_devices d
 where app_private.cos_followup_bound(p_product,p_unit) and d.unit_key=p_unit
 and d.activation_state='active' and not coalesce(d.do_not_use,false)
 and d.device_type in ('IPC','Reconeyez detector')
 and (d.mhelp_product_id=p_product or nullif(d.mhelp_product_id,'') is null)
 order by d.id
$$;
-- Only genuine, recent provider camera observations can resolve a camera.
-- A direct IP or router reply alone, unverified/missing/timeout readings and
-- changes in identity have no authority to close a follow-up.
create function app_private.cos_followup_camera_up(p_id bigint,p_product text,p_unit text,p_after timestamptz,p_now timestamptz)
returns boolean language sql stable set search_path='' as $$
 select exists(
 select 1 from app_private.cos_followup_cameras(p_product,p_unit) c
 join public.camera_devices d on d.id=c.id
 join public.camera_health_current h on h.camera_device_id=d.id
 where c.id=p_id and d.source in ('vigilant_control_center','reconeyez')
 and d.source_status='online' and h.overall_status='online'
 and d.source_last_seen_at>p_after and h.checked_at>p_after
 and d.source_last_seen_at between p_now-interval '20 min' and p_now
 and h.checked_at between p_now-interval '20 min' and p_now)
$$;
create function app_private.cos_followup_reconcile() returns void language plpgsql set search_path='' as $$
declare r app_private.cos_service_followup%rowtype; reason text; current_ids bigint[]; t timestamptz:=now();
begin
 for r in select * from app_private.cos_service_followup where closed_at is null for update skip locked loop
  reason:=null;
  if not app_private.cos_followup_bound(r.product_id,r.unit_key) then continue; end if;
  if exists(select 1 from app_private.cos_mhelp_field_list m where m.mhelp_product_id=r.product_id
      and m.placement='SHOP' and nullif(m.hold_reason,'') is null and m.placement_observed_at>r.opened_at
      and m.placement_observed_at between t-interval '25 minutes' and t and nullif(m.source_sha256,'') is not null) then
    reason:='Moved out of field · Shop (mHelp verified)';
  else
    select coalesce(array_agg(id),'{}') into current_ids from app_private.cos_followup_cameras(r.product_id,r.unit_key);
    -- Unit scope requires all originally affected cameras AND any newly known
    -- camera. Never treat an empty or changed roster as recovery.
    if cardinality(r.affected)>0 and (r.scope='camera' or (r.expected_camera_count>0 and cardinality(r.affected)>=r.expected_camera_count and cardinality(current_ids)>=r.expected_camera_count)) and
      not exists(select 1 from unnest(case when r.scope='unit' then r.affected||current_ids else r.affected end) x(id)
          where not app_private.cos_followup_camera_up(x.id,r.product_id,r.unit_key,r.opened_at,t)) then
      reason:='Verified camera recovery';
    end if;
  end if;
  if reason is not null then
    insert into app_private.cos_service_followup_history values(r.id,r.revision,to_jsonb(r));
    update app_private.cos_service_followup set closed_at=t,close_reason=reason,revision=revision+1,updated_at=t,updated_by='COS verification',actor_id=null where id=r.id;
  end if;
 end loop;
end $$;
-- All reads and writes are server-authorized. Reconcile on every read as well
-- as through an independently scheduled worker (see rollout notes).
create function public.cos_service_followup_rpc(p_actor uuid,p_request jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare
 actor text; action text:=p_request->>'action'; p text:=p_request->>'productId'; u text:=p_request->>'unitKey';
 sc text:=p_request->>'scope'; cam bigint; ids bigint[]; label text; r app_private.cos_service_followup%rowtype; ap timestamptz;
 st text:=p_request->>'status'; own text:=coalesce(p_request->>'owner',''); note_ text:=coalesce(p_request->>'note',''); tick text:=coalesce(p_request->>'ticket','');
 requested uuid; rev int; expected_count int; rows jsonb; options jsonb;
begin
 select full_name into actor from public.profiles where user_id=p_actor and active and archived_at is null and role::text in ('owner','it');
 if not found then raise exception 'Owner or IT access required'; end if;
 actor:=coalesce(nullif(actor,''),'COS staff');
 if action not in ('read','detail','save') then raise exception 'Invalid action'; end if;
 perform app_private.cos_followup_reconcile();
 if action in ('detail','save') then
   if not app_private.cos_followup_bound(p,u) then raise exception 'Exact A# binding not confirmed'; end if;
 end if;
 if action='save' then
   if not exists(select 1 from app_private.cos_mhelp_field_list where mhelp_product_id=p and placement='FIELD' and nullif(hold_reason,'') is null) then raise exception 'Field placement not confirmed'; end if;
   perform pg_advisory_xact_lock(hashtextextended(p,0));
   if sc not in ('unit','camera') or st not in ('Needs action','Contacted','Waiting on customer','Waiting on IT','Scheduled','Pickup pending') or length(own)>120 or length(note_)>600 or length(tick)>100 then raise exception 'Invalid follow-up'; end if;
   expected_count:=coalesce((p_request->>'expectedCameraCount')::int,0);
   if expected_count<0 or expected_count>100 then raise exception 'Invalid follow-up'; end if;
   if sc='camera' then
     cam:=(p_request->>'cameraId')::bigint;
     select c.label into label from app_private.cos_followup_cameras(p,u) c where c.id=cam;
     if not found then raise exception 'Exact camera not confirmed'; end if;
     ids:=array[cam];
   else
     select coalesce(array_agg(id),'{}') into ids from app_private.cos_followup_cameras(p,u);
   end if;
   if st='Scheduled' then
     if coalesce(p_request->>'appointment','') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' then raise exception 'Enter appointment in Central time'; end if;
     ap:=(p_request->>'appointment')::timestamp at time zone 'America/Chicago';
     if to_char(ap at time zone 'America/Chicago','YYYY-MM-DD"T"HH24:MI')<>p_request->>'appointment' then raise exception 'Appointment time does not exist in Central time'; end if;
   end if;
   requested:=nullif(p_request->>'episodeId','')::uuid; rev:=coalesce((p_request->>'revision')::int,0);
   select * into r from app_private.cos_service_followup f where f.product_id=p and f.unit_key=u and f.closed_at is null and f.scope=sc and f.camera_id is not distinct from cam for update;
   if found then
     if r.id is distinct from requested or r.revision<>rev then raise exception 'Follow-up changed. Reopen it before saving'; end if;
     insert into app_private.cos_service_followup_history values(r.id,r.revision,to_jsonb(r));
     update app_private.cos_service_followup set status=st,owner=own,note=note_,ticket=tick,appointment_at=ap,updated_at=now(),updated_by=actor,actor_id=p_actor,revision=revision+1 where id=r.id;
   else
     if requested is not null or rev<>0 then raise exception 'Follow-up is no longer active. Reopen it before saving'; end if;
     insert into app_private.cos_service_followup(product_id,unit_key,scope,camera_id,camera_label,affected,expected_camera_count,status,owner,note,ticket,appointment_at,updated_by,actor_id)
      values(p,u,sc,cam,label,ids,greatest(expected_count,cardinality(ids)),st,own,note_,tick,ap,actor,p_actor);
   end if;
 end if;
 if action='detail' then
   select coalesce(jsonb_agg(to_jsonb(c)),'[]') into options from app_private.cos_followup_cameras(p,u) c;
   select coalesce(jsonb_agg(to_jsonb(f)||jsonb_build_object('history',(select coalesce(jsonb_agg(h.snapshot order by h.revision),'[]') from app_private.cos_service_followup_history h where h.episode_id=f.id)) order by f.opened_at desc),'[]') into rows from app_private.cos_service_followup f where f.product_id=p and f.unit_key=u;
   return jsonb_build_object('contract','COS_SERVICE_FOLLOWUP_V1','records',rows,'cameras',options,'canEdit',true);
 end if;
 select coalesce(jsonb_agg(to_jsonb(f) order by f.updated_at desc),'[]') into rows from app_private.cos_service_followup f;
 return jsonb_build_object('contract','COS_SERVICE_FOLLOWUP_V1','records',rows,'canEdit',true);
end $$;
revoke all on function public.cos_service_followup_rpc(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.cos_service_followup_rpc(uuid,jsonb) to service_role;
grant usage on schema app_private to service_role;
grant select(mhelp_product_id,unit_key) on app_private.cos_mhelp_unit_link to service_role;
grant select(mhelp_product_id,placement,hold_reason,placement_observed_at,source_sha256) on app_private.cos_mhelp_field_list to service_role;
grant select,insert,update on app_private.cos_service_followup,app_private.cos_service_followup_history to service_role;
grant execute on function app_private.cos_followup_bound(text,text),app_private.cos_followup_cameras(text,text),app_private.cos_followup_camera_up(bigint,text,text,timestamptz,timestamptz),app_private.cos_followup_reconcile() to service_role;
revoke all on function app_private.cos_followup_bound(text,text),app_private.cos_followup_cameras(text,text),app_private.cos_followup_camera_up(bigint,text,text,timestamptz,timestamptz),app_private.cos_followup_reconcile() from public,anon,authenticated;
commit;
