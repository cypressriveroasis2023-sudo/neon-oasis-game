-- Apply only after release approval and isolated rehearsal, after cos-service-followup.sql.
-- No camera/network request, ticket changes, mail or booking; scans only active follow-ups against persisted observations.
select cron.schedule('cos-service-followup-reconcile', '*/2 * * * *',
  'select app_private.cos_followup_reconcile()');
