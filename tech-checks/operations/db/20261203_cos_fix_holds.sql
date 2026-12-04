-- COS Board Fix list, Operations side (James, 3 Dec 2026). Needs 20261203 hold_releases (see
-- tech-checks/docs/db-changes/20261203_mhelp_hold_release_and_vcc_gone.md).
--
-- public.cos_fix_holds_v1()                   mHelp Products on the "label changed" hold with no binding, from the
--                                             active upload: what the Fix list shows.
-- public.cos_fix_hold_release_v1(id, name, by) the Continue for one: releases the hold for that exact current name.
--                                             Refused unless the active upload has that Product on that hold under
--                                             exactly that name. A later rename holds it again by itself.
-- Both service_role only; called by the cos-fix-holds edge function, which only Tech Check's cos-fix-list calls.

create or replace function public.cos_fix_holds_v1()
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('contract', 'COS_FIX_HOLDS_V1', 'items', coalesce(jsonb_agg(jsonb_build_object(
      'productId', r->>'productId', 'unitNumber', r->>'unitNumber', 'category', r->>'category',
      'placement', r->>'placement', 'customer', r->>'customer') order by r->>'unitNumber'), '[]'::jsonb))
  from jsonb_array_elements(cos_mhelp_placement_private.upload_snapshot()->'records') r
  where r->>'holdReason' = 'api_equipment_label_changed' and (r->'binding' is null or r->'binding' = 'null'::jsonb)
    and r->>'lifecycle' = 'UNFLAGGED'
$$;
revoke all on function public.cos_fix_holds_v1() from public, anon, authenticated;
grant execute on function public.cos_fix_holds_v1() to service_role;

create or replace function public.cos_fix_hold_release_v1(p_product_id text, p_unit_number text, p_approved_by text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_rec jsonb;
begin
  if coalesce(p_product_id, '') !~ '^[1-9][0-9]{0,14}$' or coalesce(btrim(p_approved_by), '') = '' or length(p_approved_by) > 160
     or coalesce(p_unit_number, '') = '' or length(p_unit_number) > 250 then
    raise exception 'The request is incomplete' using errcode = 'PT400';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cos_fix_hold_release', 0));
  select r into v_rec from jsonb_array_elements(cos_mhelp_placement_private.upload_snapshot()->'records') r where r->>'productId' = p_product_id;
  if v_rec is null then raise exception 'mHelp does not list A# % right now.', p_product_id using errcode = 'PT409'; end if;
  if v_rec->>'holdReason' is distinct from 'api_equipment_label_changed' then
    return jsonb_build_object('contract', 'COS_FIX_HOLD_RELEASED_V1', 'productId', p_product_id, 'unitNumber', v_rec->>'unitNumber', 'already', true);
  end if;
  if v_rec->'binding' is not null and v_rec->'binding' <> 'null'::jsonb then
    raise exception 'This unit has a reviewed link, so it is not released here.' using errcode = 'PT409';
  end if;
  if v_rec->>'unitNumber' is distinct from p_unit_number then
    raise exception 'mHelp now names A# % "%", not "%". Look again before you continue.', p_product_id, v_rec->>'unitNumber', p_unit_number using errcode = 'PT409';
  end if;
  if not exists (select 1 from cos_mhelp_placement_private.hold_releases h where h.product_id = p_product_id and h.unit_number = p_unit_number) then
    insert into cos_mhelp_placement_private.hold_releases (product_id, unit_number, hold_reason, approved_by, note)
    values (p_product_id, p_unit_number, 'api_equipment_label_changed', left(btrim(p_approved_by), 160), 'Continue on the COS Fix list');
  end if;
  return jsonb_build_object('contract', 'COS_FIX_HOLD_RELEASED_V1', 'productId', p_product_id, 'unitNumber', p_unit_number, 'already', false);
end $$;
revoke all on function public.cos_fix_hold_release_v1(text, text, text) from public, anon, authenticated;
grant execute on function public.cos_fix_hold_release_v1(text, text, text) to service_role;

-- Rollback: drop function public.cos_fix_hold_release_v1(text,text,text); drop function public.cos_fix_holds_v1();
-- (release rows already written stay; see the hold_releases record for removing one.)
