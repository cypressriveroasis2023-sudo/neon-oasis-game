-- My day for IT (James Martin, 1 Jan 2027, 11:26 AM CT: "I would like Victor to have the same look and feel when he
-- opens his phone ... they can see what they need to do, what they need to send back and take in and things they
-- haven't done to close jobs out"; "A yes DO IT" = the Service screen first, then Victor's).
-- Project: Tech Check (goqrnolcvqnirjmzaeyk).
-- STATUS: APPLIED 1 Jan 2027, about 7:35 PM CT, as migration cos_it_day_v1, on James's "Yes" (7:20 PM CT).
--
-- What it adds: one read-only function. Nothing existing is changed: no table, no cron job, no audit action, no
-- trigger, no existing function. It is for the service key only (the cos-field-jobs function, action it_day).
-- Rollback: drop function public.cos_it_day_v1();

-- What Tech Check has waiting for IT right now. Read only. The same tables IT's own Tech Check screens read:
-- what Service sent back and IT has not checked in, handoffs Service has not signed or signed with a difference,
-- a real tech's truck with an empty or used slot, the shelf's ready count per kind, the shelf's Not ready yet list,
-- units in repair, and equipment a tech asked for on a COS job. "Ready", "Not ready yet", "in repair" and the tech list
-- are the shelf's own (shelf_ready_v1, shelf_waiting_v1, techcheck_repairs_open_v1, shelf_v1's techs), so this screen
-- and the shelf page cannot disagree. A LATER CHANGE TO THOSE, or to the state names of techcheck_transfers,
-- techcheck_ticketfree_returns_v1 or service_truck_units, MUST KEEP THIS IN STEP.
create function public.cos_it_day_v1() returns jsonb
language sql stable security definer set search_path to '' as $$
  with techs as (
    -- The shelf's own list of techs (public.shelf_v1): active Service accounts, never a test login.
    select p.user_id, coalesce(nullif(btrim(p.full_name), ''), p.username) as name
    from public.profiles p where p.role::text = 'service' and p.active and p.archived_at is null
      and coalesce(nullif(p.full_name, ''), p.username) !~* '^test'),
  -- The shelf's own "ready" (app_private.shelf_ready_v1): tested, still free in the shop, not sent or tested again since.
  ready as (select s.family, count(*)::int as n from app_private.shelf_ready_v1() s group by 1)
  select jsonb_build_object(
    -- How many of each kind the shelf wants: at least 2, or one per Service tech (start-here/shelf.js shelfWant,
    -- app_private.techcheck_shelf_low_v1).
    'want', greatest(2, (select count(*) from techs))::int,
    'take_in', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'family', r.family, 'tag', r.unit_tag, 'from', r.service_tech_name, 'at', r.submitted_at,
          'used', nullif(btrim(concat_ws(' ', r.used_family, r.used_tag)), ''), 'note', nullif(left(btrim(coalesce(r.notes, '')), 200), ''), 'review', r.state = 'identity_review') order by r.submitted_at)
      from app_private.techcheck_ticketfree_returns_v1 r where r.state in ('waiting_it', 'identity_review')), '[]'::jsonb),
    'unsigned', coalesce((select jsonb_agg(jsonb_build_object('what', (select string_agg(concat_ws(' ', u->>'family', u->>'unit_tag'), ', ') from jsonb_array_elements(t.manifest) u),
          'to', t.service_name, 'at', t.updated_at, 'why', t.purpose) order by t.updated_at)
      from app_private.techcheck_transfers t where t.state = 'awaiting_service' and jsonb_typeof(t.manifest) = 'array'), '[]'::jsonb),
    'differences', coalesce((select jsonb_agg(jsonb_build_object('what', (select string_agg(concat_ws(' ', u->>'family', u->>'unit_tag'), ', ') from jsonb_array_elements(t.manifest) u),
          'to', t.service_name, 'at', t.updated_at) order by t.updated_at)
      from app_private.techcheck_transfers t where t.state = 'discrepancy' and jsonb_typeof(t.manifest) = 'array'), '[]'::jsonb),
    'trucks', coalesce((select jsonb_agg(jsonb_build_object('tech', x.name, 'type', u.equipment_type, 'used', u.status = 'used_restock_due', 'ready', coalesce(r.n, 0)) order by x.name, u.equipment_type)
      from public.service_truck_units u join techs x on x.user_id = u.service_tech_id left join ready r on r.family = u.equipment_type
      where u.status in ('unassigned', 'used_restock_due')), '[]'::jsonb),
    'shelf', (select jsonb_agg(jsonb_build_object('family', k.f, 'ready', coalesce(r.n, 0)) order by k.o)
      from (values ('Sniper', 1), ('Ranger', 2), ('Spotter', 3), ('Solar Spotter', 4)) k(f, o) left join ready r on r.family = k.f),
    'not_ready', coalesce((select jsonb_agg(jsonb_build_object('family', w.family, 'tag', w.unit_tag, 'needs', w.needs, 'note', nullif(w.note, ''), 'at', w.noted_at) order by w.noted_at)
      from app_private.shelf_waiting_v1() w), '[]'::jsonb),
    'repairs', coalesce((select jsonb_agg(jsonb_build_object('family', q.family, 'tag', q.unit_tag, 'since', q.since, 'problem', nullif(left(btrim(coalesce(q.problem, '')), 200), ''), 'from', q.came_from) order by q.since)
      from app_private.techcheck_repairs_open_v1() q), '[]'::jsonb),
    'asks', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'job', a.job_id, 'text', a.text, 'at', a.at, 'tech', j.tech_name, 'site', j.site, 'ticket', j.ticket) order by a.at)
      from public.cos_field_job_asks a join public.cos_field_jobs j on j.id = a.job_id where a.kind = 'equipment' and a.answered_at is null), '[]'::jsonb));
$$;
revoke all on function public.cos_it_day_v1() from public, anon, authenticated;
grant execute on function public.cos_it_day_v1() to service_role;
