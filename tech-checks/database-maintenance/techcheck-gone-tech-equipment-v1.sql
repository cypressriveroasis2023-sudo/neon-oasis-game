-- Equipment still logged to a technician who has left.
--
-- Nick Marin was archived on 9 Dec. Four units, three SIMs and two unsigned
-- handoffs stayed in his name, and nothing said so: the Manager check saw the
-- two handoffs only because they were slow, not because the man they were
-- addressed to no longer exists. Deactivating an account moved none of it.
--
-- This adds one key, 'gone_tech_equipment', to public.techcheck_handoff_gaps_v1.
-- Anchored edit: it is applied once and is a no-op afterwards.
--
-- Rollback: the previous definition is kept in
--   app_private.techcheck_gone_tech_backup_v1.
--     create or replace function ... (text from that table)

do $migration$
declare
  gp constant regprocedure := 'public.techcheck_handoff_gaps_v1(timestamptz)'::regprocedure;
  gp_def text := pg_get_functiondef(gp);
  anchor constant text := $a$    'handoffs_not_finished', coalesce(($a$;
  added constant text := $a$    'gone_tech_equipment', coalesce((
      select jsonb_agg(g order by g->>'tech', g->>'item')
      from (
        select jsonb_build_object('tech', coalesce(p.full_name,p.username,'Unknown'), 'left_on', p.archived_at,
                 'holds', 'truck unit', 'item', concat_ws(' ', u.equipment_type, u.unit_tag), 'since', u.assigned_at) as g
        from public.service_truck_units u join public.profiles p on p.user_id = u.service_tech_id
        where (p.active is not true or p.archived_at is not null)
          and nullif(btrim(coalesce(u.unit_tag,'')),'') is not null
          and coalesce(p.full_name,p.username,'') not ilike 'test %'
        union all
        select jsonb_build_object('tech', coalesce(p.full_name,p.username,'Unknown'), 'left_on', p.archived_at,
                 'holds', 'SIM', 'item', s.sim_number, 'since', s.assigned_at)
        from public.service_truck_sims s join public.profiles p on p.user_id = s.service_tech_id
        where (p.active is not true or p.archived_at is not null)
          and nullif(btrim(coalesce(s.sim_number,'')),'') is not null
          and coalesce(p.full_name,p.username,'') not ilike 'test %'
        union all
        select jsonb_build_object('tech', coalesce(p.full_name,p.username,t.service_name), 'left_on', p.archived_at,
                 'holds', 'unsigned handoff',
                 'item', (select string_agg(concat_ws(' ', m->>'family', m->>'unit_tag'), ', ') from jsonb_array_elements(t.manifest) m),
                 'since', t.created_at)
        from app_private.techcheck_transfers t join public.profiles p on p.user_id = t.service_actor
        where (p.active is not true or p.archived_at is not null)
          and t.state not in ('accepted','cancelled','returned_review','returned_repair')
      ) s), '[]'::jsonb),
$a$;
begin
  create table if not exists app_private.techcheck_gone_tech_backup_v1(fn text primary key, definition text not null, saved_at timestamptz not null default now());
  revoke all on app_private.techcheck_gone_tech_backup_v1 from public, anon, authenticated;

  if position('gone_tech_equipment' in gp_def) > 0 then
    raise notice 'Gone-tech check already applied.';
    return;
  end if;
  if (length(gp_def)-length(replace(gp_def,anchor,'')))/length(anchor) <> 1 then
    raise exception 'Gaps anchor not found exactly once. Not changed.';
  end if;
  insert into app_private.techcheck_gone_tech_backup_v1(fn, definition)
    values('techcheck_handoff_gaps_v1', gp_def) on conflict do nothing;
  execute replace(gp_def, anchor, added || anchor);
end $migration$;
