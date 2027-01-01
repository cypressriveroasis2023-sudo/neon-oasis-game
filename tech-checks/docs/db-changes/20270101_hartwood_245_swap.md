# Hartwood at Windstone: SPOTTER 245 in for SPOTTER 292 (New Year list), 1 Jan 2027

Applied by hand on Tech Check, 1 Jan 2027 ~06:40-06:50 UTC, on James's word (12:38 AM CT: save 245's own original,
add it to the New Year list closed until Mon Jan 4 6:00 AM, switch all 4 channels to 24 hours, take 292 off;
12:42 AM CT "Yes" to turning monitoring on for 245).

- `holiday_site_units` (christmas_newyear_2026, "Blazer Building Southwest - Hartwood at Windstone"):
  SPOTTER 245 added (Ready); SPOTTER 292 set to `Removed`.
- `holiday_schedule_choices`: SPOTTER 245 added, `closed_both_holidays` (response_source `james_chat`);
  id 121 (SPOTTER 292) set to `normal`. 292's channels had already been put back on 31 Dec 16:37 UTC.
- `camera_devices` id 122 (SPOTTER 245): `monitoring_enabled` false -> true (the recorder writer only reaches
  recorders with monitoring on; down alerts now include 245).
- `holiday-nvr-window` apply_newyear, extended, live, units ["SPOTTER 245"] (run 4046): originals saved for
  channels 1-4 (baselines 596-599), all four already read "24/7 every day"; `applied_verified` true.
  The Jan 4 restore uses the Hartwood Watchful schedule, not the saved copy (which is 24/7).

Rollback:
```sql
update public.camera_devices set monitoring_enabled = false where id = 122;
update public.holiday_site_units set send_status = 'Removed'
 where holiday_label = 'christmas_newyear_2026' and upper(unit_key) = 'SPOTTER 245';
-- put 292's row and choice 121 back only if 292 returns to the site.
```
