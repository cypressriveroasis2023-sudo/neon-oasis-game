// cos-text-blast v1 (Tech Check), as deployed 23 Dec 2026 ~21:45 UTC on James's "yes apply" (3:43 PM CT). This file is the
// record of the deployed entry; it is not imported by anything.
// A loader pinned to the reviewed commit of pull request 989, so what runs is exactly that source.
// The function checks the caller's own Tech Check sign-in itself (verify_jwt off): Owner only.
// A next change must redeploy with a new pin. Source: tech-checks/supabase/functions/cos-text-blast/
// Rollback: replace the function with a 410 stub, then the drop lines in tech-checks/docs/db-changes/20261223_text_blast.sql.
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/a58fc12a1dad5964cd884ee0a2143debf6f07728/tech-checks/supabase/functions/cos-text-blast/index.ts";
