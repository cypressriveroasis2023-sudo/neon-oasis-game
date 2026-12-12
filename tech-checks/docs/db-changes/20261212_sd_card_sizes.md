# SD card sizes on the SD tab (12 Dec 2026)

James: "how many of each camera have 512 GB or 128 GB, one terabyte etc." then "1" (keep it on the SD tab, desktop and phone).

Applied live on Tech Check `goqrnolcvqnirjmzaeyk`:

- `public.cos_sd_cards_v1()` (service_role, read only; migrations `cos_sd_cards_v1`, `cos_sd_cards_v1_nocard`).
  Each camera's latest reached SD reading on any day. Nominal size = 2^round(log2(total_mb/1024/0.931)).
  Returns `sizes`, `noCard`, `unknown` (never read), recorder `drives` / `drivesUnknown`, `models`, `smallest`, `small` (cameras with the smallest card).
- `public.cos_sd_report_v1` (anchored edit, migration `cos_sd_report_cards`): adds `'cards', public.cos_sd_cards_v1()` before `'mailed'`.
  A later replace must keep it, along with the recorder, camera and under-a-week lines.

No cron, function deploy or camera change. `cos-sd-check` read returns the report as is.

Board: `src/sdCards.ts` `parseCards`; `boardApp.ts` `drawSd()` folded **Card sizes** section (`#sdCards`): counts per size, each model's sizes, the smallest cards by site.

Rollback:
```sql
do $$ declare d text := pg_get_functiondef('public.cos_sd_report_v1'::regproc);
begin d := replace(d, '''cards'', public.cos_sd_cards_v1(),
    ', ''); execute d; end $$;
drop function public.cos_sd_cards_v1();
```
