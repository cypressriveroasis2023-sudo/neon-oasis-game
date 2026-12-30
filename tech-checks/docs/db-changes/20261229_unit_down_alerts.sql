-- Camera and Sniper down alerts to the Owner's phone. LIVE 29 Dec 2026 on James Martin's "Yes" (7:43 PM CT); built on his "A" (7:13 PM CT).
-- Why: COS pushes only when a ROUTER stays offline. A camera that stops with its router up, and every Sniper / CAM V, told nobody.
-- Reads the kept up/down record (20261229_camera_updown.sql); asks no camera, router or vendor anything.
-- Rules: a field unit (mHelp FIELD) whose camera has read Down for 10 minutes on a current reading; one alert a unit;
--   the same outage never alerts twice and a camera that keeps dropping alerts at most once in 6 hours; another camera
--   failing later on the same unit does alert; Back once every camera in the alert has been up 10 minutes; over 10 units
--   at once is one message (a carrier, Star4Live or COS, not ten units). Outages that began before `since` never alert.
--   Skipped when the router alert already told him about that unit in this outage.
-- Sent by function cos-unit-down-alert, cron job cos-unit-down-alert (every 5 minutes).
-- Off: update app_private.unit_alert_gate set mode='off';   (it installs off; on = mode 'on', since = now())
-- Rollback: select cron.unschedule('cos-unit-down-alert') if scheduled; drop function public.cos_unit_alerts_v1(boolean);
--   drop function app_private.unit_alert_state(timestamptz); drop table app_private.unit_alerts; drop table app_private.unit_alert_gate;
create table if not exists app_private.unit_alert_gate(
  singleton boolean primary key default true check(singleton), mode text not null default 'off' check(mode in ('off','on')), since timestamptz);
insert into app_private.unit_alert_gate(singleton) values(true) on conflict do nothing;
create table if not exists app_private.unit_alerts(
  id bigint generated always as identity primary key, unit_key text not null, cams bigint[] not null,
  down_at timestamptz not null, created_at timestamptz not null default now(), closed_at timestamptz, closed_how text);
alter table app_private.unit_alert_gate enable row level security;
alter table app_private.unit_alerts enable row level security;
revoke all on app_private.unit_alert_gate, app_private.unit_alerts from public, anon, authenticated;

-- One row per field camera whose latest reading is current.
create or replace function app_private.unit_alert_state(p_now timestamptz) returns table(
  camera_id bigint, unit_key text, state text, at timestamptz, site text, total bigint, router text)
language sql stable security definer set search_path='' as $$
  select l.camera_device_id, d.unit_key, l.state, l.at, f.customer,
    (select count(*) from public.camera_devices x where x.unit_key=d.unit_key and x.activation_state='active'),
    (select r.current_status from public.camera_unit_routers r where r.unit_key=d.unit_key order by r.updated_at desc limit 1)
  from app_private.camera_updown_last l
  join public.camera_devices d on d.id=l.camera_device_id and d.activation_state='active' and coalesce(d.organization,'')<>'root'
  left join app_private.cos_pulse_latest p on p.id=d.id
  left join public.camera_health_current h on h.camera_device_id=d.id
  join lateral (
    select f.customer, f.placement from app_private.cos_mhelp_unit_link k
      join app_private.cos_mhelp_field_list f on f.mhelp_product_id::text=k.mhelp_product_id::text
     where regexp_replace(upper(k.unit_key),'[^A-Z0-9]','','g')=regexp_replace(upper(d.unit_key),'[^A-Z0-9]','','g') limit 1) f on f.placement='FIELD'
  where p.observed > p_now - interval '10 minutes' or h.checked_at > p_now - interval '35 minutes';
$$;

create or replace function public.cos_unit_alerts_v1(p_dry boolean default true) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare g app_private.unit_alert_gate; t timestamptz := now(); r record; a record; v_out jsonb := '[]'; v_new int := 0;
  v_owner uuid[]; c_wait constant interval := '10 minutes'; c_repeat constant interval := '6 hours'; c_cap constant int := 10; v_names text;
begin
  select * into g from app_private.unit_alert_gate where singleton for update;
  if not p_dry and (g.mode is distinct from 'on' or g.since is null) then return jsonb_build_object('ok', true, 'off', true, 'alerts', v_out); end if;
  create temporary table if not exists unit_alert_now(unit_key text, cams bigint[], n bigint, total bigint, down_at timestamptz, site text, router text) on commit drop;
  truncate pg_temp.unit_alert_now;
  insert into pg_temp.unit_alert_now
  select s.unit_key, array_agg(s.camera_id order by s.camera_id), count(*), max(s.total), min(s.at), max(s.site), max(s.router)
    from app_private.unit_alert_state(t) s
   where s.state='down' and s.at <= t - c_wait and s.at >= coalesce(g.since, '-infinity')
   group by s.unit_key
  having bool_or(not exists (select 1 from app_private.unit_alerts u where s.camera_id = any(u.cams) and (u.created_at >= s.at or u.created_at > t - c_repeat)))
     and not exists (select 1 from inhand_private.router_alerts ra where ra.unit_key=s.unit_key and ra.kind='down' and ra.created_at >= min(s.at));
  select count(*), string_agg(unit_key, ', ' order by unit_key) into v_new, v_names from pg_temp.unit_alert_now;

  if v_new > c_cap then
    v_out := jsonb_build_array(jsonb_build_object('kind','down','unit',null,'title', v_new||' units down at once',
      'body', 'That many together usually means a carrier, Star4Live or COS, not the units. '||left(v_names, 250)));
  else
    for r in select * from pg_temp.unit_alert_now order by down_at loop
      v_out := v_out || jsonb_build_object('kind','down','unit',r.unit_key,
        'title', case when r.n >= r.total then 'Unit down: ' else 'Camera down: ' end || r.unit_key,
        'body', coalesce(nullif(r.site,'')||'. ','') || r.n||' of '||greatest(r.total,r.n)||case when greatest(r.total,r.n)=1 then ' camera' else ' cameras' end||
          ' not answering since '||to_char(r.down_at at time zone 'America/Chicago','FMHH12:MI AM')||'. '||
          case when r.router='offline' then 'The router is offline too: power or signal.'
               when r.router='online' then 'The router is online: check the camera''s own power or cable.'
               else 'Router state not known.' end);
    end loop;
  end if;
  if not p_dry then
    insert into app_private.unit_alerts(unit_key, cams, down_at) select unit_key, cams, down_at from pg_temp.unit_alert_now;
  end if;

  for a in select u.* from app_private.unit_alerts u where u.closed_at is null and u.created_at < t order by u.id loop
    if not exists (select 1 from public.camera_devices d where d.id = any(a.cams) and d.activation_state='active') then
      if not p_dry then update app_private.unit_alerts set closed_at=t, closed_how='retired' where id=a.id; end if;
    elsif (select count(*) from app_private.unit_alert_state(t) s where s.camera_id = any(a.cams) and s.state='up' and s.at <= t - c_wait) = cardinality(a.cams) then
      if not p_dry then update app_private.unit_alerts set closed_at=t, closed_how='back' where id=a.id; end if;
      if not exists (select 1 from app_private.unit_alerts o where o.unit_key=a.unit_key and o.closed_at is null and o.id<>a.id) then
        v_out := v_out || jsonb_build_object('kind','back','unit',a.unit_key,'title','Back up: '||a.unit_key,
          'body', a.unit_key||' is answering again. It went down at '||to_char(a.down_at at time zone 'America/Chicago','Mon FMDD FMHH12:MI AM')||'. Check the picture and recording.');
      end if;
    end if;
  end loop;

  -- James only (the same account the morning summary pushes to), not every owner sign-in.
  select array_agg(user_id) into v_owner from public.profiles where active and archived_at is null and role::text='owner'
    and user_id='e4abc521-1ef3-45a6-9829-b87faff78210';
  select coalesce(jsonb_agg(x || jsonb_build_object('recipients', to_jsonb(coalesce(v_owner,'{}'::uuid[])))), '[]') into v_out from jsonb_array_elements(v_out) x;
  if not p_dry and jsonb_array_length(v_out) > 0 then
    insert into public.app_notifications(recipient_user_id, kind, title, body, unit_tag)
    select o, case when x->>'kind'='back' then 'camera_recovered' else 'camera_health' end, x->>'title', x->>'body', x->>'unit'
      from unnest(v_owner) o cross join jsonb_array_elements(v_out) x;
  end if;
  return jsonb_build_object('ok', true, 'dry', p_dry, 'alerts', v_out);
end $$;
revoke all on function app_private.unit_alert_state(timestamptz), public.cos_unit_alerts_v1(boolean) from public, anon, authenticated;
grant execute on function public.cos_unit_alerts_v1(boolean) to service_role;
