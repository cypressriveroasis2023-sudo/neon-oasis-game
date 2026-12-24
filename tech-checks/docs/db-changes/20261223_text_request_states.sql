-- Holiday texts: what happened to each person of one send. James Martin, 23 Dec 2026 (6:31 PM CT): "I wanna do SMS
-- blasts instead of emails for the holidays ... campaign the same way we're doing emails right now."
--
-- STATUS: APPLIED 24 Dec 2026 ~01:35 UTC (23 Dec 7:35 PM CT), migration cos_text_request_states_v1, on James's "Yes" (7:20 PM CT). Was: Tech Check (goqrnolcvqnirjmzaeyk). Apply before deploying cos-text-blast, on James's go.
--
-- One new read-only function, nothing else. The Holiday calendar's text run is called again every 15 minutes until
-- every site is done; cos_text_claim_v1 answers 'already' for a person claimed in an earlier run, whether that text
-- went or failed. This tells the two apart, so a site whose texts all failed gets its email instead of being called
-- done. It gives a keyed hash and a state, never a number.
--
-- ROLLBACK: drop function if exists public.cos_text_request_states_v1(uuid);
--   (cos-text-blast then counts every 'already' as texted, as it did before this.)

create or replace function public.cos_text_request_states_v1(p_request uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(s.phone_hash, s.state), '{}'::jsonb) from app_private.text_sends s where s.request_id = p_request
$$;
revoke all on function public.cos_text_request_states_v1(uuid) from public, anon, authenticated;
grant execute on function public.cos_text_request_states_v1(uuid) to service_role;
