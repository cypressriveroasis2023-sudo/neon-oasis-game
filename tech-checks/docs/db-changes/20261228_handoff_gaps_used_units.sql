-- Manager handoff check: a unit already installed in a swap is not "on the truck without a handoff" (28 Dec 2026).
-- Tech Check goqrnolcvqnirjmzaeyk. APPLIED 28 Dec 2026 ~19:55 UTC as migration techcheck_handoff_gaps_used_units_v1 (James: "a").
-- Why: Alonzo Parker installed Solar Spotter 52 in a swap at 12:59 PM CT. The truck slot keeps the number with status
-- used_restock_due until the replacement is signed for, so the Manager tab and the nightly self-test step "Manager handoff
-- check stays clear" read a false alarm, and the nightly run would alert the Owner and IT.
-- A later replace of techcheck_handoff_gaps_v1 must keep this line.
-- Rollback: run the same replace with a and b swapped.
do $$ declare d text := pg_get_functiondef('public.techcheck_handoff_gaps_v1(timestamptz)'::regprocedure);
  a text := 'where u.status is distinct from ''unassigned'' and nullif(btrim(coalesce(u.unit_tag,'''')),'''') is not null';
  b text := 'where u.status is distinct from ''unassigned'' and u.status is distinct from ''used_restock_due'' and nullif(btrim(coalesce(u.unit_tag,'''')),'''') is not null';
begin
  if position('used_restock_due' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'techcheck_handoff_gaps_v1 changed; review first'; end if;
  execute replace(d, a, b);
end $$;
