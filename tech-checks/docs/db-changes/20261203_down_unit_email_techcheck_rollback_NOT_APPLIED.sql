-- NOT_APPLIED. Rollback for 20261203_down_unit_email_techcheck_NOT_APPLIED.sql (Tech Check goqrnolcvqnirjmzaeyk).
-- Stops all down-unit emails at once. The tables stay, for the audit (design 5).
begin;
select cron.unschedule(jobid) from cron.job where jobname in ('cos-down-unit-email', 'cos-down-unit-email-summary');
update app_private.down_email_config set mode = 'off', updated_at = now(), updated_by = 'rollback' where singleton;
commit;
-- Full removal, only if James asks for it (deletes the audit):
-- drop function if exists public.cos_down_email_recent_v1(integer), public.cos_down_email_summary_v1(integer),
--   public.cos_down_email_finish_v1(text, text, text, text, text), public.cos_down_email_claim_v1(text, text, text, jsonb),
--   public.cos_down_email_save_v1(jsonb), public.cos_down_email_techcheck_v1(integer), public.cos_down_email_load_v1();
-- drop table if exists app_private.down_email_log, app_private.down_email_sends, app_private.down_email_outages,
--   app_private.down_email_units, app_private.down_email_config;
-- Edge function cos-down-unit-email: delete from the dashboard. Operations: drop function public.cos_down_email_roster_v1();
-- and delete edge function cos-down-unit-roster.
