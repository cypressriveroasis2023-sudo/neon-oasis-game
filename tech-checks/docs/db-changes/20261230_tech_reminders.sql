-- "I still need this" texts to Service techs (James Martin, 30 Dec 2026: "A first"). Send only; nothing is read back.
-- Weekdays, Central: 8 AM text a tech whose truck inspection or truck stock count is not in; 9 AM once more, and the
-- Owner's phone is told what is still open; 4 PM the Owner is told again. Units not signed for are already texted by
-- techcheck-handoff-notify.
-- Off (and off at first): update public.cos_ai_switch set enabled=false where feature='tech_reminders';
-- Rollback: select cron.unschedule('cos-tech-reminders'); drop function public.cos_tech_reminders_due_v1(boolean,timestamptz);
--   drop function public.cos_tech_reminder_result_v1(bigint[],text); drop table app_private.tech_reminders;
create table if not exists app_private.tech_reminders (
  id bigint generated always as identity primary key,
  tech_id uuid not null,
  day date not null,
  round int not null,          -- 8, 9 (texts to the tech) or 16 (Owner only)
  inspection boolean not null,
  stock boolean not null,
  claimed_at timestamptz not null default now(),
  status text,
  unique (tech_id, day, round)
);
alter table app_private.tech_reminders enable row level security;
revoke all on app_private.tech_reminders from anon, authenticated;

-- What is missing right now. p_dry: only look. Otherwise each tech is handed out once a round, and only with the switch on.
create or replace function public.cos_tech_reminders_due_v1(p_dry boolean default true, p_now timestamptz default now())
returns table(reminder_id bigint, slot int, first_name text, full_name text, phone text, inspection boolean, stock boolean)
language plpgsql security definer set search_path to '' as $$
declare v_local timestamp := p_now at time zone 'America/Chicago'; v_day date; v_round int; r record; v_id bigint;
begin
  v_day := v_local::date;
  v_round := case extract(hour from v_local)::int when 8 then 8 when 9 then 9 when 16 then 16 end;
  if not p_dry then
    if v_round is null or extract(isodow from v_local) > 5 or v_day = date '2027-01-01' then return; end if;
    if not exists(select 1 from public.cos_ai_switch s where s.feature='tech_reminders' and s.enabled) then return; end if;
  end if;
  for r in
    select p.user_id, coalesce(nullif(btrim(p.full_name),''),p.username) as nm, t.phone as ph,
      not exists(select 1 from public.morning_checks m where m.service_tech_id=p.user_id and (m.submitted_at at time zone 'America/Chicago')::date=v_day) as no_insp,
      not exists(select 1 from app_private.service_daily_reports d where d.service_tech_id=p.user_id and d.check_date=v_day) as no_stock
    from public.profiles p join app_private.techcheck_tech_phones t on t.user_id=p.user_id
    where p.active and p.archived_at is null and p.role::text='service'
  loop
    continue when not (r.no_insp or r.no_stock);
    v_id := null;
    if not p_dry then
      insert into app_private.tech_reminders(tech_id,day,round,inspection,stock) values(r.user_id,v_day,v_round,r.no_insp,r.no_stock)
        on conflict (tech_id,day,round) do nothing returning id into v_id;
      continue when v_id is null;
    end if;
    reminder_id := v_id; slot := v_round; first_name := split_part(r.nm,' ',1); full_name := r.nm; phone := r.ph;
    inspection := r.no_insp; stock := r.no_stock; return next;
  end loop;
end $$;
revoke all on function public.cos_tech_reminders_due_v1(boolean,timestamptz) from public, anon, authenticated;
grant execute on function public.cos_tech_reminders_due_v1(boolean,timestamptz) to service_role;

create or replace function public.cos_tech_reminder_result_v1(p_ids bigint[], p_status text)
returns void language sql security definer set search_path to '' as
$$ update app_private.tech_reminders set status=p_status where id = any(p_ids) $$;
revoke all on function public.cos_tech_reminder_result_v1(bigint[],text) from public, anon, authenticated;
grant execute on function public.cos_tech_reminder_result_v1(bigint[],text) to service_role;

insert into public.cos_ai_switch(feature,enabled) values('tech_reminders',false) on conflict (feature) do nothing;

select cron.schedule('cos-tech-reminders','2,12,22,32,42,52 13-23 * * 1-5', $job$
  select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-tech-reminders',
    headers:=jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',
      (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret' limit 1)),
    body:='{}'::jsonb)
  where exists(select 1 from public.cos_ai_switch where feature='tech_reminders' and enabled)
$job$);
