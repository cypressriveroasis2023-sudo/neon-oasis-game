-- Down-unit emails honour a unit moved to the Shop by hand on the COS Board.
-- Operations (tughscoxralhofrckvxy), applied 13 Dec 2026 ~03:41 UTC (Sat 12 Dec, 9:41 PM CT), migration
-- cos_down_email_roster_hand_shop_v1. James, 12 Dec: "Do it" (item 2 of the open list after the devil's-advocate review:
-- the watch still listed Solar Spotter 008, which he had moved to Shop on the Board).
--
-- What changed: public.cos_down_email_roster_v1 (anchored edit, md5 da3a6868... -> 14a1d60b...). An item that mHelp lists as
-- FIELD is returned as SHOP when the newest hand placement for the same unit name in
-- cos_fleet_hand_edit_private.unit_status_edit_log is "set SHOP". Names are matched on letters and digits only
-- ("Solar Spotter 008" = "SOLARSPOTTER 008"). Only FIELD -> SHOP; a hand "FIELD" never puts a shop unit on the watch.
-- No function redeploy: cos-down-unit-email already skips an item that is not FIELD ("not in the field").
--
-- Rolled-back trial first: 816 items before and after, exactly three changed (Solar Spotter 008, 044, 052: FIELD -> SHOP),
-- every other key of the answer identical. After apply, the 03:43 UTC run of the watch set those three to
-- out_of_scope / "not in the field". Mode is still dry_run (copies to valarm@).
--
-- Watch: when the hand placement is cleared or set back to FIELD, the unit returns to the watch and its 24 h settling
-- time restarts (run.ts line 153). A unit whose mHelp name and Board name differ beyond spaces and punctuation is not
-- matched (today: Spotter 236 and 246 have no same-name mHelp item, so nothing changes for them).
--
-- Rollback: in public.cos_down_email_roster_v1 remove the "hand_shop text[] := ..." declaration (and its two comment
-- lines) and put the placement line back to:   'placement', r->>'placement',
-- Expected md5 after: da3a6868d8b352b4694f30427d35ed20.

do $t$
declare
  v_def text := pg_get_functiondef('public.cos_down_email_roster_v1()'::regprocedure);
  v_a text := 'ids text[]; customers text[];';
  v_b text := E'''placement'', r->>''placement'',';
begin
  if md5(v_def) <> 'da3a6868d8b352b4694f30427d35ed20' then raise exception 'roster changed (md5 %)', md5(v_def); end if;
  if (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1 or (length(v_def) - length(replace(v_def, v_b, ''))) / length(v_b) <> 1 then raise exception 'anchor not found exactly once'; end if;
  v_def := replace(v_def, v_a, v_a || E'\n  -- Units the Owner or IT moved to the Shop by hand on the COS Board while mHelp still lists them in the field\n  -- (James, 12 Dec 2026: the down-unit emails must honour that move). Matched by name, letters and digits only.\n  hand_shop text[] := coalesce((select array_agg(regexp_replace(h.k, ''[^A-Z0-9]'', '''', ''g''))\n      from (select distinct on (upper(btrim(e.unit_key))) upper(btrim(e.unit_key)) k, e.action, e.value\n              from cos_fleet_hand_edit_private.unit_status_edit_log e where e.field = ''placement''\n             order by upper(btrim(e.unit_key)), e.seq desc) h\n     where h.action = ''set'' and h.value = ''SHOP''), ''{}''::text[]);');
  v_def := replace(v_def, v_b, E'''placement'', case when r->>''placement'' = ''FIELD'' and regexp_replace(upper(coalesce(r->>''unitNumber'', '''')), ''[^A-Z0-9]'', '''', ''g'') = any(hand_shop) then ''SHOP'' else r->>''placement'' end,');
  execute v_def;
end $t$;
