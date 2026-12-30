// cos-sd-check v32 (Tech Check), deployed 30 Dec 2026 on James's "YES" (1:07 PM CT): two weeks of video. Each camera in
// read and the morning email carries loweredAt (public.cos_sd_lowered_v1, applied first); the email's VIDEO RETENTION
// section is now TWO WEEKS OF VIDEO. A loader pinned to a reviewed commit of pull request 1123, so what runs is exactly
// that source. verify_jwt off as before. A next change must redeploy with a new pin.
// Source: tech-checks/supabase/functions/cos-sd-check/
// Rollback: redeploy the v31 loader pinned to fc7c37fcb84eaee2273580ae33c04f9cc5300a6e (tech-checks/docs/cos-sd-check-v31-entry).
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/e2ec9e006ce128b3a55ced67773fc4eba5aebe33/tech-checks/supabase/functions/cos-sd-check/index.ts";
