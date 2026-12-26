-- Run once when hand-placement-follow.sql goes live: a hand placement that an mHelp list after it agreed with had done
-- its job, even if mHelp has since moved the unit on. Reads the saved lists; clears those hand entries.
do $$
declare e cos_fleet_hand_edit_private.unit_status_edit_log; agreed timestamptz;
begin
 for e in select h.* from (select distinct on (organization_id,upper(btrim(unit_key))) * from cos_fleet_hand_edit_private.unit_status_edit_log
   where field='placement' order by organization_id,upper(btrim(unit_key)),seq desc) h where h.action='set' loop
  select min(b.admitted_at) into agreed from cos_mhelp_placement_private.upload_batches b
   where b.admitted_at>e.recorded_at
    and (select count(*)=1 and bool_and(r->>'placement'=e.value) from jsonb_array_elements(b.records) r
      where regexp_replace(upper(coalesce(r->>'unitNumber','')),'[^A-Z0-9]','','g')=regexp_replace(upper(e.unit_key),'[^A-Z0-9]','','g'));
  if agreed is not null then
   perform cos_fleet_hand_edit_private.placement_retire_v1(e,'mHelp agreed on '||to_char(agreed at time zone 'America/Chicago','Mon FMDD')||', so COS follows mHelp from here.');
  end if;
 end loop;
end $$;
