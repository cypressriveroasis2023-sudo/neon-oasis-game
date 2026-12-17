# Match Watchful: a press recovers by itself, and Start over · December 17, 2026

James, 7:43 AM CT: "look at the match watchful and make sure that the programming is perfect to where it will update
and not fail, but if it does there has to be a way to just start over."

No table, SQL function, cron job, secret or audit action is added or changed. Deploying leaves every camera untouched.
Watchful stays read only.

## What the 21 presses so far showed (14 to 17 Dec)

| Result | Presses | Cause |
| --- | --- | --- |
| Matched | 10 | |
| "Did not read back right" | 5 (12 cameras) | All 12 saves had landed. The camera pads a warning day back to four slots and the comparison did not allow for it. Fixed 15 Dec (v11); none since. On 2 of the 12 (SS024_2, SS024_3) the camera also set the top voice action's audio file to the file its schedule uses (3 → 101, 0 → 100). |
| Partly | 6 | Dual-lens PTZ with no light week plan (5 presses; unchanged by this release), one camera with different sound settings per period (SS024_4), and on 17 Dec the Helios 009 PTZ, which stopped answering halfway through a press. |

No press timed out or errored at the function (logs: all HTTP 200, longest 23 s). The live function (v11) is byte for byte
what is on `main`.

The weak point was the cellular link. Every camera read was asked once, a save was sent once, Watchful was read once,
and a camera that went quiet ended the press as "Partly matched" or "Someone needs to look" with no clear next step.

## What changed

`cos-match-watchful/index.ts` only (`match.ts`, `watchful.ts`, `camera.ts` unchanged):

- **Lost answers are asked for again.** A read that times out, comes back broken, or is answered with a dropped sign-in
  (401/403) is tried once more, on a fresh sign-in where the camera dropped it. Only the password that camera just
  accepted is reused, so a retry cannot lock a camera. A camera that says "no" to a page from the start is not retried.
- **A camera that goes quiet gets one more whole try in the same press.** After one answer is lost for good the rest of
  that try stops asking (no save is sent to a camera that has gone quiet). The second try signs in again and starts from
  a fresh read. It keeps the first try's saved original, so Undo still goes all the way back, and it reports the first
  try's verdict for a setting unless it learned more.
- **A save whose answer was lost** is judged by the second try's read as a readback, against exactly what was sent.
- **A save the camera did not keep** (it still shows exactly what it had, and it did not say no) is sent once more.
  An explicit refusal is not sent again.
- **Watchful is read once more** when its answer is lost. Never after a refused sign-in, a second-factor prompt or an
  answer for another site.
- **Time budget.** No camera and no save is started after 95 s of a press (the gateway stops waiting at 150 s). A
  camera not reached says so and nothing is left half saved. Secrets `MATCH_WATCHFUL_BUDGET_MS` and
  `MATCH_WATCHFUL_RETRY_MS` override the 95 s budget and the 1.5 s wait; neither is set.
- **One press per unit at a time.** Apply and Undo answer 409 while the newest press for that unit is still `running`
  and under 3 minutes old. Verify now only reads and is never blocked. The check and the insert are two steps, so two
  presses in the same instant can still both start; the existing reread before each save still stands behind it.
- **Undo after a lost answer.** Where a save has no confirmed readback, Undo restores it only when the camera now shows
  exactly what was sent; otherwise it leaves it, as before. An Undo save the camera did not keep is sent once more.
- **Start over.** Each camera in the answer and in the saved summary carries `again` and `tries`; the answer carries
  `start_over`. `again` is true when an answer was lost, the press ran out of time, a save was not confirmed, or the
  camera changed under the press. It is false when the camera's own settings stand in the way (detection off, disarm
  override, no light plan, different settings per period, wrong serial, unlinked site): those need a person, and
  starting over would not help. Action `last` also answers `start_over` (the newest press left a camera unfinished, or
  died while `running`) and `running`.

Card (`src/cosBoard/boardMatch.ts`, `src/matchWatchful.ts`): when `start_over` comes back, or the press failed for a
reason another press can clear (Watchful not answering, no connection, another press running), the gold button reads
**Start over** with one box saying what it does. It is the same press again from the top: a new Watchful read and a new
sign-in to every camera; cameras that already match are left alone. A camera the press could not finish is tagged "Did
not finish" instead of "Someone needs to look". Reopening the card after such a press still shows Start over. One
layout for phone and desktop. Each note is said once.

What Start over does not do: it does not put the cameras back. Undo does that, and the box says so when there is
something to put back.

## Not changed, still open

- **Dual-lens PTZ (ALI-PZ40-UZAI-D) on every Helios** reports a warning light as supported but has no light week plan,
  so it still ends "Partly matched" with the note to check its light control. That rule was set on 15 Dec and needs
  someone to see a real PTZ's light before it is relaxed.
- **Units with no confirmed Watchful site link** cannot be matched: 29 units with Alibi cameras have no row in
  `holiday_site_units`, 14 linked units point at a site that is not confirmed or has no Watchful id, and one unit has
  19 link rows. The link lives in the Christmas / New Year campaign tables (`christmas_newyear_2026`); a second campaign
  label for the same unit would make its link ambiguous and stop Match for it.

## Tests

- `cos-match-watchful/index_test.mjs`: 81 (68 before; 2 updated for the new verdicts, 13 new: lost answer, dropped
  sign-in, a "no" that is not retried, second try, lost-answer save confirmed and undone, second try unreachable, save
  sent twice / refusal not resent, out of time, one press at a time, `last`, Watchful retry, Undo after a lost answer,
  Undo sent twice). The 13 new and 2 updated tests fail against the v11 source.
- `tests/match-watchful.test.mjs`: 16 (3 new). `tests/camera-schedule-cards.browser.spec.mjs`: 3 new, at 390, 1024
  and 1440 wide.

## Release and rollback

1. Merge. The published card is backward compatible with v11 (no `start_over` means no Start over button).
2. Deploy `cos-match-watchful` from `main` with all four files, `verify_jwt` off as now. v11's card is forward
   compatible with the new answer (extra fields are ignored).

Roll back: redeploy the four files from `d5e04879c7d47b7946bac709c9c0c28c79b1ad1c` (v11). `MATCH_WATCHFUL_LIVE=off`
still puts writes back to the lab unit only.

## Live

17 Dec 2026, about 11:41 AM CT, on James's "Yes": #867 merged at `fca1cc960e22b126292e917b7e2bffbd4f1f393a`, then
`cos-match-watchful` v12 deployed as a one-line loader pinned to that commit (`verify_jwt` off). `match.ts`, `watchful.ts`
and `camera.ts` at that commit are byte for byte the v11 files. No press was running. An unauthenticated call answered
401. A next change must redeploy with a new pin.
