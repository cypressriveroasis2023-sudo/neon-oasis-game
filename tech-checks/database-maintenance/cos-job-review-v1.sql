-- COS reads the notes and closes the IT jobs (James, 26 Dec 2026, 4:00 PM: "I want you to look and close it", "you need to be
-- accurate", "Send reminders if techs don't get all the notes completed"; 4:06 PM: "A"). Tech Check. After cos-down-jobs-v1.sql.
-- Closed only when all three are true: the tech tapped Done; the notes say what was wrong and what was done; every camera on
-- the unit has read online for an hour. Notes missing: reminder. Unit still down: back to the tech. James is asked only when
-- two reminders got no answer, when notes and cameras still disagree after one send-back, or when COS cannot check the job.
-- mHelp tickets are not touched.
begin;
set local lock_timeout='2s';
alter table public.cos_it_jobs
 add column if not exists auto_closed boolean not null default false,
 add column if not exists review_note text check (review_note is null or char_length(review_note)<=400),
 add column if not exists needs_owner_at timestamptz,
 add column if not exists needs_owner_why text check (needs_owner_why is null or char_length(needs_owner_why)<=400),
 add column if not exists sent_back_by_cos boolean not null default false,
 add column if not exists cos_send_backs smallint not null default 0,
 add column if not exists reminders smallint not null default 0,
 add column if not exists reminded_at timestamptz,
 add column if not exists cams_up_since timestamptz,
 add column if not exists cams_seen_at timestamptz;
alter table public.cos_it_job_reports add column if not exists found_text text not null default '' check (char_length(found_text)<=1000);
alter table app_private.techcheck_notices drop constraint if exists techcheck_notices_kind_check;
alter table app_private.techcheck_notices add constraint techcheck_notices_kind_check check (kind in ('handoff','return','move','count','job','notes'));

-- A box says something when at least two of its words are more than "fixed it, all good".
-- cos-work-desk rules.ts `says` is the same rule; a test holds the two together.
create or replace function app_private.job_says_v1(p text) returns boolean language sql immutable set search_path='' as $$
 select count(distinct w)>=2 from regexp_split_to_table(lower(coalesce(p,'')),'[^a-z0-9]+') w where char_length(w)>=2
  and w not in ('fixed','fix','done','good','ok','okay','all','it','its','is','are','was','now','works','working','work','the','unit','camera','cameras','cam','cams','up','back','online','on','job','complete','completed','finished','everything','and','to','of','in','my','we','an','at','for','fine','great','again','yes','no','na','none','nothing','issue','problem','resolved')
$$;

-- What COS can see of a job's unit. cams 0 = no such unit in the field, or one COS has no camera reading for.
create or replace function app_private.job_unit_cameras_v1(p_unit text) returns table(cams integer,sure integer,down integer)
language sql stable security definer set search_path='' as $$
 with dev as (select c.id,c.s,c.sure from app_private.cos_camera_state_v1() c
   where c.placement='FIELD' and nullif(regexp_replace(upper(coalesce(p_unit,'')),'[^A-Z0-9]','','g'),'')=regexp_replace(upper(c.unit_key),'[^A-Z0-9]','','g')),
 -- Cameras 2 to 4 behind a recorder, by their own pictures (about every 15 minutes). One that never gave a picture is
 -- not counted. An old picture is a slow line as often as a camera that is off: it holds the job open, it never blames the tech.
 seen as (select s,sure from dev union all
   select case when n.taken_at<now()-interval '1 hour' then 'unknown' else 'up' end,n.taken_at>=now()-interval '1 hour'
   from app_private.nvr_channel_pictures n join dev on dev.id=n.recorder where n.taken_at is not null)
 select count(*)::int,(count(*) filter(where sure))::int,(count(*) filter(where s='down'))::int from seen
$$;

create or replace function app_private.cos_job_review_v1(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j public.cos_it_jobs%rowtype; r public.cos_it_job_reports%rowtype; c record; t record; done boolean; gap text; why text; off text; upsince timestamptz; who text;
 ct timestamp:=p_now at time zone 'America/Chicago'; day0 timestamptz:=date_trunc('day',p_now at time zone 'America/Chicago') at time zone 'America/Chicago';
 closed integer:=0; back integer:=0; asked integer:=0; reminded integer:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('cos_job_review',0));
 for j in select * from public.cos_it_jobs where status='open' order by created_at for update loop
  r:=null; who:=null;
  select * into r from public.cos_it_job_reports where job_id=j.id order by day desc,created_at desc limit 1;
  select nullif(split_part(btrim(full_name),' ',1),'') into who from public.profiles where user_id=j.tech_id;
  who:=coalesce(who,'The tech');
  select * into c from app_private.job_unit_cameras_v1(j.unit);
  off:=c.down||' of '||c.cams||case when c.cams=1 then ' camera off' else ' cameras off' end;
  -- The hour starts again after any camera is seen off, or after 30 minutes without a full reading.
  upsince:=case when c.cams=0 or c.down>0 then null
    when j.cams_seen_at>=p_now-interval '30 minutes' then coalesce(j.cams_up_since,case when c.sure=c.cams then p_now end)
    when c.sure=c.cams then p_now else null end;
  update public.cos_it_jobs set cams_up_since=upsince,cams_seen_at=case when c.cams>0 and c.sure=c.cams then p_now else cams_seen_at end,
   -- A newer report answers what COS was waiting for.
   reminders=case when r.created_at>reminded_at then 0 else reminders end,
   needs_owner_at=case when r.created_at>needs_owner_at then null else needs_owner_at end,
   needs_owner_why=case when r.created_at>needs_owner_at then null else needs_owner_why end
   where id=j.id returning * into j;
  done:=coalesce(r.result='done' and r.created_at>coalesce(j.sent_back_at,'-infinity'),false);
  why:=null;
  if done then
   -- The tech asked James something: his answer comes first.
   if r.need_manager and r.help_answered_at is null then continue; end if;
   gap:=concat_ws(' or ',case when not app_private.job_says_v1(r.found_text) then 'what was wrong' end,case when not app_private.job_says_v1(r.did) then 'what you did to fix it' end);
   if gap<>'' then
    update public.cos_it_jobs set sent_back_at=p_now,sent_back_by_cos=true,sent_back_note='Your notes do not say '||gap||'. Add it and send the report again.',reminders=reminders+1,reminded_at=p_now where id=j.id;
    perform app_private.techcheck_notice_open_v1('notes',md5(j.id::text||p_now::text)::uuid,j.tech_id,'Notes needed: '||j.title,'Your notes on "'||j.title||'" do not say '||gap||'. Open My work and add it.');
    back:=back+1; continue;
   end if;
   if c.cams>0 and c.sure=c.cams and upsince<=p_now-interval '1 hour' then
    update public.cos_it_jobs set status='done',closed_at=p_now,closed_by=null,auto_closed=true,needs_owner_at=null,needs_owner_why=null,
     review_note='Closed by COS: the notes are complete, and '||case when c.cams=1 then 'its camera has' else 'all '||c.cams||' cameras have' end||' been online since '||to_char(upsince at time zone 'America/Chicago','Mon FMDD, FMHH12:MI AM')||'.' where id=j.id;
    closed:=closed+1; continue;
   end if;
   if c.cams=0 then
    why:=case when btrim(j.unit)='' then 'This job names no unit, so COS has no camera to check it against.' else 'COS has no camera reading for '||j.unit||' in the field, so it cannot check this job.' end;
   elsif c.down>0 and r.created_at<=p_now-interval '2 hours' then
    if j.cos_send_backs=0 then
     update public.cos_it_jobs set sent_back_at=p_now,sent_back_by_cos=true,cos_send_backs=1,sent_back_note='Your report says done, but COS still shows '||off||'. Check it again.' where id=j.id;
     perform app_private.techcheck_notice_open_v1('notes',md5(j.id::text||p_now::text)::uuid,j.tech_id,j.title||': still not right','You reported "'||j.title||'" done, but COS still shows '||off||'. Open My work.');
     back:=back+1; continue;
    end if;
    why:=who||' has reported this done twice. COS still shows '||off||'.';
   elsif upsince is null and r.created_at<=p_now-interval '24 hours' then
    why:=who||' reported this done a day ago, and COS cannot get a steady reading on every camera.';
   end if;
  elsif j.reminders>=2 and j.reminded_at<=p_now-interval '3 hours' then
   why:=who||' has not answered two reminders for the notes on this job.';
  end if;
  if why is not null and j.needs_owner_at is null then
   update public.cos_it_jobs set needs_owner_at=p_now,needs_owner_why=left(why,400) where id=j.id; asked:=asked+1;
  end if;
 end loop;

 -- From 4 PM on a workday: one reminder per tech, once a day, for every job with no report today.
 if extract(isodow from ct)<=5 and extract(hour from ct) between 16 and 18 then
  for t in select x.tech_id,array_agg(x.id) ids,string_agg(x.title,', ' order by x.created_at) titles,count(*) n
    from public.cos_it_jobs x join public.profiles p on p.user_id=x.tech_id and p.active and p.archived_at is null
    where x.status='open' and x.created_at<=p_now-interval '2 hours' and coalesce(x.reminded_at,'-infinity')<day0 and coalesce(x.sent_back_at,'-infinity')<=p_now-interval '3 hours'
     and not exists(select 1 from public.cos_it_job_reports q where q.job_id=x.id and q.created_at>coalesce(x.sent_back_at,'-infinity') and (q.created_at>=day0 or q.result='done'))
    group by x.tech_id loop
   update public.cos_it_jobs set reminders=reminders+1,reminded_at=p_now where id=any(t.ids);
   perform app_private.techcheck_notice_open_v1('notes',md5(t.tech_id::text||ct::date::text)::uuid,t.tech_id,case when t.n=1 then 'Your job notes are missing' else t.n||' jobs need your notes' end,
    'No report today on '||left(t.titles,60)||'. Open My work: tap Done and say what was wrong and what you did, or tap Not done and say what is left.');
   reminded:=reminded+1;
  end loop;
 end if;
 -- A reminder goes quiet, before its text, once the tech has answered every job COS was waiting on.
 update app_private.techcheck_notices n set closed_at=p_now where n.kind='notes' and n.closed_at is null and not exists(
  select 1 from public.cos_it_jobs x cross join lateral (select greatest(x.reminded_at,case when x.sent_back_by_cos then x.sent_back_at end) at) a
   where x.tech_id=n.recipient and x.status='open' and a.at is not null
    and not exists(select 1 from public.cos_it_job_reports q where q.job_id=x.id and q.created_at>a.at));
 return jsonb_build_object('closed',closed,'sentBack',back,'askedJames',asked,'reminded',reminded);
end $$;
revoke all on function app_private.job_says_v1(text),app_private.job_unit_cameras_v1(text),app_private.cos_job_review_v1(timestamptz) from public,anon,authenticated;
commit;
-- Then, by hand: select cron.schedule('cos-job-review','*/5 * * * *','select app_private.cos_job_review_v1()');
-- Rollback: select cron.unschedule('cos-job-review'); drop the three functions; delete from app_private.techcheck_notices where kind='notes';
--  put the kind check back to ('handoff','return','move','count','job'). The new columns can stay. James closes jobs by hand again.
