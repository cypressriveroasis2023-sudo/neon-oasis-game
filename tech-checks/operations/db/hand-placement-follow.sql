-- A placement set by hand steps aside once mHelp agrees with it (James, 26 Dec 2026: "But couldn't cos do it for me?",
-- "Do it all"). Operations (tughscoxralhofrckvxy).
-- Why: Solar Spotter 044 was set to Shop by hand on 11 Dec. mHelp followed on 14 Dec, then sent the unit to Clark
-- Construction on 24 Dec, but the old hand entry kept it in the Shop on the Board.
-- Rule: the newest hand placement of a unit is cleared when exactly one current mHelp record carries that unit's name
-- (letters and digits only) and says the same place. From then on the Board follows mHelp. A hand placement mHelp has
-- never agreed with is left alone: a person decides, and Needs you shows it.
-- Append only: one 'clear' row in the hand-edit log per unit, by "COS (automatic)". Nothing is written to mHelp.
begin;
set local lock_timeout='2s';
create or replace function cos_fleet_hand_edit_private.placement_retire_v1(p_edit cos_fleet_hand_edit_private.unit_status_edit_log, p_reason text)
returns void language sql security definer set search_path='' as $$
 insert into cos_fleet_hand_edit_private.unit_status_edit_log(id,organization_id,unit_key,field,action,value,provider_value,actor,actor_name,actor_role,reason)
 values (gen_random_uuid(),p_edit.organization_id,p_edit.unit_key,'placement','clear',null,p_edit.value,'00000000-0000-4000-8000-0000000c05f0','COS (automatic)','it',p_reason)
$$;
create or replace function cos_fleet_hand_edit_private.placement_follow_v1() returns integer
language plpgsql security definer set search_path='' set statement_timeout='15s' as $$
declare recs jsonb; e cos_fleet_hand_edit_private.unit_status_edit_log; n integer:=0; places text[];
begin
 perform pg_advisory_xact_lock(hashtextextended('cos_camera_unit_hand_edit',0));
 -- The active list only, and only while mHelp is being read: an old list proves nothing.
 select b.records into recs from cos_mhelp_placement_private.live_inventory_control c
  join cos_mhelp_placement_private.upload_batches b on b.source_sha256=c.active_source_sha256
  where c.singleton and c.enabled and c.last_success_at>now()-interval '45 minutes';
 if recs is null or jsonb_typeof(recs)<>'array' then return 0; end if;
 for e in select h.* from (select distinct on (organization_id,upper(btrim(unit_key))) * from cos_fleet_hand_edit_private.unit_status_edit_log
   where field='placement' order by organization_id,upper(btrim(unit_key)),seq desc) h where h.action='set' and h.recorded_at<now()-interval '1 hour' loop
  select array_agg(r->>'placement') into places from jsonb_array_elements(recs) r
   where regexp_replace(upper(coalesce(r->>'unitNumber','')),'[^A-Z0-9]','','g')=regexp_replace(upper(e.unit_key),'[^A-Z0-9]','','g');
  if array_length(places,1)=1 and places[1]=e.value then
   perform cos_fleet_hand_edit_private.placement_retire_v1(e,'mHelp now says '||e.value||' too, so COS follows mHelp from here.'); n:=n+1;
  end if;
 end loop;
 return n;
end $$;
revoke all on function cos_fleet_hand_edit_private.placement_retire_v1(cos_fleet_hand_edit_private.unit_status_edit_log,text) from public,anon,authenticated,service_role;
revoke all on function cos_fleet_hand_edit_private.placement_follow_v1() from public,anon,authenticated,service_role;
commit;

-- Once, at release, for hand placements mHelp already agreed with and has since moved on from (Solar Spotter 044):
--   run operations/db/hand-placement-follow-once.sql
-- Then: select cron.schedule('cos-hand-placement-follow','11,26,41,56 * * * *','select cos_fleet_hand_edit_private.placement_follow_v1()');
-- Rollback: select cron.unschedule('cos-hand-placement-follow');
--   drop function cos_fleet_hand_edit_private.placement_follow_v1();
--   drop function cos_fleet_hand_edit_private.placement_retire_v1(cos_fleet_hand_edit_private.unit_status_edit_log,text);
--   A unit is put back by setting it by hand again on its card (the log is append only).
