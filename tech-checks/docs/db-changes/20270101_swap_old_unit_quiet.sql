-- 2027-01-01 (APPLIED 1 Jan ~15:56 UTC as migration holiday_swap_old_unit_quiet_v1, James's "Yes"; md5 after 265824a0…). holiday_swap_check_v1: a unit that came OUT on a trusted, open logged swap
-- (unit_swap_trust_v1 ok, last 60 days) is no longer reported as "not_on_list" at the site it left, while mHelp still has it
-- there. Seen at Hartwood at Windstone: 245 was put on the list by hand, 292 set Removed, swap 292 -> 245 logged; the check
-- still raised "mHelp has Spotter 292 at the site but it is not on the holiday list". Report rows only; the tick acts on
-- nothing here. Rolled-back trial on live data 1 Jan: the only row that changed was that one.
-- Anchored edit, guarded on the live md5 after cos_unit_swap_guards_v1.
begin;
do $$ declare d text; anc text := 'and m.k not in (select lg.nk from logged lg where lg.nk is not null)),'; begin
  if (select md5(prosrc) from pg_proc where proname = 'holiday_swap_check_v1') <> '0f868b19308d703178d4b2d40bb25d10' then
    raise exception 'holiday_swap_check_v1 changed since this file was written';
  end if;
  d := pg_get_functiondef('public.holiday_swap_check_v1(text)'::regprocedure);
  if (length(d) - length(replace(d, anc, ''))) / length(anc) <> 1 then raise exception 'anchor not found once'; end if;
  d := replace(d, anc, 'and m.k not in (select lg.nk from logged lg where lg.nk is not null)
       and m.k not in (select app_private.holiday_unit_key_v1(w2.old_unit) from app_private.unit_swaps w2
                         join app_private.unit_swap_trust_v1() t2 on t2.id = w2.id and t2.ok
                        where w2.cancelled_at is null and w2.logged_at > now() - interval ''60 days''
                          and w2.site_customer is not distinct from sc.cust
                          and app_private.holiday_unit_key_v1(w2.old_unit) is not null)),');
  execute d;
end $$;
commit;
-- Rollback: the same do-block in reverse (replace the added lines with the anchor), or re-run the holiday_swap_check_v1
-- anchored edit from 20270101_unit_swap_guards.sql on top of 20270101_unit_swaps.sql.
