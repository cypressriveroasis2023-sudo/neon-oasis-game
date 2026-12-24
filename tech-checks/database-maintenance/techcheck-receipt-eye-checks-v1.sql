-- Tech Check: on a receipt, Service answers what eyes can see.
--
-- James, 24 Dec 2026: "I need a perfect flow back and forth that makes it easy
-- for the techs to do their jobs." Since 25 Nov a Service receipt had to answer
-- IT's whole bench checklist again (11 lines for a Sniper install, 29 for a
-- Helios), including things nobody can see at the tailgate ("Was all required
-- information sent to the Monitoring Center?"). IT already signs every one of
-- those at checkout, and the database refuses a checkout with any of them
-- failed.
--
-- After this change a receipt is accepted when, for every unit Service
-- received, two answers are given, Pass or Problem (true / false):
--   number_matches   Does the unit say <Sniper 001>?
--   no_damage        Is it free of damage?
-- They are the first two questions a tech already answers when a unit comes
-- from another truck (truck_take_v1). A Problem is saved as a difference
-- ("check:number_matches" / "check:no_damage"), the handoff goes to IT / Owner
-- review instead of being accepted, and Notes must say what is wrong: exactly
-- as a failed check does today. SIMs, batteries and parts are still compared
-- with what IT sent, as before.
--
-- A phone that still has the older screen sends IT's whole list and no eye
-- answers; that receipt is checked the old way, unchanged. So this can be
-- applied before the screens are published, and it must be: the new screen
-- sends only the two answers.
--
-- Applied by editing the live function text in place, guarded by its md5 and by
-- an anchor that must be found exactly once, so nothing else in it changes.
-- Re-running is a no-op. No table, trigger, cron job or edge function changes;
-- the signed PDF prints the two answers like any other check.
--
-- The held package operations/transfer-placement-review/ replaces this function
-- and must carry this block too before it is ever applied.
--
-- Rollback (puts the 25 Nov rule back; publish the older screens first, or a
-- receipt from the new screen is refused with "Answer every check"):
--   do $$ begin execute (select definition from app_private.techcheck_receipt_eye_checks_backup_v1 where fn='submit_techcheck_transfer_v2'); end $$;

create table if not exists app_private.techcheck_receipt_eye_checks_backup_v1(
  fn text primary key, definition text not null, saved_at timestamptz not null default now()
);
revoke all on app_private.techcheck_receipt_eye_checks_backup_v1 from public, anon, authenticated;

do $migration$
declare
  sig constant regprocedure := 'app_private.submit_techcheck_transfer_v2(uuid,uuid,text,integer,uuid,jsonb,jsonb,jsonb,jsonb,text,text)'::regprocedure;
  def text := pg_get_functiondef(sig);
  anchor constant text := $a$   -- Service answers the same checklist IT passed, Pass or Problem for every line.
   for item in select value from jsonb_array_elements(items) loop
    select * into equipment from public.equipment_master where equipment_key=item->>'equipment_key';
    if not found then continue;end if;
$a$;
  replacement constant text := $a$   -- TC_RECEIPT_EYE_CHECKS_V1: Service answers what eyes can see, the right unit and no damage, Pass or Problem.
   -- IT's bench checks stay IT's own, signed at checkout. A phone on the older screen sends IT's whole list: checked as before.
   for item in select value from jsonb_array_elements(items) loop
    select * into equipment from public.equipment_master where equipment_key=item->>'equipment_key';
    if not found then continue;end if;
    if jsonb_typeof(p_checks->(item->>'equipment_key')->'number_matches')='boolean' and jsonb_typeof(p_checks->(item->>'equipment_key')->'no_damage')='boolean' then
     foreach field in array array['number_matches','no_damage'] loop
      if not (p_checks->(item->>'equipment_key')->>field)::boolean then
       differences:=differences||jsonb_build_array(jsonb_build_object('equipment_key',item->>'equipment_key','field','check:'||field,'expected',true,'actual',false));
      end if;
     end loop;
     continue;
    end if;
$a$;
begin
  if position('TC_RECEIPT_EYE_CHECKS_V1' in def) > 0 then raise notice 'Receipt eye checks already applied.'; return; end if;
  if md5(def) is distinct from '34eda296fd728d455244c7337f01c6b3' then
    raise exception 'submit_techcheck_transfer_v2 is not the reviewed version (md5 %). Not changed.', md5(def);
  end if;
  if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
    raise exception 'Receipt anchor not found exactly once. Not changed.';
  end if;
  insert into app_private.techcheck_receipt_eye_checks_backup_v1(fn, definition) values('submit_techcheck_transfer_v2', def) on conflict do nothing;
  execute replace(def, anchor, replacement);
end
$migration$;
