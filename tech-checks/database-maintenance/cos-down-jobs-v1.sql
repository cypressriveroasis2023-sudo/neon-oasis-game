-- COS opens the IT job for a down unit and says when the unit is back (cos-job-review-v1.sql reads the notes and closes it); and reminds a Service tech to count their
-- truck (James, 26 Dec 2026: "But couldn't cos do it for me?", "Do it all"). Tech Check (goqrnolcvqnirjmzaeyk).
-- Down = what the Board calls down: a Field unit whose every camera is off by a current reading. A camera COS simply
-- cannot get in to is not down. mHelp tickets are looked at first (the function cos-down-jobs hands them in): a unit
-- with an open ticket gets no COS job.
begin;
set local lock_timeout='2s';
alter table public.cos_it_jobs add column if not exists auto boolean not null default false;
alter table public.cos_it_jobs add column if not exists auto_note text check (auto_note is null or char_length(auto_note)<=300);

-- back_at: COS saw the unit back up. sent_back_*: the notes were read and more is needed (by COS or James).
alter table public.cos_it_jobs add column if not exists back_at timestamptz;
alter table public.cos_it_jobs add column if not exists sent_back_at timestamptz;
alter table public.cos_it_jobs add column if not exists sent_back_note text check (sent_back_note is null or char_length(sent_back_note)<=1000);

create table if not exists app_private.down_job_units(
 id uuid primary key default gen_random_uuid(), unit_key text not null, product_id text, customer text,
 down_since timestamptz, opened_at timestamptz not null default now(), job_id uuid references public.cos_it_jobs(id) on delete set null,
 ticket text, back_since timestamptz, closed_at timestamptz);
create unique index if not exists down_job_units_open on app_private.down_job_units(unit_key) where closed_at is null;
alter table app_private.down_job_units enable row level security;

-- One row per camera (Reconeyez left out). s: 'up', 'down' or 'unknown' by a current reading. sure: online by the system that
-- watches it, not only an open port, which can be the router's; a job is closed on this one.
create or replace function app_private.cos_camera_state_v1() returns table(id bigint,unit_key text,product_id text,customer text,placement text,s text,sure boolean)
language sql stable security definer set search_path='' as $$
  select d.id,d.unit_key,coalesce(l.mhelp_product_id,d.mhelp_product_id),p.customer,p.placement,
   case when d.source='vigilant_control_center' then
     case when pl.observed is null or pl.observed<now()-interval '10 minutes' then 'unknown'
      when pl.direct is true or pl.star='online' then 'up' when pl.direct is false and pl.star='offline' then 'down' else 'unknown' end
    when h.checked_at is null or h.checked_at<now()-interval '45 minutes' then 'unknown'
    when h.overall_status='online' then 'up' when h.overall_status='offline' and h.confirmed_outage then 'down' else 'unknown' end,
   case when d.source='vigilant_control_center' then coalesce(pl.observed>=now()-interval '10 minutes' and pl.star='online',false)
    else coalesce(h.checked_at>=now()-interval '45 minutes' and h.overall_status='online',false) end
  from public.camera_devices d
  left join app_private.cos_mhelp_unit_link l on upper(l.unit_key)=upper(d.unit_key)
  left join app_private.cos_pulse_latest pl on pl.id=d.id
  left join public.camera_health_current h on h.camera_device_id=d.id
  cross join lateral app_private.cos_camera_place_v1(d.id) p
  where d.activation_state='active' and d.unit_key is not null and d.do_not_use is not true and d.source<>'reconeyez'
$$;
-- Every Field unit with a current reading: 'down' (every camera off), 'up' (at least one camera answering), else 'unknown'.
create or replace function app_private.cos_field_units_v1() returns table(unit_key text,product_id text,customer text,state text)
language sql stable security definer set search_path='' as $$
 select unit_key,max(product_id),max(customer),case when bool_or(s='up') then 'up' when bool_and(s='down') then 'down' else 'unknown' end
 from app_private.cos_camera_state_v1() where placement='FIELD' group by unit_key
$$;

-- What the function needs to look up: units down two hours or more.
create or replace function public.cos_down_jobs_due_v1() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('unit',u.unit_key,'pid',u.product_id,'since',i->>'downSince') order by u.unit_key),'[]'::jsonb)
 from app_private.cos_field_units_v1() u
 join jsonb_array_elements(app_private.cos_overnight_compute(168)->'items') i on i->>'unitKey'=u.unit_key
 where u.state='down' and (i->>'downSince')::timestamptz<now()-interval '2 hours'
$$;

-- p_tickets: {"<A#>": {"ticket": "#1234 Open (Service)" | null, "read": true|false}}. A# missing = could not be looked up.
create or replace function public.cos_down_jobs_apply_v1(p_tickets jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u record; r app_private.down_job_units%rowtype; j public.cos_it_jobs%rowtype; t jsonb; tk text; tech uuid; own uuid; jid uuid;
 opened integer:=0; closed integer:=0; held integer:=0; waiting integer:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('cos_down_jobs',0));
 if jsonb_typeof(p_tickets) is distinct from 'object' then raise exception 'Tickets are missing' using errcode='22023'; end if;
 select user_id into own from public.profiles where role::text='owner' and active and archived_at is null order by created_at limit 1;
 -- Back: up for an hour, or it left the field. The job stays open until the notes are in (cos-job-review-v1.sql).
 for r in select * from app_private.down_job_units where closed_at is null loop
  select f.state into u from app_private.cos_field_units_v1() f where f.unit_key=r.unit_key;
  if not found or u.state='up' then
   if r.back_since is null then update app_private.down_job_units set back_since=now() where id=r.id;
   elsif r.back_since<=now()-interval '1 hour' then
    update public.cos_it_jobs set back_at=r.back_since,auto_note=case when u.state='up'
      then 'Back online '||to_char(r.back_since at time zone 'America/Chicago','Mon FMDD, FMHH12:MI AM')||'.'
      else 'The unit left the field.' end where id=r.job_id and status='open' and auto;
    update app_private.techcheck_notices set closed_at=now() where kind='job' and ref_id=r.job_id and closed_at is null;
    update app_private.down_job_units set closed_at=now() where id=r.id; closed:=closed+1;
   end if;
  elsif u.state='down' and r.back_since is not null then update app_private.down_job_units set back_since=null where id=r.id;
  end if;
 end loop;
 for u in select f.unit_key,f.product_id,f.customer,i->>'cause' cause,(i->>'downSince')::timestamptz since,(i->>'total')::int total
   from app_private.cos_field_units_v1() f join jsonb_array_elements(app_private.cos_overnight_compute(168)->'items') i on i->>'unitKey'=f.unit_key
   where f.state='down' and (i->>'downSince')::timestamptz<now()-interval '2 hours' order by f.unit_key loop
  t:=p_tickets->coalesce(u.product_id,'-'); tk:=nullif(left(coalesce(t->>'ticket',''),160),'');
  r:=null; j:=null;
  select * into r from app_private.down_job_units where unit_key=u.unit_key and closed_at is null;
  if r.id is null then
   insert into app_private.down_job_units(unit_key,product_id,customer,down_since,ticket) values(u.unit_key,u.product_id,u.customer,u.since,tk) returning * into r;
  else update app_private.down_job_units set ticket=tk where id=r.id; end if;
  -- Down again before the last job was closed: the same job carries on.
  if r.job_id is null then
   select id into jid from public.cos_it_jobs where auto and status='open' and unit=left(u.unit_key,80) order by created_at desc limit 1;
   if jid is not null then
    update public.cos_it_jobs set back_at=null,auto_note='Went down again '||to_char(u.since at time zone 'America/Chicago','Mon FMDD, FMHH12:MI AM')||'.' where id=jid;
    update app_private.down_job_units set job_id=jid where id=r.id; continue;
   end if;
  end if;
  if r.job_id is not null then
   select * into j from public.cos_it_jobs where id=r.job_id;
   if j.status='open' then
    update public.cos_it_jobs set auto_note=case when tk is not null then 'mHelp ticket '||tk||' is open for this unit.' else auto_note end where id=j.id;
    continue;
   end if;
   -- Taken off by the Owner: it stays off for this outage. Closed but still down two hours later: it comes back.
   if j.status='cancelled' or j.closed_at>now()-interval '2 hours' then continue; end if;
  end if;
  if tk is not null then held:=held+1; continue; end if;
  -- Not read since it went down: the census reads it next (cos-down-jobs asks for that). Wait for it, four hours at most.
  if not coalesce((t->>'read')::boolean,false) and r.opened_at>now()-interval '4 hours' then waiting:=waiting+1; continue; end if;
  -- The IT tech with the fewest open jobs.
  select p.user_id into tech from public.profiles p where p.role::text='it' and p.active and p.archived_at is null and coalesce(p.full_name,'') !~* '^test'
   order by (select count(*) from public.cos_it_jobs x where x.tech_id=p.user_id and x.status='open'),p.full_name limit 1;
  if tech is null or own is null then continue; end if;
  insert into public.cos_it_jobs(tech_id,title,problem,do_today,unit,created_by,auto,auto_note) values(tech,
   left(u.unit_key||case when j.id is not null then ' is still down' else ' is down' end,120),
   left('Down since '||to_char(u.since at time zone 'America/Chicago','Mon FMDD, FMHH12:MI AM')||case when nullif(btrim(coalesce(u.customer,'')),'') is not null then ' at '||u.customer else '' end||'. '||coalesce(u.cause,''),1000),
   'Open the unit in COS and tap Check this unit now. Work through the likely cause above. If a truck has to go, tap Not done, ask for manager help and say what to bring.',
   left(u.unit_key,80),own,true,
   case when coalesce((t->>'read')::boolean,false) then 'No open mHelp ticket when COS opened this.' else 'COS has not read this unit''s mHelp tickets since it went down. Look in mHelp before booking a visit.' end) returning id into jid;
  update app_private.down_job_units set job_id=jid where id=r.id;
  perform app_private.techcheck_notice_open_v1('job',jid,tech,u.unit_key||' is down','COS put '||u.unit_key||' on your list. Open My work to see what it likely needs.');
  -- A job is a notification only, never a text.
  update app_private.techcheck_notices set texted_at=now(),text_status='no_text' where kind='job' and ref_id=jid;
  opened:=opened+1;
 end loop;
 return jsonb_build_object('opened',opened,'closed',closed,'inMhelp',held,'waitingOnMhelp',waiting);
end $$;

-- Units COS left alone because mHelp already has an open ticket (Jobs and POs shows them).
create or replace function public.cos_down_jobs_mhelp_v1() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('unit',unit_key,'customer',customer,'ticket',ticket,'since',down_since) order by unit_key),'[]'::jsonb)
 from app_private.down_job_units d where closed_at is null and ticket is not null
  and not exists(select 1 from public.cos_it_jobs j where j.id=d.job_id and j.status='open')
$$;

alter table app_private.techcheck_notices drop constraint if exists techcheck_notices_kind_check;
alter table app_private.techcheck_notices add constraint techcheck_notices_kind_check check (kind in ('handoff','return','move','count','job'));

-- Truck count: one reminder each workday morning until the tech has counted. The notice engine does the rest: a phone
-- notification at once, a text 15 minutes later only if Tech Check was not opened and a number is saved.
create or replace function app_private.truck_count_remind_v1(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path='' as $$
declare o record; rid uuid; ref uuid; ct timestamp:=p_now at time zone 'America/Chicago'; n integer:=0;
begin
 select id into rid from app_private.truck_restarts order by opened_at desc limit 1;
 if rid is null then return 0; end if;
 update app_private.techcheck_notices c set closed_at=now() where c.kind='count' and c.closed_at is null and (c.created_at at time zone 'America/Chicago')::date<ct::date;
 if extract(isodow from ct)>5 or extract(hour from ct) not between 7 and 11 then return 0; end if;
 for o in select p.user_id from public.profiles p left join app_private.truck_restart_trucks w on w.restart_id=rid and w.service_tech_id=p.user_id
   where p.role::text='service' and p.active and p.archived_at is null and coalesce(nullif(p.full_name,''),p.username) !~* '^test' and p.username<>'service' and w.counted_at is null loop
  ref:=md5(rid::text||o.user_id::text||ct::date::text)::uuid;
  if exists(select 1 from app_private.techcheck_notices where kind='count' and ref_id=ref and recipient=o.user_id) then continue; end if;
  perform app_private.techcheck_notice_open_v1('count',ref,o.user_id,'Count your truck today','Your truck has not been counted yet. Open Tech Check and tap Count my truck. It asks for one thing at a time.');
  n:=n+1;
 end loop;
 return n;
end $$;
create or replace function app_private.truck_count_done_v1() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.counted_at is not null then update app_private.techcheck_notices set closed_at=now() where kind='count' and recipient=new.service_tech_id and closed_at is null; end if;
 return null;
exception when others then return null;
end $$;
drop trigger if exists truck_count_done_v1 on app_private.truck_restart_trucks;
create trigger truck_count_done_v1 after insert or update of counted_at on app_private.truck_restart_trucks for each row execute function app_private.truck_count_done_v1();

revoke all on function app_private.cos_camera_state_v1(),app_private.cos_field_units_v1(),app_private.truck_count_remind_v1(timestamptz),app_private.truck_count_done_v1() from public,anon,authenticated;
revoke all on function public.cos_down_jobs_due_v1(),public.cos_down_jobs_apply_v1(jsonb),public.cos_down_jobs_mhelp_v1() from public,anon,authenticated;
grant execute on function public.cos_down_jobs_due_v1(),public.cos_down_jobs_apply_v1(jsonb),public.cos_down_jobs_mhelp_v1() to service_role;
commit;
-- Rollback: unschedule cos-down-jobs and truck-count-remind; delete from app_private.techcheck_notices where kind in ('count','job');
--  put the kind check back to ('handoff','return','move'); drop trigger truck_count_done_v1 on app_private.truck_restart_trucks;
--  drop the eight functions above; drop table app_private.down_job_units; the two cos_it_jobs columns can stay.
