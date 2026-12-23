-- Tech Check. Manual mail only. No changes to down_email_* or the automatic watch.
create table app_private.alert_site_contacts (
  assignment text primary key,
  keyholder text not null default '',
  revision uuid not null default gen_random_uuid(),
  actor uuid not null, updated_at timestamptz not null default now()
);
create table app_private.alert_mail_log (
  id uuid primary key, incident text not null, assignment text not null, product text not null,
  unit_label text not null, actor uuid not null, previous uuid references app_private.alert_mail_log(id),
  forced boolean not null, envelope jsonb not null, state text not null default 'sending'
    check(state in ('sending','sent','unknown','failed')),
  requested_at timestamptz not null default clock_timestamp(), finished_at timestamptz,
  gmail_id text, thread_id text
);
create index alert_mail_history on app_private.alert_mail_log(incident,requested_at desc);
create unique index alert_mail_pending on app_private.alert_mail_log(incident) where state in ('sending','unknown');
alter table app_private.alert_site_contacts enable row level security;
alter table app_private.alert_mail_log enable row level security;
revoke all on app_private.alert_site_contacts,app_private.alert_mail_log from public,anon,authenticated;

-- A single stale, answering, unresolved or unassigned camera prevents a whole-unit notice.
-- Use the provider's last ONLINE marker to distinguish outages, never as the offline date.
create function app_private.alert_offline_v1()
returns table(product text,unit_label text,customer text,site text,incident text,as_of timestamptz,
              started boolean,checked timestamptz,warning text,att text)
language sql stable set search_path = '' as $$
with devices as (
  select d.unit_key, min(d.mhelp_product_id) pid, min(h.checked_at) checked,
    max(case when d.source='vigilant_control_center' then d.last_online_at end) last_up,
    case when bool_and(d.source<>'vigilant_control_center') then max(h.first_failed_at) end failed,
    string_agg(d.id::text||'/'||extract(epoch from case when d.source='vigilant_control_center'
      then d.last_online_at else h.first_failed_at end)::text,',' order by d.id) episode
  from public.camera_devices d left join public.camera_health_current h on h.camera_device_id=d.id
  where d.activation_state='active' and not coalesce(d.do_not_use,false)
    and lower(coalesce(d.organization,''))<>'root' and nullif(d.unit_key,'') is not null
  group by d.unit_key
  having count(distinct d.mhelp_product_id)=1 and bool_and(coalesce(
    d.monitoring_enabled and d.mhelp_product_id is not null and h.overall_status='offline'
    and h.checked_at between now()-interval '20 minutes' and now()
    and case when d.source='vigilant_control_center' then
      d.source_status='offline' and d.source_metadata->>'identityStatus'='verified'
      and d.last_online_at is not null and d.last_online_at<h.checked_at
      and d.source_last_seen_at between now()-interval '20 minutes' and now()
    else h.confirmed_outage and h.first_failed_at is not null and h.first_failed_at<=h.checked_at end,false))
)
select d.pid, f.unit_number, f.customer, f.source_address,
  md5(jsonb_build_array(d.pid,d.unit_key,f.customer,f.source_address,d.episode)::text),
  coalesce(d.failed,o.started_at,d.checked), coalesce(d.failed,o.started_at) is not null,
  d.checked, o.customer_state, cfg.settings->>'att_contact'
from devices d join app_private.cos_mhelp_field_list f on f.mhelp_product_id=d.pid
join app_private.down_email_config cfg on cfg.singleton and cfg.mode='dry_run'
left join app_private.down_email_units u on u.product_id=d.pid and u.placement='FIELD' and u.state='down'
left join app_private.down_email_outages o on o.id=u.outage_id and o.product_id=d.pid
  and o.closed_at is null and o.confirmed_at is not null and o.started_at<=d.checked
  and (d.last_up is null or o.started_at>d.last_up) and o.facts->>'customer'=f.customer
  and starts_with(lower(f.source_address),lower(o.facts->>'site'))
where f.placement='FIELD' and f.lifecycle='UNFLAGGED' and f.hold_reason is null
  and f.refreshed_at>now()-interval '24 hours'
  and app_private.vendor_assignment_v1(d.unit_key,d.pid)->>'product'=d.pid
  and nullif(btrim(f.customer),'') is not null and nullif(btrim(f.source_address),'') is not null
  and not exists(select 1 from app_private.cos_mhelp_unit_link l where l.mhelp_product_id=d.pid and l.placement='SHOP')
$$;

create function public.cos_alert_queue_v1(p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.profiles where user_id=p_actor and active and archived_at is null and role in ('owner','it'))
    then raise exception 'Access denied'; end if;
  return jsonb_build_object('mode',(select mode from app_private.down_email_config where singleton),
    'rows',coalesce((select jsonb_agg(to_jsonb(d) order by d.unit_label) from app_private.alert_offline_v1() d),'[]'),
    'history',coalesce((select jsonb_agg(to_jsonb(r)) from (
      select unit_label,coalesce(finished_at,requested_at) at,state,forced,previous is not null as follow,
        envelope->'to' as recipients,envelope->'cc' as copies from app_private.alert_mail_log
      where requested_at>now()-interval '7 days' order by requested_at desc limit 100) r),'[]'));
end $$;

-- Return only the per-assignment state requested by the authenticated Edge handler.
create function public.cos_alert_state_v1(p_keys jsonb)
returns jsonb language sql stable security definer set search_path='' as $$
select coalesce(jsonb_agg(jsonb_build_object('assignment',k.assignment,'keyholder',coalesce(c.keyholder,''),
  'revision',c.revision,'last',to_jsonb(l),'pending',q.state)), '[]')
from jsonb_to_recordset(p_keys) as k(assignment text,incident text)
left join app_private.alert_site_contacts c on c.assignment=k.assignment
left join lateral (select id,finished_at,thread_id,envelope->>'subject' as subject
  from app_private.alert_mail_log where incident=k.incident and state='sent'
  order by requested_at desc limit 1) l on true
left join app_private.alert_mail_log q on q.incident=k.incident and q.state in ('sending','unknown')
$$;

-- Serialize across tabs and operators. A force only waives the Central calendar day.
create function public.cos_alert_claim_v1(p jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor_id uuid:=(p->>'actor')::uuid; site_id text:=p->>'assignment'; case_id text:=p->>'incident';
  current_revision uuid; last_sent app_private.alert_mail_log%rowtype; d record;
  early boolean:=coalesce((p->>'force')::boolean,false);
begin
  perform pg_advisory_xact_lock(hashtextextended(site_id,0));
  if not exists(select 1 from public.profiles where user_id=actor_id and active and archived_at is null and role in ('owner','it'))
    then return false; end if;
  select * into d from app_private.alert_offline_v1() where incident=p->>'episode' and product=p->>'product';
  if not found then return false; end if;
  select revision into current_revision from app_private.alert_site_contacts where assignment=site_id;
  if current_revision is distinct from (p->>'revision')::uuid then return false; end if;
  if p->>'action'='save' then
    insert into app_private.alert_site_contacts(assignment,keyholder,actor) values(site_id,p->>'keyholder',actor_id)
    on conflict(assignment) do update set keyholder=excluded.keyholder,revision=gen_random_uuid(),actor=actor_id,updated_at=now();
    return true;
  end if;
  if p->>'action' is distinct from 'send' or exists(select 1 from app_private.alert_mail_log
    where incident=case_id and state in ('sending','unknown')) then return false; end if;
  select * into last_sent from app_private.alert_mail_log where incident=case_id and state='sent' order by requested_at desc limit 1;
  if last_sent.id is distinct from (p->>'previous')::uuid or early is distinct from coalesce(
    (last_sent.finished_at at time zone 'America/Chicago')::date=(now() at time zone 'America/Chicago')::date,false)
    then return false; end if;
  insert into app_private.alert_mail_log(id,incident,assignment,product,unit_label,actor,previous,forced,envelope)
    values((p->>'id')::uuid,case_id,site_id,d.product,d.unit_label,actor_id,last_sent.id,early,p->'envelope');
  return true;
end $$;

create function public.cos_alert_finish_v1(p_id uuid,p_state text,p_gmail text,p_thread text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_state not in ('sent','failed','unknown') or (p_state='sent' and (nullif(p_gmail,'') is null or nullif(p_thread,'') is null))
    then return false; end if;
  update app_private.alert_mail_log set state=p_state,finished_at=clock_timestamp(),gmail_id=p_gmail,thread_id=p_thread
    where id=p_id and state='sending';
  return found;
end $$;
revoke all on function app_private.alert_offline_v1(),public.cos_alert_queue_v1(uuid),public.cos_alert_state_v1(jsonb),
 public.cos_alert_claim_v1(jsonb),public.cos_alert_finish_v1(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.cos_alert_queue_v1(uuid),public.cos_alert_state_v1(jsonb),
 public.cos_alert_claim_v1(jsonb),public.cos_alert_finish_v1(uuid,text,text,text) to service_role;
-- Rollback: revert the host include, revoke the four public functions from service_role and keep the private receipt tables.
