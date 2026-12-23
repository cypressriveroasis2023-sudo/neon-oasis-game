-- Router links in doubt. Tech Check (goqrnolcvqnirjmzaeyk), applied 13 Dec 2026 13:20 UTC (7:20 AM CT), migration
-- cos_router_link_doubt_v1. James, 12 Dec: "Are all the routers attached to the correct unit?"; he approved this change
-- 13 Dec 7:19 AM CT ("Yes"). He did not say whether to rename five router records or three, so only the three
-- space-only spellings were renamed (the safer reading).
--
-- What changed:
--   1. public.cos_router_restart_begin_v1 (anchored edit, md5 304b7518... -> 4e69b1d2...): the wrong-unit guard compares
--      unit names on letters and digits only, so a different spelling of the same unit is not "another unit".
--   2. public.cos_router_details_v1 (anchored edit, md5 65d44be6... -> 91344f29...): each router carries linkDoubt (the
--      other unit's name) when its live InHand address is on record for another unit's cameras and not its own. A later
--      replace of either function must keep these.
--   3. public.camera_unit_routers: ids 44, 47, 135 renamed from 'SOLAR SPOTTER 001' / '004' / '034' to
--      'SOLARSPOTTER 001' / '004' / '034' (the spelling their cameras are filed under; each router's live address is its
--      cameras' address; no cameras were filed under the old spelling and no router row held the new one). No audit row.
--
-- After (13:21 UTC): linkDoubt on 5 of 284 routers: SPOTTER 222 -> SPOTTER 224, SPOTTER 224 -> SPOTTER 222,
-- SOLARSPOTTER 051 -> SOLARSPOTTER 029 (these three look attached to the wrong unit), and SNIPPER 500 (ASAP/COS) -> SNIPER 500,
-- SPOTTER 305 -> SPOTTER NVR 305 (same unit by address, filed under a different name; NOT renamed, waiting on James).
-- The three renamed routers now read online with canRestart under their units' names. Sweep watchdog ok. 0 restarts sent.
--
-- Later the same day (~13:45 UTC, 7:45 AM CT), migration cos_router_rows_renamed_500_305_v1, on James's "You do it":
--   public.camera_unit_routers id 112 'SNIPPER 500 (ASAP/COS)' -> 'SNIPER 500' (serial RF3022431414935) and
--   id 283 'SPOTTER 305' -> 'SPOTTER NVR 305' (serial RF3152533023868). Same routers, same live addresses; the name is
--   the one their cameras are filed under. No router row held either new name. No audit row. After: linkDoubt on 3 of
--   284 (SPOTTER 222, SPOTTER 224, SOLARSPOTTER 051); both renamed routers read online with canRestart. 0 restarts sent.
--   Rollback of this step:
--     update public.camera_unit_routers set unit_key = 'SNIPPER 500 (ASAP/COS)' where id = 112;
--     update public.camera_unit_routers set unit_key = 'SPOTTER 305' where id = 283;
--
-- Rollback:
--   update public.camera_unit_routers set unit_key = 'SOLAR SPOTTER 001' where id = 44;
--   update public.camera_unit_routers set unit_key = 'SOLAR SPOTTER 004' where id = 47;
--   update public.camera_unit_routers set unit_key = 'SOLAR SPOTTER 034' where id = 135;
--   In cos_router_details_v1 remove the 'linkDoubt' entry (its two comment lines and six code lines);
--   in cos_router_restart_begin_v1 put the two guard comparisons back to "d.unit_key <> v_unit" and "d.unit_key = v_unit".
--   Expected md5 after: details 65d44be616f3bbc84728e63f23defb93, begin 304b7518693aaef2800089d4d0eb0833.

do $t$
declare
  v_b text := pg_get_functiondef('public.cos_router_restart_begin_v1(text,uuid,text,boolean)'::regprocedure);
  v_d text := pg_get_functiondef('public.cos_router_details_v1()'::regprocedure);
  a1 text := E'   where d.public_ip is not null and d.unit_key <> v_unit and split_part(';
  a2 text := E'(select 1 from public.camera_devices d where d.unit_key = v_unit\n       and d.public_ip is not null and split_part(';
  v_anchor text := E'        ''detailsAt'', r.inhand_details_at,\n';
begin
  if md5(v_b) <> '304b7518693aaef2800089d4d0eb0833' then raise exception 'begin changed (md5 %)', md5(v_b); end if;
  if md5(v_d) <> '65d44be616f3bbc84728e63f23defb93' then raise exception 'details changed (md5 %)', md5(v_d); end if;
  if (length(v_b) - length(replace(v_b, a1, ''))) / length(a1) <> 1 or (length(v_b) - length(replace(v_b, a2, ''))) / length(a2) <> 1
     or (length(v_d) - length(replace(v_d, v_anchor, ''))) / length(v_anchor) <> 1 then raise exception 'anchor not found exactly once'; end if;
  v_b := replace(v_b, a1, E'   where d.public_ip is not null and regexp_replace(upper(d.unit_key), ''[^A-Z0-9]'', '''', ''g'') <> regexp_replace(upper(v_unit), ''[^A-Z0-9]'', '''', ''g'') and split_part(');
  v_b := replace(v_b, a2, E'(select 1 from public.camera_devices d where regexp_replace(upper(d.unit_key), ''[^A-Z0-9]'', '''', ''g'') = regexp_replace(upper(v_unit), ''[^A-Z0-9]'', '''', ''g'')\n       and d.public_ip is not null and split_part(');
  execute v_b;
  execute replace(v_d, v_anchor, v_anchor
    || E'        -- The same test the restart uses: this router''s live address is on record for another unit''s cameras and not this\n'
    || E'        -- unit''s. Unit names are compared on letters and digits only, so a different spelling of one unit is not "another".\n'
    || E'        ''linkDoubt'', case when t.ok and not exists (select 1 from public.camera_devices d\n'
    || E'              where regexp_replace(upper(d.unit_key), ''[^A-Z0-9]'', '''', ''g'') = regexp_replace(upper(r.unit_key), ''[^A-Z0-9]'', '''', ''g'')\n'
    || E'                and d.public_ip is not null and split_part(d.public_ip::text, ''/'', 1) = r.inhand_public_ip)\n'
    || E'          then (select string_agg(distinct d.unit_key, '', '') from public.camera_devices d\n'
    || E'                 where d.public_ip is not null and split_part(d.public_ip::text, ''/'', 1) = r.inhand_public_ip\n'
    || E'                   and regexp_replace(upper(d.unit_key), ''[^A-Z0-9]'', '''', ''g'') <> regexp_replace(upper(r.unit_key), ''[^A-Z0-9]'', '''', ''g'')) end,\n');
  update public.camera_unit_routers r set unit_key = n.new_key, updated_at = now()
    from (values ('SOLAR SPOTTER 001','SOLARSPOTTER 001'),('SOLAR SPOTTER 004','SOLARSPOTTER 004'),('SOLAR SPOTTER 034','SOLARSPOTTER 034')) n(old_key, new_key)
   where r.unit_key = n.old_key and not exists (select 1 from public.camera_unit_routers o where o.unit_key = n.new_key);
end $t$;
