// cos-camera-restart v4 (Tech Check), deployed 30 Dec 2026 on James's "yes" (8:35 AM CT): adds `auto: true` with the
// scheduler secret, only for a device public.cos_sd_autofix_may_restart_v1 says is marked restart_due by the SD
// auto-fix (never twice for one day's problem); every other guard unchanged; logged as "COS automatic fix (SD check)".
// A loader pinned to a reviewed commit of pull request 1113. verify_jwt off as before. A next change must redeploy with
// a new pin. Source: tech-checks/supabase/functions/cos-camera-restart/
// Rollback: redeploy the v3 loader pinned to cf2d5fa00cbe7e0e18e72191dd745d0367441cf9.
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/fc7c37fcb84eaee2273580ae33c04f9cc5300a6e/tech-checks/supabase/functions/cos-camera-restart/index.ts";
