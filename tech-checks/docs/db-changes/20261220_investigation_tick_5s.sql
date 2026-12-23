-- Investigations collector checks every 5 seconds instead of 25 (Tech Check, cron job 51).
-- Why: each run saves one clip (about 18 s, or about 5 s for a short top-up), then the
-- worker sat idle until the next 25 s tick. The Inteplast case (19 Dec 2026) spent
-- 1 h 35 min saving 127 clips. Clips are still saved one at a time: the tick posts only
-- when no case holds a lease, and public.cos_investigation_claim() takes an advisory lock
-- and a 180 s lease, so two runs never overlap.
-- Status: APPLIED 2026-12-20 ~05:23 UTC on James's "A". First minute: 7 ticks, all succeeded, each under 5 ms.

select cron.alter_job(51, schedule := '5 seconds');

-- Rollback:
-- select cron.alter_job(51, schedule := '25 seconds');
