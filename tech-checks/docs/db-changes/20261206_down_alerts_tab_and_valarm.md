# 6 Dec 2026: down-unit email dry run goes to valarm@, and the COS Board Down alerts tab

## 1. Dry-run copies go to valarm@camerasonsite.com (LIVE since 15:52 UTC)

James, Sun 6 Dec 9:48 AM CT, from two dry-run emails in his inbox: "Please stop this now. Send it to
valarm@camerasonsite.com from now on".

- 15:49 UTC `app_private.down_email_config.mode` set `off` (stopped the sends to jmartin@).
- 15:50 UTC Tech Check `cos-down-unit-email` **v5** deployed: `tech-checks/docs/cos-down-unit-email-v5-entry/index.ts`.
  It is the pinned commit `0391c10`'s `serve.ts` with its three imports pointed at that commit by URL, and the dry-run
  recipient swapped at the send and claim step: a mail addressed to James alone whose subject starts `[DRY RUN would send to:`,
  and the dry-run summary, go to `valarm@camerasonsite.com`. Live mode is untouched.
- 15:52 UTC `mode` set back to `dry_run`. First delivery checked: 16:05 UTC Solar Spotter 002 back online,
  `down_email_sends.recipients.delivered_to = ["valarm@camerasonsite.com"]`.
- Repo: `cos-down-unit-email/rules.ts` now exports `DRY_RUN_TO` and `forMode` uses it; `index.ts` sends the dry-run summary
  there. `serve.ts` and `run.ts` on `main` were behind the live pin (the 4 Dec repeat-send fix `0391c10` never reached `main`);
  they are now that commit's text, so `main` matches what runs. A next deploy can pin to `main`.

Rollback: redeploy the v4 loader (one line: `import '.../0391c10c5abf6cb5a20a04743a3578ae2d30ad42/tech-checks/supabase/functions/cos-down-unit-email/serve.ts';`).
That sends dry-run copies to jmartin@ again.

## 2. Down alerts tab (LIVE: James "Go" 10:45 AM CT)

Applied ~16:45 UTC as migration `cos_down_alerts_board_v1` (execute: postgres, service_role only; first answer: dry_run, 4 down, 75 emails in 48 h). `cos-down-alerts` v1 deployed (verify_jwt off). PR #720 merged 16:50 UTC (`7f94c19`).

- Tech Check: `public.cos_down_alerts_board_v1()` (read only, security definer, service_role only):
  `tech-checks/database-maintenance/cos-down-alerts-board-v1.sql`. Reads `app_private.down_email_*`; writes nothing.
  The query was run read-only against live on 6 Dec 16:15 UTC: 4 down, 1 checking, 8 standing, 1 repeat dropper
  (Solar Spotter 002, 30 drops in 24 h), 69 emails in 48 h, 44 KB.
- Tech Check: new edge function `cos-down-alerts` (verify_jwt off; checks the caller is an active Owner or IT profile,
  same check as `cos-helios-speaker-check`), action `read` only.
- Board: `src/downAlerts.ts`, `src/cosBoard/boardDown.ts`, tab `#tabDown` / `#viewDown` in `boardApp.ts`, hook `loadDown`
  in `CosBoardLanding.tsx`. Hidden until a read answers; re-read every 2 minutes.
- No cron job, no `camera_inventory_audit` action, no change to the email watch.

Order to go live: (1) apply the SQL, (2) deploy `cos-down-alerts`, (3) merge (publishes `operations/dist`).
Rollback: `drop function if exists public.cos_down_alerts_board_v1();` and delete the function; the tab hides itself.
