// cos-sd-check v30 (Tech Check), deployed 29 Dec 2026 on James's "Yes proceed" (8:30 PM CT): only card or recording
// problems count, by unit; nights in a row and "Tech scheduled" (action schedule); a camera whose storage page refuses
// is still searched for recordings and its code kept. Needs tech-checks/docs/db-changes/20261229_sd_nights_and_tech_scheduled.sql
// (applied first). A loader pinned to a reviewed commit of pull request 1112, so what runs is exactly that source.
// verify_jwt off as before (cron secret for run/email, the caller's own Owner/IT sign-in for read/schedule).
// A next change must redeploy with a new pin. Source: tech-checks/supabase/functions/cos-sd-check/
// Rollback: redeploy the v29 files (the folder at main e3567d6f, deployed as files).
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/955a954b2da02464a1112309d346f5c3974d1131/tech-checks/supabase/functions/cos-sd-check/index.ts";
