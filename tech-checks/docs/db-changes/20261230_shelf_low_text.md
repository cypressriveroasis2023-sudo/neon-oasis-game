# Shelf low: COS tells Victor (30 Dec 2026)

James Martin, 30 Dec 2026 11:32 AM CT: "A" (COS texts Victor by itself when a kind on the shelf drops below 2).

Applied live on Tech Check `goqrnolcvqnirjmzaeyk` as migration `techcheck_shelf_low_v1`; text in
`tech-checks/database-maintenance/techcheck-shelf-low-v1.sql`.

- `app_private.techcheck_notices` kind check also allows `shelf_low` (the only existing object changed).
- New `app_private.techcheck_shelf_low_v1()` (which kinds are below wanted: at least 2, or one per active Service tech;
  kinds Sniper, Ranger, Spotter, Solar Spotter, the same as `start-here/shelf.js`) and
  `app_private.techcheck_shelf_low_tick_v1()` (opens one notice a Central day for IT account `vgarcia`, or closes
  today's when the shelf is full again). Both postgres only.
- Cron job **75** `techcheck-shelf-low` at `7 13-21 * * 1-5` (weekdays 7 AM to 3 PM CST; minute 7 is shared with the
  light InHand pull).
- Sending is the existing `techcheck-handoff-notify` (job 67): a phone notification at once, a text from the office line
  if Victor has not opened Tech Check in 15 minutes (6 AM to 9 PM Central only). No edge function changed.
- Today's notice was inserted already closed, because Victor was texted by hand at 11:22 AM CT (one-off function
  `cos-text-victor-once-20261230`, now a 410 stub).

Checked: a rolled-back trial made one notice for Victor reading "the shelf needs Snipers (0 of 2)...", a second tick made
no second one, and the take handed the text to his phone; after go-live a tick found Snipers low and sent nothing more
today.

Rollback:

```sql
select cron.unschedule('techcheck-shelf-low');
drop function app_private.techcheck_shelf_low_tick_v1(), app_private.techcheck_shelf_low_v1();
delete from app_private.techcheck_notices where kind = 'shelf_low';
alter table app_private.techcheck_notices drop constraint techcheck_notices_kind_check;
alter table app_private.techcheck_notices add constraint techcheck_notices_kind_check check (kind in ('handoff', 'return', 'move'));
```
