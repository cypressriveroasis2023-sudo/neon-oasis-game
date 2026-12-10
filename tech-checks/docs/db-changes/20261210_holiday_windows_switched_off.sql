-- Tech Check goqrnolcvqnirjmzaeyk, 10 Dec 2026 ~19:20 UTC. James Martin: "okay" to the writer fixes and to the
-- four holiday windows set up SWITCHED OFF. Migration: holiday_windows_2026_switched_off.
-- Nothing runs until James's go: then  select cron.alter_job(<jobid>, active := true);  for each.
--
-- jobid  name                        schedule (UTC)                  Central                     phase
--   26   holiday-apply-christmas     31,35,38,40,50,56 23 24 12 *    Dec 24  5:31-5:56 PM        apply_christmas
--   27   holiday-restore-christmas   5,8,10,20,29,31 13 26 12 *      Dec 26  7:05-7:31 AM        restore_christmas
--   28   holiday-apply-newyear       31,35,38,40,50,56 23 31 12 *    Dec 31  5:31-5:56 PM        apply_newyear
--   29   holiday-restore-newyear     5,8,10,20,29,31 13 2 1 *        Jan 2   7:05-7:31 AM        restore_newyear
--
-- Each run makes two calls, both live with their confirm phrase, region us-east-1, secret from Vault
-- (camera_health_cron_secret, as cron job 2), 145 s timeout:
--   holiday-schedule-window  {"phase":<phase>,"live":true,"confirm":"HOLIDAY <PHASE>","requested_by":"scheduled job <name>","final":<minute >= last>}
--   holiday-nvr-window       {"mode":<phase>, "live":true,"confirm":"NVR HOLIDAY <PHASE>", ... same}
-- Repeat calls are safe (finished cameras read already_in_place). "final" is true on the window's last minute
-- (56 for apply, 31 for restore), so unreachable / out-of-time cameras are alerted only then.
-- These minutes avoid every other Tech Check job except the every-minute and every-5-minute ones (9, 12, 22).
-- The jobs call whatever version of the writers is deployed: switch them on only after v3 (PR) is deployed.
-- A pg_cron date schedule repeats every year: unschedule after Jan 2.
--
-- Rollback / after Jan 2:
--   select cron.unschedule('holiday-apply-christmas'); select cron.unschedule('holiday-restore-christmas');
--   select cron.unschedule('holiday-apply-newyear');   select cron.unschedule('holiday-restore-newyear');

-- 10 Dec ~19:05 UTC, same go (fixes from GPT's review of #732). Migration holiday_baselines_restore_due:
alter table public.holiday_schedule_baselines add column if not exists restore_due text
  check (restore_due is null or restore_due in ('restore_christmas','restore_newyear'));
-- Written by the v3 writers just BEFORE an apply write: the restore approved at that moment. The live v2
-- writers ignore it. Rollback (only with v2 live):  alter table public.holiday_schedule_baselines drop column restore_due;
