-- Optional, operator-verified selection of pre-existing owner exports for one revision.
-- No client or model-facing write path. No sign-in URL, Drive path or product from an email.
-- Roll back by restoring the previous Edge function, dropping the RPC and retaining the manifest.
create table app_private.investigation_archive_selection (
  case_id uuid not null references public.cos_investigations(id),
  intake_revision integer not null check(intake_revision>0),
  owner_id uuid not null,
  site text not null check(length(site)>5),
  product_id text not null,
  camera_id bigint not null,
  clip_id bigint not null,
  digest text not null check(digest~'^[0-9a-f]{64}$'),
  receipt text not null check(length(receipt)>10),
  primary key(case_id, intake_revision, clip_id)
);
alter table app_private.investigation_archive_selection enable row level security;
revoke all on app_private.investigation_archive_selection from public,anon,authenticated,service_role;

create function public.cos_investigation_selected_v1(p_job uuid, p_revision int)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  j public.cos_investigations; intake int; n int; selected jsonb;
begin
  select * into j from public.cos_investigations where id=p_job and revision=p_revision and status='running'
    and phase='sources' and attempts between 1 and 3 and app_private.investigation_owner(owner_id);
  if not found then raise exception 'Expired investigation'; end if;
  intake:=j.revision-j.attempts-1;
  select count(*) into n from app_private.investigation_archive_selection s
    where s.case_id=j.id and s.intake_revision=intake;
  if n=0 then return '[]'::jsonb; end if;
  select jsonb_agg(jsonb_build_object('cameraId',c.camera_device_id,'unit',d.unit_key,
    'camera',c.camera||' · saved clip','begin',c.begin_unix,'seconds',c.seconds,'archive',c.path,
    'authorized',jsonb_build_object('clipId',c.id,'ownerId',s.owner_id,'sha256',s.digest)) order by c.begin_unix,c.id)
    into selected
  from app_private.investigation_archive_selection s
  join public.incident_review_clips c on c.id=s.clip_id and c.requested_by=s.owner_id and c.camera_device_id=s.camera_id
  join public.camera_devices d on d.id=s.camera_id and d.mhelp_product_id=s.product_id and d.do_not_use is not true
  join app_private.cos_mhelp_unit_link a on a.unit_key=d.unit_key and a.mhelp_product_id=s.product_id
  join app_private.cos_mhelp_field_list f on f.mhelp_product_id=s.product_id and f.placement='FIELD'
    and (f.customer||' · '||f.source_address)=s.site and f.hold_reason is null
  where s.case_id=j.id and s.intake_revision=intake and s.owner_id=j.owner_id and s.site=j.work->>'site'
    and c.begin_unix>=(j.work->>'begin')::bigint and c.begin_unix+c.seconds<=(j.work->>'end')::bigint
    and c.seconds>0 and c.seconds<=120 and c.bytes between 32 and 33554432
    and c.path~'^drive:[A-Za-z0-9_-]{10,180}/[A-Za-z0-9_.-]+$';
  if n>12 or coalesce(jsonb_array_length(selected),0)<>n then raise exception 'Unverified archive selection'; end if;
  return selected;
end $$;
revoke all on function public.cos_investigation_selected_v1(uuid,integer) from public,anon,authenticated;
grant execute on function public.cos_investigation_selected_v1(uuid,integer) to service_role;
