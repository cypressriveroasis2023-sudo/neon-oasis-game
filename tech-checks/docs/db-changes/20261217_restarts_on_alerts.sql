-- Restarts on the Alerts tab (James, 17 Dec 2026, 12:37 PM CT: "A then b").
-- B: a down unit's Alerts card says when one of its cameras, a recorder or its router was restarted from COS, and
-- whether the unit is still down after it. This is the read behind it. Read only, service_role only; its one caller
-- is Tech Check edge function cos-down-alerts (Owner and IT, on their own sign-in), which adds the list as `restarts`.
--   camera / recorder / Avigilon restarts: app_private.camera_setting_changes, setting 'reboot', final rows only
--     (each press writes "requested: not yet sent" first; that line is left out)
--   router restarts: inhand_private.router_restarts
-- p_hours is clamped to 1..168. No table, trigger, cron, grant to people or audit action.
-- Rollback: drop function if exists public.cos_restarts_recent_v1(integer);

create or replace function public.cos_restarts_recent_v1(p_hours integer default 48)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
with lim as (select now() - make_interval(hours => least(greatest(coalesce(p_hours, 48), 1), 168)) as since)
select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb)
from (
  select jsonb_build_object(
    'kind', case when c.camera ilike '%Avigilon camera on%' then 'avigilon'
                 when c.camera ~* '(^|[ /])(NVR|recorder)\y' then 'recorder' else 'camera' end,
    'unit', c.unit_key, 'what', c.camera, 'at', c.at, 'ok', c.ok,
    'sent', c.answer ~* '^(sent\y|Succeed\y)', 'answer', left(c.answer, 120), 'by', c.by_email) x
  from app_private.camera_setting_changes c, lim
  where c.setting = 'reboot' and c.at > lim.since and c.answer not ilike 'requested%'
  union all
  select jsonb_build_object(
    'kind', 'router', 'unit', r.unit_key, 'what', 'Router', 'at', coalesce(r.finished_at, r.asked_at), 'ok', r.state = 'sent',
    'sent', r.state = 'sent', 'answer', left(r.state, 120), 'by', r.asked_by_name) x
  from inhand_private.router_restarts r, lim
  where r.asked_at > lim.since
) s;
$$;

revoke all on function public.cos_restarts_recent_v1(integer) from public, anon, authenticated;
grant execute on function public.cos_restarts_recent_v1(integer) to service_role;
