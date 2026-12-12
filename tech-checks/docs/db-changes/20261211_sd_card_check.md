# 2026-12-11 Daily SD card check (cos-sd-check)

James Martin, 11 Dec 2026: "I have all of my stored video on sd card currently for my entire fleet. I need a good way to
check this and get a daily report so I can see if something is not working, abnormal, or has 0 footage. That would be a
service call." Chose: SD report first; email + board tab; it replaces his Windows "COS SD" task once it works.

## Live (applied 11 Dec 2026 ~21:10-21:30 UTC)

- Migration `cos_sd_check_v1` = `tech-checks/database-maintenance/cos-sd-check-v1.sql`: `app_private.sd_check_results`,
  `app_private.sd_check_mail`, `public.cos_sd_targets_v1` / `cos_sd_save_v1` / `cos_sd_report_v1` / `cos_sd_mail_mark_v1`
  (service_role only). Placement and customer come from `app_private.cos_mhelp_field_list` (A# first, then unit name).
- Edge function **`cos-sd-check`** v2 (verify_jwt off): cron secret for `run` / `email`; Owner/IT sign-in for `read`.
  Read-only at the camera: LAPI login PUT, GET DeviceInfo, GET record search, GET `/LAPI/V1.0/Storage/Containers/DetailInfos`.
  Measures the previous Central day: recorded hours (continuous segments, overlaps once), motion events, SD count/status/size,
  and whether footage exists 7 days earlier. Verdicts: red = no SD card or no video all day; amber = SD status not 3,
  under ~20 h recorded, or nothing from a week ago; grey = not reached, or in the shop; green otherwise.
- Migration `cos_sd_check_cron_v1`: Tech Check cron **`cos-sd-check-run`** `26,31,56,59 7-10 * * *` (16 runs x 40 cameras,
  1-5 AM Central) and **`cos-sd-check-email`** `59 12 * * *` (6:59 AM CST) to jmartin@ and IT@ from James's Gmail
  (`TECHCHECK_GOOGLE_*`, same as cos-down-unit-email). Minutes 26/31/56/59 in hours 7-10 UTC and 59 in hour 12 are now taken.

No `camera_inventory_audit` row or action; `camera_devices` only read.

## Rollback

```sql
select cron.unschedule('cos-sd-check-run'); select cron.unschedule('cos-sd-check-email');
drop function if exists public.cos_sd_targets_v1(date,int), public.cos_sd_save_v1(date,jsonb), public.cos_sd_report_v1(date), public.cos_sd_mail_mark_v1(date,text,jsonb);
drop table if exists app_private.sd_check_mail, app_private.sd_check_results;
```
