-- 2027-01-01, James Martin: Board Field / Shop follows logged swaps. "Yes. I'm just worried there will be a mistake. There
-- can't be a mistake when swapping equipment and keeping track of it all."
--
-- So a logged swap only moves anything (the Board's Field / Shop, the holiday lists) when COS has no reason to doubt it.
-- Tech Check project (goqrnolcvqnirjmzaeyk). Adds:
--   app_private.unit_swap_trust_v1()   per swap: `conflict` (why COS will not follow it, or null), router location `proof`
--                                      and `km`, and `ok` (not taken back, no conflict, router not somewhere else)
-- Replaces:
--   public.cos_unit_swaps_v1           same answer plus conflict / proof / km / follow per swap (guarded on md5 62acf1c5…)
--   public.cos_unit_swap_log_v1        refuses a swap that clashes with another open swap or with where mHelp has the new
--                                      unit (guarded on md5 77392724…)
-- Anchored edit:
--   public.holiday_swap_check_v1       its `logged` CTE takes only swaps whose `ok` is true (guarded on md5 fa9664c3…)
--
-- Conflicts (any one stops COS following the swap; the Fix list says which and what to do):
--   mhelp_new_elsewhere  mHelp has the new unit in the field at another customer, and no open swap took it from there
--   new_flagged          mHelp marks the new unit DO NOT USE or MISSING
--   new_twice            the new unit also went in on another open swap
--   old_twice            the old unit also came out on another open swap
-- Router proof (InHand GPS, often stale, so only ever a stop, never required):
--   match  the new unit's router reported after the swap within 1.5 km of where the old unit's router reported before it
--   far    more than 3 km apart  -> COS does not follow it
--   unsure 1.5 to 3 km;  none  no fix on one side
-- No cron, audit action, camera or mHelp change. The Tech Check trigger still logs every Service swap; a conflict only stops
-- COS following it.

begin;

create or replace function app_private.unit_swap_gps_v1(p_unit text)
returns table(lat double precision, lng double precision, t timestamptz)
language sql stable security definer set search_path = public, pg_catalog as $$
  select (r.inhand_gps->>'lat')::double precision, (r.inhand_gps->>'lng')::double precision, (r.inhand_gps->>'t')::timestamptz
    from camera_unit_routers r
   where app_private.holiday_unit_key_v1(r.unit_key) = app_private.holiday_unit_key_v1(p_unit)
     and r.inhand_gps ? 'lat' and r.inhand_gps ? 't'
   order by (r.inhand_gps->>'t')::timestamptz desc
   limit 1
$$;
revoke all on function app_private.unit_swap_gps_v1(text) from public, anon, authenticated;

create or replace function app_private.unit_swap_trust_v1()
returns table(id bigint, conflict text, proof text, km numeric, ok boolean)
language sql stable security definer set search_path = public, pg_catalog as $$
  with w as (
    select s.*, app_private.holiday_unit_key_v1(s.old_unit) ok_, app_private.holiday_unit_key_v1(s.new_unit) nk_,
           app_private.unit_swap_field_customer_v1(s.new_unit) new_at
      from app_private.unit_swaps s
     where s.logged_at > now() - interval '120 days'),
  open as (select * from w where cancelled_at is null and logged_at > now() - interval '60 days'),
  flag as (
    select app_private.holiday_unit_key_v1(f.unit_number) k, max(f.lifecycle) lc
      from app_private.cos_mhelp_field_list f
     where f.lifecycle in ('DO_NOT_USE','MISSING') or f.unit_number ~* 'do not use'
     group by 1),
  c as (
    select w.id,
      case
        when w.cancelled_at is not null then null
        when w.site_customer is not null and w.new_at is not null and w.new_at <> w.site_customer
             and not exists (select 1 from open o where o.id <> w.id and o.ok_ = w.nk_ and o.site_customer = w.new_at
                               and o.logged_at <= w.logged_at) then 'mhelp_new_elsewhere'
        when exists (select 1 from flag f where f.k = w.nk_) then 'new_flagged'
        when w.logged_at > now() - interval '60 days'
             and exists (select 1 from open o where o.id <> w.id and o.nk_ = w.nk_) then 'new_twice'
        when w.logged_at > now() - interval '60 days'
             and exists (select 1 from open o where o.id <> w.id and o.ok_ = w.ok_) then 'old_twice'
      end conflict,
      og.lat olat, og.lng olng, ng.lat nlat, ng.lng nlng
      from w
      left join lateral (select * from app_private.unit_swap_gps_v1(w.old_unit) g where g.t < w.logged_at) og on true
      left join lateral (select * from app_private.unit_swap_gps_v1(w.new_unit) g where g.t > w.logged_at) ng on true),
  d as (
    select c.*, case when olat is null or nlat is null then null else
           (6371 * 2 * asin(sqrt(power(sin(radians(nlat - olat) / 2), 2)
             + cos(radians(olat)) * cos(radians(nlat)) * power(sin(radians(nlng - olng) / 2), 2))))::numeric end dist
      from c)
  select d.id, d.conflict,
         case when d.dist is null then 'none' when d.dist <= 1.5 then 'match' when d.dist > 3 then 'far' else 'unsure' end,
         round(d.dist, 2),
         (select s.cancelled_at is null from app_private.unit_swaps s where s.id = d.id)
           and d.conflict is null and coalesce(d.dist, 0) <= 3
    from d
$$;
revoke all on function app_private.unit_swap_trust_v1() from public, anon, authenticated;

do $$ begin
  if (select md5(prosrc) from pg_proc where proname = 'cos_unit_swaps_v1') <> '62acf1c58245b1ef7b5bf7cb137fe8e8' then
    raise exception 'cos_unit_swaps_v1 changed since this file was written';
  end if;
  if (select md5(prosrc) from pg_proc where proname = 'cos_unit_swap_log_v1') <> '773927242137a154480447960ffb5310' then
    raise exception 'cos_unit_swap_log_v1 changed since this file was written';
  end if;
  if (select md5(prosrc) from pg_proc where proname = 'holiday_swap_check_v1') <> 'fa9664c3dc9e3956f9f6bab6cf53c9c8' then
    raise exception 'holiday_swap_check_v1 changed since this file was written';
  end if;
end $$;

-- The list, with why COS does or does not follow each swap. `follow` = the Board moves the two units (ok, and mHelp still
-- has to be changed, and the site is known).
create or replace function public.cos_unit_swaps_v1(p_days int default 30) returns jsonb
language sql stable security definer set search_path = public, pg_catalog as $$
  with w as (
    select s.*, app_private.unit_swap_field_customer_v1(s.new_unit) new_at, app_private.unit_swap_field_customer_v1(s.old_unit) old_at,
           t.conflict, t.proof, t.km, coalesce(t.ok, false) ok
      from app_private.unit_swaps s
      left join app_private.unit_swap_trust_v1() t on t.id = s.id
     where s.logged_at > now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 120)))),
  m as (
    select w.*, case when site_customer is null then 'unknown'
                     when new_at = site_customer and old_at is distinct from site_customer then 'done'
                     else 'to_fix' end mhelp
      from w)
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'old', old_unit, 'new', new_unit, 'site', site_customer, 'source', source, 'note', note,
           'by', logged_by, 'at', logged_at, 'cancelledAt', cancelled_at, 'cancelledBy', cancelled_by,
           'newAt', new_at, 'oldAt', old_at, 'mhelp', mhelp,
           'newIn', site_customer is not null and new_at is distinct from site_customer,
           'oldOut', site_customer is not null and old_at = site_customer,
           'conflict', conflict, 'proof', proof, 'km', km, 'ok', ok,
           'follow', ok and mhelp = 'to_fix')
         order by logged_at desc), '[]'::jsonb)
    from m
$$;

-- Log one by hand, refusing anything that would clash.
create or replace function public.cos_unit_swap_log_v1(p_old text, p_new text, p_by text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, pg_catalog as $$
declare o text := app_private.holiday_camera_unit_v1(trim(coalesce(p_old, '')));
        n text := app_private.holiday_camera_unit_v1(trim(coalesce(p_new, '')));
        site text; at_new text; x record;
        r app_private.unit_swaps;
begin
  if o is null then raise exception 'COS does not know the unit that came out (%).', left(coalesce(p_old, ''), 40) using errcode = '22023'; end if;
  if n is null then raise exception 'COS does not know the unit that went in (%).', left(coalesce(p_new, ''), 40) using errcode = '22023'; end if;
  if upper(o) = upper(n) then raise exception 'The unit that came out and the unit that went in are the same.' using errcode = '22023'; end if;
  if exists (select 1 from app_private.unit_swaps w where w.cancelled_at is null and upper(w.old_unit) = upper(o)
              and upper(w.new_unit) = upper(n) and w.logged_at > now() - interval '30 days') then
    raise exception 'This swap is already logged.' using errcode = '23505';
  end if;
  select w.old_unit, w.new_unit into x from app_private.unit_swaps w
   where w.cancelled_at is null and w.logged_at > now() - interval '60 days'
     and app_private.holiday_unit_key_v1(w.new_unit) = app_private.holiday_unit_key_v1(n) limit 1;
  if found then raise exception '% is already logged going in (% → %). Take that one back first if it is wrong.', n, x.old_unit, x.new_unit using errcode = '23505'; end if;
  select w.old_unit, w.new_unit into x from app_private.unit_swaps w
   where w.cancelled_at is null and w.logged_at > now() - interval '60 days'
     and app_private.holiday_unit_key_v1(w.old_unit) = app_private.holiday_unit_key_v1(o) limit 1;
  if found then raise exception '% is already logged coming out (% → %). Take that one back first if it is wrong.', o, x.old_unit, x.new_unit using errcode = '23505'; end if;
  if exists (select 1 from app_private.cos_mhelp_field_list f
              where app_private.holiday_unit_key_v1(f.unit_number) = app_private.holiday_unit_key_v1(n)
                and (f.lifecycle in ('DO_NOT_USE','MISSING') or f.unit_number ~* 'do not use')) then
    raise exception 'mHelp marks % do not use or missing. Fix that in mHelp first.', n using errcode = '22023';
  end if;
  site := app_private.unit_swap_field_customer_v1(o);
  at_new := app_private.unit_swap_field_customer_v1(n);
  if site is not null and at_new is not null and at_new <> site
     and not exists (select 1 from app_private.unit_swaps w where w.cancelled_at is null and w.logged_at > now() - interval '60 days'
                       and app_private.holiday_unit_key_v1(w.old_unit) = app_private.holiday_unit_key_v1(n) and w.site_customer = at_new) then
    raise exception 'mHelp has % in the field at %, not at %. If it came from there, log that swap first.', n, at_new, site using errcode = '22023';
  end if;
  insert into app_private.unit_swaps (old_unit, new_unit, site_customer, source, note, logged_by)
  values (o, n, site, 'cos', nullif(left(trim(coalesce(p_note, '')), 500), ''), left(coalesce(nullif(trim(p_by), ''), 'COS user'), 120))
  returning * into r;
  return to_jsonb(r);
end $$;

revoke all on function public.cos_unit_swaps_v1(int) from public, anon, authenticated;
revoke all on function public.cos_unit_swap_log_v1(text, text, text, text) from public, anon, authenticated;
grant execute on function public.cos_unit_swaps_v1(int) to service_role;
grant execute on function public.cos_unit_swap_log_v1(text, text, text, text) to service_role;

-- Holiday lists follow only a swap COS trusts.
do $$ declare d text; begin
  d := pg_get_functiondef('public.holiday_swap_check_v1(text)'::regprocedure);
  if position('from app_private.unit_swaps w' in d) = 0 then raise exception 'logged CTE not found'; end if;
  d := replace(d, 'from app_private.unit_swaps w',
               'from app_private.unit_swaps w join app_private.unit_swap_trust_v1() tr on tr.id = w.id and tr.ok');
  execute d;
end $$;

commit;

-- Rollback (in this order):
--   the holiday check: replace 'from app_private.unit_swaps w join app_private.unit_swap_trust_v1() tr on tr.id = w.id and tr.ok'
--     back with 'from app_private.unit_swaps w' (pg_get_functiondef + replace, as above);
--   cos_unit_swaps_v1 and cos_unit_swap_log_v1: the texts in 20270101_unit_swaps.sql;
--   drop function app_private.unit_swap_trust_v1(), app_private.unit_swap_gps_v1(text);
