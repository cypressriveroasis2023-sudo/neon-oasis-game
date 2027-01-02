// cos-field-jobs v3: a loader pinned to commit 442ba31 (branch claude/it-my-day, PR #1174, 1 Jan 2027).
// The source is tech-checks/supabase/functions/cos-field-jobs/ at that commit (index.ts, jobs.ts, rules.ts, route.ts).
// v3 adds it_day: what the shop has waiting for IT (IT and Owner only, read only).
// It checks the caller's own sign-in (Owner, IT or Service) itself, so verify_jwt is off, like cos-work-desk.
// A next change must redeploy with a new pin. Rollback: the v2 loader pinned to a3de62e469bb5e634e6cc732a2be5ef3d1b7599b.
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/442ba31e0b148a086f73919682139f38c77d1291/tech-checks/supabase/functions/cos-field-jobs/index.ts";
