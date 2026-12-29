-- Every NO a Service tech taps on the morning inspection is kept, and the Owner's phone is told (James, 29 Dec 2026).
-- The inspection still cannot be sent with a NO; this only remembers that it was there.
-- Off: update public.cos_ai_switch set enabled=false where feature='tech_check_review';  (rows are still kept)
-- Rollback: drop function public.inspection_no_v1(text,boolean); drop function public.cos_inspection_no_claim_v1();
--           drop table app_private.inspection_noes;  (and revert the screen merge)
create table if not exists app_private.inspection_noes (
  id bigint generated always as identity primary key,
  service_tech_id uuid not null,
  tech_name text not null,
  day date not null,
  item text not null,
  said_no_at timestamptz not null default now(),
  fixed_at timestamptz,
  pushed_at timestamptz,
  unique (service_tech_id, day, item)
);
alter table app_private.inspection_noes enable row level security;
revoke all on app_private.inspection_noes from anon, authenticated;

create or replace function public.inspection_no_v1(p_item text, p_said_no boolean)
returns boolean language plpgsql security definer set search_path to '' as $$
declare v_name text; v_day date := (now() at time zone 'America/Chicago')::date; v_item text := btrim(coalesce(p_item,'')); v_new bigint;
begin
  select coalesce(nullif(btrim(full_name),''),username,'Service tech') into v_name
    from public.profiles where user_id=auth.uid() and active and archived_at is null and role::text='service';
  if not found then return false; end if;
  if length(v_item) not between 3 and 140 then return false; end if;
  if not coalesce(p_said_no,false) then
    update app_private.inspection_noes set fixed_at=now() where service_tech_id=auth.uid() and day=v_day and item=v_item and fixed_at is null;
    return true;
  end if;
  if (select count(*) from app_private.inspection_noes where service_tech_id=auth.uid() and day=v_day) >= 30 then return false; end if;
  insert into app_private.inspection_noes(service_tech_id,tech_name,day,item) values(auth.uid(),v_name,v_day,v_item)
    on conflict (service_tech_id,day,item) do update set fixed_at=null returning id into v_new;
  begin
    perform net.http_post(
      url := 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-inspection-no',
      headers := jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',
        (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret' limit 1)),
      body := '{}'::jsonb);
  exception when others then null;
  end;
  return true;
end $$;
revoke all on function public.inspection_no_v1(text,boolean) from public, anon;
grant execute on function public.inspection_no_v1(text,boolean) to authenticated;

-- Hands the not-yet-sent NOs to the sender once. Switch off = nothing is handed out.
create or replace function public.cos_inspection_no_claim_v1()
returns table(tech_name text, item text, said_no_at timestamptz) language plpgsql security definer set search_path to '' as $$
begin
  if not exists(select 1 from public.cos_ai_switch s where s.feature='tech_check_review' and s.enabled) then return; end if;
  return query update app_private.inspection_noes n set pushed_at=now()
    where n.pushed_at is null and n.said_no_at > now()-interval '2 hours' returning n.tech_name, n.item, n.said_no_at;
end $$;
revoke all on function public.cos_inspection_no_claim_v1() from public, anon, authenticated;
grant execute on function public.cos_inspection_no_claim_v1() to service_role;
