# Camera IP follows VCC / Star4Live (applied 11 Dec 2026 ~01:05 UTC 12 Dec, migration camera_ip_follow_star4live_v1)

James Martin: "when vcc reads the cameras it updates the active ip address" (SPOTTER 261 new SIM, 38.246.194.24).

- Apply: `tech-checks/database-maintenance/camera-ip-follow-star4live-v1.sql` (Tech Check). Rollback lines at its end.
- Trigger `camera_a_ip_follow_star4live_v1` (BEFORE UPDATE OF source_metadata, vigilant_status on `public.camera_devices`):
  when VCC reports a Star4Live camera Online at a public IPv4 that differs from `public_ip`, `public_ip` follows it.
  Not Sniper / CAM V / Reconeyez. Skipped and logged when another unit's Online camera reports the same IP.
- Every move (and every skip) is in `app_private.camera_ip_follow_log`, old IP included; read it with
  `select public.cos_camera_ip_follow_recent_v1(7);` (service_role).
- No `camera_inventory_audit` row, no cron job (every minute is taken); it rides on cron job 4's writes.
- Tested 11 Dec in a transaction that raised and kept nothing: SPOTTER 261 166.203.205.187 -> 38.246.194.24,
  SOLAR SPOTTER 013 / SOLARSPOTTER 003 (swapped IPs) both corrected, HELIOS 012 blank -> filled, connection_revision
  bumped by `camera_connection_invalidate_v1`; RANGER 007 (Offline) and SNIPER 302 untouched; 0 audit rows.
- First VCC read after applying moves about 89 camera rows on about 40 units (all Online in VCC, none shared).
- InHand router addresses are not used: a linked router can be the old one.
