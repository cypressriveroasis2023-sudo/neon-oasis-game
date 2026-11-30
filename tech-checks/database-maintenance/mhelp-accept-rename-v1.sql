-- Operations (tughscoxralhofrckvxy): Owner accepts an mHelp rename.
--
-- Why: cos-mhelp-inventory-sync keeps `holdReason: api_equipment_label_changed`
-- forever once a Product is renamed in mHelp, even when the new name is right.
-- A held Sniper / CAM V is left out of the automatic camera check
-- (endpoint-source `existing_source_hold`). Sniper 318 (A# 1832148) is the one
-- field camera losing its check this way.
--
-- What: an append-only list of accepted renames. The baseline the sync reads
-- carries the latest acceptance per Product (last 30 days). The sync clears the
-- hold only when, at that run, the Product is still held for a label change,
-- its name is unchanged since the held run, its type is unchanged, and mHelp's
-- name and edit time (`updatedAt`) are exactly the accepted ones. Any later edit
-- in mHelp makes the acceptance stop applying. No binding, link, tracker,
-- camera row or audit row is written. Nothing changes until the sync's next run
-- after both this file and the sync patch are live.
--
-- Rollback (in this order):
--   1. redeploy cos-mhelp-inventory-sync v32 (main before this change);
--   2. restore the baseline: execute the definition saved by this file,
--      select definition from cos_mhelp_placement_private.function_backups
--       where name = 'public.cos_mhelp_inventory_baseline()' order by saved_at desc limit 1;
--   3. drop function public.cos_mhelp_accept_rename_v1(text,text,text);
--      drop table cos_mhelp_placement_private.accepted_label_changes;
-- A hold already cleared stays cleared after rollback (the sync carries null);
-- to hold it again, rename the Product in mHelp or ask for a scoped review.

begin;

create table if not exists cos_mhelp_placement_private.accepted_label_changes (
  id bigint generated always as identity primary key,
  product_id text not null check (product_id ~ '^[1-9][0-9]{0,14}$'),
  label text not null check (length(label) between 1 and 250),
  api_updated_at text not null check (length(api_updated_at) between 10 and 64),
  accepted_by text not null check (length(accepted_by) between 1 and 120),
  note text check (note is null or length(note) <= 300),
  accepted_at timestamptz not null default clock_timestamp()
);
revoke all on cos_mhelp_placement_private.accepted_label_changes from public, anon, authenticated;

create or replace function cos_mhelp_placement_private.accepted_label_changes_append_only()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'accepted_label_changes is append-only'; end $$;
drop trigger if exists accepted_label_changes_append_only on cos_mhelp_placement_private.accepted_label_changes;
create trigger accepted_label_changes_append_only
  before update or delete on cos_mhelp_placement_private.accepted_label_changes
  for each row execute function cos_mhelp_placement_private.accepted_label_changes_append_only();

create table if not exists cos_mhelp_placement_private.function_backups (
  name text not null, saved_at timestamptz not null default clock_timestamp(), definition text not null);
revoke all on cos_mhelp_placement_private.function_backups from public, anon, authenticated;

-- Owner action. Eligible only for a Product the active upload holds for a label
-- change, with the given name matching mHelp's current name (spaces aside),
-- not marked DO NOT USE / MISSING, and with no other hold flags.
create or replace function public.cos_mhelp_accept_rename_v1(p_product_id text, p_label text, p_accepted_by text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int; norm text := regexp_replace(btrim(coalesce(p_label,'')), '\s+', ' ', 'g');
begin
  select count(*), min(x::text)::jsonb into n, r
  from cos_mhelp_placement_private.upload_batches b
  cross join lateral jsonb_array_elements(b.records) x
  where b.source_sha256 = (select active_sha256 from cos_mhelp_placement_private.upload_control)
    and x->>'productId' = p_product_id;
  if n <> 1 then return jsonb_build_object('ok', false, 'reason', 'product_not_in_active_upload'); end if;
  if r->>'holdReason' is distinct from 'api_equipment_label_changed' then
    return jsonb_build_object('ok', false, 'reason', 'not_held_for_rename', 'holdReason', r->>'holdReason'); end if;
  if regexp_replace(btrim(r->>'unitNumber'), '\s+', ' ', 'g') <> norm then
    return jsonb_build_object('ok', false, 'reason', 'name_differs', 'mhelpName', r->>'unitNumber'); end if;
  if r->>'lifecycle' is distinct from 'UNFLAGGED' or coalesce((r->>'placementHeld')::boolean, false) then
    return jsonb_build_object('ok', false, 'reason', 'not_in_use', 'lifecycle', r->>'lifecycle'); end if;
  if coalesce(r->'sourceDates'->>'apiUpdatedAt', '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'no_mhelp_edit_time'); end if;
  if coalesce(btrim(p_accepted_by), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'who_accepted_required'); end if;
  insert into cos_mhelp_placement_private.accepted_label_changes(product_id, label, api_updated_at, accepted_by, note)
  values (p_product_id, r->>'unitNumber', r->'sourceDates'->>'apiUpdatedAt', btrim(p_accepted_by), p_note);
  return jsonb_build_object('ok', true, 'productId', p_product_id, 'label', r->>'unitNumber',
    'apiUpdatedAt', r->'sourceDates'->>'apiUpdatedAt', 'clearsAt', 'next mHelp sync (every 15 minutes)');
end $$;
revoke all on function public.cos_mhelp_accept_rename_v1(text,text,text,text) from public, anon, authenticated;
grant execute on function public.cos_mhelp_accept_rename_v1(text,text,text,text) to service_role;

-- Baseline: anchored edit, refuses to run on a changed definition.
do $do$
declare d text := pg_get_functiondef('public.cos_mhelp_inventory_baseline()'::regprocedure);
  anchor text := 'select original.value || jsonb_build_object(''cameraSnapshotSources''';
  repl text := 'select original.value || jsonb_build_object(''acceptedLabelChanges'',(select coalesce(jsonb_agg(jsonb_build_object(''productId'',a.product_id,''label'',a.label,''apiUpdatedAt'',a.api_updated_at) order by a.product_id),''[]''::jsonb) from (select distinct on (product_id) product_id,label,api_updated_at from cos_mhelp_placement_private.accepted_label_changes where accepted_at>clock_timestamp()-interval ''30 days'' order by product_id,accepted_at desc,id desc) a),''cameraSnapshotSources''';
begin
  if md5(d) <> '2d0cc9243682d7d405b9e382a76fd4ae' then raise exception 'cos_mhelp_inventory_baseline changed (md5 %), rebuild this edit', md5(d); end if;
  if (length(d) - length(replace(d, anchor, ''))) / length(anchor) <> 1 then raise exception 'anchor not unique'; end if;
  insert into cos_mhelp_placement_private.function_backups(name, definition) values ('public.cos_mhelp_inventory_baseline()', d);
  execute replace(d, anchor, repl);
end $do$;

commit;
