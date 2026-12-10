-- COS Board "Down alerts" tab (James, Sun 6 Dec 2026: "I want something to be able to use this info on COS").
-- Read only. One answer with what the down-unit email watch knows right now, for Owner and IT:
--   down      units the watch has confirmed down (two failed checks), with who the email went or would go to
--   checking  units that failed one check and are waiting on the second
--   standing  units that were already down when the watch started (never emailed)
--   repeat    units that went down 3 or more times in the last 24 h (power or signal, not one outage)
--   recent    outages that started in the last 48 h, open or closed
--   emails    every email the watch sent in the last 48 h: who it was meant for and where it actually went
-- Nothing is written. Callers: edge function cos-down-alerts (checks the caller is Owner or IT), service_role only.
-- Rollback: drop function if exists public.cos_down_alerts_board_v1();

create or replace function public.cos_down_alerts_board_v1()
returns jsonb
language sql
stable
security definer
set search_path = public, app_private, pg_temp
as $$
with cfg as (select mode, updated_at from app_private.down_email_config where singleton),
o48 as (select * from app_private.down_email_outages where started_at > now() - interval '48 hours' or closed_at is null),
rep as (
  select unit_key, count(*) n, max(started_at) last_at
  from app_private.down_email_outages where started_at > now() - interval '24 hours'
  group by unit_key having count(*) >= 3)
select jsonb_build_object(
  'contract', 'COS_DOWN_ALERTS_V1',
  'at', now(),
  'mode', coalesce((select mode from cfg), 'off'),
  'modeSince', (select updated_at from cfg),
  'down', coalesce((select jsonb_agg(jsonb_build_object(
      'unit', u.label, 'key', u.unit_key, 'productId', u.product_id,
      'site', o.facts->>'site', 'city', o.facts->>'city', 'customer', o.facts->>'customer',
      'since', coalesce(o.started_at, u.pending_since), 'confirmed', o.confirmed_at,
      'route', o.route->>'label', 'group', o.route->>'group', 'cls', o.cls, 'why', o.why,
      'customerState', o.customer_state, 'internalSent', coalesce(o.internal_sent, false),
      'to', coalesce(o.route->'to', '[]'::jsonb), 'cc', coalesce(o.route->'cc', '[]'::jsonb),
      'lastAnswer', u.last_answer_at, 'lastCheck', u.last_probe_at, 'lastResult', u.last_probe_result)
    order by coalesce(o.started_at, u.pending_since) desc)
    from app_private.down_email_units u left join app_private.down_email_outages o on o.id = u.outage_id
    where u.state = 'down'), '[]'::jsonb),
  'checking', coalesce((select jsonb_agg(jsonb_build_object(
      'unit', u.label, 'key', u.unit_key, 'since', u.pending_since, 'lastAnswer', u.last_answer_at,
      'lastCheck', u.last_probe_at, 'lastResult', u.last_probe_result) order by u.pending_since desc)
    from app_private.down_email_units u where u.state = 'pending'), '[]'::jsonb),
  'standing', coalesce((select jsonb_agg(jsonb_build_object(
      'unit', u.label, 'key', u.unit_key, 'lastAnswer', u.last_answer_at, 'lastResult', u.last_probe_result) order by u.label)
    from app_private.down_email_units u where u.state = 'baseline_down'), '[]'::jsonb),
  'repeat', coalesce((select jsonb_agg(jsonb_build_object(
      'unit', (select label from app_private.down_email_units x where x.unit_key = r.unit_key),
      'key', r.unit_key, 'times', r.n, 'last', r.last_at,
      'site', (select facts->>'site' from app_private.down_email_outages y where y.unit_key = r.unit_key order by started_at desc limit 1))
    order by r.n desc, r.last_at desc) from rep r), '[]'::jsonb),
  'recent', coalesce((select jsonb_agg(jsonb_build_object(
      'id', o.id, 'unit', o.label, 'key', o.unit_key, 'site', o.facts->>'site', 'customer', o.facts->>'customer',
      'started', o.started_at, 'confirmed', o.confirmed_at, 'closed', o.closed_at,
      'route', o.route->>'label', 'customerState', o.customer_state, 'backState', o.back_state)
    order by o.started_at desc) from (select * from o48 order by started_at desc limit 200) o), '[]'::jsonb),
  'emails', coalesce((select jsonb_agg(jsonb_build_object(
      'at', coalesce(s.finished_at, s.claimed_at), 'unit', o.label, 'key', o.unit_key, 'kind', s.kind, 'state', s.state, 'mode', s.mode,
      'to', coalesce(s.recipients->'to', '[]'::jsonb), 'cc', coalesce(s.recipients->'cc', '[]'::jsonb),
      'bcc', coalesce(s.recipients->'bcc', '[]'::jsonb), 'deliveredTo', coalesce(s.recipients->'delivered_to', '[]'::jsonb),
      'subject', regexp_replace(coalesce(s.recipients->>'subject', ''), '^\[DRY RUN would send to:[^\]]*\]\s*', ''))
    order by s.claimed_at desc)
    from (select * from app_private.down_email_sends where claimed_at > now() - interval '48 hours' order by claimed_at desc limit 200) s
    left join app_private.down_email_outages o on o.id = s.outage_id), '[]'::jsonb),
  'today', jsonb_build_object(
    'down', (select count(*) from app_private.down_email_outages
             where confirmed_at >= (date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago')),
    'back', (select count(*) from app_private.down_email_outages
             where closed_at >= (date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago')),
    'emails', (select count(*) from app_private.down_email_sends
               where state = 'sent' and claimed_at >= (date_trunc('day', now() at time zone 'America/Chicago') at time zone 'America/Chicago')))
);
$$;

revoke all on function public.cos_down_alerts_board_v1() from public, anon, authenticated;
grant execute on function public.cos_down_alerts_board_v1() to service_role;
