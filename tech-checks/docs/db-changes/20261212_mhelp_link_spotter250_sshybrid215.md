# Hand A# links: SPOTTER 250, SS HYBRID 215 (12 Dec 2026)

James: "All of the above now" (item 2: fix the stale records behind the SD check's unreached cameras).

Tech Check `app_private.cos_mhelp_unit_link`, `decided_by='hand'`:

| COS unit | mHelp | A# | mHelp place |
| --- | --- | --- | --- |
| SPOTTER 250 | Spotter 250HDC2 | 1992478 | SHOP |
| SS HYBRID 215 | Spotter 215 HDC4 | 1948787 | SHOP |

Before this, COS could not match the names, so both units read "not in mHelp" and their 8 cameras were counted Offline in the field. No `camera_devices` or audit row written; watchdog `ok`.

Rollback:
```sql
delete from app_private.cos_mhelp_unit_link where unit_key in ('SPOTTER 250','SS HYBRID 215') and decided_by='hand';
```
