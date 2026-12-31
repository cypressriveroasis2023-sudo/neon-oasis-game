create table if not exists app_private.holiday_site_customer (
  holiday_label text not null, site_label text not null, customer text not null,
  seen_at timestamptz not null default now(), primary key (holiday_label, site_label));
alter table app_private.holiday_site_customer enable row level security;

create or replace function app_private.holiday_site_cust_live_v1(p_label text)
returns table(site_label text, cust text, confident boolean)
language sql stable security definer set search_path = public, pg_catalog as $f$
  with mh0 as (
    select unit_number, customer, placement, category, app_private.holiday_unit_key_v1(unit_number) k
      from app_private.cos_mhelp_field_list
     where category !~* 'stand|pole|skid|wall|trailer|light tower' and unit_number !~* 'do not use'),
  mh as (select *, regexp_replace(k, '^SOLARSPOTTER', 'SPOTTER') lk from mh0 where k is not null),
  listed as (
    select s.site_label, app_private.holiday_unit_key_v1(s.unit_key) k
      from holiday_site_units s
     where s.holiday_label = p_label and nullif(trim(s.unit_key),'') is not null
       and coalesce(s.send_status,'') !~* '^(removed|putbackonly|test)$'),
  joined as (
    select l.site_label, coalesce(e.customer, x.customer) customer, coalesce(e.placement, x.placement) placement
      from listed l
      left join lateral (select * from mh where mh.k = l.k limit 1) e on true
      left join lateral (select * from mh where e.k is null and mh.lk = regexp_replace(l.k,'^SOLARSPOTTER','SPOTTER')
                          and (select count(*) from mh m2 where m2.lk = mh.lk) = 1 limit 1) x on true),
  words as (
    select j.site_label, j.customer, count(*) cnt,
           max((select count(*) from regexp_split_to_table(lower(j.site_label), '[^a-z0-9]+') w
             where length(w) >= 4 and w not in ('construction','const','building','builders','southwest','phase','project','inc','llc','site')
               and position(w in lower(j.customer)) > 0)) hits
      from joined j where j.customer is not null and j.placement = 'FIELD' and j.customer !~* '^cameras ?onsite' group by 1,2),
  ranked as (select w.*, row_number() over (partition by site_label order by hits desc, cnt desc) rn from words w)
  select site_label, customer, (hits > 0 or cnt >= 2) from ranked where rn = 1
$f$;
revoke all on function app_private.holiday_site_cust_live_v1(text) from public, anon, authenticated;

create or replace function public.holiday_swap_check_v1(p_label text)
returns table(kind text, site_label text, choice text, old_unit text, new_unit text, site_customer text, unit_customer text, placement text, note text)
language sql stable security definer set search_path = public, pg_catalog as $f$
  with mh0 as (
    select unit_number, customer, placement, category, app_private.holiday_unit_key_v1(unit_number) k
      from app_private.cos_mhelp_field_list
     where category !~* 'stand|pole|skid|wall|trailer|light tower' and unit_number !~* 'do not use'),
  mh as (select *, regexp_replace(k, '^SOLARSPOTTER', 'SPOTTER') lk from mh0 where k is not null),
  listed as (
    select s.site_label, s.unit_key, app_private.holiday_unit_key_v1(s.unit_key) k, c.choice
      from holiday_site_units s
      left join holiday_schedule_choices c on c.holiday_label = s.holiday_label and upper(c.unit_key) = upper(s.unit_key)
     where s.holiday_label = p_label and nullif(trim(s.unit_key),'') is not null
       and coalesce(s.send_status,'') !~* '^(removed|putbackonly|test)$'),
  joined as (
    select l.*, coalesce(e.unit_number, x.unit_number) mh_unit, coalesce(e.customer, x.customer) customer,
           coalesce(e.placement, x.placement) placement, coalesce(e.k, x.k) mk
      from listed l
      left join lateral (select * from mh where mh.k = l.k limit 1) e on true
      left join lateral (select * from mh where e.k is null and mh.lk = regexp_replace(l.k,'^SOLARSPOTTER','SPOTTER')
                          and (select count(*) from mh m2 where m2.lk = mh.lk) = 1 limit 1) x on true),
  live as (select * from app_private.holiday_site_cust_live_v1(p_label)),
  site_cust as (
    select s.site_label,
           case when lv.confident then lv.cust else coalesce(m.customer, lv.cust) end cust
      from (select distinct site_label from listed) s
      left join live lv on lv.site_label = s.site_label
      left join app_private.holiday_site_customer m on m.holiday_label = p_label and m.site_label = s.site_label
     where coalesce(lv.cust, m.customer) is not null),
  moved as (
    select j.site_label, j.choice, j.unit_key, j.mk, j.customer, j.placement, sc.cust
      from joined j left join site_cust sc using (site_label)
     where j.customer is not null and (j.placement <> 'FIELD' or j.customer is distinct from sc.cust)),
  arrived as (
    select sc.site_label, m.unit_number, m.k, m.customer, sc.cust
      from site_cust sc join mh m on m.customer = sc.cust and m.placement = 'FIELD'
     where m.k not in (select mk from joined where mk is not null)),
  pairs as (
    select o.site_label, o.choice, o.unit_key, a.unit_number, o.cust, o.customer
      from moved o join arrived a using (site_label)
     where (select count(*) from moved x where x.site_label = o.site_label) = 1
       and (select count(*) from arrived y where y.site_label = o.site_label) = 1)
  select 'swap', p.site_label, p.choice, p.unit_key, p.unit_number, p.cust, p.customer, null::text,
         'one unit left this site and one arrived; the new unit should take the old one''s place on the list' from pairs p
  union all
  select 'moved_away', o.site_label, o.choice, o.unit_key, null, o.cust, o.customer, o.placement,
         'mHelp no longer has this unit at the site' from moved o where o.site_label not in (select site_label from pairs)
  union all
  select 'not_on_list', a.site_label, (select max(choice) from listed l where l.site_label = a.site_label), null, a.unit_number, a.cust, a.customer, 'FIELD',
         'mHelp has this camera unit at the site but it is not on the holiday list' from arrived a where a.site_label not in (select site_label from pairs)
  union all
  select 'not_in_mhelp', j.site_label, j.choice, j.unit_key, null, null, null, null,
         'unit on the list is not in the mHelp field list' from joined j where j.customer is null
  order by 2, 1
$f$;
revoke all on function public.holiday_swap_check_v1(text) from public, anon, authenticated;
grant execute on function public.holiday_swap_check_v1(text) to service_role;

create or replace function public.holiday_swap_remember_v1(p_label text) returns int
language sql security definer set search_path = public, pg_catalog as $f$
  with up as (
    insert into app_private.holiday_site_customer (holiday_label, site_label, customer, seen_at)
    select p_label, l.site_label, l.cust, now() from app_private.holiday_site_cust_live_v1(p_label) l where l.confident
    on conflict (holiday_label, site_label) do update set customer = excluded.customer, seen_at = excluded.seen_at
    returning 1)
  select count(*)::int from up
$f$;
revoke all on function public.holiday_swap_remember_v1(text) from public, anon, authenticated;
grant execute on function public.holiday_swap_remember_v1(text) to service_role;

do $do$
declare def text;
begin
  select pg_get_functiondef('public.holiday_swap_tick_v1(boolean)'::regprocedure) into def;
  if position('holiday_swap_remember_v1' in def) = 0 then
    def := replace(def, E'    end loop;\n  end loop;\n  return jsonb_build_object(''live''',
                        E'    end loop;\n    if p_live then perform public.holiday_swap_remember_v1(h.label); end if;\n  end loop;\n  return jsonb_build_object(''live''');
    if position('holiday_swap_remember_v1' in def) = 0 then raise exception 'tick anchor not found'; end if;
    execute def;
  end if;
end $do$;
select public.holiday_swap_remember_v1('christmas_newyear_2026');
