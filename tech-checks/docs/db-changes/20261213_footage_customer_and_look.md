# 13 Dec 2026: Footage tab finds units by customer, and "Look for it"

James, 4:10 PM CT: "a way to pull up equipment by customer names also. You should have it all in mHelp ... make it easier
and smarter to pick up what we are looking for. For instance; guy stealing a box. Cos would look for that in the footage."

No table, cron or camera-setting change.

- **Function:** Tech Check `cos-camera-desk` **v8**, a loader pinned to `a97a48c` (this branch). v6 plus action `look`:
  `{want, frames:[{key, jpeg}]}` (up to 8 JPEG stills made on the phone) → a 0-100 score and a short note per still.
  Claude (`ANTHROPIC_API_KEY`, model `FOOTAGE_LOOK_CLAUDE_MODEL` or `claude-sonnet-5-5`) if that key is set, else OpenAI
  (`OPENAI_API_KEY`, model `FOOTAGE_LOOK_MODEL` / `ONSITE_VISION_MODEL`). Nothing is stored. The server-held check key may
  call `look` only (never reaches a camera). **Neither key is set on Tech Check yet**, so `look` answers 503 with a
  plain message until the Owner adds one in Edge Functions → Secrets.
- **Board** (`boardApp.ts`): the Footage tab's Unit box is "Unit or customer"; typing lists customers (mHelp customer of a
  field unit, else its site) with their unit count, and units; a customer with several units shows them as chips. New
  box "What are you looking for?"; Find it searches every camera, then `footLook()` takes a 5-second look (to the phone)
  at each motion event (two for long ones), or one every few minutes where no motion is marked (24 per camera, 72 max,
  one line of pulls per camera / per recorder box), turns each into a JPEG with `mp4Still()` (WebCodecs; the player as
  fallback), sends 8 at a time to `look`, and lists Strong match / Likely first with the picture, note and Pull 30 s here.
  Pulls wait while a look runs (one playback per camera). `wallFrameFast` now uses `mp4Still`.
- Tests: `footage-requests` "finds a unit by customer and lets COS look for what was asked" (3 widths).

Rollback: redeploy `cos-camera-desk` from main's v6 source (`tech-checks/supabase/functions/cos-camera-desk/` before this
branch); revert the board commit.
