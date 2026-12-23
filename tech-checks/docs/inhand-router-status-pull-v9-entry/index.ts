// inhand-router-status-pull v9: a loader pinned to commit 2812d80 (branch claude/router-restart, 12 Dec 2026).
// The source is tech-checks/supabase/functions/inhand-router-status-pull/ at that commit: the same pull as v8,
// plus each reading now carries InHand's own device id so COS can address a router restart.
// A next change must redeploy with a new pin.
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/2812d805656e610e70f4232b96558d02d918095b/tech-checks/supabase/functions/inhand-router-status-pull/index.ts";
