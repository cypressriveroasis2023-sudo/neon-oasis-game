-- 2026-12-19 15:47 UTC, Tech Check (goqrnolcvqnirjmzaeyk). James: "A".
-- RII005 - Newmark/Gembler read Unknown: two detectors online, the third ("Camera 2: E8C5", guid 01C5E8371D000039,
-- Immix:S77337, a different station account from the other two) has never reported to COS since its 6 Oct import.
-- One row, no camera_inventory_audit row, no new action value. After: the unit reads GREEN, 2 of 2.
update public.camera_devices set activation_state='deactivated', updated_at=now()
 where id=722 and device_name='Camera 2: E8C5' and source='reconeyez' and activation_state='active' and source_last_seen_at is null;
-- Rollback:
-- update public.camera_devices set activation_state='active', updated_at=now() where id=722 and device_name='Camera 2: E8C5';
