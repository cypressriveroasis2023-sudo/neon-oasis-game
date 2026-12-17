# 17 Dec 2026: Reset on each camera row of the unit card

James, 6:45 AM CT: "I want there to be a reset button on the camera card somewhere in COS."

## What it is

- **Reset restarts one camera**, the same as the camera's own Restart: off for about 2 minutes, every setting kept.
  It is **not a factory reset** and changes no setting. A factory reset from COS would wipe the camera's address and
  login and take it off the network until someone is on site, so COS does not offer one.
- On the unit card, under **Cameras on this unit**, each camera row has **Reset** below its Web and HTTPS links.
  Two taps (Reset, then Reset now), never a browser dialog. Phone and desktop.
- Shown to **Owner and IT** only, on Star4Live Alibi cameras COS can address (the same camera list Recheck cameras
  uses). Never on a recorder: a recorder restart drops every camera on the unit and stops recording.

## What the server checks before anything is sent

New Tech Check function `cos-camera-restart` (verify_jwt off; checks the caller's own sign-in, as `cos-camera-settings`):

1. The person is an active Owner or IT account.
2. The camera is this unit's, active, an Alibi camera (not `ALI-NR*` / `ALI-HR*`), on its own camera port
   (1400, 1500, 1600 or 1700 from its `192.168.10.14`-`.17` address) of a public unit address, with a serial on record.
3. No firmware update is unfinished on it (`public.cos_fw_list_v1`). If the queue cannot be read, nothing is sent.
4. Ten minutes between restarts of one camera, and at most three tries in ten minutes
   (`public.cos_cam_setting_recent_v1`).
5. The try is logged first (`public.cos_cam_setting_log_v1`, setting `reboot`, who asked). No log, no restart.
6. COS signs in (each saved password once, only after a refusal) and the camera must show the serial COS has for it.

Then one `PUT /LAPI/V1.0/System/Reboot` (never repeated), and the answer is logged as a second row:
`sent: …`, `sent, not confirmed: …` (the camera dropped the connection, which a restarting camera does) or `not sent: …`.

The function can only reach that camera's address and port, and only the sign-in, `GET /LAPI/V1.0/System/DeviceInfo`
and the restart.

## Database, schedules, other functions

- **No new table, function, cron job or audit action.** It reads `camera_devices`, `cos_fw_list_v1`,
  `cos_cam_setting_recent_v1`, `get_camera_playback_secrets`, and writes rows to the existing camera settings log
  (`app_private.camera_setting_changes`, setting `reboot`, the name the 13 and 15 Dec one-off restarts already use).
- Every other reader of that log filters on its own setting name (`Firmware update`, a settings page key), so the
  restart rows change nothing for them. The card's "Changes made from COS" list shows them as "Camera restart".

## Switches

- Function secret `CAMERA_RESTART_OFF=yes` turns it off everywhere (the card then says it is switched off).
- Test path: the scheduler secret with `{"action":"restart","camera_id":…,"unit":"HELIOS 012","lab":true}` may restart a
  camera on the shop lab unit **HELIOS 012** only.

## Release order

1. Deploy `cos-camera-restart` to Tech Check (`goqrnolcvqnirjmzaeyk`), verify_jwt off, from this folder's three files
   (`index.ts`, `camera.ts`, `rules.ts`).
2. One lab restart of a HELIOS 012 camera through the test path; confirm the log rows and that the camera is back.
3. Merge the pull request (publishes `operations/dist`, which puts the button on the card).

Until step 3 nobody sees a button. If step 3 lands before step 1, the button answers "The restart was not sent (404)".

## Live, 17 Dec 2026 (James, 7:36 AM CT: "Yes", "Go live")

- `cos-camera-restart` **v1** deployed to Tech Check at about 13:37 UTC, verify_jwt off, straight from this folder's three
  files at commit `1d09353` (not a pinned loader). A next change must start from `main`.
- Refusals checked on the live function before anything was sent: no sign-in 401; lab path with a wrong secret 403; lab
  path on a unit that is not HELIOS 012 403; a request with an extra key 400.
- Lab restart, HELIOS 012 / Cam 001 (camera 3313, in the shop), 13:39:01 UTC: the camera answered `Succeed`. Two log rows
  (`requested: not yet sent`, then `sent: Succeed`), by "COS test (shop lab unit only)".
- A second try right after was refused (`too_soon`, 409) and wrote no row.
- About 90 seconds later the firmware function's read-only lab check signed in to all three HELIOS 012 cameras; Cam 001
  showed its own serial and the same firmware as before. Not measured: how long the camera was off (its uptime was not read).
- Pull request #860 merged at `9bc8e85` (13:41 UTC), which publishes the button.
- The pull request's long `verify` check failed only on the four App.tsx / it-daily-mode pins that also fail on `main`.

## Rangers and recorders, 17 Dec 2026 (James, 7:49 AM CT: "bring the reset for all units")

- **Rangers.** A Ranger's camera is an Alibi camera that answers on web port 80 on most units, not on the 1400 its
  place in the unit suggests. The function now takes the address COS's other camera tools have proven
  (`public.cos_wall_targets_v1(1, <camera>)`, one camera) and falls back to the camera's own port. The card no longer
  hides Reset on a Ranger.
- **Recorders** (`ALI-NR*` / `ALI-HR*`, 73 units, mostly Spotters). The recorder's row gets **Reset recorder**. Its
  question says every camera on it drops and nothing is recorded for about 5 minutes. Rules that differ from a camera:
  - **One sign-in try**, with the one password the recorder is known to take (`camera_login_hints.password_index`,
    none = the main one). Never the list: a recorder locks its account after wrong passwords.
  - A recorder that refused the login is **not tried again for a day**.
  - **Thirty minutes** between restarts (ten for a camera).
  - Port: the proven one, else 81.
- Same single request (`PUT /LAPI/V1.0/System/Reboot`), same serial check, same log (`reboot` rows).
- The function may now reach ports 80, 81, 1400, 1500, 1600, 1700 and 1900 of the one device's address, and nothing else.
- **Not proven on a recorder:** no recorder is online in the shop, so the first recorder restart is on a field unit.
  If the recorder does not take the request it answers an error and nothing changes.
- **Not covered:** Snipers and CAM Vs (Avigilon; COS has no restart request for them yet) and Recons (battery
  detectors that report through the Reconeyez cloud; COS has no restart for them).
- Also in this change: the Victron tech guide's "Restarting a Helios camera" line points at Reset on the unit card.

## Rollback

- Set `CAMERA_RESTART_OFF=yes`, or replace `cos-camera-restart` with a 410 stub (or delete it in the dashboard).
- Revert the pull request to remove the button. Nothing in the database needs undoing; the log rows are history.

## Snipers and CAM Vs; restarts on the Alerts tab, 17 Dec 2026 (James, 12:37 PM CT: "A then b")

- **Read-only check first** (one-off `cos-avigilon-restart-probe-20261217`, now a 410 stub): SNIPER 331 (camera on 1600)
  and CAMV 013 (cameras on 1400 to 1700) answer the standard ONVIF device service at `/onvif/device_service`, with the
  Avigilon login COS already keeps for the Video Wall (`avigilon_username` / `avigilon_password(_2)` secrets), and that
  login is an **Administrator**, which the standard restart (`SystemReboot`) needs. Models 6.0C-H5A-BO1-IR, firmware
  4.12 and 4.20. Nothing was changed on either camera.
- **Server** (`cos-camera-restart`, new files `avigilonRules.ts` (pure, tested) and `avigilon.ts`):
  - `{action:'avigilon_list', unit}`: which of ports 1400 to 1900 answer as an Avigilon camera, with model, serial,
    firmware and the last restart sent from COS. Read only. Owner/IT, or the scheduler secret with `lab:true`.
  - `{action:'avigilon_restart', unit, port}`: Owner/IT only (no lab path: no Sniper is online in the shop). The unit
    must have exactly one active, not do-not-use Sniper/CAM V record with one public address. Ten minutes between
    restarts of one camera and three tries in ten minutes, counted per port (`before.port` in the camera settings log).
    COS reads the camera's serial just before, signs in, and sends ONE `SystemReboot`. Logged as setting `reboot`,
    camera "<UNIT> / Avigilon camera on <port>".
  - Fence: only POST to `/onvif/device_service` on this unit's public address and ports 1400 to 1900, and only three
    request bodies (GetSystemDateAndTime, GetDeviceInformation, SystemReboot). Never a Set request or a factory reset.
- **Board**: a Sniper / CAM V card asks the unit on opening (kept 5 minutes, asked again on the board's 15-minute
  refresh) and lists "Camera on <port>" rows, each with Reset (two taps). A camera that refuses the login shows as
  Reachable with no Reset. If no camera answers, the card says so with **Ask again**.
- **Alerts tab (B)**: new `public.cos_restarts_recent_v1(p_hours)` (service_role only; file
  `tech-checks/docs/db-changes/20261217_restarts_on_alerts.sql`) lists camera, recorder, Sniper and router restarts
  sent from COS. `cos-down-alerts` adds it to its answer as `restarts` (best effort). A down unit's card shows
  "Camera/Recorder/Router restarted from COS at 10:10 AM by …"; until the restart has had its time (10 minutes, 15 for
  a recorder or router) the Do line says when to check again, after that "Restarted at … and still down. A restart
  did not fix it: send a tech." Down and back marks "back after a restart from COS".
- **Not proven:** a Sniper restart has not been sent to a real camera yet (it needs a field Sniper; none is online in
  the shop).
- **Live 17 Dec 2026, 19:29 UTC (James: "yes"):** migration `cos_restarts_recent_v1` applied (rolled-back trial first: 10 rows, camera and router kinds); `cos-down-alerts` v4 and `cos-camera-restart` v3, both loaders pinned to `cf2d5fa`. Checks: unauthenticated 401; lab-secret Sniper restart refused 400; Helios lab path on another unit 403; Sniper list on SNIPER 331 and CAMV 013 returned 1 and 4 cameras with serials. No Sniper restart sent from COS yet.
- **Rollback:** redeploy the v2 loader (pin `578dc9b`) for `cos-camera-restart`; redeploy `cos-down-alerts` v3 from
  `d5e0487`; `drop function if exists public.cos_restarts_recent_v1(integer);`; revert the pull request.
