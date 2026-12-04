-- Tech Check goqrnolcvqnirjmzaeyk, 4 Dec 2026. Applied by hand (James's go each step).
-- 1) 12:22 UTC, James: "apply the two swaps". Run as James through public.cos_router_swap_apply_v1
--    (two ADD_ROUTER_LINK audit rows, an allow-listed action; watchdog ok afterwards):
--    RANGER 007  (camera_unit_routers id 7)  inhand_serial null            -> RF3022442446231
--    SPOTTER 265 (camera_unit_routers id 89) inhand_serial RF3022434424854 -> RF3152533023860 (old kept in prior_inhand_serial)
-- 2) 14:01 UTC, James: "Go. I checked the routers they match the units". The direct router check still read
--    offline because router_public_ip was missing / the old router's address; set to InHand's current address:
update public.camera_unit_routers set router_public_ip = case id when 7 then '38.246.194.30'::inet when 89 then '38.246.194.9'::inet end, updated_at=now()
where (id=7 and router_public_ip is null and inhand_serial='RF3022442446231')
   or (id=89 and router_public_ip::text='166.193.42.250/32' and inhand_serial='RF3152533023860');
-- Not changed: camera_devices.public_ip for either unit (SPOTTER 265 camera still 166.193.42.250; RANGER 007 38.246.195.96).
-- No audit row for step 2.
-- Rollback step 2:
--   update public.camera_unit_routers set router_public_ip = case id when 7 then null when 89 then '166.193.42.250'::inet end where id in (7,89);
-- Rollback step 1 (per unit): set inhand_serial back to prior_inhand_serial (null for RANGER 007), as cos_router_swap_apply_v1's record shows.
