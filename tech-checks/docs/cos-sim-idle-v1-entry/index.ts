// cos-sim-idle v1 (Tech Check), as deployed 23 Dec 2026 ~18:45 UTC on James's "A" (12:43 PM CT). This file is the record of
// the deployed entry; it is not imported by anything.
// A loader pinned to a reviewed commit of pull request 986, so what runs is exactly that source.
// The function checks the caller's own Tech Check sign-in itself (verify_jwt off): Owner and IT read, only the Owner keeps a SIM.
// A next change must redeploy with a new pin. Source: tech-checks/supabase/functions/cos-sim-idle/
// Rollback: replace the function with a 410 stub, then the drop lines in tech-checks/docs/db-changes/20261223_sim_idle.sql.
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/1533c364164ad664911f2f1c8b3aee9d20a2b66a/tech-checks/supabase/functions/cos-sim-idle/index.ts";
