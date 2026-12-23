-- Investigations: tell the Owner when a case stops and needs him (James, 20 Dec 2026: "A").
-- Why: the Inteplast speed-test re-run stopped at 11:45 PM on a location question and sat almost 11 hours
-- unseen. The case page said "Vision will notify you", but nothing did.
-- What: public.cos_investigation_alerts_v1() finds a case of the bound investigation owner that is
-- needs_input or failed, and that this (case, revision, status) has not been alerted for. It writes ONE
-- in-app notification to that owner only (kind owner_action) and returns the alert with
-- recipients = [owner] and caseId, so cos-router-down-alert (v13+) pushes it to the owner's devices only
-- and opens the case. IT never receives it (investigations are owner-only).
-- Pushed by cron job 16 (:11/:41), appended to cos_router_down_alerts_v1 on both answers.
-- ORDER: deploy cos-router-down-alert v13 (honours recipients) BEFORE this file; v12 would push to IT too.
-- Anchored edit of cos_router_down_alerts_v1: live md5 before f86a405f9ef942d37a9462d8131f0971.

create table if not exists app_private.investigation_alert_seen (
  case_id uuid not null, revision integer not null, status text not null,
  alerted_at timestamptz not null default now(),
  primary key (case_id, revision, status)
);
revoke all on app_private.investigation_alert_seen from public, anon, authenticated;

-- Nothing that already happened is sent: seed every current stopped case as seen.
insert into app_private.investigation_alert_seen (case_id, revision, status)
select id, revision, status from public.cos_investigations where status in ('needs_input','failed')
on conflict do nothing;

create or replace function public.cos_investigation_alerts_v1()
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r record; v_out jsonb := '[]'; v_title text; v_body text;
begin
  for r in
    select c.id, c.revision, c.status, c.owner_id, c.title, c.question, c.stage
      from public.cos_investigations c
     where c.status in ('needs_input','failed')
       and c.updated_at > now() - interval '3 days'
       and app_private.investigation_owner(c.owner_id)
       and not exists (select from app_private.investigation_alert_seen s
                        where s.case_id = c.id and s.revision = c.revision and s.status = c.status)
     order by c.updated_at
     limit 5
  loop
    insert into app_private.investigation_alert_seen (case_id, revision, status) values (r.id, r.revision, r.status)
      on conflict do nothing;
    v_title := case when r.status = 'needs_input' then 'Investigation needs your answer' else 'Investigation stopped' end;
    v_body := left(coalesce(nullif(r.title, ''), 'Investigation'), 90) || ': '
           || left(coalesce(nullif(r.question, ''), nullif(r.stage, ''), 'Open the case in COS.'), 280);
    insert into public.app_notifications (recipient_user_id, kind, title, body, unit_tag)
      values (r.owner_id, 'owner_action', v_title, v_body, null);
    v_out := v_out || jsonb_build_array(jsonb_build_object('kind','down','unit',null,'title',v_title,'body',v_body,
      'caseId', r.id, 'recipients', jsonb_build_array(r.owner_id)));
  end loop;
  return v_out;
end $$;

create or replace function public.cos_investigation_alerts_safe_v1()
returns jsonb language plpgsql security definer set search_path to '' as $$
begin
  return public.cos_investigation_alerts_v1();
exception when others then
  return '[]'::jsonb;
end $$;

revoke all on function public.cos_investigation_alerts_v1() from public, anon, authenticated;
revoke all on function public.cos_investigation_alerts_safe_v1() from public, anon, authenticated;
grant execute on function public.cos_investigation_alerts_v1() to service_role;
grant execute on function public.cos_investigation_alerts_safe_v1() to service_role;

-- Anchored edit: append the investigation alerts to both answers of cos_router_down_alerts_v1.
do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public.cos_router_down_alerts_v1()'::regprocedure);
  if md5(d) <> 'f86a405f9ef942d37a9462d8131f0971' then
    raise exception 'cos_router_down_alerts_v1 changed since this file was written (md5 %)', md5(d);
  end if;
  n := replace(d, '|| public.cos_inhand_feed_alerts_safe_v1())',
                  '|| public.cos_inhand_feed_alerts_safe_v1() || public.cos_investigation_alerts_safe_v1())');
  if (length(n) - length(d)) <> 2 * length(' || public.cos_investigation_alerts_safe_v1()') then
    raise exception 'expected exactly two anchors';
  end if;
  execute n;
end $do$;

-- Rollback:
-- 1. Re-run the do-block above with the replace() reversed (remove ' || public.cos_investigation_alerts_safe_v1()').
-- 2. drop function public.cos_investigation_alerts_safe_v1(); drop function public.cos_investigation_alerts_v1();
-- 3. drop table app_private.investigation_alert_seen;
-- The v13 push function is safe to keep: alerts without recipients go to Owner and IT as before.
