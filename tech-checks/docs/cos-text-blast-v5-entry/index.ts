// cos-text-blast v5 (Tech Check), deployed 23 Dec 2026 ~7:45 PM CT on James's "Yes" (7:20 PM CT): the Holiday calendar's form
// and reminder by text (action "campaign", taken only with the camera cron secret; a browser sign-in is refused it).
// v4 (pinned to efa746c, live a few minutes, nothing sent) answered the calendar's own call 401 because the sign-in
// check ran first; this pin carries the fix.
// A loader pinned to a reviewed commit of pull request 994, so what runs is exactly that source.
// Every other action checks the caller's own Tech Check sign-in itself (verify_jwt off): Owner only.
// A next change must redeploy with a new pin. Source: tech-checks/supabase/functions/cos-text-blast/
// Rollback: the v3 loader pinned to 50ca40125887997e790bd2c73fd66234eb08a300 (tech-checks/docs/cos-text-blast-v3-entry/index.ts).
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/3034aecaf6aa6396f09918962ee8b27875c06fe0/tech-checks/supabase/functions/cos-text-blast/index.ts";
