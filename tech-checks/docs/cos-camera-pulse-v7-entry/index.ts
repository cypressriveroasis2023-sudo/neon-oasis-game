// cos-camera-pulse v7: a loader pinned to merge a46d028 (PR #1053, 28 Dec 2026).
// The source is tech-checks/supabase/functions/cos-camera-pulse/ at that commit (index.ts, renewal.ts) and cos-camera-recheck/recheck.ts.
// It checks the cron secret or the caller's own sign-in (Owner or IT) itself, so verify_jwt is off, as in v6.
// A next change must redeploy with a new pin. Rollback: v6 (index.ts, renewal.ts from f9e9751, recheck.ts beside them).
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/a46d02844962b55caccc4bee2d3d46426fe308f0/tech-checks/supabase/functions/cos-camera-pulse/index.ts";
