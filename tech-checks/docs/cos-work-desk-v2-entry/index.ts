// cos-work-desk v2: a loader pinned to commit 4fc7e38 (branch claude/day-schedule, PR #1176, 1 Jan 2027).
// The source is tech-checks/supabase/functions/cos-work-desk/ at that commit (index.ts, desk.ts, day.ts, rules.ts).
// It checks the caller's own sign-in (Owner, IT or Service) itself, so verify_jwt is off, like holiday-cal.
// A next change must redeploy with a new pin. Rollback: the v1 loader pinned to 9cf4fb3725f1ca91089afb2673bb733036313436.
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/4fc7e383c43bae6288c44c27bc4a5e072d99ea74/tech-checks/supabase/functions/cos-work-desk/index.ts";
