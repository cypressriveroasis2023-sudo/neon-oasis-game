// cos-sd-check v33 (Tech Check), deployed 30 Dec 2026 on James's "yes" (1:29 PM CT): two weeks of video, a recorder
// drive over 20% free counts as Still filling, not COS can still lower. A loader pinned to a reviewed commit of pull
// request 1125. verify_jwt off as before. A next change must redeploy with a new pin.
// Source: tech-checks/supabase/functions/cos-sd-check/
// Rollback: redeploy the v32 loader pinned to e2ec9e006ce128b3a55ced67773fc4eba5aebe33 (tech-checks/docs/cos-sd-check-v32-entry).
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/e7e82266e871f17f1e244e66840e177199339275/tech-checks/supabase/functions/cos-sd-check/index.ts";
