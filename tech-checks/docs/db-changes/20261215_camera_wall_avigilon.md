# Camera Wall: Sniper and CAM V pictures (15 Dec 2026)

James, 15 Dec 2026: "i need to figure out a way to get my avigilon cameras and camv units to send a snapshot of the camera
like all the others on the video wall. make a work around to get it. i have logins for Avigilon on supabase."

## What changed

- `cos-camera-wall` gains `avigilon.ts`:
  - cron action `avigilon`: for every Sniper and CAM V that COS saw online in the last 2 hours, it asks each router port
    1400 to 1900 for that camera's still picture (`GET /media/cam0/still.jpg`, Digest login with the Avigilon login
    already kept in the function's secrets). Read only at the camera.
  - It keeps `avigilon/<camera_devices id>-<port>.jpg` in the private bucket `camera-wall` (overwritten each time) and
    `avigilon/state.json`: which login worked per camera, and which ports to leave alone for a while (not a camera: 24 h;
    refused every login: 6 h; closed or silent: 2 h). So no camera sees a wrong password every run.
  - Owner / IT action `avigs`: those pictures with 1-hour links, named Camera 1, 2 ... in port order within the unit.
- The wall shows one tile per Sniper or CAM V camera, on desktop and phone, like the Recon tiles.
- No table change.

## Cron (applied when it goes live)

```sql
select cron.schedule('cos-camera-wall-avigilon', '11,41 0-6,11-23 * * *', $$
  select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-wall',
    headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1','x-camera-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
    body:='{"action":"avigilon"}'::jsonb, timeout_milliseconds:=150000);
$$);
```

Rollback: `select cron.unschedule('cos-camera-wall-avigilon');` and pin the loader back to the previous commit.
