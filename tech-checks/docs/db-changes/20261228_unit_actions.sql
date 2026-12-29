-- Tech Check. What COS has already done for a unit, for the down cards on the Fleet board
-- (James, 28 Dec 2026 5:03 PM CT: "put on these cards that we emailed the customer or there is an active service
-- call for them etc… that way we know what we have done").
-- Read only. service_role only (cos-down-alerts reads it for Owner and IT). No table, cron or audit change.
-- Answers every customer email COS sent from a unit card (customer_down_mails) and every Alerts-tab notice
-- (alert_mail_log) in the last p_days days, newest first. No message text and no email address: only how many
-- people it went to, the subject and who pressed Send (the part of their sign-in before the @).
create or replace function public.cos_unit_actions_v1(p_days integer default 14)
returns jsonb language sql stable security definer set search_path to '' as $$
with lim as (select now() - make_interval(days => least(greatest(coalesce(p_days, 14), 1), 60)) as since)
select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
  select jsonb_build_object('kind', 'customer_email', 'product', m.product, 'unit', m.unit, 'at', m.sent_at,
           'to', coalesce(jsonb_array_length(case when jsonb_typeof(m.mail->'to') = 'array' then m.mail->'to' end), 0),
           'subject', left(coalesce(m.mail->>'subject', ''), 160),
           'by', (select split_part(u.email, '@', 1) from auth.users u where u.id = m.actor)) x
    from app_private.customer_down_mails m, lim
   where m.state = 'sent' and m.sent_at > lim.since
  union all
  select jsonb_build_object('kind', 'alert_email', 'product', a.product, 'unit', a.unit_label, 'at', a.finished_at,
           'to', null, 'subject', null,
           'by', (select split_part(u.email, '@', 1) from auth.users u where u.id = a.actor)) x
    from app_private.alert_mail_log a, lim
   where a.state = 'sent' and a.finished_at > lim.since
) s;
$$;
revoke all on function public.cos_unit_actions_v1(integer) from public, anon, authenticated;
grant execute on function public.cos_unit_actions_v1(integer) to service_role;

-- Rollback:
-- drop function if exists public.cos_unit_actions_v1(integer);
