-- Morning route texts to Service techs (James Martin, 1 Jan 2027: "Sure" to building it and testing on him only first).
-- Tech Check. Mode 'owner' = practice, every text goes only to the Owner's own test number. 'live' needs James's go.
-- Off: update app_private.route_text_settings set mode='off';
-- Rollback: select cron.unschedule('cos-route-texts'); drop function public.cos_route_text_plan_v1(boolean,timestamptz);
--   drop function public.cos_route_text_claim_v1(date,text,text); drop function public.cos_route_text_finish_v1(date,text,text,text);
--   drop table app_private.route_texts, app_private.route_text_settings;
create table app_private.route_text_settings (singleton boolean primary key default true check (singleton), mode text not null default 'owner' check (mode in ('off','owner','live')), changed_at timestamptz not null default now());
insert into app_private.route_text_settings default values;
create table app_private.route_texts (sent_day date not null, who text not null, mode text not null, claimed_at timestamptz not null default now(), status text, primary key (sent_day, who, mode));
alter table app_private.route_text_settings enable row level security;
alter table app_private.route_texts enable row level security;
revoke all on app_private.route_text_settings, app_private.route_texts from public, anon, authenticated;

-- Runs only in the 6 AM Central hour. Live: weekdays, that day's stops. Practice: every day; a weekend or New Year's Day shows the next weekday's stops.
create function public.cos_route_text_plan_v1(p_preview boolean default false, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare l timestamp := p_now at time zone 'America/Chicago'; d date := l::date; m text; run boolean := true; why text;
begin
  select mode into m from app_private.route_text_settings;
  if m = 'off' then run := false; why := 'off';
  elsif extract(hour from l)::int <> 6 then run := false; why := 'not_6am';
  elsif m = 'live' and extract(isodow from l) > 5 then run := false; why := 'weekend'; end if;
  if m <> 'live' then while extract(isodow from d) > 5 or d = date '2027-01-01' loop d := d + 1; end loop; end if;
  return jsonb_build_object('run', run, 'why', why, 'mode', m, 'day', d, 'sent_day', l::date, 'last_try', extract(minute from l)::int >= 25,
    'owner', public.cos_text_test_number_v1(),
    'techs', (select coalesce(jsonb_agg(jsonb_build_object('id', p.user_id, 'name', p.full_name, 'phone', t.phone) order by p.full_name), '[]'::jsonb)
      from public.profiles p join app_private.techcheck_tech_phones t on t.user_id = p.user_id where p.active and p.archived_at is null and p.role::text = 'service'));
end $$;
create function public.cos_route_text_claim_v1(p_day date, p_who text, p_mode text) returns boolean language sql security definer set search_path to '' as $$
  with c as (insert into app_private.route_texts(sent_day, who, mode) values (p_day, p_who, p_mode) on conflict do nothing returning 1) select exists(select 1 from c) $$;
create function public.cos_route_text_finish_v1(p_day date, p_who text, p_mode text, p_status text) returns void language sql security definer set search_path to '' as $$
  update app_private.route_texts set status = p_status where sent_day = p_day and who = p_who and mode = p_mode $$;
revoke all on function public.cos_route_text_plan_v1(boolean,timestamptz), public.cos_route_text_claim_v1(date,text,text), public.cos_route_text_finish_v1(date,text,text,text) from public, anon, authenticated;
grant execute on function public.cos_route_text_plan_v1(boolean,timestamptz), public.cos_route_text_claim_v1(date,text,text), public.cos_route_text_finish_v1(date,text,text,text) to service_role;
-- Cron, after both functions answer a preview (6:06, 6:16 and 6:26 AM Central, summer and winter; a tech is texted once a day):
select cron.schedule('cos-route-texts','6,16,26 11,12 * * *', $job$
  select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-route-texts',
    headers:=jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret' limit 1)),
    body:='{}'::jsonb, timeout_milliseconds:=120000)
  where extract(hour from now() at time zone 'America/Chicago') = 6 and exists(select 1 from app_private.route_text_settings where mode <> 'off')
$job$);

-- 1 Jan 2027, second pass: the field units on mHelp's own list, so a stop text can name the unit and its address.
-- Rollback: drop function public.cos_route_units_v1();
create or replace function public.cos_route_units_v1() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('unit', unit_number, 'customer', customer, 'address', source_address, 'a', mhelp_product_id)), '[]'::jsonb)
  from app_private.cos_mhelp_field_list where placement = 'FIELD' $$;
revoke all on function public.cos_route_units_v1() from public, anon, authenticated;
grant execute on function public.cos_route_units_v1() to service_role;
