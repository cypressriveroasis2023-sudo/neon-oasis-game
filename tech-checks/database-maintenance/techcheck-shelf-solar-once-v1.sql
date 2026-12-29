-- Shelf stock, 28 Dec 2026 (James: "A"): a Solar Spotter or a hybrid has to charge from solar before it goes on the shelf, and the
-- shelf's own test answers come back with each unit so a new install or a swap does not ask IT the same checks again.
-- Tech Check. Two shelf functions only, by anchored edit. Screens first, then this: an older screen has no solar question to answer.
create or replace function app_private.techcheck_runs_on_solar_v1(p_family text, p_name text) returns boolean language sql immutable set search_path to '' as $$
  select coalesce(p_family = 'Solar Spotter' or (p_family = 'Spotter' and p_name ~* '\msolar\M'), false)
$$;
revoke all on function app_private.techcheck_runs_on_solar_v1(text, text) from public, anon, authenticated;
do $$ declare d text; a text; b text; begin
  d := pg_get_functiondef('public.shelf_v1()'::regprocedure);
  if position('''checks'', s.checks' in d) = 0 then
    a := '''photo'', s.photo,';
    if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'shelf_v1 changed'; end if;
    execute replace(d, a, a || ' ''checks'', s.checks,');
  end if;
  d := pg_get_functiondef('public.shelf_put_v1(uuid,text,jsonb,text)'::regprocedure);
  if position('solar_charging_ok' in d) = 0 then
    a := '  if coalesce(p_photo, '''') !~ (';
    if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'shelf_put_v1 changed'; end if;
    b := '  if app_private.techcheck_runs_on_solar_v1(e.canonical_family, e.source_label) and p_checks->''solar_charging_ok'' is distinct from ''true''::jsonb then raise exception ''Check that it charges from solar first. No solar question on your screen? Close COS and open it again.''; end if;' || chr(10);
    execute replace(d, a, b || a);
  end if;
end $$;
