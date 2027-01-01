// cos-field-jobs v2: a loader pinned to commit a3de62e (branch claude/my-day, PR #1172, 1 Jan 2027).
// The source is tech-checks/supabase/functions/cos-field-jobs/ at that commit (index.ts, jobs.ts, rules.ts, route.ts).
// v2 adds My day (mine returns today and the tech's last 7 days) and asks on a job (ask, ask_answer).
// It checks the caller's own sign-in (Owner, IT or Service) itself, so verify_jwt is off, like cos-work-desk.
// A next change must redeploy with a new pin. Rollback: the v1 loader pinned to 545bac8e08d64f452f94d2dc444646b4b5250666.
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/a3de62e469bb5e634e6cc732a2be5ef3d1b7599b/tech-checks/supabase/functions/cos-field-jobs/index.ts";
