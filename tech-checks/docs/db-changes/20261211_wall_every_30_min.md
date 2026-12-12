# 11 Dec 2026: Wall pictures about every 30 minutes

James, 10:54 PM CT: "Yes and b". B was a new picture for each online field camera about every 30 minutes, instead of about every hour.

## Applied (Tech Check `goqrnolcvqnirjmzaeyk`)
- Migration `cos_wall_targets_30min`: anchored edit of `public.cos_wall_targets_v1`. An online camera that is not in the shop
  is due again 25 minutes after its last try (was 50). Shop and offline cameras stay at 6 hours. The runs stay at :26, :31
  and :56 (cron job 44, unchanged), so each online camera gets a picture at about every second run.
- Function `cos-camera-wall` **v16**: up to 200 pictures a run (was 96), 8 at a time.
  - First try, v15, took 12 at a time; that ran out of server memory (`WORKER_RESOURCE_LIMIT`) once. v16 is 8, as before.
  - Test run at 11:00 PM: 108 tried in 65 s. Online cameras come first, so the misses were the offline and shop cameras at the end.
- Note: the function went from v12 to v15 on my first deploy. v13 and v14 were not mine, and their source is not on `main`.
- Read only at the camera, as before.

## Rollback
- `cos_wall_targets_v1`: put back `interval '50 minutes'`.
- `cos-camera-wall`: redeploy with `BATCH = 96`.
