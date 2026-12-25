-- Staged only. The existing collector, queue, review and report finalization are unchanged.
-- Native shadow reviews never mutate the canonical case; the ledger records reservations
-- before a model call, including failures and uncertain network outcomes.
create table app_private.cos_native_vision_attempts (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cos_investigations(id) on delete cascade,
  revision int not null check (revision>0),
  digest text not null check (digest ~ '^[0-9a-f]{64}$'),
  model text not null check (model='gpt-5.6-terra'),
  frames int not null check (frames between 1 and 3),
  status text not null default 'reserved' check (status in ('reserved','completed','failed','stale')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  input_tokens int check (input_tokens>=0),
  output_tokens int check (output_tokens>=0),
  returned_model text,
  candidate jsonb,
  unique (case_id,digest),
  check (candidate is null or status='completed')
);
alter table app_private.cos_native_vision_attempts enable row level security;
revoke all on table app_private.cos_native_vision_attempts from public,anon,authenticated,service_role;
create index cos_native_vision_case_recent on app_private.cos_native_vision_attempts(case_id,created_at desc);

-- These two narrowly scoped functions are called only from the server-side
-- service identity after scheduler authorization. No API to expose evidence,
-- approve, issue arbitrary SQL or change the canonical case.
create function public.cos_native_vision_reserve_v1(p_case uuid,p_revision int,p_digest text,p_model text,p_frames int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.cos_investigations; a app_private.cos_native_vision_attempts; new_id uuid;
begin
 if not coalesce(p_revision>0 and p_digest ~ '^[0-9a-f]{64}$' and p_model='gpt-5.6-terra' and p_frames between 1 and 3,false)
 then raise exception 'Invalid native review reservation'; end if;
 -- A short transaction-level lock also enforces the global allowance across cases.
 perform pg_advisory_xact_lock(67241824);
 select * into j from public.cos_investigations where id=p_case and revision=p_revision
   and status='running' and phase='review' and approved_at is null and app_private.investigation_owner(owner_id) for update;
 if not found then return '{"state":"stale"}'; end if;
 select * into a from app_private.cos_native_vision_attempts where case_id=p_case and digest=p_digest;
 if found then return jsonb_build_object('state',case when a.status='completed' then 'cached' else 'held' end); end if;
 if (select count(*) from app_private.cos_native_vision_attempts where case_id=p_case and created_at>now()-interval '24 hours')>=6
 then return '{"state":"budget"}'; end if;
 if (select count(*) from app_private.cos_native_vision_attempts where created_at>now()-interval '24 hours')>=24
 then return '{"state":"budget"}'; end if;
 insert into app_private.cos_native_vision_attempts(case_id,revision,digest,model,frames)
 values(p_case,p_revision,p_digest,p_model,p_frames) returning id into new_id;
 return jsonb_build_object('state','reserved','id',new_id);
end $$;
revoke all on function public.cos_native_vision_reserve_v1(uuid,int,text,text,int) from public,anon,authenticated;
grant execute on function public.cos_native_vision_reserve_v1(uuid,int,text,text,int) to service_role;

create function public.cos_native_vision_finish_v1(p_attempt uuid,p_candidate jsonb,p_input int,p_output int,p_returned_model text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a app_private.cos_native_vision_attempts; j public.cos_investigations; next_status text;
begin
 select * into a from app_private.cos_native_vision_attempts where id=p_attempt for update;
 if not found or a.status<>'reserved' then return '{"state":"stale"}'; end if;
 if p_candidate is null then
   update app_private.cos_native_vision_attempts set status='failed',completed_at=now() where id=p_attempt;
   return '{"state":"failed"}';
 end if;
 if not coalesce(p_input>=0 and p_output>=0 and p_returned_model ~ '^gpt-5\.6-terra(-[0-9-]+)?$'
    and jsonb_typeof(p_candidate)='object' and length(p_candidate::text)<=4000
    and jsonb_typeof(p_candidate->'observations')='array' and jsonb_array_length(p_candidate->'observations')=a.frames
    and jsonb_typeof(p_candidate->'frameIds')='array' and jsonb_array_length(p_candidate->'frameIds')=a.frames
    and p_candidate->>'entryId' ~ '^[0-9a-f-]{36}$'
    and p_candidate::text !~* '(https?://|www\.|@|token=|password|watchful|becklar|star4live|eyeforce|supabase)',false)
 then raise exception 'Invalid native review result'; end if;
 select * into j from public.cos_investigations where id=a.case_id and revision=a.revision
    and status='running' and phase='review' and approved_at is null and app_private.investigation_owner(owner_id) for update;
 next_status:=case when found then 'completed' else 'stale' end;
 if next_status='completed' and not exists(
   select from jsonb_array_elements(j.work->'evidence') e
   where e->>'id'=p_candidate->>'entryId' and e ? 'sha256'
     and not exists(select from jsonb_array_elements_text(p_candidate->'frameIds') as f(frame_id) where not exists(
       select from jsonb_array_elements(e->'samples') sample where sample->>'id'=f.frame_id))
 ) then raise exception 'Candidate must reference recorded case samples'; end if;
 update app_private.cos_native_vision_attempts set status=next_status,completed_at=now(),
   input_tokens=p_input,output_tokens=p_output,returned_model=p_returned_model,
   candidate=case when next_status='completed' then p_candidate else null end where id=p_attempt;
 return jsonb_build_object('state',next_status);
end $$;
revoke all on function public.cos_native_vision_finish_v1(uuid,jsonb,int,int,text) from public,anon,authenticated;
grant execute on function public.cos_native_vision_finish_v1(uuid,jsonb,int,int,text) to service_role;
