-- Staged hybrid Ask Vision guard. No provider setting, cron, secret or billing change.
-- The existing append-only private-to-service event table holds durable reservations.
-- Failures and ambiguous requests remain counted; there is no reservation reset or replay.
create index if not exists cos_ask_vision_paid_recent_idx on public.cos_ask_vision_events(created_at desc)
where kind='model_request' and detail->>'outcome'='paid_reserved';

create unique index if not exists cos_ask_vision_paid_attempt_idx on public.cos_ask_vision_events(turn_id,(detail->>'callNumber'))
where kind='model_request' and detail->>'outcome'='paid_reserved';

create or replace function public.cos_ask_vision_reserve_paid_call_v1(
  p_turn_id uuid,p_call int,p_daily_limit int
) returns boolean
language plpgsql security invoker set search_path='' as $$
declare current_model text;
begin
  if not coalesce(p_call between 1 and 4 and p_daily_limit between 1 and 24,false)
    then return false; end if;
  -- One lock across all Owner/IT actors, only for this paid allowance.
  perform pg_advisory_xact_lock(67251225,19);
  select model into current_model from public.cos_ask_vision_turns
  where id=p_turn_id and status='running' and actor_role in ('owner','it')
    and model in ('gpt-5.6-terra','gpt-5.6-sol','gpt-5.6-luna') for update;
  if not found then return false; end if;
  if (select count(*) from public.cos_ask_vision_events
      where turn_id=p_turn_id and kind='model_request' and detail->>'outcome'='paid_reserved')<>p_call-1
    then return false; end if;
  if (select count(*) from public.cos_ask_vision_events
      where kind='model_request' and detail->>'outcome'='paid_reserved'
        and created_at>=now()-interval '24 hours')>=p_daily_limit
    then return false; end if;
  insert into public.cos_ask_vision_events(turn_id,kind,detail)
  values(p_turn_id,'model_request',jsonb_build_object('outcome','paid_reserved','provider','openai',
    'model',current_model,'callNumber',p_call));
  return true;
end $$;
revoke all on function public.cos_ask_vision_reserve_paid_call_v1(uuid,int,int) from public,anon,authenticated;
grant execute on function public.cos_ask_vision_reserve_paid_call_v1(uuid,int,int) to service_role;
