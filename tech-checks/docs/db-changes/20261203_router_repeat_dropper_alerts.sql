-- 2026-12-03 — Router alerts: a router that keeps dropping stops alerting on short drops
-- (Tech Check `goqrnolcvqnirjmzaeyk`)
--
-- James (3 Dec, after a check of COS): "Proceed with the recommended fixes". The check found each Owner / IT person
-- getting 25-30 alerts a day, most of them the same routers going down and back (Solar Spotter 055, Spotter 305,
-- Sniper 2 346, Sniper 339, Solar Spotter 057 ...). In the 6 days before this change, 53 router-down alerts went out;
-- 20 of them were a router that had already dropped and come back in the two days before, and was back again in
-- under 3 hours.
--
-- * public.cos_router_repeat_dropper_v1(serial, since): true when, in the 48 hours before `since`, the half-hourly
--   signal history holds a completed offline spell of 2 to 5 pulls for that router (it was online, dropped for about
--   1 to 3 hours, and came back). Read only, service role only.
-- * cos_router_down_alerts_v1 (anchored replace; refuses any live text other than md5
--   12a14fe47fcd55ed51428aeb348366df): the down alert fires on the 2nd offline pull as before, EXCEPT for a repeat
--   dropper, where it fires on the 6th offline pull (about 3 hours offline). A "back" note still goes out only when a
--   down alert did. Nothing else changes: the 6-hour repeat guard, the cap of 15, the mHelp login alert, the
--   camera-check alert, the Watchful 7 AM message, the signal record and the night-drop refresh are all kept.
-- * A router with no short drop in the two days before is alerted exactly as before, with no delay.
-- * Measured on the same 6 days: 53 down alerts become 33; one repeat dropper's long outage is alerted at 3 hours
--   instead of 1. The board still shows the router Down from the first offline pull.
-- * No audit row, no cron change, no edge function change. Live md5 after: 141286e0c5657e268f4da5b8cec3db97.
--
-- Rollback (puts the 2-pull rule back for every router):
--   do $$ declare d text := pg_get_functiondef('public.cos_router_down_alerts_v1'::regproc); begin
--     execute replace(d,
--       E'if w.offline_pulls in (2, 6) and w.seen_online and w.since is not null and r.place = ''FIELD''\n         and w.offline_pulls = (case when public.cos_router_repeat_dropper_v1(r.serial, w.since) then 6 else 2 end)',
--       'if w.offline_pulls = 2 and w.seen_online and w.since is not null and r.place = ''FIELD''');
--   end $$;
--   drop function public.cos_router_repeat_dropper_v1(text, timestamptz);
--
-- Watch: the IF condition is read by PL/pgSQL up to the first top-level THEN, so the CASE must stay in parentheses.
-- A later replace of cos_router_down_alerts_v1 must start from this text and keep the repeat-dropper line.

create or replace function public.cos_router_repeat_dropper_v1(p_serial text, p_since timestamptz)
returns boolean language sql stable security definer set search_path to '' as $fn$
  select p_serial is not null and p_since is not null and exists (
    select 1 from (
      select g.grp, count(*) n from (
        select s.online, sum(case when s.online then 1 else 0 end) over (order by s.at) grp
          from inhand_private.signal_history s
         where s.serial = p_serial and s.at >= p_since - interval '48 hours' and s.at < p_since) g
       where not g.online and g.grp >= 1 group by g.grp) q
     where q.n between 2 and 5);
$fn$;
revoke all on function public.cos_router_repeat_dropper_v1(text, timestamptz) from public, anon, authenticated;
grant execute on function public.cos_router_repeat_dropper_v1(text, timestamptz) to service_role;

do $do$
declare v_old text;
  c_from constant text := 'if w.offline_pulls = 2 and w.seen_online and w.since is not null and r.place = ''FIELD''';
  c_to constant text := 'if w.offline_pulls in (2, 6) and w.seen_online and w.since is not null and r.place = ''FIELD''
         and w.offline_pulls = (case when public.cos_router_repeat_dropper_v1(r.serial, w.since) then 6 else 2 end)';
begin
  v_old := pg_get_functiondef('public.cos_router_down_alerts_v1'::regproc);
  if md5(v_old) <> '12a14fe47fcd55ed51428aeb348366df' then raise exception 'live cos_router_down_alerts_v1 changed: %', md5(v_old); end if;
  if (length(v_old) - length(replace(v_old, c_from, ''))) / length(c_from) <> 1 then raise exception 'anchor not found exactly once'; end if;
  execute replace(v_old, c_from, c_to);
  if md5(pg_get_functiondef('public.cos_router_down_alerts_v1'::regproc)) <> '141286e0c5657e268f4da5b8cec3db97' then
    raise exception 'unexpected result text';
  end if;
end $do$;
