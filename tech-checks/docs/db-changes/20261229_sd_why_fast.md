# SD report: "why it stopped recording" reads only the day's router readings (29 Dec 2026)

LIVE Tech Check 29 Dec 2026 ~16:35 UTC (10:35 AM CT), migration `cos_sd_why_fast_v1`, on James's "Yes" (10:31 AM CT).

## Why

The SD cards tab (`cos_sd_report_v1`) failed with HTTP 500 about 14 times on the morning of 29 Dec:
each was a statement timeout (the `authenticator` role's 8 s limit). The report took ~4.3 s normally,
and 4.1 s of it was `public.cos_sd_why_v1(day)`: for every recording gap it scanned all of
`inhand_private.signal_history` (~96k rows) twice, normalizing `unit_key` with a regexp on every row.

## Change

`public.cos_sd_why_v1(date)` only: a new CTE `sh` (marker `COS_SD_WHY_FAST_V1`) holds the router
readings between the earliest gap start and the latest gap end, for the units in `base`, with the key
normalized once; `n_sig` / `n_off` count from `sh`. Same signature, grants (postgres, service_role)
and answers. No timeout, table, cron, function or screen change.

- Before: src md5 `4ee865d73eb4c6c6e80aa129f069a121`. After: `9422434730b18837fec43fc58e07fa32`.
- Checked before applying, in a rolled-back trial: identical output (md5 of all rows) for each of
  23-28 Dec (27, 13, 5, 6, 6, 17 rows).
- After: `cos_sd_why_v1` 4.1 s → 0.31 s; `cos_sd_report_v1` ~4.3 s → 0.6 s.

A later replace of `cos_sd_why_v1` must keep reading router readings through `sh`, or the SD tab
times out again.

## Rollback

The old definition is saved in `app_private.sd_why_backup_20261229` (column `def`).

```sql
do $$ begin execute (select def from app_private.sd_why_backup_20261229); end $$;
```
