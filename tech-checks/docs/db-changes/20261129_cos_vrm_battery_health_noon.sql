-- 2026-11-29 · Operations (tughscoxralhofrckvxy) · migration cos_vrm_battery_health_noon · James's go on battery health.
-- The cos-vrm-battery-health job ran at 7:17 AM Central, but battery_health_refresh() counts a night as finished only
-- once noon has passed the next day, so every night was counted a day late. Moved to 12:17 PM Central (18:17 UTC).
-- Minute 17 stays free of jobs 1-3. Nothing else changes.
select cron.alter_job((select jobid from cron.job where jobname = 'cos-vrm-battery-health'), schedule => '17 18 * * *');
-- Rollback:
--   select cron.alter_job((select jobid from cron.job where jobname = 'cos-vrm-battery-health'), schedule => '17 13 * * *');
