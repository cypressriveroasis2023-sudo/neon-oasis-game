-- Tech Check goqrnolcvqnirjmzaeyk: holiday_custom_window_tick() (cron jobs 40 / 41, :07 / :37) runs only the New Year phases.
-- 31 Dec 2026. Why: restoreDue() has no end, so restore_christmas was due every run and put cameras back to normal hours
-- seconds after apply_newyear switched them to 24 hours, at sites with their own Christmas end that are also closed for
-- New Year. Seen live: SOLARSPOTTER 014 (Harvey Cleary Viridian) apply verified then restore verified on 22 runs in a row,
-- 30 Dec 11:37 PM to 31 Dec 10:07 AM CT. Watchful was not affected.
-- Every Christmas window ended by 28 Dec; anything still not put back is retried hourly by job 71 (holiday-catchup-putback),
-- which waits for greatest(christmas_end, newyear_end) + 1 h, so it never touches a site whose New Year window is open.
-- Guard: live md5(prosrc) must be 95cef2b79ba818c34ff3015bf0098bc5 before. No writer, cron, Watchful or table change.
-- APPLIED 31 Dec 2026 16:38 UTC (10:38 AM CT) on James's "a", migration holiday_custom_window_tick_newyear_only_v1; md5 after 6d1ff88337950df8a9328b285be703a4.

do $g$ begin
  if (select md5(prosrc) from pg_proc where proname = 'holiday_custom_window_tick') <> '95cef2b79ba818c34ff3015bf0098bc5' then
    raise exception 'holiday_custom_window_tick changed; re-read it first';
  end if;
end $g$;

do $do$
declare src text; def text;
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p where p.proname = 'holiday_custom_window_tick';
  def := replace(def, $q$array['apply_christmas','restore_christmas','apply_newyear','restore_newyear']$q$,
                      $q$array['apply_newyear','restore_newyear']$q$);
  if position($q$array['apply_newyear','restore_newyear']$q$ in def) = 0 then raise exception 'anchor not found'; end if;
  execute def;
end $do$;

-- Rollback (puts the Christmas phases back; do not run while any site's New Year window is open):
-- do $do$ declare def text; begin
--   select pg_get_functiondef(p.oid) into def from pg_proc p where p.proname = 'holiday_custom_window_tick';
--   execute replace(def, $q$array['apply_newyear','restore_newyear']$q$,
--                        $q$array['apply_christmas','restore_christmas','apply_newyear','restore_newyear']$q$);
-- end $do$;
-- After New Year: fix the cause in the writers (a restore must never run on a unit while another window for it is open).
