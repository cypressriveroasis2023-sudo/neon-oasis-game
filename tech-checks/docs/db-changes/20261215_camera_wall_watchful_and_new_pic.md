# Camera Wall: Watchful backup pictures and a new picture on tap for Snipers and CAM Vs (15 Dec 2026)

James, 15 Dec 2026: "use watchful sites that have snipers and cam vs and use their pics ... Unless you found a work around
for them. tell me", then picked "Fallback only". And: "if i press "new pic" in the camera area will it grab a new pic from
the camera and update it".

## What changed

- `cos-camera-wall/watchful.ts`, cron action `watchful`: for each Sniper / CAM V with no direct picture in the last 3 hours,
  the newest Watchful ALARM picture of each of its cameras (last 7 days), found through COS's own site list
  (`holiday_site_units` -> `holiday_watchful_sites`). Read only in Watchful (automation login, GET only). Kept as
  `camera-wall/watchful/<camera_devices id>-<Watchful camera id, 8>-<camera n>-<alarm time, unix s>.jpg`; the older picture
  of the same camera is removed when a newer one comes. No state file: the bucket takes only `image/jpeg` and `video/mp4`.
- `avigs` now returns the direct pictures, and for a unit with no direct picture in 3 hours, its Watchful pictures
  (`src: 'watchful'`). The tile says "Watchful alarm" and the picture's age.
- Owner / IT action `avsnap {device, port}`: one read-only still-picture request at that camera's port, now (port 0: every
  port of the unit, for a Watchful backup tile). A camera that refused the login recently is not asked again.
- The board: a Sniper or CAM V tile opens big, with **Take a new picture**, like the Alibi tiles.
- No table change.

## Found while testing

`avigilon/state.json` (round of PR #817) has never been saved: the bucket `camera-wall` allows only `image/jpeg` and
`video/mp4`, so the upload of `application/json` is refused. Each run therefore asks every port again and tries the first
Avigilon password before the second. Nothing refuses the login today (`failed: 0` on every run). The fix is one bucket
setting, which needs James's yes:

```sql
update storage.buckets set allowed_mime_types = array['image/jpeg','video/mp4','application/json'] where id = 'camera-wall';
-- rollback
update storage.buckets set allowed_mime_types = array['image/jpeg','video/mp4'] where id = 'camera-wall';
```

## Cron (applied when it goes live)

```sql
select cron.schedule('cos-camera-wall-watchful', '16,46 0-6,11-23 * * *', $$
  select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-wall',
    headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1','x-camera-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
    body:='{"action":"watchful"}'::jsonb, timeout_milliseconds:=150000);
$$);
```

Rollback: `select cron.unschedule('cos-camera-wall-watchful');` and pin the loader back to
`882ab6dff54a15bc8673d659bb3d61a0e389579b`.
