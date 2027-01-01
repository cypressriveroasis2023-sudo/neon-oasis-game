-- 2027-01-01, James Martin: "What if it did write to it the way I want it done all the time! My way every time." then "A"
-- (COS follows a swap by itself without waiting for mHelp, keeps a "fix in mHelp" list, and an email asks mHelpDesk for an
-- equipment update in their API).
--
-- Why not write to mHelp: the mHelp Partner API has no equipment update (only list, get, create, delete; read 1 Jan 2027 on
-- www.mhelpdesk.com/partner-api/equipment.html). Moving a unit would mean delete + create, which gives it a new A# and cuts its
-- ticket history. So COS keeps its own record of swaps and follows it, and lists what still has to be changed in mHelp by hand.
--
-- Tech Check project (goqrnolcvqnirjmzaeyk). Adds:
--   app_private.unit_swaps                      one row per swap: old unit out, new unit in (RLS on, no policy)
--   trigger techcheck_ticketfree_swap_log_v1    a Service "swap" in Tech Check (ticket-free return with a used unit) logs one
--   public.cos_unit_swap_log_v1                 Owner / approved IT log one by hand (Fix list), service_role
--   public.cos_unit_swap_cancel_v1              take a wrong one back (kept, never deleted), service_role
--   public.cos_unit_swaps_v1                    the list with where mHelp stands on each, service_role
-- Replaces (guarded on its live md5 e335a35e9c5abfa339c1b68878f373eb):
--   public.holiday_swap_check_v1                a logged swap is a clean swap on the holiday lists even while mHelp still shows
--                                               both units (or neither) at the site; everything else is unchanged.
-- A later replace of holiday_swap_check_v1 must keep the `logged` branch.
-- No cron, audit action, camera or mHelp change. The holiday swap tick (job 79) already acts on every 'swap' row it is given.

begin;

create table if not exists app_private.unit_swaps (
  id            bigserial primary key,
  old_unit      text not null check (length(old_unit) between 3 and 60),
  new_unit      text not null check (length(new_unit) between 3 and 60),
  site_customer text,
  source        text not null check (source in ('techcheck', 'cos')),
  source_id     uuid unique,
  note          text check (note is null or length(note) <= 500),
  logged_by     text not null,
  logged_at     timestamptz not null default now(),
  cancelled_at  timestamptz,
  cancelled_by  text,
  check (upper(old_unit) <> upper(new_unit))
);
alter table app_private.unit_swaps enable row level security;
revoke all on app_private.unit_swaps from public, anon, authenticated;
create index if not exists unit_swaps_open on app_private.unit_swaps (logged_at desc) where cancelled_at is null;

-- The mHelp customer a unit is at in the field right now (null when it is not FIELD or not found).
create or replace function app_private.unit_swap_field_customer_v1(p_unit text) returns text
language sql stable security definer set search_path = public, pg_catalog as $$
  select max(f.customer) from app_private.cos_mhelp_field_list f
   where f.placement = 'FIELD'
     and app_private.holiday_unit_key_v1(f.unit_number) = app_private.holiday_unit_key_v1(p_unit)
  having count(*) = 1
$$;
revoke all on function app_private.unit_swap_field_customer_v1(text) from public, anon, authenticated;

-- A Service swap in Tech Check logs a unit swap. Never stops the Tech Check submit.
create or replace function app_private.techcheck_ticketfree_swap_log_v1() returns trigger
language plpgsql security definer set search_path = public, pg_catalog as $$
declare o text; n text;
begin
  begin
    if new.source_mode = 'swap' and new.used_key is not null then
      select app_private.holiday_camera_unit_v1(u.source_label) into o from app_private.techcheck_units u where u.equipment_key = new.returned_key;
      select app_private.holiday_camera_unit_v1(u.source_label) into n from app_private.techcheck_units u where u.equipment_key = new.used_key;
      if o is not null and n is not null and upper(o) <> upper(n) then
        insert into app_private.unit_swaps (old_unit, new_unit, site_customer, source, source_id, note, logged_by, logged_at)
        values (o, n, app_private.unit_swap_field_customer_v1(o), 'techcheck', new.id, left(new.notes, 500),
                coalesce(new.service_tech_name, 'Service') || ' (Tech Check swap)', coalesce(new.submitted_at, now()))
        on conflict (source_id) do nothing;
      end if;
    end if;
  exception when others then
    raise warning 'unit swap log skipped: %', sqlerrm;
  end;
  return new;
end $$;
drop trigger if exists techcheck_ticketfree_swap_log_v1 on app_private.techcheck_ticketfree_returns_v1;
create trigger techcheck_ticketfree_swap_log_v1 after insert on app_private.techcheck_ticketfree_returns_v1
  for each row execute function app_private.techcheck_ticketfree_swap_log_v1();

-- Log one by hand. The caller (cos-fix-list) has already checked the person is an active Owner or IT account;
-- cos_fix_recent_v1 is called first there for the approved-account check.
create or replace function public.cos_unit_swap_log_v1(p_old text, p_new text, p_by text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_catalog as $$
declare o text := app_private.holiday_camera_unit_v1(trim(coalesce(p_old, '')));
        n text := app_private.holiday_camera_unit_v1(trim(coalesce(p_new, '')));
        r app_private.unit_swaps;
begin
  if o is null then raise exception 'COS does not know the unit that came out (%).', left(coalesce(p_old, ''), 40) using errcode = '22023'; end if;
  if n is null then raise exception 'COS does not know the unit that went in (%).', left(coalesce(p_new, ''), 40) using errcode = '22023'; end if;
  if upper(o) = upper(n) then raise exception 'The unit that came out and the unit that went in are the same.' using errcode = '22023'; end if;
  if exists (select 1 from app_private.unit_swaps w where w.cancelled_at is null and upper(w.old_unit) = upper(o)
              and upper(w.new_unit) = upper(n) and w.logged_at > now() - interval '30 days') then
    raise exception 'This swap is already logged.' using errcode = '23505';
  end if;
  insert into app_private.unit_swaps (old_unit, new_unit, site_customer, source, note, logged_by)
  values (o, n, app_private.unit_swap_field_customer_v1(o), 'cos', nullif(left(trim(coalesce(p_note, '')), 500), ''),
          left(coalesce(nullif(trim(p_by), ''), 'COS user'), 120))
  returning * into r;
  return to_jsonb(r);
end $$;

create or replace function public.cos_unit_swap_cancel_v1(p_id bigint, p_by text) returns jsonb
language plpgsql security definer set search_path = public, pg_catalog as $$
declare r app_private.unit_swaps;
begin
  update app_private.unit_swaps set cancelled_at = now(), cancelled_by = left(coalesce(nullif(trim(p_by), ''), 'COS user'), 120)
   where id = p_id and cancelled_at is null returning * into r;
  if r.id is null then raise exception 'That swap is not open.' using errcode = '22023'; end if;
  return to_jsonb(r);
end $$;

-- The swaps of the last p_days with where mHelp stands on each.
--   mhelp: 'done'    the new unit is FIELD at the site and the old one is not
--          'to_fix'  mHelp still has to be changed (what to change is in new_in / old_out)
--          'unknown' COS could not tell which site (the old unit was not FIELD in mHelp when the swap was logged)
create or replace function public.cos_unit_swaps_v1(p_days int default 30) returns jsonb
language sql stable security definer set search_path = public, pg_catalog as $$
  with w as (
    select s.*, app_private.unit_swap_field_customer_v1(s.new_unit) new_at, app_private.unit_swap_field_customer_v1(s.old_unit) old_at
      from app_private.unit_swaps s
     where s.logged_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 120))))
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'old', old_unit, 'new', new_unit, 'site', site_customer, 'source', source, 'note', note,
           'by', logged_by, 'at', logged_at, 'cancelledAt', cancelled_at, 'cancelledBy', cancelled_by,
           'newAt', new_at, 'oldAt', old_at,
           'mhelp', case when site_customer is null then 'unknown'
                         when new_at = site_customer and old_at is distinct from site_customer then 'done'
                         else 'to_fix' end,
           'newIn', site_customer is not null and new_at is distinct from site_customer,
           'oldOut', site_customer is not null and old_at = site_customer)
         order by logged_at desc), '[]'::jsonb)
    from w
$$;

revoke all on function public.cos_unit_swap_log_v1(text, text, text, text) from public, anon, authenticated;
revoke all on function public.cos_unit_swap_cancel_v1(bigint, text) from public, anon, authenticated;
revoke all on function public.cos_unit_swaps_v1(int) from public, anon, authenticated;
grant execute on function public.cos_unit_swap_log_v1(text, text, text, text) to service_role;
grant execute on function public.cos_unit_swap_cancel_v1(bigint, text) to service_role;
grant execute on function public.cos_unit_swaps_v1(int) to service_role;

-- Holiday lists follow a logged swap.
do $$ begin
  if (select md5(prosrc) from pg_proc where proname = 'holiday_swap_check_v1') <> 'e335a35e9c5abfa339c1b68878f373eb' then
    raise exception 'holiday_swap_check_v1 changed since this file was written; rebuild the replacement from the live text';
  end if;
end $$;

create or replace function public.holiday_swap_check_v1(p_label text)
returns table(kind text, site_label text, choice text, old_unit text, new_unit text, site_customer text, unit_customer text, placement text, note text)
language sql stable security definer set search_path = public, pg_catalog as $fn$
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
  -- 2027-01-01: a swap logged in COS (Tech Check or the Fix list) in the last 60 days. The old unit is on this list and the
  -- new one is not; mHelp may not have been changed yet. Skipped when mHelp already has the old unit in the field at another
  -- customer (it went somewhere else since).
  logged as (
    select distinct on (l.site_label, l.k) l.site_label, l.choice, l.unit_key, l.k, w.new_unit,
           app_private.holiday_unit_key_v1(w.new_unit) nk, sc.cust, j.customer ocust
      from app_private.unit_swaps w
      join listed l on l.k = app_private.holiday_unit_key_v1(w.old_unit)
      left join joined j on j.site_label = l.site_label and j.k = l.k
      left join site_cust sc on sc.site_label = l.site_label
     where w.cancelled_at is null and w.logged_at > now() - interval '60 days'
       and not exists (select 1 from listed l2 where l2.site_label = l.site_label
                         and l2.k = app_private.holiday_unit_key_v1(w.new_unit))
       and (j.customer is null or j.placement <> 'FIELD' or j.customer is not distinct from sc.cust
            or j.customer is not distinct from w.site_customer)
     order by l.site_label, l.k, w.logged_at desc),
  moved as (
    select j.site_label, j.choice, j.unit_key, j.mk, j.customer, j.placement, sc.cust
      from joined j left join site_cust sc using (site_label)
     where j.customer is not null and (j.placement <> 'FIELD' or j.customer is distinct from sc.cust)
       and j.k not in (select lg.k from logged lg)),
  arrived as (
    select sc.site_label, m.unit_number, m.k, m.customer, sc.cust
      from site_cust sc join mh m on m.customer = sc.cust and m.placement = 'FIELD'
     where m.k not in (select j2.mk from joined j2 where j2.mk is not null and j2.site_label = sc.site_label)
       and m.k not in (select lg.nk from logged lg where lg.nk is not null)),
  pairs as (
    select o.site_label, o.choice, o.unit_key, a.unit_number, o.cust, o.customer
      from moved o join arrived a using (site_label)
     where (select count(*) from moved x where x.site_label = o.site_label) = 1
       and (select count(*) from arrived y where y.site_label = o.site_label) = 1)
  select 'swap', lg.site_label, lg.choice, lg.unit_key, lg.new_unit, coalesce(lg.cust, lg.ocust), coalesce(lg.ocust, lg.cust), null::text,
         'swap logged in COS; the new unit takes the old one''s place on the list (mHelp may not be changed yet)' from logged lg
  union all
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
$fn$;
revoke all on function public.holiday_swap_check_v1(text) from public, anon, authenticated;
grant execute on function public.holiday_swap_check_v1(text) to service_role;

commit;

-- Rollback (in this order):
--   drop trigger if exists techcheck_ticketfree_swap_log_v1 on app_private.techcheck_ticketfree_returns_v1;
--   the previous holiday_swap_check_v1 (live text at md5 e335a35e9c5abfa339c1b68878f373eb): the same function without the
--     `logged` CTE, without the two `not in (... logged ...)` lines and without the first union branch;
--   drop function public.cos_unit_swaps_v1(int), public.cos_unit_swap_cancel_v1(bigint, text),
--     public.cos_unit_swap_log_v1(text, text, text, text), app_private.techcheck_ticketfree_swap_log_v1(),
--     app_private.unit_swap_field_customer_v1(text);
--   drop table app_private.unit_swaps;   (copy it out first if it has rows)
