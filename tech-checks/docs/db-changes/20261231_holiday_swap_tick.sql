-- Tech Check goqrnolcvqnirjmzaeyk: COS follows unit swaps on holiday lists by itself (James 31 Dec 11:26 AM CT: "a").
-- Every hour, for each approved holiday that starts within 21 days or is still running:
--   * a clean one-for-one swap at a site whose answer is closed (holiday_swap_check_v1 kind 'swap'):
--       the new unit takes the old one's place on the list with the same answer; the old unit's row is Removed and its
--       answer set to normal; if the old unit's cameras were already switched to 24 hours, it is put back (writer
--       putback) to the normal hours of the Watchful site its mHelp customer names exactly, else to the hours of the
--       site it left; during a fixed Christmas / New Year window the new unit is switched on at once (custom-window
--       sites and calendar holidays are already switched by their own jobs, which run all through the window).
--   * anything unclear at a closed site (a unit gone with no replacement, a unit there but not on the list, a new unit
--     COS has no camera record for) is not changed: one phone alert to the Owner and IT through job 16.
-- Restores never use the old camera's own schedule: the writers restore the SITE's saved Watchful schedule, so a
-- swapped-in unit on the right list goes back to the site's normal hours.
-- No writer, Watchful, existing table or audit change. Requires holiday_swap_check_v1 (20261231_ss029_putback_and_swap_check.md).

create table if not exists app_private.holiday_swap_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  holiday_label text not null,
  site_label text,
  old_unit text,
  new_unit text,
  action text not null,
  detail jsonb not null default '{}'::jsonb
);
alter table app_private.holiday_swap_log enable row level security;

create table if not exists app_private.holiday_swap_outbox (
  id bigserial primary key,
  at timestamptz not null default now(),
  item text not null unique,
  alert jsonb not null,
  sent_at timestamptz
);
alter table app_private.holiday_swap_outbox enable row level security;

-- The camera_devices unit_key for an mHelp unit name, only when exactly one unit matches.
create or replace function app_private.holiday_camera_unit_v1(p_name text) returns text
language sql stable set search_path = public, pg_catalog as $f$
  select case when count(distinct d.unit_key) = 1 then min(d.unit_key) end
    from public.camera_devices d
   where app_private.holiday_unit_key_v1(d.unit_key) = app_private.holiday_unit_key_v1(p_name)
     and coalesce(d.activation_state, '') <> 'deactivated'
$f$;

create or replace function app_private.holiday_swap_alert(p_item text, p_kind text, p_title text, p_body text) returns void
language sql set search_path = pg_catalog as $f$
  insert into app_private.holiday_swap_outbox (item, alert)
  values (p_item, jsonb_build_object('kind', p_kind, 'unit', null, 'title', p_title, 'body', p_body))
  on conflict (item) do nothing
$f$;

create or replace function public.holiday_swap_tick_v1(p_live boolean default true) returns jsonb
language plpgsql security definer set search_path = public, pg_catalog as $f$
declare
  h record; r record; plan jsonb := '[]'::jsonb;
  new_key text; old_choice record; existing text; open_old boolean; target text; wname text;
  legacy boolean; phase text; cam bigint; nvr bigint; nowct timestamp := (now() at time zone 'America/Chicago');
begin
  for h in
    select c.label, coalesce(c.legacy, false) as legacy
      from public.holiday_calendar c
     where c.status = 'approved' and not coalesce(c.practice, false)
       and nowct >= c.start_local::timestamp - interval '21 days'
       and nowct <= greatest(c.end_local::timestamp,
             coalesce((select max(greatest(nullif(w.christmas_end_local, '')::timestamp, nullif(w.newyear_end_local, '')::timestamp))
                         from public.holiday_site_windows w where w.holiday_label = c.label), c.end_local::timestamp))
  loop
    legacy := h.legacy or h.label = 'christmas_newyear_2026';
    for r in select * from public.holiday_swap_check_v1(h.label) s
              where s.choice ~ '^(closed|24h)'
    loop
      if r.kind <> 'swap' then
        if r.kind in ('moved_away', 'not_on_list') then
          plan := plan || jsonb_build_object('holiday', h.label, 'site', r.site_label, 'kind', r.kind, 'old', r.old_unit, 'new', r.new_unit, 'action', 'alert');
          if p_live then
            perform app_private.holiday_swap_alert(h.label || '|' || r.kind || '|' || coalesce(r.old_unit, r.new_unit),
              'down', 'Holiday list needs a look: ' || r.site_label,
              case r.kind when 'moved_away' then coalesce(r.old_unit, '?') || ' is on the holiday list but mHelp has it at ' || coalesce(r.unit_customer, 'somewhere else')
                                                 || '. No replacement was found at the site, so COS changed nothing.'
                          else coalesce(r.new_unit, '?') || ' is at this site in mHelp but not on the holiday list, so its cameras will not switch. COS changed nothing.' end);
            insert into app_private.holiday_swap_log (holiday_label, site_label, old_unit, new_unit, action, detail)
            values (h.label, r.site_label, r.old_unit, r.new_unit, 'alerted_' || r.kind, to_jsonb(r));
          end if;
        end if;
        continue;
      end if;

      new_key := app_private.holiday_camera_unit_v1(r.new_unit);
      select * into old_choice from public.holiday_schedule_choices c
       where c.holiday_label = h.label and upper(c.unit_key) = upper(r.old_unit) limit 1;
      existing := null;
      select c.choice into existing from public.holiday_schedule_choices c
       where c.holiday_label = h.label and new_key is not null and upper(c.unit_key) = upper(new_key);

      if new_key is null or old_choice.id is null or (existing is not null and existing !~ '^(normal|no_response)$') then
        plan := plan || jsonb_build_object('holiday', h.label, 'site', r.site_label, 'old', r.old_unit, 'new', r.new_unit,
                  'action', 'held', 'why', case when new_key is null then 'no camera record for the new unit'
                                               when old_choice.id is null then 'old unit has no answer row'
                                               else 'new unit already has a closed answer elsewhere' end);
        if p_live then
          perform app_private.holiday_swap_alert(h.label || '|held|' || r.old_unit || '|' || r.new_unit, 'down',
            'Holiday swap held: ' || r.site_label,
            r.new_unit || ' replaced ' || r.old_unit || ' in mHelp, but COS could not swap them on the holiday list ('
            || case when new_key is null then 'COS has no camera record for ' || r.new_unit
                    when old_choice.id is null then r.old_unit || ' has no answer on the list'
                    else r.new_unit || ' already has a closed answer at another site' end || '). Nothing was changed.');
          insert into app_private.holiday_swap_log (holiday_label, site_label, old_unit, new_unit, action, detail)
          values (h.label, r.site_label, r.old_unit, r.new_unit, 'held', to_jsonb(r));
        end if;
        continue;
      end if;

      open_old := exists (select 1 from public.holiday_schedule_baselines b
                           where b.holiday_label = h.label and upper(b.unit_key) = upper(r.old_unit)
                             and b.applied_at is not null and (b.restored_at is null or b.restored_at < b.applied_at)
                             and (b.rule_path = '/LAPI/V1.0/Channel/0/Plan/WeekPlan/IntrosionZone'
                                  or b.rule_path like '/LAPI/V1.0/Channels/%/Smart/IntrusionDetection/WeekPlan'));
      target := null; wname := null;
      if open_old then
        select w.watchful_name into wname from app_private.sched_watchful w
         where lower(trim(w.watchful_name)) = lower(trim(r.unit_customer))
         group by w.watchful_name having count(*) = 1;
        target := coalesce(wname, r.site_label);
      end if;

      phase := null;
      if legacy then
        if nowct between '2026-12-24 17:30' and '2026-12-26 06:30' and old_choice.choice in ('closed_christmas', 'closed_both_holidays', 'closed_whole_break') then
          phase := 'apply_christmas';
        elsif nowct between '2026-12-31 17:30' and '2027-01-02 06:30' and old_choice.choice in ('closed_both_holidays', 'closed_whole_break') then
          phase := 'apply_newyear';
        end if;
      end if;

      plan := plan || jsonb_build_object('holiday', h.label, 'site', r.site_label, 'old', r.old_unit, 'new', new_key,
                'choice', old_choice.choice, 'action', 'swap', 'old_switched', open_old, 'put_back_to', target, 'switch_new_now', phase);
      if not p_live then continue; end if;

      insert into public.holiday_site_units (holiday_label, site_label, unit_key, customer, send_status)
      values (h.label, r.site_label, new_key, r.site_customer, 'Ready');
      insert into public.holiday_schedule_choices (holiday_label, unit_key, site_label, customer, choice, requested_at, responded_at,
                                                   response_source, response_actor, deadline_at, approved_by, approved_at, notes)
      values (h.label, new_key, old_choice.site_label, old_choice.customer, old_choice.choice, old_choice.requested_at, old_choice.responded_at,
              old_choice.response_source, old_choice.response_actor, old_choice.deadline_at, old_choice.approved_by, old_choice.approved_at,
              'COS swap ' || to_char(nowct, 'Mon DD HH12:MI AM') || ': took the place of ' || r.old_unit)
      on conflict (holiday_label, unit_key) do update
        set site_label = excluded.site_label, customer = excluded.customer, choice = excluded.choice, notes = excluded.notes,
            approved_by = excluded.approved_by, approved_at = excluded.approved_at;
      update public.holiday_site_units set send_status = 'Removed'
       where holiday_label = h.label and upper(unit_key) = upper(r.old_unit) and site_label = r.site_label;
      update public.holiday_schedule_choices
         set choice = 'normal', notes = concat_ws(' | ', notes, 'COS swap ' || to_char(nowct, 'Mon DD HH12:MI AM') || ': replaced by ' || new_key)
       where id = old_choice.id;

      cam := null; nvr := null;
      if open_old then
        insert into public.holiday_site_units (holiday_label, site_label, unit_key, customer, send_status)
        values (h.label, target, old_choice.unit_key, r.unit_customer, 'PutbackOnly');
        if wname is not null then
          insert into public.holiday_watchful_schedules (holiday_label, site_label, watchful_project_id, watchful_name, time_zone,
                                                         block_size_min, disarmed_blocks, armed_by_day, captured_at)
          select h.label, w.watchful_name, w.watchful_project_id, w.watchful_name, w.time_zone, 15, '[]'::jsonb, w.armed_by_day, w.read_at
            from app_private.sched_watchful w where w.watchful_name = wname
          on conflict (holiday_label, site_label) do nothing;
        end if;
        cam := app_private.holiday_catchup_post('holiday-schedule-window',
          jsonb_build_object('phase', 'putback', 'units', jsonb_build_array(upper(old_choice.unit_key)), 'live', true,
            'confirm', case when legacy then 'HOLIDAY PUTBACK' else 'HOLIDAY PUTBACK ' || h.label end, 'requested_by', 'COS swap put-back')
          || case when legacy then '{}'::jsonb else jsonb_build_object('holiday_label', h.label) end);
        nvr := app_private.holiday_catchup_post('holiday-nvr-window',
          jsonb_build_object('mode', 'putback', 'units', jsonb_build_array(upper(old_choice.unit_key)), 'live', true,
            'confirm', case when legacy then 'NVR HOLIDAY PUTBACK' else 'NVR HOLIDAY PUTBACK ' || h.label end, 'requested_by', 'COS swap put-back')
          || case when legacy then '{}'::jsonb else jsonb_build_object('label', h.label) end);
      end if;
      if phase is not null then
        perform app_private.holiday_catchup_post('holiday-schedule-window',
          jsonb_build_object('phase', phase, 'units', jsonb_build_array(upper(new_key)), 'live', true,
            'confirm', 'HOLIDAY ' || upper(phase), 'requested_by', 'COS swap switch-on'));
        perform app_private.holiday_catchup_post('holiday-nvr-window',
          jsonb_build_object('mode', phase, 'units', jsonb_build_array(upper(new_key)), 'live', true,
            'confirm', 'NVR HOLIDAY ' || upper(phase), 'requested_by', 'COS swap switch-on'));
      end if;

      insert into app_private.holiday_swap_log (holiday_label, site_label, old_unit, new_unit, action, detail)
      values (h.label, r.site_label, old_choice.unit_key, new_key, 'swapped',
              jsonb_build_object('choice', old_choice.choice, 'old_switched', open_old, 'put_back_to', target,
                                 'putback_requests', jsonb_build_array(cam, nvr), 'switch_new_now', phase));
      perform app_private.holiday_swap_alert(h.label || '|swapped|' || old_choice.unit_key || '|' || new_key, 'back',
        'Holiday list updated: ' || r.site_label,
        new_key || ' took the place of ' || old_choice.unit_key || ' on the holiday list (' || old_choice.choice || ').'
        || case when open_old then ' ' || old_choice.unit_key || ' was on 24 hours; COS is putting it back to the normal hours of '
                                   || target || case when wname is null then ' (the site it left; press Match Watchful on its card for its new site)' else '' end || '.' else '' end
        || case when phase is not null then ' COS is switching ' || new_key || ' to 24 hours now.' else '' end);
    end loop;
  end loop;
  return jsonb_build_object('live', p_live, 'at', now(), 'plan', plan);
end
$f$;

create or replace function public.holiday_swap_alerts_v1() returns jsonb
language plpgsql security definer set search_path = public, pg_catalog as $f$
declare v jsonb;
begin
  with s as (update app_private.holiday_swap_outbox set sent_at = now()
              where id in (select id from app_private.holiday_swap_outbox where sent_at is null order by id limit 10)
              returning alert)
  select coalesce(jsonb_agg(alert), '[]'::jsonb) into v from s;
  return v;
end
$f$;

create or replace function public.holiday_swap_alerts_safe_v1() returns jsonb
language plpgsql security definer set search_path = public, pg_catalog as $f$
begin
  return coalesce(public.holiday_swap_alerts_v1(), '[]'::jsonb);
exception when others then
  return '[]'::jsonb;
end
$f$;

revoke all on function public.holiday_swap_tick_v1(boolean) from public, anon, authenticated;
revoke all on function public.holiday_swap_alerts_v1() from public, anon, authenticated;
revoke all on function public.holiday_swap_alerts_safe_v1() from public, anon, authenticated;
grant execute on function public.holiday_swap_tick_v1(boolean) to service_role;
grant execute on function public.holiday_swap_alerts_v1() to service_role;
grant execute on function public.holiday_swap_alerts_safe_v1() to service_role;
revoke all on function app_private.holiday_camera_unit_v1(text) from public, anon, authenticated;
revoke all on function app_private.holiday_swap_alert(text, text, text, text) from public, anon, authenticated;

-- APPLIED 31 Dec 2026 ~17:30 UTC on James's "a" (11:26 AM CT), migration holiday_swap_tick_v1, then these, in order:
--   holiday_swap_site_memory_v1   (20261231_holiday_swap_site_memory.sql: app_private.holiday_site_customer remembers each
--                                  site's mHelp customer, so a one-unit site whose unit left can still find its replacement)
--   holiday_swap_cross_site_v1    (a unit listed at another site counts as arriving here; its row there is set Removed)
--   holiday_swap_putback_row_v1   (old unit going back to its old site's hours: its row becomes PutbackOnly, no second row)
--   holiday_swap_alert_words_v1   (the alert names the answer in words)
--   holiday_swap_alerts_job16_and_cron_v1 (below; job 16 md5 fd4456b5... -> 3afe15db...; cron job 79)
-- Tested in a rolled-back transaction: SS059 moved into Harvey Cleary, SS014 to the shop -> SS059 added closed for both,
-- its Shaw row Removed, SS014 answer normal + PutbackOnly, one camera and one recorder put-back queued, one alert, a second
-- run found nothing. Nothing of the test was kept (checked after).
-- Job 16's alert list (anchored edit; guard on the live md5 when applied):
--   replace 'public.cos_investigation_alerts_safe_v1())' with
--           'public.cos_investigation_alerts_safe_v1() || public.holiday_swap_alerts_safe_v1())' (both answers).
-- Cron: select cron.schedule('holiday-swap-check', '33 * * * *', $$select public.holiday_swap_tick_v1(true)$$);
--   (shares minute 33 with jobs 20 and the 3,18,33,48 job; runs before the :37 custom-window tick).

-- Rollback:
-- select cron.unschedule('holiday-swap-check');
-- (job 16) replace ' || public.holiday_swap_alerts_safe_v1())' with ')' in cos_router_down_alerts_v1;
-- drop function public.holiday_swap_tick_v1(boolean); drop function public.holiday_swap_alerts_safe_v1();
-- drop function public.holiday_swap_alerts_v1(); drop function app_private.holiday_swap_alert(text,text,text,text);
-- drop function app_private.holiday_camera_unit_v1(text);
-- drop table app_private.holiday_swap_outbox; drop table app_private.holiday_swap_log;
-- A swap already made stays made (the list rows are ordinary rows; undo one by hand if needed).
