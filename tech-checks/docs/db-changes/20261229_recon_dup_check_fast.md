# Recon events: the duplicate check uses an index (29 Dec 2026)

LIVE Tech Check 29 Dec 2026 ~18:43 UTC (12:43 PM CT), on James's "yes" (12:41 PM CT).

## Why

`public.cos_apply_recon_event_v1` failed with HTTP 500 (statement timeout, the 8 s PostgREST limit)
about 8 times on the morning of 29 Dec, and 374 events sat at "Reconeyez event queued for ordered
projection." since 4 Nov, almost all on RII022 Cameras 6 and 3 (about 25,000 and 10,000 stored events).
Its duplicate check compared `prior.observed_at IS NOT DISTINCT FROM e.observed_at`, which no index can
serve, so it read every past event of the detector: 3.7 s on Camera 6 before anything else ran.

## Change

1. `create index concurrently camera_integration_events_device_observed_idx on
   public.camera_integration_events (camera_device_id, observed_at)` (2.6 MB, valid). Additive.
2. Migration `cos_recon_dup_check_fast_v1`: that one condition in `cos_apply_recon_event_v1` becomes
   `((e.observed_at IS NULL AND prior.observed_at IS NULL) OR prior.observed_at = e.observed_at)`
   (marker `COS_RECON_DUP_FAST_V1`), the same test written so the index is used. Nothing else in the
   function changed; same signature and grants (postgres, service_role).
   - Before: src md5 `c7b739452efb4e5e0dc91b76411e8944`. After: `97ba8c70aa8eedb215ad016d0c45d71e`.
   - Trial on a temporary copy of the table: duplicate check 3.7 s → 0.006 s, same match.

The 374 old stuck events were left alone: newer events for the same detectors have been applied since,
so replaying them would only mark them older or duplicate. A later replace of
`cos_apply_recon_event_v1` must keep the marker line, or the busy detectors time out again.

## Rollback

```sql
do $$ begin execute (select def from app_private.recon_apply_backup_20261229); end $$;
drop index concurrently if exists public.camera_integration_events_device_observed_idx;
```
