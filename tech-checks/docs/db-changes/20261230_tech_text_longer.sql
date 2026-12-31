-- Tech Check project only. NOT APPLIED. The existing claim rejects more than 600 body characters.
-- Preserve its exact role checks, recipient lookup, hourly limit, audit fields and ACLs. Only widen this
-- internal guard; the Edge and UI enforce 1,500 final characters and <=10 estimated SMS segments.
DO $$
DECLARE
  definition text := pg_get_functiondef('public.cos_tech_text_claim_v1(uuid,uuid,integer)'::regprocedure);
  old_guard constant text := 'p_chars > 600';
  new_guard constant text := 'p_chars > 1500';
BEGIN
  IF length(definition) - length(replace(definition, old_guard, '')) <> length(old_guard)
     OR strpos(definition, new_guard) <> 0 THEN
    RAISE EXCEPTION 'Unexpected tech text length guard. Inspect the deployed function before release.';
  END IF;
  EXECUTE replace(definition, old_guard, new_guard);
END $$;
-- Rollback (after restoring the earlier Edge and UI): use this same guarded block with old_guard =
-- 'p_chars > 1500' and new_guard = 'p_chars > 600'. No table or audit-history change.
