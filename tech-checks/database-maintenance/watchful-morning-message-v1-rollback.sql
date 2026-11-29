-- Rollback of watchful-morning-message-v1.sql: unhook the 7 AM Watchful message from the router-down alert job,
-- then drop its functions and state. Digest rows already saved in app_private.ws_digests stay.
do $$
declare d text := pg_get_functiondef('public.cos_router_down_alerts_v1()'::regprocedure);
begin
  if position('ws_morning_alerts_safe_v1' in d) = 0 then return; end if;
  d := replace(d, ' || public.ws_morning_alerts_safe_v1()', '');
  execute d;
end $$;
drop function if exists public.ws_morning_alerts_safe_v1();
drop function if exists public.ws_morning_alerts_v1(timestamptz);
drop table if exists app_private.ws_morning_watch;
