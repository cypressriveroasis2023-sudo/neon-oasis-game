# Footage tab: Watchful alarms at the site ("did we dispatch?") — 13 Dec 2026

James, 6:29 PM CT, with a text from the field: "Blazer Clay Road has somebody on property taking pictures and Mario
trying to figure out if we dispatched on them" — "I get stuff like this. I need to be able to get it".

## What changed
- Tech Check `cos-camera-desk`: new action `alarms` {site, also?, hours ≤ 72, site_id?}. Signs in to Watchful as the
  automation user (the nightly schedule check's sign-in, `WATCHFUL_BOT_*`), lists Cameras Onsite sites
  (`Customer/{customer}/project/search`), picks the site by name (mHelp "Customer: Site" matches Watchful
  "Customer - Site"), reads `monitoring/incidents/search?siteId=&openedAfter=`. **GET only in Watchful; nothing kept.**
  Each alarm returns what was done: `progression.response[].kind` police-called / guard-requested / talkdown-issued /
  contact-reached. The cron check key may call `alarms` (as `look`). Source `cos-camera-desk/alarms.ts`.
- Board Footage tab: picking a customer or unit shows **Alarms here · did we dispatch?** (`footAlarmBox`, `FT.alarms`,
  hook `desk.alarms`, `deskAlarms` in `cameraDesk.ts`): one answer on top (police called N times / no dispatch), the
  alarms that were not false alarms, the rest folded, Last 24 h / Last 3 days, and **Footage at this time** (searches the
  unit's cameras 5 min before to 10 min after the alarm).
- No table, cron or camera change.

## First answer (the text that started it)
Hartwood at Windstone (19777 Clay Rd, Katy): A-5777776 at 5:29 PM, person walking across the site, **police called
5:55 PM**, recorded as trespass; A-5778065 at 6:02 PM, two people on site, recorded as other, no dispatch.

## One-off
`cos-watchful-events-probe-20261213` (read the Watchful web app for the endpoints, then GET tests) is a 410 stub.

## Rollback
Redeploy the previous `cos-camera-desk` loader (pin `a97a48c`); the board hides the box when the action errors.
