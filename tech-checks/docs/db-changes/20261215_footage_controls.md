# 2026-12-15 Footage controls (client only)

Asked by James, 14 Dec 2026 7:59 PM CT: "Need to fix my footage tab and all it's contents on COS. Need it to work. Need better controls for it etc. make it easier for my team and myself".

## What the live data showed (read only)
- `incident_review_clips`, 14 Dec: the Blazer Clay police-arrival review was pulled by hand in 55-second pieces, one after another on the same camera (Spotter 236HD Cam 3 from 17:48:00 to 17:52:35), each then kept in Drive with a second pull from the camera.
- Several parts came back shorter than asked (7.8 s, 17.8 s, 25.3 s, 27.6 s of 55), leaving holes in the stretch.
- `cos-camera-desk` failures in the last 24 h were few: recorder channel discovery timeouts (cameras 123, 154), one search timeout (1015401), one empty clip (1012303). A failed search had no way to try again.

## Change
Client only, `tech-checks/operations/src/cosBoard/boardApp.ts` (Footage section) and the committed `dist`. No edge function, database, schema, cron or camera change; the camera is only read, as before.
- One Length list per camera, 15 s to 30 min (and the whole window when it is 30 min or less). A stretch over 55 s is pulled as 55-second parts back to back; a short part continues from where its video stopped; time the camera's search did not list as recorded is skipped and reported; a failed part is asked once more and the others still come.
- Start at: the bar shows the chosen moment, −1 min / −10 s / +10 s / +1 min buttons and arrow keys move it, and each motion event has Start here.
- Where clips go, once per request: To this phone (default, nothing kept) or Straight to Drive (the existing `to:'drive'` clip call, so one camera pull instead of two).
- Keep all N in Drive; Pull the missing N s on a short single clip; Try this camera again on a failed recording search.
- Alarms box: a unit with no customer or site on record (seen live on Helios 012) now says so and asks for the customer's name, instead of sending an empty Watchful ask that came back "Pick a customer or unit first." with a unit picked.

## Tests
`tests/footage-requests.browser.spec.mjs`: the length list replaces the whole-window button; a new test covers a 5-minute stretch with a short first part and a 60-second unrecorded gap, Keep all in Drive, and Straight to Drive.

## Rollback
Revert the merge commit; rebuild `dist` per the build convention.
