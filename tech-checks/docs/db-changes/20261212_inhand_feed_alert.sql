-- Tech Check (goqrnolcvqnirjmzaeyk). Applied 2026-12-12 as migration `cos_inhand_feed_alert_v1` (James: "You pick. Be the manager").
--
-- Why: on Wed 9 Dec 17:37 UTC InHand refused COS's saved sign-in once, the pull cleared it, and 152 pulls in a row
-- answered not_configured. Every router read Unknown for three days and nobody was told: cos_router_down_alerts_v1
-- returns early on "no fresh InHand pull" and said nothing about the feed itself.
--
-- What: Owner + IT get "InHand router feed stopped" after two failed pulls in a row (or no pull for 75 minutes),
-- again every 12 hours while it stays down, and "InHand router feed is back" when a pull succeeds. Same shape as the
-- mHelpDesk login alert (cos_mhelp_auth_alerts_v1): in-app notification here, web push by cos-router-down-alert (job 16).
-- No cron job, edge function or audit row changes. The error text is never echoed (it once carried part of a token).
--
-- Live after apply (12 Dec 2026, about 23:15 UTC): cos_router_down_alerts_v1 md5 28151e6a… -> f86a405f9ef942d37a9462d8131f0971.
-- Dry run first (whole batch rolled back): seeded ok with no alert; two failed pulls -> one alert to 6 Owner/IT accounts,
-- nothing on the repeat call; a good pull -> "feed is back"; cos_router_down_alerts_v1 still answered ok.
-- A later replace of cos_router_down_alerts_v1 must keep `|| public.cos_inhand_feed_alerts_safe_v1()` on both answers.
--
-- Rollback:
--   do $$ declare d text; begin
--     d := replace(pg_get_functiondef('public.cos_router_down_alerts_v1()'::regprocedure), ' || public.cos_inhand_feed_alerts_safe_v1()', '');
--     execute d; end $$;
--   drop function public.cos_inhand_feed_alerts_safe_v1(); drop function public.cos_inhand_feed_alerts_v1(); drop table inhand_private.feed_watch;

create table if not exists inhand_private.feed_watch (
  singleton boolean primary key default true check (singleton),
  state text not null check (state in ('ok', 'stopped')),
  since timestamptz not null,
  alerted_at timestamptz,
  updated_at timestamptz not null default now()
);
revoke all on inhand_private.feed_watch from public, anon, authenticated;

create or replace function public.cos_inhand_feed_alerts_v1()
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare
  v_last_ok timestamptz; v_last_run timestamptz; v_fail integer; v_err text; v_state text; v_why text;
  w inhand_private.feed_watch;
  v_out jsonb := '[]'::jsonb; v_body text; v_recipients uuid[];
  c_repeat constant interval := interval '12 hours';
  c_fix constant text := ' Every router reads Unknown on the board until it is reconnected, and a down unit''s card cannot say whether it is power or a camera. The Owner reconnects it in about two minutes: ask Claude for a Connect InHand link.';
begin
  select max(started_at) filter (where ok), max(started_at) into v_last_ok, v_last_run from inhand_private.pull_runs;
  if v_last_run is null then return v_out; end if;
  select count(*) into v_fail from inhand_private.pull_runs where not ok and started_at > coalesce(v_last_ok, '-infinity'::timestamptz);
  select split_part(coalesce(error_code, ''), ' ', 1) into v_err from inhand_private.pull_runs where not ok order by started_at desc limit 1;
  v_state := case when v_last_run < now() - interval '75 minutes' then 'stopped'
                  when v_fail >= 2 then 'stopped'
                  when v_fail = 0 and v_last_ok is not null then 'ok' else null end;
  if v_state is null then return v_out; end if;
  v_why := case when v_last_run < now() - interval '75 minutes' then 'No router pull has run since ' || to_char(v_last_run at time zone 'America/Chicago', 'Dy HH12:MI AM') || ' CT.'
                when v_err in ('sign_in_rejected', 'not_configured') then 'InHand is refusing COS''s saved sign-in.'
                else 'InHand could not be read.' end;

  select * into w from inhand_private.feed_watch where singleton for update;
  if not found then
    insert into inhand_private.feed_watch (state, since) values (v_state, coalesce(v_last_ok, v_last_run)) returning * into w;
    if v_state = 'ok' then return v_out; end if;
    w.state := 'ok';
  end if;

  if v_state = 'stopped' and (w.state = 'ok' or w.alerted_at is null or w.alerted_at < now() - c_repeat) then
    v_body := case when w.state = 'ok'
      then 'The InHand router feed stopped' || case when v_last_ok is not null then ' after ' || to_char(v_last_ok at time zone 'America/Chicago', 'Dy HH12:MI AM') || ' CT' else '' end || '. '
      else 'The InHand router feed is still stopped (since ' || to_char(w.since at time zone 'America/Chicago', 'Dy Mon DD HH12:MI AM') || ' CT). ' end
      || v_why || c_fix;
    v_out := jsonb_build_array(jsonb_build_object('kind', 'down', 'unit', null, 'title', 'InHand router feed stopped', 'body', v_body));
    update inhand_private.feed_watch
       set state = 'stopped', since = case when w.state = 'ok' then coalesce(v_last_ok, v_last_run) else w.since end,
           alerted_at = now(), updated_at = now() where singleton;
  elsif v_state = 'ok' and w.state = 'stopped' then
    v_out := jsonb_build_array(jsonb_build_object('kind', 'back', 'unit', null, 'title', 'InHand router feed is back',
      'body', 'COS read the routers again at ' || to_char(v_last_ok at time zone 'America/Chicago', 'HH12:MI AM') ||
              ' CT. The feed was out for about ' || public.cos_router_alert_span_v1(v_last_ok - w.since) || '. Tap Refresh on the board.'));
    update inhand_private.feed_watch set state = 'ok', since = v_last_ok, alerted_at = now(), updated_at = now() where singleton;
  else
    update inhand_private.feed_watch set updated_at = now() where singleton;
  end if;

  if jsonb_array_length(v_out) > 0 then
    select array_agg(user_id) into v_recipients from public.profiles
     where active and archived_at is null and role in ('owner', 'it');
    if coalesce(array_length(v_recipients, 1), 0) > 0 then
      insert into public.app_notifications (recipient_user_id, kind, title, body, unit_tag)
      select u, case when a->>'kind' = 'back' then 'camera_recovered' else 'camera_health' end, a->>'title', a->>'body', null
        from unnest(v_recipients) u cross join jsonb_array_elements(v_out) a;
    end if;
  end if;
  return v_out;
end $function$;

create or replace function public.cos_inhand_feed_alerts_safe_v1()
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
begin
  return coalesce(public.cos_inhand_feed_alerts_v1(), '[]'::jsonb);
exception when others then
  return '[]'::jsonb;
end $function$;

revoke all on function public.cos_inhand_feed_alerts_v1() from public, anon, authenticated;
revoke all on function public.cos_inhand_feed_alerts_safe_v1() from public, anon, authenticated;
grant execute on function public.cos_inhand_feed_alerts_v1() to service_role;
grant execute on function public.cos_inhand_feed_alerts_safe_v1() to service_role;

-- Anchored edit: both answers of cos_router_down_alerts_v1 carry the feed alert. Refuses any other live text.
do $$
declare d text; n integer;
begin
  d := pg_get_functiondef('public.cos_router_down_alerts_v1()'::regprocedure);
  if md5(d) <> '28151e6a2b0610f2aee7a4270b9796d1' then raise exception 'cos_router_down_alerts_v1 is not the text this edit was written against (md5 %)', md5(d); end if;
  select count(*) into n from regexp_matches(d, '\|\| public\.techcheck_selftest_alerts_safe_v1\(\)\);', 'g');
  if n <> 2 then raise exception 'expected the anchor twice, found %', n; end if;
  d := replace(d, '|| public.techcheck_selftest_alerts_safe_v1());', '|| public.techcheck_selftest_alerts_safe_v1() || public.cos_inhand_feed_alerts_safe_v1());');
  execute d;
end $$;
