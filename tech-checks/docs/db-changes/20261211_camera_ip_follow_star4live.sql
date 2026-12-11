-- Tech Check goqrnolcvqnirjmzaeyk. Applied 11 Dec 2026 ~19:25 UTC on James Martin's "you do it" (migration
-- camera_ip_follow_star4live_20261211). Six field units' camera rows kept an old public_ip after their router's
-- address changed; Star4Live (source_metadata.publicIp, reported by the camera itself) and InHand had the new one.
-- The card's Web link and COS's own port check used the old address. 12 camera_devices rows set to the Star4Live IP:
--   RANGER 007 (83) 38.246.195.96 -> 38.246.194.30      RANGER 008 (234) 166.193.43.204 -> 38.246.194.47
--   SOLARSPOTTER 011 (445-448) 166.193.43.153 -> 38.246.193.162
--   SOLARSPOTTER 044 (247-250) 38.246.193.130 -> 38.246.195.99
--   SPOTTER 196 (154) 38.246.195.94 -> 38.246.194.40    SPOTTER 225 (120) 166.193.42.186 -> 38.246.194.16
-- No camera_inventory_audit row (trigger camera_connection_invalidate_v1 only bumps connection_revision, clears the old
-- port results and writes camera_health_history 'saved_connection_changed'). Watchdog ok afterwards.
-- The board's Up/Down for these units still follows Star4Live, which reported all six Offline at the time.

create table if not exists app_private.camera_devices_ip_backup_20261211 as
  select id, unit_key, public_ip, connection_revision, now() as saved_at from public.camera_devices
  where id in (83,234,445,446,447,448,247,248,249,250,154,120);
update public.camera_devices d set public_ip = v.ip::inet
from (values (83,'38.246.194.30'),(234,'38.246.194.47'),(445,'38.246.193.162'),(446,'38.246.193.162'),(447,'38.246.193.162'),(448,'38.246.193.162'),
             (247,'38.246.195.99'),(248,'38.246.195.99'),(249,'38.246.195.99'),(250,'38.246.195.99'),(154,'38.246.194.40'),(120,'38.246.194.16')) v(id, ip)
where d.id = v.id and host(d.public_ip) <> v.ip and d.source_metadata->>'publicIp' = v.ip;

-- Rollback:
-- update public.camera_devices d set public_ip = b.public_ip from app_private.camera_devices_ip_backup_20261211 b where d.id = b.id;
