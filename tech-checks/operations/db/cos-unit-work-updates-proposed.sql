begin;
create table app_private.cos_unit_work_update_log (
 id uuid primary key,
 seq bigint generated always as identity,
 organization_id uuid not null,
 product_id text not null check (product_id ~ '^[1-9][0-9]{0,14}$'),
 kind text not null check (kind in ('pickup','delivery','service','customer_email')),
 status text not null check (status in ('planned','done') and (kind <> 'customer_email' or status='done')),
 work_date date not null,
 note text not null check (length(note) <= 300),
 actor_id uuid not null,
 actor_name text not null check (length(btrim(actor_name)) between 1 and 120),
 recorded_at timestamptz not null default clock_timestamp()
);
alter table app_private.cos_unit_work_update_log enable row level security;
revoke all on app_private.cos_unit_work_update_log from public, anon, authenticated, service_role;
create index cos_unit_work_update_latest on app_private.cos_unit_work_update_log(organization_id,product_id,kind,seq desc);

create function public.cos_unit_work_updates_read_v1(p_actor_user_id uuid,p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
 perform app_private.cos_owner_identity_assert_actor(p_actor_user_id,p_organization_id,false);
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'productId',product_id,'kind',kind,'status',status,
 'workDate',work_date,'note',note,'actor',actor_name,'recordedAt',recorded_at) order by seq desc),'[]'::jsonb) into result
 from (select distinct on (product_id,kind) * from app_private.cos_unit_work_update_log
 where organization_id=p_organization_id order by product_id,kind,seq desc) latest;
 return jsonb_build_object('contract','COS_UNIT_WORK_UPDATES_V1','rows',result);
end;
$$;
create function public.cos_unit_work_updates_append_v1(p_actor_user_id uuid,p_organization_id uuid,p_id uuid,
 p_product_id text,p_kind text,p_status text,p_work_date date,p_note text,p_actor_name text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare saved app_private.cos_unit_work_update_log;
begin
 perform app_private.cos_owner_identity_assert_actor(p_actor_user_id,p_organization_id,false);
 insert into app_private.cos_unit_work_update_log(id,organization_id,product_id,kind,status,work_date,note,actor_id,actor_name)
 values(p_id,p_organization_id,p_product_id,p_kind,p_status,p_work_date,p_note,p_actor_user_id,p_actor_name)
 on conflict(id) do nothing;
 select * into saved from app_private.cos_unit_work_update_log where id=p_id;
 if saved.id is null or (saved.organization_id,saved.product_id,saved.kind,saved.status,saved.work_date,saved.note,saved.actor_id)
   is distinct from (p_organization_id,p_product_id,p_kind,p_status,p_work_date,p_note,p_actor_user_id) then
   raise exception 'Request did not match the saved work update' using errcode='PT409';
 end if;
 return jsonb_build_object('contract','COS_UNIT_WORK_SAVE_V1','id',saved.id,'productId',saved.product_id);
end;
$$;
revoke all on function public.cos_unit_work_updates_read_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cos_unit_work_updates_read_v1(uuid,uuid) to service_role;
revoke all on function public.cos_unit_work_updates_append_v1(uuid,uuid,uuid,text,text,text,date,text,text) from public,anon,authenticated;
grant execute on function public.cos_unit_work_updates_append_v1(uuid,uuid,uuid,text,text,text,date,text,text) to service_role;
commit;
