// cos-sd-check v31 (Tech Check), deployed 30 Dec 2026 on James's "yes" (8:35 AM CT): SD cards, COS fixes what it can by
// itself (action autofix: a 5:00 AM first look that restarts nothing, restarts from 7:00 AM through cos-camera-restart,
// read again, then fixed or "Somebody needs to physically look at this unit"). Needs
// tech-checks/docs/db-changes/20261230_sd_autofix.sql (applied first). A loader pinned to a reviewed commit of pull
// request 1113, so what runs is exactly that source. verify_jwt off as before (cron secret for run/email/autofix, the
// caller's own Owner/IT sign-in for read/schedule). A next change must redeploy with a new pin.
// Source: tech-checks/supabase/functions/cos-sd-check/
// Rollback: redeploy the v30 loader pinned to 955a954b2da02464a1112309d346f5c3974d1131 (tech-checks/docs/cos-sd-check-v30-entry).
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/fc7c37fcb84eaee2273580ae33c04f9cc5300a6e/tech-checks/supabase/functions/cos-sd-check/index.ts";
