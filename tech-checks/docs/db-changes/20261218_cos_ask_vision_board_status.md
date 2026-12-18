# Ask Vision reads what the COS Board shows; its last step always answers (18 Dec 2026)

**Why.** 9:05 AM CT, James asked Vision "Check the current COS Field fleet for offline equipment". Its only fleet
tool, `fleet_health`, reads the older Camera Health census (`/api/camera-health/summary-v3` + Field Map) through
verified resource links, which returned no offline items while the Board showed 4 units down. The model looked
three times, then on round 4 Groq refused with 400 `tool_use_failed` (a tool call while `tool_choice:'none'`), and
the turn failed.

**Change (Tech Check `cos-ask-vision`, `index.ts` only).**
- New tool `board_status` (filter `down` / `issues` / `unknown` / `attention` / `unit`): reads Operations
  `cos-unit-camera-status` `/api/unit-camera-status` with the person's own token (the per-unit feed the Board reads),
  returns Field counts (up / down / camera issues / unknown) and up to 25 matching units with site, cameras online,
  offline camera names, last reading and COS's own check. Read only; the result says the Board's official counts also
  use mHelp placement.
- The prompt tells Vision to use `board_status` first for down / offline / unknown / one-unit questions.
- The last round sends no tools at all plus a system line "answer now", and a later round that Groq refuses with
  `tool_use_failed` is asked once more without tools.
No table, secret or cron change. The imports stay pinned to `e2601066`.

**Deploy.** Whole `index.ts` deployed directly (as v14 was). **Rollback:** redeploy `index.ts` from commit `4839bf83`
(v14).
