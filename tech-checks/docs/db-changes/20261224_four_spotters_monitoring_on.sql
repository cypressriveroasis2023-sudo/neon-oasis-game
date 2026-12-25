-- Tech Check (goqrnolcvqnirjmzaeyk), applied by hand 24 Dec 2026 19:39:28 UTC on James's "Turn on the 4 Spotters" (1:39 PM CT).
-- Four recorder Spotters had monitoring_enabled = false in public.camera_devices, so the app_private.cos_pulse_targets
-- view left them out of the picture rotation (last pictures 17 to 23 Dec), and COS left them out of its offline alerts
-- and down-unit emails.
-- 82 SPOTTER 222, 96 SPOTTER 268, 123 SPOTTER 292, 326 SPOTTER247. The connection trigger raised each connection_revision by 1.
-- No cron, audit, function or screen change.
update public.camera_devices set monitoring_enabled = true
 where id in (82,96,123,326) and monitoring_enabled = false;

-- After (reported by the session that ran it): all four are in the rotation. 247 and 292 saved pictures at 19:39:34 UTC.
-- 222 and 268 answered "camera refused COS's password": still open.

-- Rollback:
-- update public.camera_devices set monitoring_enabled = false where id in (82,96,123,326);
