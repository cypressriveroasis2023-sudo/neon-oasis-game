-- Router restart: wrong-unit guard. Tech Check (goqrnolcvqnirjmzaeyk), applied 13 Dec 2026 ~05:57 UTC
-- (Sat 12 Dec, 11:57 PM CT), migration cos_router_restart_wrong_unit_guard_v1.
-- James, 12 Dec 11:53 PM: "Are all the routers attached to the correct unit?", then "Yes" to adding this rule.
--
-- What changed: public.cos_router_restart_begin_v1 (anchored edit, md5 0db206f7... -> 304b7518...). After the online check
-- and before the shop-trial check, a restart is refused (code link_in_doubt) when the router's live InHand address
-- (camera_unit_routers.inhand_public_ip) is the public_ip on record for another unit's cameras and not for this unit's.
-- The message names the other unit. A router whose address matches no camera record, or whose unit has no camera
-- address on record, is not refused by this rule.
--
-- The check that prompted it (05:53 UTC, 274 linked routers with a live reading): 156 online routers share an address
-- with their own unit's cameras; 3 match another unit's cameras (SPOTTER 222 <-> SPOTTER 224 swapped; SOLARSPOTTER 051's
-- router shows SOLARSPOTTER 029's camera address); SPOTTER 236's router matches no camera record; 6 online units have no
-- camera address on record (SNIPER 208, SNIPPER 500 (ASAP/COS), SOLAR SPOTTER 001, 004, 034, SPOTTER 115); 108 were
-- offline and cannot be checked this way. No serial is linked to two units and no unit has two routers. The data does
-- not say which side is wrong (the router link or the camera record); nothing was relinked.
--
-- Rolled-back trial first: SPOTTER 222, SPOTTER 224 and SOLARSPOTTER 051 answered link_in_doubt naming the other unit;
-- SPOTTER 236 and HELIOS 012 (shop) were allowed; HELIOS 001 (field) was refused by the shop trial as before.
-- No restart has been sent (0 rows in inhand_private.router_restarts). No function redeploy, no cron change.
--
-- Rollback: in public.cos_router_restart_begin_v1 remove " v_other text;" from the declare line and the block from
-- "-- Wrong-unit guard" through its "end if;". Expected md5 after: 0db206f7e815d1786361c5ca0e1abc04.

do $t$
declare
  v_def text := pg_get_functiondef('public.cos_router_restart_begin_v1(text,uuid,text,boolean)'::regprocedure);
  v_a text := 'v_n integer; v_r record; v_last record; v_token text; v_id bigint; v_serial text;';
  v_b text := E'  if (p_shop_only or coalesce((select s.shop_only from inhand_private.restart_settings s where s.singleton), true)) and (\n';
begin
  if md5(v_def) <> '0db206f7e815d1786361c5ca0e1abc04' then raise exception 'begin changed (md5 %)', md5(v_def); end if;
  if (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1 or (length(v_def) - length(replace(v_def, v_b, ''))) / length(v_b) <> 1 then raise exception 'anchor not found exactly once'; end if;
  v_def := replace(v_def, v_a, v_a || ' v_other text;');
  v_def := replace(v_def, v_b,
    E'  -- Wrong-unit guard (James, 12 Dec 2026): when this router''s live address is the address on record for another\n'
    || E'  -- unit''s cameras and not this unit''s, the link is in doubt, and a restart could drop a different site.\n'
    || E'  select string_agg(distinct d.unit_key, '', '') into v_other from public.camera_devices d\n'
    || E'   where d.public_ip is not null and d.unit_key <> v_unit and split_part(d.public_ip::text, ''/'', 1) = v_r.inhand_public_ip;\n'
    || E'  if v_other is not null and not exists (select 1 from public.camera_devices d where d.unit_key = v_unit\n'
    || E'       and d.public_ip is not null and split_part(d.public_ip::text, ''/'', 1) = v_r.inhand_public_ip) then\n'
    || E'    return jsonb_build_object(''ok'', false, ''code'', ''link_in_doubt'', ''message'', ''This router''''s address matches the cameras on ''\n'
    || E'      || v_other || '', not this unit''''s. Check which unit the router is on before restarting it.'');\n'
    || E'  end if;\n' || v_b);
  execute v_def;
end $t$;
