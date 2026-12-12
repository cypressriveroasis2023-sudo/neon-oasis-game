# 11 Dec 2026: SD "What to do" when the card is there but nothing recorded

James, 8:38 PM CT, phone screenshot: HELIOS 020 Cam 002 showed "Service call, no video recorded all day" with the step
"check the SD card is in and seated". COS could see the card (232 GB, 219 GB free), so that step was wrong. He chose "A".

## Applied (Tech Check `goqrnolcvqnirjmzaeyk`), migration `cos_sd_todo_card_seen`
Anchored edit of `public.cos_sd_report_v1`, which builds each camera's `todo` at read time:
- New branch before the plain red line, used when `total_mb > 0`: "The card is in (N GB) but nothing was recorded. IT:
  on the camera's web page check recording is on (Storage, recording schedule), then format the card. If it still
  records nothing tomorrow, swap the card."
- The "can't get in" line now names the ports COS uses: 80, 81 or 1400 to 1900 (was 1400 to 1700).
- Read time only. Nothing at the cameras, no cron and no function change.

## Rollback
Run the edit backwards: delete the `when j.v = 'red' and coalesce(j.total_mb, 0) > 0 then ...` line, and put back
`web page port (1400 to 1700) on the router`.
