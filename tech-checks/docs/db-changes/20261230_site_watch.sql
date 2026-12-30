-- Is every field site being watched? (James Martin, 30 Dec 2026, 9:57 AM CT: "a".) For function cos-site-watch.
-- Adds two private tables and five service_role functions. Changes no existing object, audit action or camera.
-- Rollback: select cron.unschedule('cos-site-watch'); drop function public.cos_site_watch_inputs_v1();
--   drop function public.cos_site_watch_save_v1(jsonb,jsonb); drop function public.cos_site_watch_failed_v1(text);
--   drop function public.cos_site_watch_read_v1(); drop function public.cos_site_watch_set_v1(text,text,text,text);
--   drop table app_private.site_watch_now; drop table app_private.site_watch_choices; drop table app_private.site_watch_state;
create table app_private.site_watch_choices(
  site_key text primary key, status text not null check (status in ('monitored','not_monitored')),
  reason text not null default '', project text, set_by text not null, set_at timestamptz not null default now());
create table app_private.site_watch_now(
  site_key text primary key, code text not null, row jsonb not null, first_seen timestamptz not null default now(), checked_at timestamptz not null default now());
create table app_private.site_watch_state(
  id boolean primary key default true check (id), ok_at timestamptz, totals jsonb, tried_at timestamptz, error text);
alter table app_private.site_watch_choices enable row level security;
alter table app_private.site_watch_now enable row level security;
alter table app_private.site_watch_state enable row level security;

create function public.cos_site_watch_inputs_v1() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'fieldAt', (select max(refreshed_at) from app_private.cos_mhelp_field_list),
    'field', coalesce((select jsonb_agg(jsonb_build_object('customer',customer,'address',source_address,'unit',unit_number))
      from app_private.cos_mhelp_field_list where placement='FIELD' and coalesce(category,'') !~* 'stand|pole|skid|wall-e'), '[]'::jsonb),
    'choices', coalesce((select jsonb_agg(jsonb_build_object('key',site_key,'status',status,'reason',reason,'by',set_by,'at',set_at,'project',project))
      from app_private.site_watch_choices), '[]'::jsonb));
$$;
-- The whole list each time. first_seen stays while a site keeps the same problem, so "how long" is right.
create function public.cos_site_watch_save_v1(p_rows jsonb, p_totals jsonb) returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) < 1 then raise exception 'rows'; end if;
  insert into app_private.site_watch_now as t(site_key, code, row)
    select r->>'key', r->>'code', r from jsonb_array_elements(p_rows) r where coalesce(r->>'key','')<>''
  on conflict (site_key) do update set row=excluded.row, checked_at=now(), code=excluded.code,
    first_seen=case when t.code=excluded.code then t.first_seen else now() end;
  get diagnostics n = row_count;
  delete from app_private.site_watch_now where site_key not in (select r->>'key' from jsonb_array_elements(p_rows) r where r->>'key' is not null);
  insert into app_private.site_watch_state(id, ok_at, totals, tried_at, error) values (true, now(), p_totals, now(), null)
    on conflict (id) do update set ok_at=now(), totals=excluded.totals, tried_at=now(), error=null;
  return n;
end $$;
create function public.cos_site_watch_failed_v1(p_error text) returns void language sql security definer set search_path='' as $$
  insert into app_private.site_watch_state(id, tried_at, error) values (true, now(), left(p_error,120))
    on conflict (id) do update set tried_at=now(), error=excluded.error;
$$;
create function public.cos_site_watch_read_v1() returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('okAt', s.ok_at, 'triedAt', s.tried_at, 'error', s.error, 'totals', s.totals,
    'sites', coalesce((select jsonb_agg(n.row || jsonb_build_object('since', n.first_seen) order by n.site_key) from app_private.site_watch_now n), '[]'::jsonb))
  from (select 1) one left join app_private.site_watch_state s on true;
$$;
-- The Owner's word on a site. The saved list is corrected at once; the next check judges it in full.
create function public.cos_site_watch_set_v1(p_key text, p_status text, p_reason text, p_by text) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_status not in ('monitored','not_monitored') or not exists (select 1 from app_private.site_watch_now where site_key=p_key) then return false; end if;
  insert into app_private.site_watch_choices(site_key,status,reason,set_by) values (p_key,p_status,left(coalesce(p_reason,''),300),left(p_by,80))
    on conflict (site_key) do update set status=excluded.status, reason=excluded.reason, set_by=excluded.set_by, set_at=now();
  if p_status='not_monitored' then
    update app_private.site_watch_now set code='not_monitored', first_seen=now(),
      row=row||jsonb_build_object('state','off','code','not_monitored','problem','Not monitored','todo','','reason',left(p_reason,300)) where site_key=p_key;
  else
    update app_private.site_watch_now set row=row||jsonb_build_object('state','bad','reason',left(coalesce(p_reason,''),300),
      'todo','Add the site and its cameras in Watchful, put it on Auto, and send a test alarm.') where site_key=p_key and code='missing';
    update app_private.site_watch_now set row=row||jsonb_build_object('state','ask','code','unread','problem','Marked monitored','todo','COS checks it in Watchful at the next check.')
      where site_key=p_key and code='not_monitored';
  end if;
  return true;
end $$;
do $$ declare f text; begin
  foreach f in array array['cos_site_watch_inputs_v1()','cos_site_watch_save_v1(jsonb,jsonb)','cos_site_watch_failed_v1(text)','cos_site_watch_read_v1()','cos_site_watch_set_v1(text,text,text,text)'] loop
    execute 'revoke all on function public.'||f||' from public, anon, authenticated'; execute 'grant execute on function public.'||f||' to service_role';
  end loop; end $$;
-- What is already on record, with where it is written. James can change any of these.
insert into app_private.site_watch_choices(site_key,status,reason,set_by) values
 ('stone oak 11 acres llc stone oak lot','not_monitored','Sumer, Oct 2 2026: monitoring off until further notice. Cameras stay.','From email, 30 Dec 2026'),
 ('tmeic corporation americas twinwood parkway','not_monitored','Sumer, Aug 28 2026: customer wants monitoring off for now. Acadian cancelled it that day.','From email, 30 Dec 2026'),
 ('clark construction iah airport laydown yard','not_monitored','Teddy cancelled monitoring with Acadian June 22 2026. No restart found.','From email, 30 Dec 2026'),
 ('enchanted rock managment hyperion','not_monitored','James, Dec 3 2026: per Luke, keep in test mode until further notice (a guard patrols).','From email, 30 Dec 2026'),
 ('duke construction rock creek phase ii','monitored','Signed contract Dec 14 2026: 6 PM to 6 AM Monday to Saturday, 24 hours Sunday.','From email, 30 Dec 2026'),
 ('tx morrow construction holzworth phase ii apts','monitored','James, Dec 30 2026: cancelled by mistake, Victor is adding it back.','James Martin'),
 ('legion builders 5222 texas street','monitored','Install job 23136, December 2026.','From email, 30 Dec 2026');
-- Pairs read by hand 30 Dec 2026: the address or name differs too much between mHelp and Watchful to match by itself.
insert into app_private.site_watch_choices(site_key,status,reason,project,set_by) values
 ('emj triangle construction services heb aledo tx 824 40750 01','monitored','','6f9279ac-0ba0-44ae-ac60-b60e9f564e82','Paired by hand, 30 Dec 2026'),
 ('fidelis realty burlington','monitored','','7c2c1b1d-3852-433e-8e89-2c673f2a6480','Paired by hand, 30 Dec 2026'),
 ('och bsc si vantage lp 15370 vantage pkwy w','monitored','','e4707ac6-6898-4db2-9f60-c16c762a74dc','Paired by hand, 30 Dec 2026'),
 ('och bsc si vantage lp vantage parkway e','monitored','','4b9273f9-274f-4f18-989c-908d2befa353','Paired by hand, 30 Dec 2026'),
 ('roraima llc springsdale dr','monitored','','8b242950-3a68-4f10-990e-1e4f8b8f6065','Paired by hand, 30 Dec 2026'),
 ('rosenberger construction inteplast warehouse','monitored','','745ca536-54bf-4527-8d1c-8d3d3b04fb7a','Paired by hand, 30 Dec 2026'),
 ('sbs construction south main houston project','monitored','','d1908b37-637f-4baf-a661-73488c9994fb','Paired by hand, 30 Dec 2026'),
 ('sky builders 1001 i 35 kyle tx','monitored','','9a985490-4d05-4e55-846d-a6834b85c2b3','Paired by hand, 30 Dec 2026'),
 ('sky builders williamson rd','monitored','','5dfea6c7-8330-43b7-997d-336416650a0d','Paired by hand, 30 Dec 2026'),
 ('the urban companies spring stuebner business park','monitored','','0195e0f7-2035-4e3b-9a97-5cd333b1117f','Paired by hand, 30 Dec 2026');
update app_private.site_watch_choices set project='01a2aa5b-1a5f-798a-8ce8-9342c3756fb6' where site_key='legion builders 5222 texas street';
