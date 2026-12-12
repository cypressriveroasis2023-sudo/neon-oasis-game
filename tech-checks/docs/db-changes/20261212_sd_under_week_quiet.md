# 2026-12-12 — SD report: "holds under a week of video" is no longer "look at"

James, 12 Dec 2026 8:50 AM CT: "That is ALLOT of things to look at." 58 of the 70 "look at" rows on Dec 11 were cameras or
recorders that recorded all day but whose card or drive fills in a few days. 9:59 AM: "Do all you recommend."

## What changed (Tech Check `goqrnolcvqnirjmzaeyk`, live)

- Migration `cos_sd_report_under_week_quiet`: `public.cos_sd_report_v1` treats a reached row whose stored verdict is
  `amber` and whose reason says "week ago" / "under a week" as **green**:
  - its reason reads "Recorded all day · holds under a week of video (the card / drive fills and overwrites)";
  - it has no to-do and carries `underWeek: true`;
  - `counts.underWeek` counts these rows.
  The stored rows are unchanged. Every other line is as before: recorder and camera wording, the 11 Dec "card is in" step,
  and the 80/81/1400-1900 port line.
  Dec 11 after the change: look at 70 → 12, good 254 → 312, underWeek 58.
- `cos-sd-check` **v9**: the email gets one line, "HOLD UNDER A WEEK OF VIDEO: N record all day … Nothing to do now". The
  LOOK AT heading now reads "part of the day missing, or a card or drive problem". Test in `rules_test.mjs`.
- Board SD tab: the line under the headline adds "N record all day but hold under a week of video (nothing to do)."
  (`sdCards.ts` reads `counts.underWeek`; `boardApp.ts`). `operations/dist` rebuilt.

## Rollback

Re-apply `cos_sd_report_v1` from migration `cos_sd_report_recorders`
(`20261211_sd_recorders_and_clip_cleanup.md`), and redeploy `cos-sd-check` v8 (the git history of this folder before
this change). The board line hides itself when `underWeek` is missing.
