// cos-text-blast v7 (Tech Check), deployed 24 Dec 2026 on James's "a" (12:06 PM CT): COS reads what customers text back.
// New path /inbound (no sign-in: Dialpad's HS256 signature with the vault secret is the key): only a text to the office
// line from a number COS has texted is kept. A reply of 1 / closed or 2 / no change from a person asked about ONE site of
// ONE open holiday, on or before the last day to answer, is saved through holiday-cal's answer_save, and one text goes
// back saying what was saved. STOP takes the number off the list. Everything else waits for the Owner.
// New Owner actions replies / reply_done / replies_on / replies_off. Reply reading is OFF until the Owner turns it on.
// The campaign action takes the holiday label, records who was asked, and tells a one-site person "Reply 1 ... or 2 ..."
// only once a reply has arrived with its words. Every other action is as in v6.
// Needs the tables and functions of tech-checks/docs/db-changes/20261224_text_replies.sql (applied first).
// A loader pinned to a reviewed commit of pull request 999, so what runs is exactly that source.
// Every signed-in action checks the caller's own Tech Check sign-in itself (verify_jwt off): Owner only.
// A next change must redeploy with a new pin. Source: tech-checks/supabase/functions/cos-text-blast/
// Rollback: the v6 loader pinned to 41fdbb10a603253570d50ae8359fbd932c4bb4cd (tech-checks/docs/cos-text-blast-v6-entry/index.ts).
import "https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/0c016eedb75a813e4fa64a883b244f8fb695a16e/tech-checks/supabase/functions/cos-text-blast/index.ts";
