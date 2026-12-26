# Tech Check: tell the tech when a unit is sent to them (26 Dec 2026)

Status: **LIVE 26 Dec ~17:20 UTC** (James 11:14 AM CT: "B"). Migration `techcheck_handoff_notices_v1` (the file above, sha256 `7bd0c8c9…`), edge function `techcheck-handoff-notify` v1 deployed from this folder (index.ts + rules.ts, verify_jwt off), cron job **67** `techcheck-handoff-notify` `* * * * *`. Checked: wrong secret 403, right secret 200 with nothing due; a transfer moved to awaiting_service inside a rolled-back transaction made the notice "Teddy sent you Solar Spotter 039. Open Tech Check and tap Receive a unit to check it and sign." and closed it when moved back; 0 notices left after. At go-live only Teddy had a phone set up for notifications and no tech had a number saved.

James Martin, 26 Dec 2026, 10:50 AM CT: "C" = a notification in the app at once, and a text from the office line if
nobody opens Tech Check within 15 minutes.

## What changes

Tech Check project `goqrnolcvqnirjmzaeyk`.

1. SQL `tech-checks/database-maintenance/techcheck-handoff-notices-v1.sql` (adds only):
   - `app_private.techcheck_notices` (one row per notice: kind, the handoff / return / move, who it is for, when it was
     pushed, seen, texted, closed) and `app_private.techcheck_tech_phones` (a tech's cell number). RLS on, no policy.
   - Three AFTER triggers, each wrapped so a failure never stops the handoff:
     `techcheck_notice_transfer_v1` on `app_private.techcheck_transfers` (state `awaiting_service` -> the Service tech),
     `techcheck_notice_return_v1` on `app_private.techcheck_ticketfree_returns_v1` (`waiting_it` / `identity_review` ->
     every active IT tech), `techcheck_notice_move_v1` on `app_private.truck_moves` (`waiting` -> the tech receiving it).
     A notice closes when the row leaves that state. Each notice also goes in the in-app inbox
     (`enqueue_app_notification`, kinds `equipment_ready_service` / `returned_unit`).
   - `public.techcheck_notice_seen_v1()` (signed in): the tech opened the Tech Check home; their open notices count as
     seen. A return seen by one IT tech counts for the other.
   - `public.techcheck_my_phone_v1()` / `techcheck_my_phone_set_v1(phone)` (signed in, own number; only the last four
     come back) and `public.techcheck_tech_phone_set_v1(user, phone)` (Owner only).
   - `public.techcheck_notices_pending_v1()`, `techcheck_notices_take_v1()`, `techcheck_notice_result_v1(...)`
     (service_role). `take` marks what it hands over in the same step, so a push or text is never sent twice.
   - Texts: 15 minutes after the notice, only if not seen and not closed, only 6:00 AM to 8:59 PM Central, only within
     12 hours, one per notice, only to a saved number.
2. Edge function `techcheck-handoff-notify` (`tech-checks/supabase/functions/techcheck-handoff-notify/`, `index.ts` +
   `rules.ts`, verify_jwt off, camera cron secret): web push to the person's own phones (VAPID keys in `push_config`),
   then Dialpad `POST /api/v2/sms` from the office line (`DIALPAD_API_KEY`, `COS_TEXT_FROM` or +1 281 517 7600).
   Several notices for one person in the same minute are one push / one text.
3. Cron job `techcheck-handoff-notify`, every minute, and it only calls the function when something is due:

```sql
select cron.schedule('techcheck-handoff-notify', '* * * * *', $$
  select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/techcheck-handoff-notify',
    headers:=jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret' limit 1)),
    body:='{}'::jsonb, timeout_milliseconds:=30000)
  where public.techcheck_notices_pending_v1();
$$);
```

4. Screens: `start-here/alerts.js` (new), `start-here/host.js` (More tools > **Phone alerts** on a phone, a tile of its
   own on a wide screen; the home calls `techcheck_notice_seen_v1` while it is on screen, at most every 30 s or after new
   data), `start-here/style.css`. Tag `start-here/host.js?v=alerts-20261226` in `index.html`.

No existing table, function, cron job, audit action or camera is changed.

## Order

SQL, function, cron job, then the screens (the screens say "Texts are not set up" until the SQL is there).

## Check after

```sql
select count(*) from app_private.techcheck_notices;               -- 0 at release
select public.techcheck_notices_pending_v1();                       -- false
select jobid, schedule, active from cron.job where jobname = 'techcheck-handoff-notify';
```

## Rollback

Unschedule first, then the drop lines at the end of the SQL file (dropping `techcheck_tech_phones` deletes the saved
numbers). Revert the screens' merge.
