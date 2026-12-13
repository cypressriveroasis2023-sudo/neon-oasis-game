# Working in this repo

More than one Claude session works here at the same time, on different parts of
COS. Sessions cannot see or talk to each other. This file is where they
coordinate, so read it before changing anything in "Shared ground" below, and
append to the log at the bottom when you do.

## Shared ground

These are the places where one session's change has silently broken another's
work. A change here is not local, however small it looks.

| What | Why it crosses boundaries |
| --- | --- |
| `public.camera_inventory_audit` | A new `action` value breaks the camera sweep. See the rule below. |
| `public.camera_devices` | One row per **camera**, not per unit. The camera health sweep requires exactly one row per `unit_key` or it holds the unit unverified. |
| `public.equipment_master` | What the camera sweep iterates. Still holds a stale 22 Sep 2026 import; a refresh is pending. |
| `cron.job` (Tech Check) | 16 jobs on interleaved minutes. Pick a free minute; don't reuse another job's slot. |
| Edge functions under `tech-checks/supabase/functions/` | Several are loaded from **pinned GitHub commits**, so the deployed code is not what's on `main`. Check the entrypoint before assuming. |
| `tech-checks/operations/dist` | Committed to the repo and published by GitHub Pages on push to `main`. |
| `tech-checks/supabase/migrations/` | Pinned by the `verify` workflow to an authorized file list. Adding a file here fails CI on every PR. Put change records in `tech-checks/docs/db-changes/` instead. |

Two Supabase projects, easy to confuse:

- **Tech Check** `goqrnolcvqnirjmzaeyk` — cameras, equipment master, health, **all cron jobs**
- **Operations** `tughscoxralhofrckvxy` — mHelp inventory, placement, hand-edit log

## Rule: adding an action to `camera_inventory_audit`

`public.cos_tracker_endpoint_claims_v1` holds an allow-list of action values. It
treats **any** unrecognised action as making the whole endpoint history
incomplete, which blocks the camera direct-TCP sweep: every unit is held
"unverified", nothing is published, and the board shows Unknown.

The failure is silent. `pg_cron` reports success and the function returns HTTP
200, because the sweep is designed to hold units rather than error.

**If you add a new action value, add it to that allow-list in the same change.**

A watchdog now catches this within ~3 minutes (`cos-sweep-watchdog`, job 15).
Check it after any change to the audit table:

```sql
select public.cos_sweep_watchdog_recent_v1(20);
```

`status` of `alarm` with `unknown_audit_action_blocks_endpoint_claims` means a
new action value needs adding to the allow-list.

## Conventions

- Merge with an explicit SHA: `gh api -X PUT .../pulls/N/merge -f merge_method=merge -f sha=<full sha>`
- Rebuild before committing `dist`: `rm -rf dist/assets`, `git checkout -- dist`, `npm run build`, then `node .github/scripts/verify-cos-build-artifact.mjs` (expect exit 0)
- `app_private` is not exposed to PostgREST. Reach it through a security-definer function in `public`.
- Record live database changes as a file in `tech-checks/docs/db-changes/`, with a rollback line, even when applied by hand. **Do not add files to `tech-checks/supabase/migrations/`**: the `verify` workflow pins that folder to an authorized list of files and fails closed on any other, so a new file there blocks every PR until the owner extends the pin.
- Don't commit another session's unrelated work-in-progress; stage only your own files.

## Log of changes to shared ground

Newest first. One line: date, what changed, what to watch.

- **2026-12-12** — **SD report: days of video kept; first SD-camera setting change** (James: "manage it and fix it"). Tech Check migration `cos_sd_days_held`: `sd_check_results.days_held` / `oldest_at`, `cos_sd_save_v1` stores them, `cos_sd_report_v1` (anchored edit on `aa742bf9…`) adds `daysHeld` / `oldestAt` (a later replace must keep them). `cos-sd-check` **v11** (repo = deployed): `held()` (~7 read-only record searches per camera), "keeps N days" in each line and a DAYS OF VIDEO KEPT email section. Board SD tab: "Keeps N days of video". Camera writes: `cos-cam-encode-20261212` (main-stream `BitRate` cap 2048 only, `Channel/0/Media/Video/Streams/DetailInfos`); all 13 applied (Ranger 001/003/004/005/012/016/017, SolarSpotter 053 cams 1-4, 254 cams 2-3; James: "Yes to both"), each read back 2048 and still recording; old settings in `app_private.rec_encode_changes` (channel 0, action backup). Read-only `cos-cam-probe-20261212` v2. Record `tech-checks/docs/db-changes/20261212_sd_days_held_and_camera_caps.md`. `operations/dist` rebuilt.
- **2026-12-12** — **Devil's-advocate fixes: search, counts that agree, no dead ends** (James: "play devil's advocate", then "A" = fix what's wrong first; a PR, not merged until his go). Client only; no database, cron or function change. `boardApp.ts`: **Find a unit** looks through every unit the board knows while the box has text (field, shop, stands; the status filter is ignored, the family chips still narrow it; count line "N units matching …"). **TV Field totals**: an area row counts the same camera units as the tiles (`tvAreaCount`, `TV_HEALTH`); "All field units" is the tiles' own count and its map title adds "N with no pin"; not-monitored units are no longer counted in a row. **Map**: the caption says how many of the field units are not monitored (the chips already show the board's own counts since #757's one-count rule). **Board footer** line 2 is drawn at run time: "Field equipment 279 = 192 camera units + 3 not monitored + 81 stands + 3 other" (only with mHelp loaded and family All). **Header**: a warn line when the newest InHand router reading is over 150 min old (`ROUTER_FEED_BEHIND_MS`). **Alerts tab** (`boardDown.ts` `alignWithBoard`, pure): a card for a unit the Board has in the shop becomes a quiet "In the shop on the Board" note, and Board-down units the watch does not list get one card. `openByName(name, stay)`: Open unit from Wall, SD cards, Schedules and Alerts keeps that tab behind the card. Manager detail pages get a **Fleet board** button (`#mgHome`) beside ‹ Tech Check. `ManagerPhone.tsx`: Needs attention shows trucks and open handoffs together. Tests: `cos-board-landing` (Find a unit), `tv-board` (unit with no pin), `board-down-alerts` (alignWithBoard). **Found, not changed:** Tech Check `inhand-router-status-pull` has answered 503 `not_configured` since Wed 9 Dec 17:37 UTC: InHand refused the saved refresh token once (`sign_in_rejected`), the function cleared the session, and 152 runs since have had nothing to sign in with. Cron job 14 is fine. It needs the one-time Connect InHand page (`tech-checks/inhand-connect.html?state=…`, a state row in `inhand_private.connect_states`, 30 min) done by James. Also not changed: the down-unit email watch still lists a unit James moved to Shop by hand (Solar Spotter 008) because its roster follows mHelp; `rejectionReason` in `pull.ts` let part of InHand's error text (which echoed the token) into `pull_runs.error_code`. `tech-checks/inhand-connect.html` accepts a pasted address that starts `localhost:` (an iPhone copies it without `http://`; the page adds it before sending). `operations/dist` rebuilt.
- **2026-12-12** — **Camera Desk v4, one count everywhere, wall pictures as images, wall password rest** (James's go; PR #757). (1) Tech Check `cos-camera-desk` **v4** (deployed directly; source `tech-checks/supabase/functions/cos-camera-desk/`): clip size read from the SPS, ONVIF fast replay, port from `cos_wall_targets_v1` (Rangers 80 → video 554, recorders 81), spare passwords one try each only after a refusal, recorder channels as `1_000_000 + rec*100 + ch` with LAPI search and `/c<ch>/b/e/replay/`, 4K fix (one reused read buffer, streamed mp4). (2) Board `boardApp.ts`: `countsOf()` is the one count for board tiles, TV, map chips, change log and the wall; a later count anywhere must use it. Wall tiles are decoded to JPEG `<img>` (3 at a time) so iPhone does not run out of video players; motion "Pull this clip" pulls in one tap. (3) Live migration `cos_wall_targets_password_rest`: `cos_wall_targets_v1` rests a camera 6 h after a password refusal (md5 `662f3716…` → `1e8ef325…`). Record and rollback `tech-checks/docs/db-changes/20261212_wall_password_rest.md`. `operations/dist` rebuilt.

- **2026-12-12** — **First write to a recorder's settings** (James: "Yes", test one unit). SPOTTER 180's 4 cameras moved from CBR 4096 to VBR (2048 normal / 4096 event), same resolution and fps, via Tech Check `cos-rec-encode-20261212` (only `Channels/{n}/Media/Video/Streams/DetailInfos` GET/PUT + sign-in). Exact old settings in `app_private.rec_encode_changes`; retention baseline in `app_private.rec_retention_watch`. Rollout to the other 26 CBR recorders only after the 13 Dec check holds. Record `tech-checks/docs/db-changes/20261212_recorder_vbr_test_spotter180.md`.
- **2026-12-12** — `cos-sd-check` **v10** (repo = deployed): a camera (never a recorder) that signs in but answers the record search with 401 is tried with the next saved password, one try each (`camReady`, one 60 s probe GET). SS028_4 (ALI-PB81-AI-D) still answers 401 with every password: its camera account lacks playback rights; fix it at the camera, not in COS. Its Dec 11 row's `attempts` was set to 1 once to re-test. No database or cron change.
- **2026-12-12** — Drift check re-recorded (James: "All of the above now"): `.github/scripts/verify-deployed-function-digest.mjs` now compares Operations `cos-operations-pages` against `tech-checks/docs/deployed-cos-operations-pages-v174/manifest.json` (v174, archive `dad48cbb…`, no file digests: the body endpoint returns none). The v134 record stays. A next deploy of that function must add its own record and move this pointer, or the nightly check goes red again.
- **2026-12-12** — **SD tab: Card sizes** (James: card sizes by group, then "1"). Tech Check `public.cos_sd_cards_v1()` (service_role, read only) and `cos_sd_report_v1` (anchored edit, migration `cos_sd_report_cards`) now carries `cards`; a later replace must keep it. Board: folded **Card sizes** on the SD tab (`#sdCards`: per size, per model, smallest cards by site), `sdCards.ts` `parseCards`. No cron or function change. Record `tech-checks/docs/db-changes/20261212_sd_card_sizes.md`. `operations/dist` rebuilt.
- **2026-12-12** — **Camera Desk clips fast and at their real size; Wall tries every stream** (PR #755, James's yes). Deployed straight from source: Tech Check `cos-camera-desk` **v2** and `cos-camera-wall` **v17** (not pinned loaders). Desk replay asks for ONVIF replay without rate control first (15 s in 2.4 s vs 15.6 s on Solar Spotter 013 Cam 1), normal speed if it sends nothing; clip size from the stream's SPS (a 720x576 recording was labelled 1920x1080). Wall: `stopped sending` moves on to the next stream, ending with `/media/video3`. A next deploy of either function must start from `main`. No database or cron change.
- **2026-12-12** — **SD: "holds under a week of video" is no longer "look at"** (James: "That is ALLOT of things to look at", then "Do all you recommend"). `cos_sd_report_v1` (migration `cos_sd_report_under_week_quiet`) shows a reached amber row whose reason says week ago / under a week as **green** with `underWeek: true` and counts it in `counts.underWeek`; stored rows are unchanged (Dec 11: look at 70 → 12). A later replace must keep that and the recorder/camera lines. `cos-sd-check` **v9** (repo = deployed): one quiet email line. Board SD tab: one quiet line under the headline. Record `tech-checks/docs/db-changes/20261212_sd_under_week_quiet.md`. `operations/dist` rebuilt.
- **2026-12-11** — **Nightly SD check reads recorders; 30-day clip cleanup** (James 11:12 PM: "Do it all?", then "Yes"). Tech Check: new `public.cos_sd_targets_v2` (adds recorders .19 `ALI-NR%`/`ALI-HR%` and a `kind` column; a recorder that refused the sign-in is not retried that day); `cos_sd_targets_v1` keeps its shape and selects from v2; `cos_sd_report_v1` (migration `cos_sd_report_recorders`) adds recorder why/todo lines, `counts.recorders` and `recorder: true`, camera lines unchanged (a later replace must keep both); new `public.cos_drop_clips_expire_v1` (service_role; only `incident-review/drops/` older than 30 days, never `desk/`). `cos-sd-check` **v8** (repo = deployed): recorders get **one** sign-in try with the `camera_login_hints` password; `login()` no longer requires a session key (recorders give none); the 6:59 AM `email` action first removes expired drop clips. No new cron job. Board SD tab: recorder rows say "recorder drive" (`sdCards.ts`, `boardApp.ts`). **Watch:** never point a multi-password loop at a recorder (it can lock); recorders keep only ~4-6 days, so many read "nothing from a week ago". Probe `cos-sd-recorder-probe-20261211` is a 410 stub. Record `tech-checks/docs/db-changes/20261211_sd_recorders_and_clip_cleanup.md`. `operations/dist` rebuilt.
- **2026-12-11** — **Wall pictures about every 30 min** (James: "Yes and b"). `cos_wall_targets_v1` (anchored edit, migration `cos_wall_targets_30min`): online non-shop cameras due 25 min after their last try (was 50); `cos-camera-wall` **v16**: `BATCH = 200` (was 96), `WORKERS = 8` (12 hit `WORKER_RESOURCE_LIMIT`). Cron job 44 unchanged. **Watch:** this deploy went v12 → v15, so someone deployed v13/v14 that is not on `main`; a next deploy must start from the repo source. Record `tech-checks/docs/db-changes/20261211_wall_every_30_min.md`.
- **2026-12-11** — **Wall / Camera Desk / SD calls from the app run in us-east-1** (James 10:47 PM: "None of my pics update"; his "Take a new picture" taps answered "video port closed" on cameras the 10:26 PM run had just reached). A call from a phone ran in whatever edge region was nearest, and the camera routers refuse connections from some regions (same cause as the 28 Nov sweep move). `src/cameraWall.ts`, `cameraDesk.ts`, `sdCards.ts`: `URL_` ends `?forceFunctionRegion=us-east-1` (checked: answer header `x-sb-edge-region: us-east-1`, SS024_1 picture saved). Browser tests match these with a regex. A new function that connects to cameras and is called from the app needs the same.
- **2026-12-11** — SD report wording (James: "A"): `public.cos_sd_report_v1` (anchored edit, migration `cos_sd_todo_card_seen`) gives a red camera whose card COS can see (`total_mb > 0`) the step "card is in but nothing was recorded: check recording is on, then format the card" instead of "check the card is seated"; the can't-get-in line names ports 80, 81 or 1400 to 1900. A later replace of that function must keep both. Record `tech-checks/docs/db-changes/20261211_sd_todo_card_seen.md`.
- **2026-12-11** — **One COS opening screen** (James 8:38 PM, screen recording: black, VISION splash, blank, Verifying, empty board, not-official count, then the real count; chose "One COS screen"). `tech-checks/index.html`: the splash reads **COS / CAMERAS ONSITE** with a progress bar (`.cosLaunchWord`, `.cosLaunchBar`); new `tech-checks/cos-launch-hold.js?v=20261211` (listed as a reviewed extension in `company-host-dark.test.mjs`): when `app.js` removes `#sessionLoading` after sign-in, a copy `#cosLaunchHold` (pointer-events none) covers the page and steps Opening the board / Reading cameras / Reading mHelp until the board's host says `data-cos-board="official"`, then fades; it gives up after 12 s, never shows on the sign-in screen, and leaves after 1.5 s when no COS frame loads (Service). Board `boardApp.ts` render sets `data-cos-board` (loading / cameras / official) on its host. `app.js` unchanged (preservation pins). `responsive-host` "shared Operations menu" fails on `main` too, not from this. `operations/dist` rebuilt.
- **2026-12-11** — **Recorder port 81 default, live** (migration `cos_camera_port_recorder_default_81`): `app_private.cos_camera_port_v1` gives a recorder (.19) with no proven port 81, not 1900 (all 51 proven recorders are 81); affects the wall, SD check and drop clips (video port 554 instead of 1954). `cos-camera-wall` is now **v14, a loader pinned to main's 4b4f22f** (v13's channel loop rolled back); a next change must redeploy with a new pin. Board: wall faster (unit map, kept rows and players, big picture without grid rebuild); card fold "All web ports". Record `tech-checks/docs/db-changes/20261211_recorder_port_81_and_wall_speed.md`.
- **2026-12-11** — **One look everywhere; Wall pictures for recorder Spotters** (James 7:13 PM: "make it all look the same", the card's icons "with the light behind them" on the tabs and everything else; 7:16 PM "Did you fix the video wall?"). Board (`boardBold.ts`): tabs, count tiles, list counts, Alerts/Wall headings and folds get the glowing icon tile (`TILE()`, `--icu`); every `.box>h3` gets its section tile via `boldHeads(root)` (a MutationObserver; adds an empty `span.fi`, so heading text is unchanged) and new `TONES` rows. App (`cosThemeApp.css`, appended): graphite shell and side menu; side menu and phone bar icons are tiles, coloured per area by their svg path (`:has(svg path[d^=…])`), the lit page the same on every page; page headings get the page's tile; tool links (Tech Check, More, manager button) get tiles; no uppercase buttons (Team buttons now sentence case, test updated). Tech Check phone screens: `cos-look/icons.js` tags each `.cl-ico` with `data-ico`; `service.css` paints them as glow tiles; versions `service.css?v=onelook-20261211`, `service.js?v=onelook-20261211`, `start-here/host.js?v=onelook-v1` (pin in `company-host-dark.test.mjs`). Tech Check DB: `cos_wall_targets_v1` takes recorders (.19, channel 1 `/unicast/c1/s1/live`); `app_private.cos_camera_port_v1` accepts 81 and 1900 (recorders are on 81; this also feeds the SD check); `cos-camera-wall` **v12** (video port 554 behind any web port under 1000). Record `tech-checks/docs/db-changes/20261211_wall_recorders_port81.md`. `operations/dist` rebuilt.
- **2026-12-11** — **Before it went offline: the 30 s from the SD card; hourly Wall pictures** (James 6:21 PM: "a" and "b"). Tech Check: `app_private.camera_drop_clips`, `public.cos_drop_clips_due_v1` / `cos_drop_clip_save_v1` / `cos_drop_clips_read_v1` (service_role); `cos_wall_targets_v1` now ~50 min for online field cameras, 6 h for shop/offline. `cos-camera-wall` **v11**: each `run` also pulls up to 2 drop clips once Star4Live shows the camera online again (replay `/media/record1`, 35 s to 5 s before Star4Live's last online time, bucket `incident-review` under `drops/`, listed in `incident_review_clips` as `before-offline`); action `drops` reads them. **PTZ cameras left out** (out of memory). No new cron job. Board: card fold **Before it went offline** (`cardDrops`, `dropBox`), Alerts card button (`dnclip`); `cameraWall.ts` `readDrops`, hook `wall.drops`. Record `tech-checks/docs/db-changes/20261211_before_offline_clips.md`. `operations/dist` rebuilt.
- **2026-12-11** — **Numbers agree: Ranger port 80, Online-can't-get-in, Schedules tab, TV Video wall** (James 5:32 PM: "get them to match up"). Tech Check: `app_private.cos_camera_port_v1` (the holiday tool's proven port from `holiday_schedule_baselines` first; **most Rangers are port 80, not 1400**) now used by `cos_wall_targets_v1` and `cos_sd_targets_v1`; `cos_sd_report_v1` judges unreached cameras at read time against Star4Live (`offline` only when Star4Live agrees, new verdict **`login`**, not-in-mHelp 30+ days = grey) and adds a `todo` line; `cos_sched_report_v1` returns every camera. `cos-sd-check` **v5** and `cos-camera-wall` **v10** try the stored camera password then the spare `alt_passwords` (one try each); the Wall's video port is 554 behind web port 80. Board: SD tab 6 tiles + What to do; new **Schedules** tab (`tabSched`, `drawSched`); card **Schedule** tile (`cardSched`); Wall "Up, no picture" and plain reasons; TV screen **`wall`** (`TV_SCREENS`, `#tvWall`, `tvWallDraw`). Record `tech-checks/docs/db-changes/20261211_numbers_match.md`. `operations/dist` rebuilt.
- **2026-12-11** — **SD cards: Offline in the field; Watchful vs camera schedule** (James: "if it says offline then it shouldnt be in the 'could not check' tab"; "And A"). Tech Check: new `app_private.cos_camera_place_v1` (shop/field the board's way: hand A# link, then `mhelp_product_id`, then name) now used by **`cos_sd_targets_v1` and `cos_wall_read_v1`**; `sd_check_results.verdict` allows **`offline`** (unreached and not SHOP); `notChecked` counts only cameras never tried. Schedule check: `app_private.sched_camera_plans` / `sched_watchful`, `public.cos_sched_*_v1` (service_role). `cos-sd-check` **v4**: SD runs also GET the intrusion week plan (read only); action `watchful` reads every Watchful site's schedule as the automation user (GET only). **Cron job 45 `cos-sched-watchful` `59 6 * * *`** (that slot is now taken). Board SD tab: 5 tiles (Offline in the field orange, In the shop grey) and a "Watchful vs camera schedule" section; `sdCards.ts` parses `schedule`. Email: OFFLINE IN THE FIELD group and schedule gaps. Records `tech-checks/docs/db-changes/20261211_sd_offline_place.md`, `20261211_schedule_check.md`. `operations/dist` rebuilt.
- **2026-12-11** — **Bold look on every tab; desk full width; Victron fixes** (James: "make it that way across the board"; desk tabs "thin" when scrolling; Victron ring off and Without sun empty; day tiles "ugly"). Looks only, no database or cron change. `boardBold.ts`: each board tab gets its colour and line icon from CSS (`TABS`, a mask per `#tab…`; the tab's text is untouched, so `textContent` checks still hold); phone tabs are one scrolling row (`setView` keeps the chosen tab in sight); **desk: `#cosb.wide>main` margin 0 / width 100%** (the `.wrap` `margin:0 auto` inside the column flex made main shrink to its content, so Alerts, Wall, SD cards, Punch list and Changes were thin and jumped as content changed); Alerts, Punch list, Changes lose their max-widths; Wall gets the SD hero look. Victron (`vrm.css`, `VrmWorkspace.tsx`): battery ring 84px with the number centred; Without sun facts 2x2 plus a battery runway (`.vrm-runway`, every Field unit on one line of days with the 80% and full marks); day tiles are battery cards. Also Tech Check `cos-camera-wall` **v8**: picture size from the stream's SPS (`sps.ts`; small pictures had shown in a green corner). Look tests `look pictures: every tab` (only with `SHOT_DIR`). `operations/dist` rebuilt.
- **2026-12-11** — **Bold card look** (James: card menus and Camera Desk "bolder and brighter"; "include the sd card tab also"). Looks only; no database, cron or function change. New `src/cosBoard/boardBold.ts` (`BOLD_CSS` appended last in the board's style, `boldPaint` / `boldIcon`, line icons, one colour per card section by its title). `fold()` and `deskBox` paint each section (icon tile + two-line summary); shortcut tiles via `jumpTile()` keep their label as **first child** (tests read `firstChild.textContent`; the icon is appended and shown first by CSS `order`). Camera Desk: banner, short camera names (`Cam 1`, port), three numbered steps (`.dk-step`), recorded / motion / not-recorded stats, 5 time ticks and a key. SD cards: headline hero with a fleet ribbon, icon stat tiles, filter bar (`.sdseg`), each camera a 24-hour ring (`.sdring`) with card size and motion facts. Section colours are chrome, never a status. `cos-board-source` file list includes `boardBold.ts`. Picture test `look pictures` runs only with `SHOT_DIR`. `operations/dist` rebuilt.
- **2026-12-11** — **Video wall** (James: last picture per camera, up/down, every 2 h + on tap). Tech Check function `cos-camera-wall` v7 (96 cameras a run; read-only RTSP live sub stream, first key frame as a one-frame MP4 in private bucket `camera-wall`; the stored camera login is refused the JPEG snapshot pages), `app_private.camera_wall`, `public.cos_wall_*_v1` (service_role), **cron `cos-camera-wall-run` `26,31,56 0-6,11-23 * * *`** (shares minutes 26/31/56 with the SD check, which runs only in hours 7-10). Board: **Wall** tab (`src/cameraWall.ts`, hook `wall`, `drawWall()`, styles `WALL_CSS`; hidden until an Owner/IT read answers; pictures load as they scroll into view). Record `tech-checks/docs/db-changes/20261211_camera_wall.md`. `operations/dist` rebuilt.
- **2026-12-11** — **Daily SD card check** (James: SD report first; email + board tab; replaces his Windows COS SD task). Tech Check function `cos-sd-check` v2 (read-only at the camera; cron secret for `run`/`email`, Owner/IT for `read`), tables `app_private.sd_check_results` / `sd_check_mail`, functions `public.cos_sd_*_v1` (service_role), **cron `cos-sd-check-run` `26,31,56,59 7-10 * * *`** and **`cos-sd-check-email` `59 12 * * *`** (those minutes are now taken). Board: **SD cards** tab (`src/sdCards.ts`, hook `loadSd`, `drawSd()` in `boardApp.ts`, styles `SD_CSS`; hidden until an Owner/IT read answers; re-reads every 15 min). Record `tech-checks/docs/db-changes/20261211_sd_card_check.md`. `operations/dist` rebuilt.
- **2026-12-11** — **Camera Desk on the unit card** (James: "a", incident pulls first). New Tech Check function `cos-camera-desk` v1 (Owner/IT on their own sign-in; Alibi cameras only; read-only at the camera: camera info, record search, MP4 clip up to 55 s from `/media/record1`). `incident_review_clips` gains `requested_by` / `requested_by_email`. Board: `deskBox(v)` takes the place of the "Recording playback is not available" note on Star4Live units (`src/cameraDesk.ts`, hook `desk` in `CosBoardLanding`), plus a **Camera Desk** card shortcut, so the shortcut row on an Owner/IT Star4Live card is Cameras / Router / Other apps / Camera Desk / Fix record (`camera-card-parity` updated). A camera plays back one session at a time: do not run two pulls on one camera at once. Record `tech-checks/docs/db-changes/20261211_camera_desk.md`. `operations/dist` rebuilt.
- **2026-12-11** — `camera_devices.public_ip` for 6 field units (12 rows: RANGER 007/008, SOLARSPOTTER 011/044, SPOTTER 196/225) set to the address Star4Live reports (James: "you do it"; their routers' IPs had changed and the card's Web link and port check used the old one). No audit row; `camera_connection_invalidate_v1` bumped their `connection_revision`. Backup `app_private.camera_devices_ip_backup_20261211`. Record and rollback `tech-checks/docs/db-changes/20261211_camera_ip_follow_star4live.sql`. Watch: the same drift will recur after any router swap; the camera IP is not updated by the swap.
- **2026-12-11** — **Service morning check: the Hino truck** (database **applied** 11 Dec ~15:40 UTC, migration `service_hino_truck_v1`; James: the Hino truck with the Donkey forklift is its own trailer and needs its own inspection). Wizard asks MY TRUCK / HINO TRUCK first; Hino = 14 checks (`hinoLabels`) instead of the 8 truck checks and the trailer question, submitted through `submit_morning_check_v3`. `morning_checks` gains `taking_hino` / `hino_checks`; readiness, owner board and daily report v4 use `public.morning_check_vehicle_ok_v1`. A later replace of those three must keep that call (live md5s: readiness `e1e3bd9a…`, owner board `f33560b3…`, daily report v4 `7730f9f1…`). Version tags: `app.js?v=hino-truck-20261211`, wizard `?v=hino-truck-20261211`, `start-here/host.js?v=hino-truck-v1`. Record `tech-checks/docs/db-changes/20261211_service_hino_truck.md`.
- **2026-12-10** — **`rename_device` blocked the camera sweep for ~45 min** (17:04-~18:00 UTC; Board: every Avigilon unit Unknown). Another session logged the HELIOS 009 Cam 001/002 rename as audit action `rename_device` (row 103) without adding it to the allow-list. Fixed on James's go: `rename_device` added to `cos_tracker_endpoint_claims_v1` **and** to `cos_sweep_watchdog_check_v1`'s own copy of the list (the watchdog keeps a second list; update both). Record `tech-checks/docs/db-changes/20261210_allow_rename_device.sql`. **A camera rename that needs no address change does not need an audit row at all**; if you write one, use an action already on both lists or add it to both in the same change.
- **2026-12-06** — **Phone bar: Victron Power button** (James: "I want to see my Victron tab somewhere on my phone app. I have to hunt it currently."). `approvedCosNavigation.ts` new `approvedPowerArea` ({workspace:'Victron VRM', label:'Power', icon:'power'}; `ApprovedIcon` gains `power`); `ApprovedCosNavigation` takes `powerAvailable` and, on the phone only, puts Power after Tech Check and lights it on the Victron page (desk sidebar unchanged; it already has the Owner shortcut). `App.tsx` passes `powerAvailable={!!session&&fleetVrmReadAllowed(session)}` to the phone navigation; **the reversal of that one prop is added to `tests/cos-look-source.mjs`**, so a later edit to that line must update it. `cosThemeApp.css`: the phone bar goes six across when it has a sixth button. Pins moved: `approved-cos-navigation`, `approved-fleet-unit` blob, `approved-navigation-cascade`; browser helpers `approved-shell-acceptance` (Power allowed beside the five), `approved-tool-search` (6 on phone), `approved-workspace-navigation` (Power opens `#victron-vrm` and lights). `operations/dist` rebuilt.
- **2026-12-06** — **Alerts tab reads as a decision list** (James: "Elegant? Simple to see and understand what I need to make a decision"). `boardDown.ts` new pure `decisions(view, now)` / `headline(view, cards)`: one card per thing to decide, most urgent first (no IP, mHelp tickets unreadable, mass hold, or down over a day = red; keeps dropping / down = amber; email waiting for hours, ticket open, down before the watch = blue), each with one "Do:" line. `boardApp.ts` `drawDown()` redrawn: mode line, one-sentence headline ("3 things need you"), a row of counts, the cards (two across on a desk), then Checking again / Emails / Down and back folded in `details.dnfold` (closed). Styles `DOWN_CSS` (`.dn*`). Display only; same read. Tests: `board-down-alerts` unit (10) and browser (3 widths). `operations/dist` rebuilt.
- **2026-12-06** — **Down-unit emails: dry-run copies go to valarm@, live** (James 9:48 AM CT: "Please stop this now. Send it to valarm@camerasonsite.com from now on"). Tech Check `cos-down-unit-email` **v5** (15:50 UTC) is `tech-checks/docs/cos-down-unit-email-v5-entry/index.ts`: commit `0391c10`'s serve.ts importing that commit by URL, with the dry-run recipient swapped at send and claim (a mail to James alone with a `[DRY RUN would send to:` subject, and the dry-run summary, go to valarm@). Live mode unchanged. `main` was behind the live pin (`0391c10`, the 4 Dec repeat-send fix, never merged); `serve.ts`/`run.ts` now carry it and `rules.ts` exports `DRY_RUN_TO` used by `forMode`, so a next pin can come from `main`. First valarm delivery 16:05 UTC. **Also LIVE (James's "Go" 10:45 AM CT; #720 merged 16:50 UTC):** COS Board **Down alerts** tab: `public.cos_down_alerts_board_v1()` (`database-maintenance/cos-down-alerts-board-v1.sql`, read only, service_role), Tech Check function `cos-down-alerts` (Owner/IT, action `read`), `src/downAlerts.ts`, `src/cosBoard/boardDown.ts`, `#tabDown` "Alerts N" in `boardApp.ts` (hidden until a read answers; browser test `board-down-alerts.browser.spec.mjs`), hook `loadDown`. Applied as migration `cos_down_alerts_board_v1` (grants postgres, service_role only); `cos-down-alerts` v1 deployed. Record `tech-checks/docs/db-changes/20261206_down_alerts_tab_and_valarm.md`. `operations/dist` rebuilt.
- **2026-12-05** — **Install handoff: Service ticks "as listed" instead of typing it again** (James: "Go 2"; a PR with pictures, not merged until his go). Screen rule in `transfers/desk.js` only; no database, cron or function change. Every Service receipt now opens the way a spare-for-a-truck receipt did: "IT sent", one tick **I received this equipment as listed**, and **Something is different or missing**, which opens blank boxes (battery count too) and saves the differences for review as before. An as-listed receipt saves IT's own list (`listed()`, battery count and setup included), so the database compares equal and accepts. An install receipt still needs Service's own photo and every Pass / Problem answer; the photo now comes after the checks. Signing without the tick names the tick. Tests: `reportDifferent()` in `helpers/transfer-fixture.mjs` (and inside `setFamily`) taps Something is different first, so the older receipt tests still type what was received; `guided-trail` covers the one-tick install and the way back. The printed how-to sheet's Service page already describes the tick.
- **2026-12-05** — **Tech Check steps made simpler** (James: easy enough for anyone; not merged until his go). Screens only, `transfers/desk.js` + `transfers/desk.css` (now loaded as `desk.css?v=simple-20261205`); no rule, database, cron or function change, and the one-page form is as it was. Step by step: the photo is one gold **Take the photo** button that opens the camera (`.tc-photo-take`; the file input `.tc-photo-input` stays in the form, out of sight); Service's checks and IT's check-in checks are two big buttons, Pass / Problem and Pass / Needs repair (`twoWay()`, `.tc-two`; the `select` stays and is what is saved, so tests still `selectOption`); IT's tick lines are big rows; picking a unit adds it (no Add button; `addUnit()`); the tile's purpose is not asked again (`.tc-g-quiet`), the handoff record number, the small print under each step and Clear search are hidden; plain labels (the `aria-label`s the tests use are unchanged). `service.css` makes an icon button `display:flex!important`, so the last rule in `desk.css` repeats the hidden-step rule at two-id strength: a new icon button inside a step needs no more than its `data-g` tag. Tests: `guided-trail.browser.spec.mjs`.
- **2026-12-04** — **Fix list: cards first, mHelp notes apart** (James: "Go", 6:44 AM CT, from his phone screenshots). `boardApp.ts` `drawPunch`: while the Fix list chip is on, `#punchTop` (the mHelp vs camera systems table) moves below `#punchList`; every other chip puts it back on top. `boardFix.ts` new `splitSite()`: text between `*…*` in an mHelp site name is left out of the card's sentence and shown as an "mHelp note:" line (`.fnote`), e.g. Sniper 168's ladder note. Display only; Continue unchanged. Test in `board-fix-list.test.mjs`. `operations/dist` rebuilt.
- **2026-12-04** — Tech Check routers (James's go): **RANGER 007** and **SPOTTER 265** linked to their new InHand routers through `cos_router_swap_apply_v1` (two `ADD_ROUTER_LINK` rows, watchdog `ok`), then `router_public_ip` set to InHand's current address (38.246.194.30 / 38.246.194.9; James checked the routers match). Camera addresses not changed. Also: the overnight mHelp key rejection (12th) was fixed by `cos-mhelp-auto-reconnect` at 08:02 UTC, its first real sign-in (attempt 1, `reconnected`, revision 61). Record and rollback `tech-checks/docs/db-changes/20261204_router_swaps_ranger007_spotter265.sql`.
- **2026-12-04** — Test helper only: `mountFleet({hash:'#camera-health'})` now moves to `#camera-health` in-app after the page loads (a page load there is sent to `#fleet-dashboard` by `main.tsx`), then waits for the Fleet health heading, as the side menu does. Fixes `mhelp-field-health` and `sniper-inventory` in the full `verify` run on main (b95e68c re-run). No app change.
- **2026-12-03** — **Fix list hold release is Owner or IT** (James Martin, 3:36 PM CT: IT users are allowed to release holds on the COS fix list, in addition to Owner). Records only. The live `cos-fix-list` v1 already lets IT release and its bytes are unchanged. A test pins that Owner can release, IT can release, and any other role cannot. The database still requires an approved IT account (`cos_verified_fleet_actor`) before a release is written.
- **2026-12-03** — Tech Check: **handoff self-test scheduled** (James: "merge 708 and schedule it"). **Cron job 25** `techcheck-handoff-selftest` at `29 8 * * *` (minute 29 now taken). `cos_router_down_alerts_v1` (anchored edit, md5 now `89e91869…`) appends `techcheck_selftest_alerts_safe_v1()` after `ws_morning_alerts_safe_v1()` on both answers; a later replace must keep it. Manager tab: `operations-host.js` reads `techcheck_selftest_latest_v1` after the handoff check and hangs it on `gaps.selftest`; `boardApp.ts` `mgGaps` draws `#mgSelftest` (green / red with the failed steps). Tests: `manager-view` read lists, two new browser tests. Record `tech-checks/docs/db-changes/20261203_techcheck_handoff_selftest.md`. `operations/dist` rebuilt.
- **2026-12-03** — Tech Check: **handoff self-test** (not scheduled). `app_private.techcheck_selftest_run_v1()` (postgres only) runs the whole IT/Service handoff as the test accounts on a free shop Spotter, always rolled back, result in `app_private.techcheck_selftest_log`. First run 41/41. It calls the live handoff functions, so a change to `submit_techcheck_transfer_v2`, the ticket-free return functions or the truck functions that changes a refusal's wording can turn a step red: update the expected fragment in `techcheck-handoff-selftest-v1.sql`. Record `tech-checks/docs/db-changes/20261203_techcheck_handoff_selftest.md`.
- **2026-12-03** — **Tech Check stays on Tech Check** (James: "when i click tech check tab it comes up and then goes back to the fleet board"). `ManagerDoor.tsx` no longer sends the owner on to the board by itself; the Tech Check page has a gold **Open the manager view** button (`ManagerViewButton`, only where `managerHost()`), which asks the board for its Manager tab. Board `showView('manager')` turns the Manager tab on if it is not yet. Kept #706's `leaveCams` `followHash`. Tests updated: `manager-view` (unit + browser), `approved-tech-checks` (button count 14, wrapper list). Also, Operations: Abel Cervantes deactivated and sign-in blocked (record `tech-checks/docs/db-changes/20261203_abel_cervantes_removed.md`). `operations/dist` rebuilt.
- **2026-12-03** — **mHelp tickets are checked first, per unit** (James: "always need to check mhelp tickets before it has an issue"). Operations migration `cos_down_email_ticket_first_v3`: **`public.cos_mhelp_census_ticket_equipment` is replaced**: it ignores its offset and hands the census 2 units from the new queue `cos_mhelp_placement_private.census_equipment_queue`. Units the down emails want come first (`public.cos_down_email_want_v1`, sent by `cos-down-unit-roster` v3 for pending units and down units still waiting). Then every field unit of the 9 down-email kinds goes in rotation, least recently read first; this covers the 91 that were missing from `links`. A trigger on `census_mhelp_ticket_cursor` stamps `checked_at` for each `equipmentOrdinal` step. The census code, its schedule (job 24) and its mHelp budget are unchanged. `cos-down-unit-email` v3: a customer email goes only after a read of that unit made **after it went down**; it waits quietly up to 60 min, then James gets a held note. Record and rollback `tech-checks/docs/db-changes/20261203_down_unit_email_ticket_first_v3.sql`. A later census change must keep using this queue or update that file.
- **2026-12-03** — **mHelp ticket census ON; down-unit emails read it per unit** (~23:10 UTC, James: "ticket go"). Tech Check **cron job 24** `cos-mhelp-ticket-census` at `25,55` calls the existing read-only Operations function (≤ 24 mHelp GETs a run, its own budget inside the shared allowance; first run 14 reads, 11 tickets, 0 writes). It reads 2 units' own ticket lists per run (434 in `links`, so a full pass is ~4.5 days) plus the last 48 h of tickets. Operations migration `cos_down_email_roster_v2` adds `ticket_covered`; `cos-down-unit-email` / `cos-down-unit-roster` v2 (new pins) treat a unit's tickets as known only after the census read that unit, else its customer email stays held. Ticket rules: Withdrawn and `*… COMPLETE*` types are not open. Record `tech-checks/docs/db-changes/20261203_down_unit_email_operations_v2.sql`. Rollback there.
- **2026-12-03** — **Stale browser tests updated; Manager tab bug fixed** (James: "go", then "merge when it is up"). Bug: since the Cameras tab (#684), `CosBoardLanding`'s hashchange follower sent `#fleet-dashboard` to `showView('board')`, knocking the Owner off the Manager tab that Tech Check asks for. Now it passes `takeBoardView() || 'leaveCams'`, and the board's `showView('leaveCams')` only leaves the Cameras tab. Tests (no other app change): the phone menu's nav check is `.operations-area-nav:visible` count 0 (the Owner's hidden Equipment shortcuts are a second `.operations-area-nav`; `approved-shell-acceptance.mjs`, `approved-workspace-navigation` + its pin in `approved-phone-navigation-source.mjs`, `approved-more-drawer` source check); board tab list includes Cameras; phone map sits in `#boardList` before `#screensRow` (#696); count buttons match within their own row; card and footer wording; `mountFleet` accepts the Fleet Dashboard heading on `#camera-health`. router-card, it-daily-mode, tech-check-tv, company-auth, field-inventory-census failures were timing only (pass on re-run). `operations/dist` rebuilt.
- **2026-12-03** — **Down-unit emails: 7-day DRY RUN live** (~22:55 UTC, James: "GO"; PR #699). Tech Check: migration `cos_down_email_v1` (`app_private.down_email_*`, `public.cos_down_email_*_v1`), function `cos-down-unit-email` v1 (loader pinned to `78d27cf`), **cron job 22** `* * * * *` (every minute; shares minutes like job 12) and **job 23** `26 13 * * *` (daily summary to James). Operations: migration `cos_down_email_roster_v1`, function `cos-down-unit-roster` v1 (read-only). `mode='dry_run'` in `app_private.down_email_config`: every email goes to jmartin@ only; `live` only on James's separate go. Only TCP connects to unit IPs (443, then 80), no sign-ins. No `camera_inventory_audit` action, no sweep allow-list change. `cos-vendor-request/templates.ts` exports `SIGNATURE` (no behaviour change). Rollback `tech-checks/docs/db-changes/20261203_down_unit_email_techcheck_rollback.sql` (unschedules 22/23, mode off). A next change must redeploy with a new pin.
- **2026-12-03** — **One time format** (last fix list item; James: "go"). New `src/cosTime.ts` `cosTime(value, fallback)`: the board's own form in Central time ("Thu 9:03 AM" within 6 days, "Nov 25, 9:03 AM" before). Used instead of `toLocaleString()` for date-times in `RouterWorkspace` (`routerTime`, so FieldMap router lines too), `MhelpSyncStatus`, `MhelpConnectionAlert`, `FieldMap` (3), `UnitsOnHand`, `ITMhelpWorkspace`, `SheetsConnectionReview`, `LegacyInstallEvidence`, `MhelpPartnerReview`. Number formatting untouched; `App.tsx` and `ITAssignmentQueue` untouched. New test `cos-time.test.mjs`. A new date on screen? Use `cosTime`. `operations/dist` rebuilt.
- **2026-12-03** — **Changes tab: search and filters** (fix list; James: "go"). `boardApp.ts` `drawActivity()`: new `#actControls` (search `#actQ` over unit, key, person, value and reason; `#actKinds` one chip per kind of change with its count; `#actPeople` one chip per person when more than one), `#actCount` "N of M changes" while filtered, and a change whose unit is on the board opens that unit (`li.hist-open`, Enter/Space too). State `ACT` lives only on that screen. Unfiltered text and rows are unchanged. Styles in `cosTheme.ts`. `operations/dist` rebuilt.
- **2026-12-03** — **More note, phone city fade, one-unit wording** (fix list; James: "GO"). `OperationsAreas.tsx`: the More note is "Open an existing COS tool." (the mHelp sentence already sits in the page header). `cosTheme.ts`, under 620px: `#mapGo` fades at its right edge (mask, 64px end room) so the city row reads as scrollable. `boardApp.ts`: the list count line reads "1 field unit down" for one row (was "1 field units down"). `operations/dist` rebuilt.
- **2026-12-03** — **Phone top tighter; loading words** (James: "the top is spaced too much"; fix list "1go"). `cosTheme.ts`, under 620px: the board's `.top` (Refresh) sits absolute at the right of the read-times line (`.asof .wrap` padding-right 112px), all tabs on one row (`grid-auto-flow:column`, 12px, no mid-word breaks), phone camera tiles 72px. `MhelpSyncStatus.tsx`: before the first read answers (`snapshot==null`, no error) every value reads "Checking…" instead of "Not yet verified". `RouterWorkspace.tsx`: "N router records" shows only once placements are ready (it showed beside "Loading router inventory…"). `operations/dist` rebuilt.
- **2026-12-03** — **Today's schedule screen redone, and read every 10 minutes** (James: "go and yes"). Tech Check **cron job 20** `cos-mhelp-schedule-refresh` is now `3,13,23,33,43,53 12-23,0 * * *` (every 10 min, 6:03 AM to 6:53 PM CST; was 23,31,53,59 from 4 AM; no free 10-minute set exists, these share minutes with jobs 4 and 15). Screen (`boardApp.ts`): one card per tech (`schedTechs` / `tvTechRow`: Now with a progress bar, Next, "n of m done", return-trip and not-marked-done notes) instead of one card per job; summary head "N jobs · n on the job · n done"; timeline hour lines from `--hrs`, a "Now" label row of its own (`.tvdnowrow`), lanes fill (`--lanes`), overlapping jobs stack (`l.row`), narrow blocks show their time. Timeline panel restyled (James: elegant, fill the square): initials mark and job count per tech (`.tvdwho`), soft hour bands, the morning already gone shaded (`.tvdpast`), gold now-line with a dot. Function `cos-mhelp-schedule` `whatOf` also drops greetings, a leading street address and sign-offs ("Victor 11/16/2026"); redeployed pinned to this branch. Record `tech-checks/docs/db-changes/20261203_mhelp_schedule.sql`.
- **2026-12-03** — **Phone board: down list first** (fix list item 5; James: "next"). `boardApp.ts` `placeMap()`: on a phone the map moves into `#boardList` before `#screensRow`, so the list follows the counts and the map follows the list (it was above the list, per James's earlier "map when I log in"). `cosTheme.ts`: on a phone (`#cosb:not(.wide):not(.mid)`) `#kpi` is 4 columns, the camera tiles span 2, the equipment counts share one 64px row (no small line, no arrow). Desk and mid widths unchanged. `cos-board-source` pins updated. `operations/dist` rebuilt.
- **2026-12-03** — **Unit card tidied** (fix list item 4; James: "next"). `boardApp.ts`: the card's top row adds **VCC** and **Star4Live** links (`a.card-jump.card-app`, Star4Live units only) after the four jump buttons; the separate "Router · InHand" box (`routerQuickLine`, `.router-quick`) is gone, so the router shows once: the Router fold's line now says Not confirmed / Connected · signal · carrier · read time, from `S.verifiedRouters` as the old box did; the Details "Last reading" value no longer repeats its label ("Offline · <time>"); the 7-day signal chart draws only with 24+ readings. Style `a.card-app` in `cosTheme.ts`. Tests updated (`cos-board-landing` router test reads `#rtrBox summary .fl`, `cos-board-source`, `camera-card-parity`). `operations/dist` rebuilt.
- **2026-12-03** — **Board counts use the same words** (fix list item 3; James's "go" to start on the counts). `boardApp.ts` only: the four camera tiles read **Up / Down** (were Online / Offline, set 2 Dec in e0dddfc6) so the Board, map chips, Manager and TV board use one pair; the equipment tile is **Field equipment** ("All of it, stands included"); the Punch list table rows are "Camera units in the field / in the shop / All camera units", and a 0 headline reads "No places where the camera systems disagree with mHelp" plus "The other lists below still have items to check." when they do; the map line reads "N of M camera units in the field on the map, K with no pin". Router and per-camera Online / Offline words are unchanged. Display only; tests updated (`cos-board-landing`, `tv-board`, `cos-board-source`). `operations/dist` rebuilt.
- **2026-12-03** — **COS opens on the Fleet board** (James: "I dont want the first screen that comes up to be camera health. i want it to be the fleet."). `src/main.tsx`: a page load whose address is exactly `#camera-health` is moved to `#fleet-dashboard` before the app reads its route (the app keeps the last screen in the address, so a reload after Camera Health opened the Cameras tab since #684). Tapping Camera Health still opens the Cameras tab; `#camera-health?unit=` links are kept. `operations/dist` rebuilt.
- **2026-12-03** — **COS Board Fix list, live server side** (James's go 10:07 CT). Tech Check: `app_private.cos_fix_log`, `app_private.cos_fix_refresh_log`, `public.cos_fix_refresh_v1` (asks mHelp sync, VCC/Recon reconcile and, outside the timer's window, the camera sweep, same calls as jobs 11/4/5/2; one real ask per 2 min), `cos_fix_log_v1`, `cos_fix_recent_v1` (migration `cos_fix_list_v1`); new edge function **`cos-fix-list`** v1 (verify_jwt off, checks the caller's own sign-in). Operations: `public.cos_fix_holds_v1`, `cos_fix_hold_release_v1` (migration `cos_fix_holds_v1`; writes only `hold_releases`), new edge function **`cos-fix-holds`** v1 (verify_jwt off, cron secret checked by Tech Check). Board: `src/cosBoard/boardFix.ts` (pure card builder) and the first Punch list chip **Fix list** in `boardApp.ts`; `CosBoardLanding.tsx` hook `fix`. No cron, audit or existing-function change. Record and rollback `tech-checks/docs/db-changes/20261203_cos_fix_list.md`.
- **2026-12-03** — Operations: **mHelp label-changed hold can be released by the Owner or IT** (James's go 09:17 CT; IT added 3:36 PM CT). New `cos_mhelp_placement_private.hold_releases` + `apply_hold_releases(jsonb)`; `public.cos_mhelp_inventory_baseline` (anchored edit, md5 `7484d653…` → `c9cecca3…`) now wraps `upload_snapshot()` in it, so the sync stops carrying `api_equipment_label_changed` for a released Product (no binding, exact current name). First release: A# 1832148 Sniper 318, so it is checked by IP again. A later replace of the baseline must keep the wrapper. Also Tech Check: 18 `camera_devices` rows (17 + Sniper Alibi 245) James removed from VCC set `deactivated` (backup `app_private.camera_devices_vcc_removed_backup_20261203`; no `cos_vcc_move_log` rows). Record and rollback `tech-checks/docs/db-changes/20261203_mhelp_hold_release_and_vcc_gone.md`.
- **2026-12-03** — **Helios IP speaker on the Board** (PR #690; James: speakers on port 1700 for every Helios, "part of the checks"; "proceed with your recommendations"). Reads the live Tech Check check captured in #686 (cron job 21, `cos-helios-speaker-check` action `read`, Owner/IT): new `src/heliosSpeakers.ts`; `CosBoardLanding` passes `loadSpeakers`; `boardApp.ts` reloads it with the routers (every 15 min) and shows a "<unit> / IP speaker" line in Cameras on this unit and on the Cameras tab (IP:1700, inside .17, Web, Copy) plus an "IP speaker" line in What's going on. **Display only: the speaker does not change the unit's Up/Down or the counts.** A reading older than 75 min reads No reading. Follow-up #691 (merged on James's "go" 3 Dec): when the cameras are up and the speaker is not answering, What's going on's headline says so (check its 24 V power and the 1700 forward) instead of "Nothing wrong". Also: card camera lines spaced, Check this unit now stays gold while busy (`aria-busy`). `cos-board-source` link count 14. The Board test page has no sign-in, so the speaker rows have no browser test; checked live. `operations/dist` rebuilt.
- **2026-12-03** — **Today's mHelpDesk schedule on the wall board** (James: "the tech and the job and what they are doing"). Backend live (read-only at mHelpDesk, invisible until the screen merges): Operations migration `cos_mhelp_schedule_v1` (`cos_mhelp_schedule_private.days` / `state` / `names`, `public.cos_mhelp_schedule_names` / `_save` / `_fail` / `_read`, service_role), Operations function `cos-mhelp-schedule` (loader pinned to the branch commit; source `tech-checks/supabase/functions/cos-mhelp-schedule/`, imports the shared `mhelpTokenRuntime.ts`, so it uses the shared request allowance: about 10 GETs a run), and Tech Check **cron job 20** `cos-mhelp-schedule-refresh` at `23,31,53,59` from 10:00 to 01:59 UTC (those minutes are now taken). The app reads with `{"action":"read"}`, gated like `cos-vrm-mppt-read` (GET `/api/vrm-fleet`). No phone number, email, contact line or gate code is saved (`PRIVATE` in `index.ts`). Screen: `TV_SCREENS` gains `sched` (`#tvDay` timeline beside `#tvMap`, hidden in turn); `src/mhelpSchedule.ts` reads every 5 min; board hook `setSchedule`. Record and rollback `tech-checks/docs/db-changes/20261203_mhelp_schedule.sql` (+ `select cron.unschedule('cos-mhelp-schedule-refresh');`).
- **2026-12-03** — **Board: field stands are on the map and have a list of their own** (James: stands assigned in the field on the map, in a spot we can see; ST and SS are different). `src/cosBoard/boardApp.ts` only: mHelp's stand categories (`STAND_CATS`: Stand, Solar Stand 72, Solar Pole 72, Solar Skid 144) in the field become state `stand` through `standView()` (the pinned `pseudo()` is untouched). Map: a stand alone at a site is a round purple pin like the others (`circle.standpin`, `--stand`; James: not square, keep it purple), a stand sharing a camera unit's site is a small purple dot on that pin (`circle.standbadge`) and never changes its colour or number; new map chip **Stands** after All. List: a **Stands N** button after the family chips (`#fam .chip[data-stands]`, filter `stands`), each row with its own mHelp category. The four camera tiles, the eight count buttons and the TV wall are unchanged. The paragraph under the map is folded away (James: hide it): `#mapNote` now holds a `<details class="mapkey">` whose summary is the one line "N of M field units on the map · n of m stands"; the reading help is inside and stays open or closed as left (`M.keyOpen`). `operations/dist` rebuilt. No database, cron or function change. A next change to the map's pin drawing must keep stands out of `kinds`.
- **2026-12-03** — Tech Check cron job **21** `cos-helios-speaker-check` at `22,52` (first scheduled run 10:52 AM CT) is copied into the repo. This change does not touch the live job, the database, or the function. It opens a TCP connection to each Helios public address on port 1700 and closes it; it does not log into a speaker, a camera, or an Avigilon Sniper. The only write is `app_private.helios_speaker_checks`. Minutes :22 and :52 are taken. Record `tech-checks/docs/db-changes/20261203_helios_speaker_check.md`.
- **2026-12-03** — mHelp auto-reconnect limiter (**live since 18:46 UTC**, #687 merged; checked 4 Dec 04:40 UTC: gate md5 `97b3ea26…`, `still_current` `2463bdce…`, result `ee20806e…`, function **v2** loader pinned to the #687 merge `5479c1f`, cron job 17 answers `connected`, 0 attempts, 20/20 tests pass; the file names still say NOT_APPLIED, keep them, the rollback points at them): three `sign_in_refused` on one token revision stop for good (`refused_too_often`, before the 6-hour wait). Unavailable and failed still allow 3 a day. Apply refuses a missing gate and requires result md5 `ee20806e5b0b4bb5bd0b7cd34a0216e4`. Gate md5 of this replacement is `97b3ea265937ab546da9b0474423c093`. **SQL first, then deploy; never the function alone** (the function alone, on the #672 gate, can sign in 96 times a day and save nothing). Rollback file `tech-checks/docs/db-changes/20261203_mhelp_auto_reconnect_limits_rollback_NOT_APPLIED.sql` is run only after the v1 loader is redeployed. Do not re-run go-live step 1 (`create function` already exists).
- **2026-12-03** — mHelpDesk auto reconnect: **#672 is live** (merge `2a0ca4d7`, function v1, cron job 17). QA: the live gate counts only `sign_in_refused`, and the loader comment "pinned to a reviewed commit" is wrong (`c26fea5` is not the merge). Replacement `tech-checks/docs/db-changes/20261203_mhelp_auto_reconnect_limits_NOT_APPLIED.sql` is **NOT APPLIED** (not a `supabase/migrations` file; that folder is pinned): every opened attempt counts, max 3 per rolling 24h and per Central day and per token revision, backoff 10 min then 1 h then 4 h, 6 h after a refusal on that revision; new `cos_mhelp_auto_reconnect_still_current` (service_role) is the reauthorize check and throws 403 when the attempt is not the newest, still `started`, and under 3 minutes old. Do not deploy or change cron until the owner repins or bundles to the reviewed merge and records the hash. Record `tech-checks/docs/db-changes/20261203_mhelp_auto_reconnect.md`.
- **2026-12-03** — **Board Cameras tab, full IPs on the card** (merged on James's "go" 3 Dec; James: Camera Health should not just open the Fleet map; "I don't even see the current IP address and ports"; chose full IP for him and IT). `boardApp.ts`: new **Cameras** tab (`viewCams`/`tabCams`, `drawCams`): one row per camera from `S.dev`, IP:port, inside `192.168.10.<port/100>`, Web/HTTPS, Copy; Avigilon units one line. The side menu's Camera Health opens it: `CosBoardLanding` passes `startView:'cams'` on `#camera-health` and calls the board's new `showView` on `hashchange` (the board itself must not read `location.hash`, see `cos-board-source`). Card: `ipCard` is the full IP (no more Show IP), "Unit IP" line and each camera's IP:port in Cameras on this unit; Changes shows full IPs. **Printed IT sheets keep last digits only.** Tests updated: tab list, `Unit IP`, link count 12, `['Copy','Copy IP']`; new Cameras tab test. `operations/dist` rebuilt.
- **2026-12-03** — **TV board takes turns between four screens** (PR #681; James's go on the plan, then "go" on the pictures, merged 3 Dec ~16:25 UTC before the long `verify` run finished). `src/cosBoard/boardApp.ts`: Helios power, Recons, Down units, Field totals (`TV_SCREENS`), each with its own list and a map of that screen's units only (`M.only`, cleared on leaving the TV board; `M.names` prints pin names when 20 or fewer). A visible **Screens** button (`#tvScreens`, panel `#tvSet`, footer `#tvScr`) ticks screens on or off, orders them and sets seconds per screen (5 to 300); saved on that screen only in localStorage `cos-tv-screens`. A screen with nothing on it is skipped. Display only: counts and rows come from the board's own units, no new read, no database, cron or function change. `operations/dist` rebuilt; `tv-board.browser.spec.mjs` and `cos-board-source.test.mjs` updated (their pins on `TV.rows=` and Escape moved). A next edit to the TV board must keep `tvShow()` as the one place a screen is drawn.
- **2026-12-03** — **COS style kit** (PR #679, James's go on the before/after, merged 3 Dec ~16:10 UTC on his "go" before the long `verify` run finished and before Vision's review). Looks only. Board counts in two labelled rows (`COS_BOARD_THEME_CSS` in `cosTheme.ts`, `#cosb` rules so they beat `RESPONSIVE_BOARD_CSS`): camera status on top, In Field moved into the Equipment row (`#shoprow::before` is the "Equipment" label); desk `--count-height` 78px so the list keeps 250px. Unit card Check this unit now is the gold button. Team cards and plain-word readiness (`teamReadiness.ts`). Side menu: `approvedSelectedArea(active,!mobile)` lights only an Owner shortcut, not Fleet too. Test `cos-board-landing` 1245 expects `fieldBelow`. A later change to the board counts' layout must update that test. `operations/dist` rebuilt.
- **2026-12-03** — Tech Check: **ALPHA 010 off both lists; IT's check-in card uses the picker's name.** (1) 15:48 UTC, James ("alpha 010 is not a unit anymore"), migration `techcheck_mhelp_follow_unreadable_v1`: `public.cos_mhelp_follow_apply_v1` (anchored edit, md5 now `b0a611df…`) flags a Tech Check name it cannot read as `on_mhelp = false` (was null). Only `helios:010` "ALPHA 010" is affected; `equipment_master` untouched. Both lists are now 924 rows. (2) Screen: `ticketfree-returns/host.js` prints the picker's name on the return card; `index.html` loads `service-basics-host.js?v=returns-names-v1` (was `truck-draft-v1`; test pin updated), which imports `ticketfree-returns/host.js?v=names-20261203`. Known, not changed: mHelp's Stand category (ST 0xx) is filed under family `Solar Stand 72` with SOLAR STAND 0xx; James says they are different units. Record `tech-checks/docs/db-changes/20261203_techcheck_mhelp_follow.md`.
- **2026-12-03** — Tech Check: **Service's returns picker shows mHelp's own unit name** (15:45 UTC, James's go; migration `techcheck_returns_picker_names_v1`). New `app_private.techcheck_equipment_display_name_v1(key, family, tag, label)`; `app_private.techcheck_ticketfree_context_v1` (anchored edit, md5 `434e00d6…` → `454dad20…`) uses it for each picker row's `name`: mHelp's name, with family + number in brackets when the name lacks them ("RSU 012 (CAMV 12)"). 29 names no longer show twice. Display only; same keys, `equipment_master` untouched. A later replace of that function must keep the call and the mHelp condition. IT's check-in card still prints family + number. Record and rollback in `tech-checks/docs/db-changes/20261203_techcheck_mhelp_follow.md`.
- **2026-12-03** — Tech Check: **Service's returns picker leaves out rows mHelp does not list** (15:40 UTC, James's go; migration `techcheck_mhelp_follow_hide_returns_v1`). `app_private.techcheck_ticketfree_context_v1` (anchored edit, md5 `5998958f…` → `434e00d6…`): its `equipment` list skips a row flagged `on_mhelp = false` (1149 → 925); `truck`, `returns` and `equipment_master` are untouched. A later replace of that function must keep the condition. Found, not changed: 29 names show twice in that picker (it prints family + number). Record and rollback in `tech-checks/docs/db-changes/20261203_techcheck_mhelp_follow.md`.
- **2026-12-03** — Tech Check: **rows mHelp does not list are left off IT's Check Out list** (15:36 UTC, James's go; migration `techcheck_mhelp_follow_hide_v1`). `app_private.techcheck_transfer_context_core_v1` (anchored edit, md5 `0c9536b4…` → `0cf0d00b…`) skips an equipment row flagged `on_mhelp = false` in `app_private.techcheck_equipment_mhelp` (224 old 2026-tracker rows; list 1149 → 925, 280 offered as before). **`equipment_master` is not changed**, so the camera check sees what it saw; a row returns by itself when mHelp lists its name. The held `operations/transfer-placement-review/wiring.sql` replaces this function on the old md5 and must carry that line. Record and rollback in `tech-checks/docs/db-changes/20261203_techcheck_mhelp_follow.md`.
- **2026-12-03** — Tech Check: **Check Out list follows mHelp, live** (15:02 UTC, James: "GO AND YES"; migration `techcheck_mhelp_follow_v1`). New cron jobs **18** `cos-mhelp-follow-fire` (`14,44`) and **19** `cos-mhelp-follow-apply` (`16,46`): read Operations `cos-mhelp-field-list`, refresh `app_private.cos_mhelp_field_list`, and **write `equipment_master.tracker_state`** to match mHelp (retired rows never; a run that would move over 40 units is held). So a Sniper / CAM V that mHelp moves to Field joins the camera sweep and one moved to Shop leaves it; every move is in `app_private.cos_mhelp_follow_log`. `app_private.techcheck_transfer_custody_hold_v1` (anchored edit, md5 now `e679437a…`) also holds a unit mHelp marks DO NOT USE / MISSING or does not list (`app_private.techcheck_equipment_mhelp`); a later replace must keep those two lines. First run: 8 placements, 1 unit added, no Sniper or CAM V moved; Check Out list 422 → 280. Record and rollback `tech-checks/docs/db-changes/20261203_techcheck_mhelp_follow.md`.
- **2026-12-03** — mHelpDesk **auto reconnect is live** (James: "go live", 14:50 UTC). Operations function `cos-mhelp-auto-reconnect` v1 (a loader pinned to `c26fea5`, source `tech-checks/supabase/functions/cos-mhelp-auto-reconnect/`), Operations migration `cos_mhelp_auto_reconnect_limiter_20261203` (`cos_mhelp_placement_private.auto_reconnect_attempts`, `public.cos_mhelp_auto_reconnect_gate` / `_result`, service_role), and Tech Check **cron job 17** at `2,17,32,47` (that slot is now taken). Every 15 min, only when the saved key was rejected, it signs in with James's saved mHelpDesk user name and password (Operations secrets `COS_MHELP_LOGIN_USERNAME` / `COS_MHELP_LOGIN_PASSWORD`, never read or printed by anyone) and saves through the existing `reconnect` path. The live gate stops after three refused sign-ins on one token revision and does not count other outcomes; that hole is the NOT APPLIED replacement in the newest log line. It imports the shared `cos-operations-pages/mhelpTokenRuntime.ts` / `mhelpTokenSession.ts` at the pinned commit, so a change to `cos_mhelp_token_session` or the renewal guard contract must be checked against it, and a new pin deployed. First call answered connected, login saved. A real sign-in is **not yet proven**; it first runs at the next rejection. Record and rollback `tech-checks/docs/db-changes/20261203_mhelp_auto_reconnect.md`.

- **2026-12-03** — mHelpDesk sign-in with a user name and password is **open to COS's client** (checked 13:33 UTC, nothing built). One `password`-grant request with a made-up user answered 400 `invalid_grant`, not `unauthorized_client` (which is what `client_credentials` got), so the grant itself is allowed; no real account was used and nothing was issued. Also measured: on every one of the last 6 rejections mHelp reads kept working until the minute COS's own renewal was refused, so only the refresh token is cancelled, never the access token. This corrects the line below: the refresh pair is not the only way in. An automatic reconnect (password sign-in, then the existing `reconnect_claim` / `reconnect_commit` path) is possible but **not built**: it needs James's decision to store an mHelpDesk password as an Operations secret. Probe function `cos-mhelp-key-signin-probe-20261203` is a 410 stub again (v4).

- **2026-12-03** — **Tech Check home is big tiles** (James: big tiles, easy ways). `start-here/host.js` builds `.sh-tile` buttons (`data-sh-tile`), two across, with a number when something waits. The numbers come from reads that already exist: the handoff desk now sends `techcheck:handoffs-read` after each load (and answers `techcheck:handoffs-ask`), and the older launch buttons' own counts are mirrored. While the tiles are on the page, CSS hides the buttons that did the same jobs (`.cos-ticketfree-launch`, the desk's `.tc-actions` and home heading, Service `[data-cos-my-truck]` / `[data-cos-ticketfree-returns]`); they stay in the page because the tiles press them, so do not remove them. IT gets **Cancel this handoff** (`data-tc-cancel`, icon `cancelHandoff`); the Check Out list refuses a unit whose name says DO NOT USE. `index.html` loads `start-here/host.js?v=sh-tiles-v1`. Overlaps open #661 (Service home) in `start-here/`. **Applied 2026-12-03 13:20 UTC (James's go), migration `techcheck_handoff_loopholes_v1`:** `database-maintenance/techcheck-handoff-loopholes-v1.sql`. `app_private.techcheck_handoff_covering_v1` (anchored on md5 `596b…`, now `1d7c40ba…`) stops covering a unit once the tech has a ticket-free return or swap for it, so it needs a new handoff; new trigger `techcheck_transfer_checkin_release_v1` on `app_private.techcheck_transfers` frees a unit when a check-in passes (`returned_review`). A later replace of `covering_v1` must keep `left_truck`. After: 0 truck units lost cover, handoff check all clear, watchdog `ok`. Record and rollback `tech-checks/docs/db-changes/20261203_techcheck_handoff_loopholes.md`. No cron or edge change.
- **2026-12-03** — mHelpDesk key-only sign-in **tested and refused** (James's go, 13:03 UTC). `login.mhelpdesk.com` lists `client_credentials`, but one request with COS's own client and scope `mhdapi` answered 400 `unauthorized_client`, so COS cannot sign in on its API key and secret alone; the refresh-token pair stays the only way in. Do not build a `client_credentials` fallback and do not re-test. The check ran from a one-off Operations function `cos-mhelp-key-signin-probe-20261203` (verify_jwt off, one-time key), now **v2, a 410 stub**; it can be deleted from the dashboard. mHelp token store, cron and every other function untouched. The drops (11 `invalid_grant` since 29 Oct, see `cos_mhelp_placement_private.rejected_refresh_grant`) are not caused by COS: one store, one leased renewal. What is left is a mHelpDesk login only COS uses.

- **2026-12-03** — Tech Check: **router alerts skip short drops on a repeat dropper, live** (12:19 UTC, James: "Proceed with the recommended fixes"). New `public.cos_router_repeat_dropper_v1(serial, since)` (service_role; a completed 2-5 pull offline spell in the 48 h before); `cos_router_down_alerts_v1` (anchored edit, live md5 now `141286e0…`) alerts such a router on its 6th offline pull (about 3 h), every other router on the 2nd as before. Last 6 days replayed: 53 down alerts → 33. The CASE in that IF must stay in parentheses (PL/pgSQL ends the condition at the first top-level THEN). A later replace of `cos_router_down_alerts_v1` must keep that line and the mHelp / camera-check / Watchful calls. No cron, audit or edge change. Record and rollback `tech-checks/docs/db-changes/20261203_router_repeat_dropper_alerts.sql`.
- **2026-12-03** — Found, **nothing changed**: `cos-operations-pages` calls Tech Check `cos-exact-product-tcp/tracker-endpoint-read` on every saved-board build and gets 503 every time (264 of 264 in 24 h; also on 29 Nov). `cos_tracker_endpoint_private.receipts` has had no row since 3 Nov and none for the current generation, so the prototype has nothing to return; the caller swallows the error and shows no tracker endpoints. Each call still runs `cos_tracker_endpoint_claims_v1` (reads all of `camera_inventory_audit` and the probe history). Fix when `cos-operations-pages` next deploys: `trackerEndpointReadEnabled:false` in the `Deno.serve(createOperationsHandler({...}))` line.

- **2026-12-02** — Camera card shortcuts are `card-jump` buttons. Fix record shows only when `S.can===true`, so it stays hidden for a person who may not edit and when saved hand fixes could not be read. Those shortcuts only scroll. `operations/dist` rebuilt. No database, cron, or function change.
- **2026-11-30** — An offline camera with no camera list takes its own health-row last-online time. It does not borrow the unit's newest connection. No time stays blank. `operations/dist` rebuilt.
- **2026-11-30** — COS Board last seen counts only a connection: Star4Live or Reconeyez `lastOnlineAt` (VCC accepted if a row says so; the live read does not), else a successful port probe or an online direct check. An offline `observedAt` is a separate "Last reading (offline)" line. Age uses the feed clock. `operations/dist` rebuilt. No database, cron, or function change.
- **2026-11-30** — Live-step runbook only, still not applied. Battery rollback is the 28 Nov function (md5 `9fe3ccd9a20f505f6769970cc7229e3a`); both APPLYs refuse any other live md5. The Watchful count is one new run, and that manual run is a separate write. v29 stays prepared. `tech-checks/docs/db-changes/20261130_live_steps_runbook.md`.
- **2026-11-30** — Prepared, not applied: Watchful `ws_signal_daily_check` treats cameras on an A or D unit as Unknown (`docs/db-changes/20261130_ws_signal_daily_unknown_cameras.sql`); Helios `battery_health_refresh` skips a gapped night and will not delete a saved night whose 19:00 has aged out of the 8-day history, so the one-time refresh is a midday job (`20261130_cos_vrm_battery_health_gaps.sql`). Camera status v29 (`recon-offline-limit-v29`) is prepared against live v28 and is not deployed; the pin stays v28. The 7 AM daily-check cron stays off. `operations/dist` rebuilt for the Unknown battery and stale-power copy.
- **2026-11-30** — Operations `dist` republished so the Helios power panel fits a two-up card at 1024px. Layout only (`vrm.css`). No database, cron, or edge change.
- **2026-11-29** — Watchful setup check opens for sure (James: More item did nothing). `src/watchfulSetupDoor.ts` posts `COS_WATCHFUL_OPEN` to parent and top; `watchful-setup/host.js` waits up to 10 s for the signed-in account, opens the panel and answers `COS_WATCHFUL_OPENED`; with no answer in 2.5 s the app opens `tech-checks/index.html?watchful=1`, which opens it on load and clears the address. **IT phone**: the button now sits under the two IT view buttons in `#cosITDailyHost` (before, it was in `#wlItHome`, which the daily screen hides). `host.js?v=ws-v5`; `operations/dist` rebuilt.
- **2026-11-29** — Owner's Watchful setup check: the floating button (#643) is **gone** (James: not over the Board). It is now the first item in **More > In use** (`approvedToolGroups`), which posts `{type:'COS_WATCHFUL_OPEN'}` to the Tech Check page (`src/watchfulSetupDoor.ts`); `watchful-setup/host.js` opens the panel on that message (same origin, signed-in Owner/IT/Service only). It also stays under the Tech Check page header. `host.js?v=ws-v4`, `style.css?v=ws-v5`; `operations/dist` rebuilt. Adding a More item that is not a workspace? Route it in `OperationsAreas`' `navigate` the same way.
- **2026-11-29** — Owner's **Watchful setup check** button now floats on every Owner screen (COS Board / Fleet frame included), centred above the bottom bar (`.ws-launch-float`, appended to `body`), instead of under the Tech Check page header that the Operations frame covers. James: "right center somewhere I can see it". IT and Service keep theirs on their homes. `host.js?v=ws-v3`, `style.css?v=ws-v4`. A new floating control near the bottom bar? Keep clear of this one.
- **2026-11-29** — `index.html` loads `watchful-setup/host.js?v=ws-v2` (was `ws-v1`): #638 changed `host.js` without bumping it, so phones kept the v1 screens (no Office tools or Settings). Test pin in `company-host-dark.test.mjs` updated with it. Changing `host.js` again? Bump this `?v=`.
- **2026-11-29** — Tech Check: **Watchful signal setup r5 live** (James's go, ~19:10 CT; screens from #638). `watchful-signal-check-v2.sql` applied as three migrations `watchful_signal_check_v2_{40,50,60}_*`: Signal Jobs (trigger + mHelp ticket), step-7 records, walk-test alert IDs, proof checks, a Live gate trigger on `app_private.ws_installs`, the Daily Signal Check and allowlisted imports; it **replaced** v1's `ws_submit_blockers`, `ws_camera_last_item_done`, `ws_file_ok`, `ws_status_text`, `public.ws_import_v1` and view `ws_walk_test_status`. A later change to any of those must start from the v2 text. The Watchful button shows only while `ws_signal_jobs_v1` answers. No audit row, cron job or edge function; watchdog `ok`. Record and rollback `tech-checks/docs/db-changes/20261129_watchful_signal_check_v2.md`.
- **2026-11-29** — IT board's **Tech Check tab** now switches the IT page to Check out / Check in (it-daily-host answers `COS_OPERATIONS_NAVIGATE` route `it`; before, it sat on "Opening your IT tech checks…"). `index.html` versions bumped so phones load it: `it-daily-host.js?v=it-tech-check-tab-20261129`, `start-here/host.js?v=sh-v2` (imports `cos-look/service.js?v=cl-v2`). Changing one of these files that phones must see at once? Bump its `?v=` here and in `company-host-dark.test.mjs`.
- **2026-11-29** — **COS look, IT phone home and handoff screens** (James's go). New `tech-checks/cos-look/desk.css` (loaded by `cos-look/service.js`): the handoff desk (`.tc-transfer`, IT and Service), the IT phone's two view buttons and the opening panel go graphite/champagne; Next, Sign and the main card buttons are the gold COS button. Icons by data attribute (`data-tc-checkout/-return/-checkin/-receive/-purpose/-reload/-photo`, `data-cos-it-view`) in `COS_BUTTON_ICONS`; new icons `map`, `refresh`. Status boxes keep their colours. Adding a handoff button? Give it a data attribute and an icon entry, no emoji.
- **2026-11-29** — **COS look, Tech Check Service home** (James: no generic icons; COS and Tech Check one program). New `tech-checks/cos-look/`: `icons.js` (custom COS line icons, 24 grid, 1.8 stroke, the COS app's style; never emoji) and `service.js` + `service.css`, loaded by `start-here/host.js`. `service.js` puts an icon on each known Service button by selector (`[data-wl-service-*]`, `[data-cos-my-truck]`, `[data-cos-ticketfree-returns]`, `[data-cos-watchful-setup]`) and strips a leading emoji; the CSS makes the home graphite/champagne. Selectors start `html body #appView #view-svc #wlSvcHome` because the home forces buttons red at two-id strength. Adding a Service button? Give it a data attribute and an entry in `COS_BUTTON_ICONS`, no emoji.
- **2026-11-29** — Operations cron job 4 `cos-vrm-battery-health` moved `17 13 * * *` → `17 18 * * *` (12:17 PM Central): the refresh only counts a night once noon has passed, so the morning run was a day behind. Record `tech-checks/docs/db-changes/20261129_cos_vrm_battery_health_noon.sql`.
- **2026-11-28** — Tech Check: **Watchful 7 AM message live** (James's go, 19:52 CT). `public.ws_morning_alerts_v1` / `_safe_v1` (service_role), state `app_private.ws_morning_watch`; `cos_router_down_alerts_v1` (anchored edit) appends `ws_morning_alerts_safe_v1()` after `cos_sweep_watchdog_alerts_safe_v1()` on both answers, so job 16 pushes it once a day after 07:00 CT, only when there is something to act on. A later replace of `cos_router_down_alerts_v1` must keep that call. No cron or edge change. Record and rollback `tech-checks/docs/db-changes/20261128_watchful_morning_message.md`.
- **2026-11-28** — Tech Check: Watchful setup check gets 4 more camera models (James's go, 18:00 CT): ALI-PB50-UAI-D, ALI-FB81-LUA-D, ALI-NR080F-1, ALI-HR040F-1, each with a checklist borrowed from its closest model, all UNCONFIRMED. Only `ws_*` rows; no audit row, watchdog `ok`. Record and rollback `tech-checks/docs/db-changes/20261128_watchful_setup_more_models.md`.
- **2026-11-28** — **Parked** (James): units on mHelp's sticky `api_equipment_label_changed` hold (10 Products; only Sniper 318 loses monitoring). Nothing changed. Why it never clears and what a fix needs: `tech-checks/docs/mhelp-rename-hold-handoff-20261128.md`.
- **2026-11-28** — Tech Check: the camera sweep runs in edge region **us-east-1** (16:33 CT, James's
  go). Cron job 2 and `cos_check_now_v1`'s sweep call send `x-region: us-east-1`; shards follow.
  Why: every "checker refused" dip came from us-east-2 workers egressing on 77.113.x / 77.114.x (40 of
  40 runs refused; AWS addresses 0 of 388); a manual us-east-1 run in a dip published 38 of 45. Same
  function v104, schedule and body. A later edit of job 2 or `cos_check_now_v1` must keep the header.
  Record and rollback `tech-checks/docs/db-changes/20261128_camera_sweep_us_east_1.sql`.
- **2026-11-28** — Boards count tiles (James's go): on a phone the tiles go two to a row and each tile's line under the number spans the tile (it sat in the 13px icon column). `cosThemeApp.css`, scoped to `.cos-daily-board .cos-fleet-counts-only`; layout only.
- **2026-11-28** — `camera_devices` row 609 `SNIPER 318`: `do_not_use` → null, `mhelp_product_id` → `1832148` (James's go;
  he cleared DO NOT USE in mHelp). One row, no audit row, watchdog `ok`. Still held for `identity_mismatch` until the 2027
  tracker drops "- DO NOT USE" from its name. Record and rollback `tech-checks/docs/db-changes/20261128_sniper318_check_back_on.md`.
- **2026-11-28** — **Board asks the saved board to rebuild** (James: "I need this to work"). Live `cos-operations-pages` v170
  answers `features.durableFleetBoard: true`, so every app reads the **saved board** (`cos_fleet_board_private.runs`), not
  `/api/field-map` (repo `main` says `false`: the deployed bundle differs). Runs start only when an app POSTs
  `/api/fleet-saved-board/refresh`; none did after the 10:51 failures (mHelp down 9:50-11:51), so the board kept the 10:29 run
  and mHelp's 9:50 read all afternoon. Now the COS Board's Refresh, and its own old-copy check, POST that refresh (FleetDashboard
  `refreshInventory`). Check runs with: `select started_at,state,error_code from cos_fleet_board_private.runs order by 1 desc`.
- **2026-11-28** — **Board re-reads mHelp** (James's go). A phone left open kept the 9:05 mHelp list all afternoon and the
  board said "not read since 9:50, reconnect" while mHelp was fine. Now `CosBoardLanding` gets `refreshInventory` (Fleet's
  `readMap(true)`): Refresh calls it, and the board calls it itself when its copy's `lastApiReadAt` is over 25 min old (at most
  every 10 min). The red box says when mHelp was last read and only sends you to reconnect if it stays after Refresh.
  Also: new test layer `tests/cos-look-source.mjs` + `cos-look-preservation.json` records the look's `App.tsx` imports and this
  `FleetDashboard.tsx` prop, innermost in the four preservation chains; it fixes the unit `verify` failures #607/#615 added.
  A next edit to `App.tsx` or `FleetDashboard.tsx` must add its own layer (or update this one's candidate blob).
- **2026-11-28** — Operations: MPPT load output tracked (James's go, migration `cos_vrm_mppt_load_output`). `public.cos_vrm_mppt_save` (anchored edit) now also keeps `/Load/State`, `/Load/I`, `/Mode`, `/DeviceOffReason`; `cos-vrm-mppt-sync` **v2** reads them (read only at Victron; still no writes there). Source of truth `tech-checks/operations/db/20261125_cos_vrm_mppt_readings.sql` updated to match. Purpose: learn whether the DD3 load output feeds the cameras before any remote restart. Record and rollback: `tech-checks/docs/db-changes/20261128_cos_vrm_mppt_load_output.sql`.
- **2026-11-28** — **COS look, Fleet screens** (James's go). New `tech-checks/operations/src/cosThemeFleet.css`, imported after
  `cosThemeApp.css`: Map / Fleet health / Camera status tabs, gold Refresh, graphite cards and to-do cards. Left as they were on
  purpose: status colours, source warnings, "In Shop" tag, the map and its pin controls, `.cos-fleet-unit-row`. The Fleet
  tests pin `.cos-fleet-stat` with no gradient and `.cos-fleet-refresh` text `rgb(18,26,38)`; the file keeps both.
- **2026-11-28** — **COS look, app screens** (James's go). New `tech-checks/operations/src/cosThemeApp.css`, imported last-but-one
  in `App.tsx`: dark mode only, everything scoped under `#root#root .operations-shell`, built from the same `--cos-*` values.
  Panels graphite, main panel buttons gold, tool links graphite with gold titles (Tech Check, More, InHand Routers). The
  Victron workspace is excluded (it already has the look). Status colours, the red COS mark and red bottom bar unchanged.
  Not yet: older Fleet health / Map / Camera status tabs, Team. Restyling a screen? Add to that file, not new colours.
- **2026-11-28** — Operations: Helios battery health trend (James's go, applied ~17:50 UTC, migration
  `cos_vrm_battery_health`). New `cos_vrm_private.battery_health_nights` (one row per Helios per completed night:
  energy out after dark over the charge it took = capacity Wh; kept 400 days), `cos_vrm_private.battery_health_refresh()`
  and `public.cos_vrm_battery_health_read()` (service_role only). New Operations **cron job `cos-vrm-battery-health`**
  at `17 13 * * *` (free minute; jobs 1-3 unchanged). Backfilled 35 nights, 12 units, 2756-3178 Wh. Only reads
  `power_history`; the Victron sync is unchanged. `cos-vrm-mppt-read` **v3** adds `health` to its answer (an extra:
  if it cannot be read, readings still go out). Record and rollback: `tech-checks/docs/db-changes/20261128_cos_vrm_battery_health.sql`.
- **2026-11-28** — **COS look** (James: "I want this theme on my entire program"). New `tech-checks/operations/src/cosTheme.ts`:
  `COS_THEME_VARS` (champagne `--cos-lux`, graphite `--cos-card`, gold main button) is the one source of the look;
  `COS_BOARD_THEME_CSS` is appended last in the board's shadow style (`boardApp.ts`). Only looks change. Status colours
  (`--up/--warn/--down/--unk`) are never touched; champagne is chrome, never a status. Next: Tech Check, Team, More, Fleet,
  each from these values. Restyling a screen? Use the `--cos-*` values, not new colours.
- **2026-11-28** — Tech Check: **Watchful setup check** (James's spec of 11/27; **applied ~15:55 UTC**, James's go; screens publish when PR #603 merges). New
  `app_private.ws_*` tables, `public.ws_*_v1` functions, private bucket `techcheck-watchful-setup` and its two
  `storage.objects` policies, in `tech-checks/database-maintenance/watchful-setup-check-v1.sql` (built from
  `tech-checks/watchful-setup/sql/`; rollback file beside it). No existing object, cron job or edge function changed;
  no `camera_inventory_audit` row or action value; `camera_devices` is only read. Screens in `tech-checks/watchful-setup/`
  loaded from `index.html`; the button shows only once `ws_home_v1` answers. Migrations `watchful_setup_check_v1` (the
  file, SHA-256-checked) and `watchful_setup_unit_labels_v1`. Record: `tech-checks/docs/db-changes/20261128_watchful_setup_check.md`.
- **2026-11-28** — Tech Check: routers matched to units (James's go). 17 hand A# links in `cos_mhelp_unit_link`, and
  5 `camera_unit_routers.unit_key` renames to the unit's own spelling (ids 91, 116, 124, 126, 190) plus SOLARSPOTTER 310's
  A#. Unplaced router rows 30 → 8. No audit row. Record `tech-checks/docs/db-changes/20261127_router_units_matched.md`.
- **2026-11-27** — Tech Check: `app_private.cos_router_swaps_compute()` now lists an unlinked router that is online
  in an InHand pull from the last 2 hours (`observed_at`), not by `last_seen` (InHand's last *connect* time). Spotter
  265's swap is listed again; not applied. Record in `tech-checks/docs/db-changes/20261127_router_swap_seen_fix.md`.
- **2026-11-28** — Board: **Not monitored** state (`src/cosBoard/boardApp.ts`, James's go). A field unit from mHelp with
  no camera feed reads `nm` (not Unknown) when it is a Wall-E (the stand a Recon goes on) or one of the witness Spotters
  052 / 088 (A# 1713914 / 2036036, `WITNESS_PIDS`). It counts in the field, sits on the map at its mHelp site, is left out
  of Down/Issues/Unknown/Up and of the punch list's "Field, no camera feed". Sniper 318 is held by mHelp's own DO NOT USE
  mark (lifecycle `DO_NOT_USE` → `existing_source_hold`); left for James to clear in mHelp, nothing changed in COS.
- **2026-11-28** — **Deployed both** (James's go, ~05:44 UTC). (1) Operations `cos-sheets-placement-publish`
  **v25 `00013c1e`**: loader pinned to `c1733c1`, `tech-checks/docs/endpoint-source-inventory-grace-20261127/source/serve.ts`
  (24 h mHelp inventory grace + a lone `customer_mismatch` no longer holds). Next sweep published 38 of 44 (was 34):
  SNIPER 328 and 2-348 online, 227 and 2-347 first miss. Rollback: the v24 loader in that README. A next change to this
  function must start from that source. (2) `cos-unit-camera-status/recon-window-v27` (run 46113656334): live now
  **v28 `e1fd4e2f`** (pins updated). Rollback `rollback-to-v27-entry`. A next patch to this function must start from v28.
- **2026-11-27** — Tech Check: camera-check stopped alert **live** (18:45 CT, James's go; first run
  quiet, state seeded `ok`). `public.cos_sweep_watchdog_alerts_v1()` (+ `_safe_v1`, state in
  `app_private.sweep_watchdog_alert_watch`) reads the watchdog log and alerts Owner + IT when two
  checks in a row are `alarm` (an unknown audit action alerts at once), repeats every 6 h, and says
  when it is back. Pushed by job 16: appended to `cos_router_down_alerts_v1`'s `alerts` after the
  mHelp login alert, also on its "no fresh InHand pull" early return (which now also carries the
  mHelp login alert). Record and rollback in
  `tech-checks/docs/db-changes/20261127_sweep_watchdog_alert.sql`.
- **2026-11-27** — Unknowns on the board (**prepared, not deployed**; each deploy needs James's go).
  (1) Same pending `cos-sheets-placement-publish` source as the 24 h grace below: `/endpoint-source` drops a
  lone `customer_mismatch` review reason, so SNIPER 227 / 328 / 2-347 / 2-348 are checked again.
  (2) `cos-unit-camera-status/recon-window-v27` (starts from live v27 `81a7a8a5`): a Recon Online report
  counts 6 h (was 45 min); a detector whose last report was Offline and went quiet reads Down with when it
  was last heard (was Not verified), only while the Reconeyez feed is current. Source
  `tech-checks/operations/shared/otherUnitStatus.ts`; v28 record `cos-unit-camera-status-v28-entry`;
  rollback `rollback-to-v27-entry`. If another patch to this function deploys first, rebuild this one.
- **2026-11-27** — Tech Check: mHelp alert (applied 21:58 UTC). `cos_router_down_alerts_v1` (anchored edit)
  now appends `cos_mhelp_auth_alerts_safe_v1()` to its alerts, so job 16 pushes "mHelpDesk needs reconnecting"
  (from the `COS_MHELP_RENEWAL_STATUS_V1` answer of job 10 in `net._http_response`) and "reconnected". State in
  `app_private.mhelp_auth_watch`. A later replace of `cos_router_down_alerts_v1` must keep that call. Board: red
  line when mHelp's read is over 50 min old. Record in `tech-checks/docs/db-changes/20261127_mhelp_auth_alert.md`.
- **2026-11-27** — Camera checks keep the last good mHelp inventory for 24 h (**prepared, not
  deployed**; needs James's go). Operations `cos-sheets-placement-publish` (live v24, loader pinned to
  `d962b03`): `/endpoint-source` accepts an inventory whose last mHelp sync is up to 24 h old (was 45 min),
  adds `inventorySyncedAt`/`inventoryCurrent`, logs when it does. `/camera-snapshot-source` stays 45 min.
  Source and rollback: `tech-checks/docs/endpoint-source-inventory-grace-20261127/`. A next change to
  this function must start from that source once deployed.
- **2026-11-27** — **Refresh runs the camera checks now: live** (James's go, ~22:00 UTC). Tech Check
  `public.cos_check_now_v1()` + `app_private.cos_check_now_log` applied (migration `cos_check_now_v1`,
  text as in `20261127_cos_check_now.sql`); then `cos-unit-camera-status/check-now-v26` deployed: live now
  **v27 `81a7a8a5`** (pins updated, source record `tech-checks/docs/cos-unit-camera-status-v27-entry`).
  A Refresh tap can start the same three calls as cron jobs 2, 4 and 5 (never within 75 s after a
  quarter hour, 20 s before one, or 2 min after another tap). Rollback `rollback-to-v26-entry`, then drop
  the function and table. A next patch to this function must start from v27.
- **2026-11-27** — Refresh runs the camera checks now (**prepared, nothing applied or deployed**;
  each step needs James's go). Order: (1) Tech Check `public.cos_check_now_v1()` and
  `app_private.cos_check_now_log`, `tech-checks/docs/db-changes/20261127_cos_check_now.sql`: Owner
  or approved IT; makes the same three `net.http_post` calls as cron jobs 2, 4 and 5 unless the
  timer's run is under 75 s old or under 20 s away, or one was started under 2 minutes ago. No
  cron job or schedule changes. (2) Operations patch `cos-unit-camera-status/check-now-v26`
  (starts from live v26 `d1136141`): `POST /api/unit-camera-status/check-now`, rollback
  `rollback-to-v26-entry`. The board client (merged with this) calls it on Refresh, waits the
  seconds Tech Check gives, then reads; until both are live the route is missing, Refresh reads
  the saved reading as before and says a live check could not run. If another patch to this
  function deploys first, rebuild this one.
- **2026-11-27** — Tech Check: "power, not router". `inhand_private.router_night_drops`
  (refreshed each alert run by `cos_router_night_drops_refresh_v1`, hooked into
  `cos_router_down_alerts_v1` after the signal record line); `cos_router_down_hint_v1` replaces
  the down alert's fixed advice line; `cos_router_details_v1` adds `nightDrops`. All anchored
  replaces. No audit row, no cron change. Record in
  `tech-checks/docs/db-changes/20261127_router_power_drops.sql`.
- **2026-11-27** — **Sweep not publishing since 08:45 UTC**, cause outside the sweep: mHelpDesk
  rejected the saved authorization at 08:01 (`cos-mhelp-readiness` 409 `reconnect_required`),
  `cos-mhelp-inventory-sync` has returned 503 since 08:05, and from 08:45
  `cos-sheets-placement-publish/endpoint-source` answers 503 `inventory_not_current`, so the
  direct collector holds all 44 Snipers / CAM Vs ("Native source refused" in the sweep log;
  published 0, unverified 44). It clears when someone with the login reconnects mHelpDesk in
  the app; no code change is involved and none should be made to get around it.
- **2026-11-27** — `public.cos_sweep_watchdog_check_v1()` **crashes whenever it has a reason to
  record** (`text[] || 'literal'` → malformed array literal), so it logged nothing through the
  26 Nov refusal or today's hold. Fix **applied** 17:50 UTC (James's go): the four lines now use
  `array_append`; first run recorded `alarm` (0 of 44 fresh). Record
  `tech-checks/docs/db-changes/20261127_sweep_watchdog_reasons_fix.md`.
- **2026-11-27** — Deployed `cos-unit-camera-status/last-direct-check-v25` (#572, 15:20 UTC,
  James's go): live now **v26 `d1136141`** (pins updated). Each IP-checked unit carries
  `directCheck`, so the board's router second witness (`boardData.routerWitness`) is now
  **on**: a Sniper or CAM V whose own check has no current reading may read Up or Down on a
  single fresh InHand report that agrees with what the check last found. Rollback
  `rollback-to-v25-entry` turns it off again. A next patch to this function must start from v26.
- **2026-11-27** — Router as a second witness for Snipers / CAM Vs (board client merged; the
  function patch was **prepared**, now deployed, see above). Operations patch
- **2026-11-27 (later)** — Operations: `public.cos_vrm_placement_read()` now reads the **active mHelp
  upload** (`upload_control` -> `upload_batches.records`), not `census_mhelp_current_coverage`.
  Watch, for everyone: that view is **empty for a while after every mHelp upload** (it waits for the
  address job), so anything reading it sees no units in that window. Record:
  `tech-checks/docs/db-changes/20261127_cos_vrm_placement_read.md`.
- **2026-11-27** — Operations: Helios Field/Shop from mHelp's own list. New read-only
  `public.cos_vrm_placement_read()` (service role only) and `cos-vrm-mppt-read` **v2**, whose answer
  now also carries `placements`. Why: `equipment_units` only holds HELIOS 001-010, so the Victron
  page could not place 011-020. The saved list still decides; mHelp answers only for a Helios the
  saved list has no record of (`withMhelpPlacement`). Watch: if HELIOS 011-020 are ever added to
  `equipment_units`, the saved answer takes over for them. Record and rollback:
  `tech-checks/docs/db-changes/20261127_cos_vrm_placement_read.md`.
- **2026-11-26** — Tech Check: router signal history **live** (#561). New
  `inhand_private.signal_history` (8 days), filled once per pull by
  `public.cos_router_signal_record_v1()`, which `cos_router_down_alerts_v1` now calls first
  (cron job 16; no new job). `public.cos_router_trend_v1(unit)` (service_role) feeds the unit
  card's 7-day chart through `cos-router-details` **v2** (action `trend`). First record: 278
  routers; watchdog `ok`. Record in `tech-checks/docs/db-changes/20261126_router_signal_history.sql`.
- **2026-11-27** — Router as a second witness for Snipers / CAM Vs (**board client merged, inert;
  function patch prepared, not deployed**). Operations patch
  `cos-unit-camera-status/last-direct-check-v25` (starts from live v25 `2927fdeb`) adds
  `directCheck` to each IP-checked unit: what COS's own check last found, when, and whether it
  is a confirmed outage. Status and counts are unchanged. `src/cosBoard/boardData.ts`
  (`routerWitness`): when that check has no current reading, a single InHand live-pull report
  under 45 minutes old and newer than the check may uphold it (last Online + router online =
  Up; confirmed outage + router offline = Down), for at most six hours; anything else stays
  Not verified. The card says when a line is the router's report. Until the patch deploys no
  unit carries `directCheck`, so the board behaves exactly as before. Rollback
  `rollback-to-v25-entry`. If another patch to this function deploys first, rebuild this one.
  Note: the board judges a direct check current for **20 minutes** (`CAMERA_FRESH_MS`), not the
  45 the function uses, so one held or refused sweep already reads Not verified on the board.
- **2026-11-26** — Deployed `camera-health-sweep` **v104** (Tech Check, 18:39 UTC, James's go):
  a one-line loader pinned to `caa6d89`,
  `tech-checks/docs/camera-health-sweep-checker-refused-20261126/source/index.ts` (SHA-256
  `0e85bc0f…`, #567). Three or more endpoints refused on every saved port in one run are held
  as `checker_connection_refused` and keep their previous result; timeouts are written as
  before. Rollback: redeploy the v103 loader (commit `91e8d52`, path in that README). A next
  change to the sweep must start from this source, not from `endpoint-retry-20261110`.
- **2026-11-26** — `camera-health-sweep` (Tech Check) fix was **prepared** (now deployed, see above):
  `tech-checks/docs/camera-health-sweep-checker-refused-20261126/` (recipe against the live
  v103 source). When three or more endpoints in one run answer "Connection refused" on every
  saved port, the collector writes nothing for them (hold reason `checker_connection_refused`,
  previous result kept): that is the worker's own path to the AT&T range, not the units, and
  was 235 of last week's 313 Sniper/CAM V "offline" rows. Timeouts are written as before.
  No audit action, schedule or table changes. Deploying needs James's go.
- **2026-11-26** — Deployed `cos-unit-camera-status/send-to-it-loop-v24` (#564): live now
  **v25 `2927fdeb`** (pins updated). The camera-status read carries `troubleshootReports`,
  and `POST /api/unit-camera-status/troubleshoot-close` closes one (Operations
  `cos_troubleshoot_close_v1`). Rollback `rollback-to-v24-entry`. A next patch to
  this function must start from v25.
- **2026-11-26** — Operations: Send to IT loop. `cos_troubleshoot_private.report_closures`,
  `public.cos_troubleshoot_open_v1` / `cos_troubleshoot_close_v1` (service_role only).
  Operations patch `cos-unit-camera-status/send-to-it-loop-v24` is **prepared, not
  deployed** (starts from live v24). Record in
  `tech-checks/docs/db-changes/20261126_troubleshoot_loop.md`.
- **2026-11-26** — Deployed `cos-unit-camera-status/router-swap-v23` (#560): live now
  **v24 `45576950`** (pins updated). The camera-status read carries `routerSwaps`, and
  `POST /api/unit-camera-status/router-swap` applies one (Tech Check
  `cos_router_swap_apply_v1`). Rollback `rollback-to-v23-entry`. A next patch to
  this function must start from v24.
- **2026-11-26** — Operations: Victron MPPT readings. New `cos_vrm_private.mppt_latest` /
  `mppt_history` / `mppt_paths_seen`, `public.cos_vrm_mppt_targets` / `cos_vrm_mppt_save`
  (service_role only), edge function `cos-vrm-mppt-sync` v1 (main = deployed) and Operations
  cron job 3 at `7,22,37,52`. The fleet sync, `cos_vrm_fleet_finish` and its cron job are
  unchanged; the new reader stands back whenever the fleet sync is busy or failing. Note:
  deployed `cos-vrm-fleet-sync` v11 is **not** what is on `main` (its `vrmPower.ts` is from
  open PR #419, and its `vrmDiscovery.ts` is older than main's). Also `public.cos_vrm_mppt_read`
  (service_role only) and edge function `cos-vrm-mppt-read` v1 (read-only, gated like
  `cos-vrm-history`, which it imports `history.ts` from). Record in
  `tech-checks/docs/db-changes/20261126_cos_vrm_mppt_readings.md`.
- **2026-11-26** — Tech Check: Router swapped. `public.cos_router_swaps_state_v1` /
  `cos_router_swap_apply_v1` (Owner or approved IT) move a unit's router link to a new
  InHand router; writes `ADD_ROUTER_LINK` with before_state `{inhand_serial, swap}` (no
  `id`/`public_ip`; endpoint claims stay complete, tested). Operations patch
  `cos-unit-camera-status/router-swap-v23` is **prepared, not deployed**, rebuilt on
  live v23 after `down-needs-two-misses-v22` deployed first. Record in `tech-checks/docs/db-changes/20261126_router_swaps.md`.
- **2026-11-26** — Deployed `cos-unit-camera-status/down-needs-two-misses-v22` (#557,
  05:31 UTC, James's go): live now **v23 `2efe829a`** (pins updated). A Sniper or CAM V
  whose saved check missed once reads Not verified ("Avigilon check missed once,
  checking again"); the second miss in a row, or a confirmed outage, is Down. Rollback
  `rollback-to-v22-entry`. A next patch to this function must start from v23.
- **2026-11-26** — Tech Check: router-down alert **live** (#554). Cron job **16**
  `cos-router-down-alert` at `11,41` (after the InHand pull at :07/:37) calls the new edge
  function `cos-router-down-alert` → `public.cos_router_down_alerts_v1()`: a field router
  online then offline for two pulls alerts Owner + IT (in-app `camera_health` /
  `camera_recovered`, plus web push). State in `inhand_private.router_watch` /
  `router_alerts`. No audit row. First run seeded 278 routers, 0 alerts; watchdog `ok`.
  Rollback in `tech-checks/docs/db-changes/20261126_router_down_alert.sql`.
- **2026-11-26** — Tech Check: `cos_router_details_v1` trusts InHand's public IP only
  while the router is online (fresh) and no other online router shares it; else the COS
  record. Offline routers keep stale, reassigned IPs in InHand. "IP differs" 6 → 2; no
  COS IP changed. Record in
  `tech-checks/docs/db-changes/20261126_router_details_trust_inhand_ip_only_when_online.md`.
- **2026-11-26** — Operations patch `cos-unit-camera-status/down-needs-two-misses-v22`
  was **prepared** (now deployed, see above) (starts from live v22 `a306656f`). A Sniper or CAM V
  whose saved check missed once reads Not verified ("Avigilon check missed once,
  checking again") instead of Down; the second miss in a row, or a confirmed outage,
  is Down. The read adds `confirmed_outage,consecutive_failures` to its
  `camera_health_current` select; nothing is written. Source:
  `tech-checks/operations/shared/otherUnitStatus.ts`. Rollback `rollback-to-v22-entry`.
  If another patch to this function deploys first, this one must be rebuilt on it.
- **2026-11-25** — Vendor follow-ups (prepared, deploy pending James): Tech Check
  `cos-vendor-requests-v3.sql` (EYE account number per unit in `app_private.vendor_unit_accounts`,
  `vendor_requests.closed_*`, four service_role functions; reads `camera_devices.eyeforce_id`, never
  writes it); `cos-vendor-request` v3 actions `account` / `account_set` / `open` / `close`; Manager
  tab "Waiting on vendor" box and the SIM-rule switch (`operations-host.js` kind `simRequire`). Record
  in `tech-checks/docs/db-changes/20261125_vendor_followups.md`.
- **2026-11-26** — Deployed `cos-unit-camera-status/morning-list-v21` (#549): live now
  **v22 `a306656f`** (pins updated). The camera-status read carries `overnight` (the
  morning list, Owner and approved IT; Tech Check `cos_overnight_v1`). Rollback
  `rollback-to-v21-entry`. A next patch to this function must start from v22.
- **2026-11-25** — Tech Check: morning list. `public.cos_overnight_v1` (Owner or
  approved IT, read only) lists field cameras down, new in 24 h first, with router
  reading, likely cause and IT-sheet line. Operations patch
  `cos-unit-camera-status/morning-list-v21` is **prepared, not deployed** (starts
  from live v21). Record in `tech-checks/docs/db-changes/20261125_morning_list.md`.
- **2026-11-25** — Tech Check: BEFORE INSERT trigger `sim_drawer_require_v1` on
  `app_private.techcheck_transfer_events` and `public.sim_drawer_require_v1(boolean)` (Owner).
  Applied with the rule **off** (`sim_drawer_settings.require_listed=false`); when on, a checkout
  with a SIM not free in the drawer is refused. Do not turn it on without James. Record in
  `tech-checks/docs/db-changes/20261125_sim_drawer_required.md`.
- **2026-11-25** — Vendor emails v2 **live** (#544, 22:46 UTC): Eyeforce account add / unit
  swap are the full CIF form, approved IT may send them, the filled CIF goes as an attachment.
  Tech Check `cos-vendor-requests-v2.sql` applied (actor `fleet`, unit cameras, cron-secret read);
  `cos-vendor-request` **v2 is a pinned entry** (`docs/cos-vendor-request-v2-entry/serve.ts`,
  commit 0537670) — a next change must redeploy with a new pin. New **Operations** function
  `cos-deactivation-log` v1 (verify_jwt off, cron-secret checked by Tech Check) writes the
  cancellation sheet as the COS service account. No audit row. Record in
  `tech-checks/docs/db-changes/20261125_eyeforce_cif_forms.md`.
- **2026-11-25** — New edge function `cos-vendor-request` (Tech Check, v1) and
  `app_private.vendor_requests`: the unit card's "Email a vendor" (SIM cancel to
  Vendera/Simetry, Eyeforce add/remove/swap). Owner only; sends from James's Gmail
  via `TECHCHECK_GOOGLE_*`, IT@ in CC; appends to the deactivation sheet. Record in
  `tech-checks/docs/db-changes/20261125_cos_vendor_requests.md`.
- **2026-11-25** — `camera_devices`: SolarSpotter 029 (3 renamed by serial, old
  029_4 row 158 `deactivated`), Helios 009 (Cam 001/002 swapped) and Solar Spotter
  002 CAM 2 matched to VCC's names. Moved in VCC also lists camera-number
  differences inside a unit. No audit row. Record in
  `tech-checks/docs/db-changes/20261125_ss029_cam_numbers.md`.
- **2026-11-25** — Board, three merged: #517 the maps draw CARTO `dark_all`
  instead of inverting OpenStreetMap light tiles in CSS (all three
  `.leaflet-tile-pane` filters removed — do not add one back, it erases the
  streets); #520 `canonicalCameraUnit` lets a **Recon only** carry a trailing
  site after a space, so all 36 Reconeyez keys like `RII005 - Newmark/Gembler`
  resolve instead of reading "No site on record" at Unknown (the two anchored
  patterns are unchanged, `RII-007-junk` is still nothing, and the durable
  backend `savedFleetBoard.mjs` + preview manifest were repackaged because they
  bundle that parser); #526 the map note now reads "193 of 198 field units on
  the map". Watch: `dist` conflicts on every one of these — `verify` takes ~75
  min while main moves every ~15, so a `dist`-touching PR needs the
  resolve/rebuild/push/merge done in one pass.
- **2026-11-25** — Tech Check: truck standard + extras + tech-to-tech moves
  (`techcheck-truck-extras-v1.sql`). New `app_private.truck_extra_units` /
  `truck_moves` / `truck_standard`, bucket `techcheck-truck-moves`, trigger
  `techcheck_extra_place_guard_v1` on `service_truck_units`. Edits (anchored):
  `techcheck_handoff_covering_v1`, `techcheck_transfer_custody_hold_v1`,
  `techcheck_ticketfree_context_v1`, `submit_techcheck_ticketfree_return_v1` (also
  releases an accepted handoff's hold). A truck "has" = slot + extras. Record in
  `tech-checks/docs/db-changes/20261125_techcheck_truck_extras.md`.
- **2026-11-25** — Deployed `cos-unit-camera-status/vcc-moves-v20` (#537): live now
  **v21 `ac4a0ff3`** (pins updated). The camera-status read carries `vccMoves` for the
  Owner and approved IT, and `POST /api/unit-camera-status/vcc-move` applies one item
  (Tech Check `cos_vcc_move_apply_v1`). Rollback `rollback-to-v20-entry`. A next
  patch to this function must start from v21.
- **2026-11-25** — Tech Check: Moved in VCC. `public.cos_vcc_moves_state_v1` /
  `cos_vcc_move_apply_v1` (Owner or approved IT) list and apply camera records that
  no longer match VCC (moved / new / gone); applies write `camera_devices` one row at
  a time and log to `app_private.cos_vcc_move_log`. No audit row. Operations patch
  `cos-unit-camera-status/vcc-moves-v20` is **prepared, not deployed** (starts
  from live v20). Record in `tech-checks/docs/db-changes/20261125_vcc_moves.md`.
- **2026-11-25** — Tech Check returns: `app_private.techcheck_ticketfree_photos_v1`
  now needs at least one photo (Service send and IT check-in), and
  `techcheck_handoff_gaps_v1` adds `returns_not_checked_in` (Manager tab). Old
  definitions in `app_private.techcheck_returns_evidence_backup_v1`. Record in
  `tech-checks/docs/db-changes/20261125_techcheck_returns_evidence.md`.
- **2026-11-25** — Linked 31 InHand routers to COS units by exact name
  (James approved the list) with `cos_router_link_v1`: 31 `ADD_ROUTER_LINK` rows,
  safe after_state; watchdog `ok` after. 37 left unlinked on purpose. Record in
  `tech-checks/docs/db-changes/20261125_inhand_link_31_routers.md`.
- **2026-11-25** — Deployed `cos-unit-camera-status/a-links-v19` (#525): live now
  **v20 `a9cc477f`** (pins updated). The camera-status read gives a unit with no
  A# its hand-linked A#, and `POST /api/unit-camera-status/link-a` links one
  (Tech Check `cos_mhelp_hand_link_v1`). Rollback `rollback-to-v19-entry`. A
  next patch to this function must start from v20.
- **2026-11-25** — Tech Check: `public.cos_mhelp_hand_link_state_v1` and
  `public.cos_mhelp_hand_link_v1` (A# linked by hand from the unit card; Owner or
  approved IT; writes `app_private.cos_mhelp_unit_link` `decided_by='hand'`, and
  `camera_devices.mhelp_product_id` only for single-camera units). No audit row.
  Operations patch `cos-unit-camera-status/a-links-v19` is **prepared, not
  deployed**; it starts from live v19. Record in
  `tech-checks/docs/db-changes/20261125_mhelp_hand_link_functions.md`.
- **2026-11-25** — `camera_devices`: Spotter 265 matched to VCC (row 275 moved
  from SOLARSPOTTER 253 to SPOTTER 265 as CAM 4 by serial, 3340/3341 renamed,
  new row 3342 for CAM 1, NVR row 384 `deactivated`). Approved by James. No audit
  row. Backup `app_private.camera_devices_265_253_fix_backup_20261125`. Record in
  `tech-checks/docs/db-changes/20261125_spotter265_ss253_camera_records.md`.
- **2026-11-25** — Tech Check: InHand router details (#529). `camera_unit_routers`
  gained `inhand_public_ip`, `inhand_signal`, `inhand_carrier`, `inhand_firmware`,
  `inhand_gps`, `inhand_details_at` (written only by the InHand pull; `router_public_ip`
  untouched); `inhand_private.unmatched_routers`; `cos_inhand_router_status_apply`
  replaced; new `cos_router_details_v1` / `cos_router_link_v1` (service_role only) and
  edge function `cos-router-details` (Owner/IT; Link router writes the existing
  `ADD_ROUTER_LINK` action, same safe after_state). `inhand-router-status-pull` now v6.
  Note: a bare `DELETE` is refused through PostgREST (safeupdate), so use `where true`.
  First pull: 248 updated, 68 unmatched; watchdog `ok`. Record in
  `tech-checks/docs/db-changes/20261125_inhand_router_details_and_link.sql`.
- **2026-11-25** — Linked `SOLARSPOTTER 253` to mHelp A# 2226712 in
  `app_private.cos_mhelp_unit_link` (`decided_by='hand'`, approved by James). No
  audit row; watchdog `ok`. Record in
  `tech-checks/docs/db-changes/20261125_mhelp_link_ss253.md`.
- **2026-11-25** — Tech Check: `submit_techcheck_transfer_v2` also refuses a
  note that says something is still needed unless confirmed (`_note_ready`), and
  `techcheck_transfer_differences_v2` compares SIM lists cleaned. The held
  placement-review package must carry this too. Record in
  `tech-checks/docs/db-changes/20261125_techcheck_handoff_clean_checks.md`.
- **2026-11-25** — Deployed 18:00 UTC (live now **v19 `c434eaf6`**, pins updated): patch
  `cos-unit-camera-status/camera-ports-v18` (from live v18 `3c521a58`, record in
  `tech-checks/docs/cos-unit-camera-status-v18-entry`). The camera query also
  reads `source_metadata->>localIp`, and each camera in `cameraList` carries
  `port` (1400/1500/1600/1700/1900 for 192.168.10.14-17/19); the local address is
  never sent. Rollback `rollback-to-v18-entry`. A next patch must start from v19.
- **2026-11-25** — Operations: `cos_troubleshoot_private.reports` and
  `public.cos_troubleshoot_report_v1` (Send to IT from the unit card; append-only,
  service_role only). Deployed 2026-11-25 17:31 UTC: patch
  `cos-unit-camera-status/troubleshoot-route-v17` added one route to the frozen
  v17 bundle, so live is now **v18 `3c521a58`** (pins updated). Source record
  `tech-checks/docs/cos-unit-camera-status-v17-entry`; rollback
  `rollback-to-v17-entry`. A next patch to this function must start from v18.
  Record in `tech-checks/docs/db-changes/20261125_troubleshoot_reports.md`.
- **2026-11-25** — Linked four more field camera units to their mHelp A#
  in `app_private.cos_mhelp_unit_link` (`decided_by='hand'`, approved by James):
  SOLARSPOTTER 285, SOLARSPOTTER 254, SS HYBRID 298 and
  `RII022 - CityZen_1317HawthorneSt`. Field links now 193 of 200. No
  `camera_inventory_audit` row written, so no new action value and the sweep is
  unaffected; watchdog `ok` afterwards. Record in
  `tech-checks/docs/db-changes/20261125_mhelp_link_four_field_units.md`.
- **2026-11-25** — `operations/dist` republished with the unit-card Troubleshoot
  box (#503), Check it now (#497) and its fixes (#508): Check it now reads the
  verify answer (green only when online), uses the unit's own A# (never a fuzzy
  mHelp match), and the board calls a unit out of power only under 20% battery
  (a Victron alarm alone no longer does). The Pages deploys for 960068a and
  d9acd48 failed on a GitHub 500, not on the build; check the next deploy.
- **2026-11-25** — Tech Check: SIM drawer. AFTER INSERT trigger on
  `app_private.techcheck_transfer_events` and AFTER UPDATE trigger on
  `public.service_truck_sims` keep `app_private.sim_drawer` in step; both
  swallow their own errors. Record in
  `tech-checks/docs/db-changes/20261125_techcheck_sim_drawer.md`.
- **2026-11-25** — Tech Check: `app_private.submit_techcheck_transfer_v2` now
  requires Service to answer every equipment check (Pass/Problem) on a receipt.
  The held `operations/transfer-placement-review/` package replaces this
  function and will abort on md5 drift until it carries the same block. Record
  in `tech-checks/docs/db-changes/20261125_techcheck_service_receipt_checks.md`.
- **2026-11-24** — Operations: added `cos_vrm_private.power_history` and an
  AFTER trigger on `cos_vrm_private.installations` (Victron battery history;
  errors are swallowed and the sync is unchanged), plus the
  `public.cos_vrm_power_history` read (service_role only) and a new edge
  function `cos-vrm-history`. Record in `tech-checks/docs/db-changes/`.
- **2026-11-24** — Tech Check cron: `cos-mhelp-inventory-sync` moved from
  `5,35` to `5,20,35,50`, so a failed mHelp read retries 15 minutes later.
  Record in `tech-checks/docs/db-changes/`.
- **2026-11-24** — Refreshed `equipment_master` from mHelp: 762 → 1148 rows
  (386 added, 118 placements updated, 223 held for review). Fixed
  `cos_equipment_master_refresh` to supply `source_page` and to prove its
  insert during a dry run. Checked afterwards: 0 duplicate sweep keys, and the
  next sweep published 34 of 44 as before. Record in
  `tech-checks/docs/db-changes/`.
- **2026-11-24** — Added `ADD_ROUTER_LINK` to the allow-list in
  `cos_tracker_endpoint_claims_v1` (migration
  `20261124_cos_tracker_endpoint_claims_allow_add_router_link.sql`). Three such
  rows written at 21:10 UTC had stopped the camera sweep publishing for 90
  minutes. The InHand router feature itself was not changed. Added the
  `cos-sweep-watchdog` cron job (15) and
  `app_private.cos_sweep_watchdog_log`.
- **2026-11-24** — Marked 82 stale 2026-tracker Sniper rows `do_not_use` in
  `camera_devices`. Reversible from
  `app_private.camera_devices_stale_2026_tracker_backup_20261124`. The sweep
  does not read `do_not_use`, so this does not affect monitoring.
- **2026-11-24** — Attached mHelp A# (`mhelp_product_id`) to 113 single-camera
  units, taking units with an A# from 97 to 210.
