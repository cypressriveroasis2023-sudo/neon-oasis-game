-- Router restart from COS. Tech Check (goqrnolcvqnirjmzaeyk), applied 13 Dec 2026 ~03:05 UTC (Sat 12 Dec, 9:05 PM CT).
-- James, 12 Dec: "It can change it if it's helping my company and my team", then "Do it".
--
-- Two migrations, both applied: cos_router_restart_v1 (parts 1-4 below) and cos_router_restart_shop_trial_v1 (part 5).
-- A rolled-back trial of parts 1-4 ran first: the pull's apply saved a device id and dropped a bad one; begin answered
-- no_device_id, offline, no_router, not_shop, ok and too_soon as intended; the log row and the card fields were written.
--
-- What changed that already existed:
--   public.cos_inhand_router_status_apply  md5 6156e66b... -> 36328b33...  (saves inhand_device_id from each reading's "id")
--   public.cos_router_details_v1           md5 d266d1b8... -> e0e2a2e4... -> 65d44be6...  (canRestart, restartAt, restartBy; top-level restartShopOnly)
--   A later replace of either must keep these.
-- New: inhand_private.router_restarts, inhand_private.restart_settings, public.cos_router_restart_begin_v1 (md5 0db206f7...),
--   public.cos_router_restart_finish_v1 (both service_role only).
-- Functions: inhand-router-status-pull v9 and cos-router-restart v1 are loaders pinned to commit 2812d80
--   (records in tech-checks/docs/inhand-router-status-pull-v9-entry and cos-router-restart-v1-entry).
-- After: the 03:07 UTC scheduled pull was ok on the new apply function; one extra pull at 03:08 UTC (job 14's own
--   request) saved the device id on 274 of 274 live routers. No camera_inventory_audit row. No cron change.
--
-- SHOP TRIAL IS ON: inhand_private.restart_settings.shop_only = true, so COS only restarts a router on a unit it
--   places in the shop, and a field unit's card does not offer the button. No restart has been sent yet (0 log rows).
--   Turn the trial off only after a shop restart is confirmed and on James's go:
--     update inhand_private.restart_settings set shop_only = false, updated_at = now();
--
-- Rollback (in this order):
--   1. Redeploy inhand-router-status-pull from main as it was before (v8: index.ts + pull.ts without the "id" lines), or leave v9:
--      the extra "id" in a reading is ignored by the old apply function.
--   2. Replace cos-router-restart with a 410 stub (or delete it in the dashboard).
--   3. drop function public.cos_router_restart_begin_v1(text, uuid, text, boolean);
--      drop function public.cos_router_restart_finish_v1(bigint, text, text);
--   4. In cos_router_details_v1 remove the four added lines ('canRestart', its continuation, 'restartAt', 'restartBy') and the
--      'restartShopOnly' line; in cos_inhand_router_status_apply remove "v_dev text; ", the "v_dev := ..." line and the
--      "inhand_device_id = coalesce(v_dev, inhand_device_id)," line. (Expected md5 after: d266d1b8... and 6156e66b....)
--   5. drop table inhand_private.router_restarts; drop table inhand_private.restart_settings;
--      update public.camera_unit_routers set inhand_device_id = null;  -- optional; the column was empty before


-- 1. Who restarted which router, when, and what InHand answered.
create table if not exists inhand_private.router_restarts (
  id bigint generated always as identity primary key,
  unit_key text not null,
  serial text not null,
  device_id text not null,
  asked_by uuid,
  asked_by_name text not null,
  asked_at timestamptz not null default now(),
  state text not null default 'started' check (state in ('started', 'sent', 'refused', 'failed')),
  detail text,
  finished_at timestamptz
);
create index if not exists router_restarts_serial_idx on inhand_private.router_restarts (serial, asked_at desc);
revoke all on inhand_private.router_restarts from public, anon, authenticated;

-- 2. The pull saves InHand's own device id (the restart needs it). Anchored on the live text.
do $do$
declare
  v_def text := pg_get_functiondef('public.cos_inhand_router_status_apply(jsonb,timestamptz)'::regprocedure);
  v_new text;
begin
  if md5(v_def) <> '6156e66bd4c71d797d58930a04f8a88f' then raise exception 'cos_inhand_router_status_apply changed (md5 %); re-read before editing', md5(v_def); end if;
  if (length(v_def) - length(replace(v_def, '  v_pub text; v_sig jsonb;', ''))) / length('  v_pub text; v_sig jsonb;') <> 1
     or (length(v_def) - length(replace(v_def, E'    v_carrier := left(', ''))) / length(E'    v_carrier := left(') <> 1
     or (length(v_def) - length(replace(v_def, E'           inhand_details_at = p_observed_at,\n', ''))) / length(E'           inhand_details_at = p_observed_at,\n') <> 1
  then raise exception 'anchor not found exactly once'; end if;
  v_new := replace(v_def, '  v_pub text; v_sig jsonb;', '  v_dev text; v_pub text; v_sig jsonb;');
  v_new := replace(v_new, E'    v_carrier := left(',
    E'    v_dev := case when coalesce(r->>''id'', '''') ~ ''^[A-Za-z0-9]{12,40}$'' then r->>''id'' end;\n    v_carrier := left(');
  v_new := replace(v_new, E'           inhand_details_at = p_observed_at,\n',
    E'           inhand_details_at = p_observed_at,\n           inhand_device_id = coalesce(v_dev, inhand_device_id),\n');
  execute v_new;
end $do$;

-- 3. Begin a restart: every rule is checked here, under one lock, before anything is sent.
create or replace function public.cos_router_restart_begin_v1(p_unit_key text, p_actor_id uuid, p_actor_name text, p_shop_only boolean default false)
returns jsonb language plpgsql security definer set search_path to '' as $fn$
declare
  v_unit text := btrim(coalesce(p_unit_key, ''));
  v_who text := left(btrim(coalesce(p_actor_name, '')), 120);
  v_n integer; v_r record; v_last record; v_token text; v_id bigint; v_serial text;
begin
  if v_unit = '' or length(v_unit) > 80 or v_who = '' then
    return jsonb_build_object('ok', false, 'code', 'bad_request', 'message', 'The request could not be read.');
  end if;
  perform pg_advisory_xact_lock(hashtext('cos_router_restart'));
  select count(*) into v_n from public.camera_unit_routers where unit_key = v_unit and nullif(btrim(inhand_serial), '') is not null;
  if v_n = 0 then return jsonb_build_object('ok', false, 'code', 'no_router', 'message', 'No InHand router is linked to this unit.'); end if;
  if v_n > 1 then return jsonb_build_object('ok', false, 'code', 'ambiguous', 'message', 'More than one router is linked to this unit. Fix the link first.'); end if;
  select * into v_r from public.camera_unit_routers where unit_key = v_unit and nullif(btrim(inhand_serial), '') is not null;
  v_serial := upper(btrim(v_r.inhand_serial));
  if lower(coalesce(v_r.router_type, '')) in ('mofi', 'cradlepoint') or coalesce(v_r.router_model, '') ~* '(mofi|cradlepoint)' then
    return jsonb_build_object('ok', false, 'code', 'not_inhand', 'message', 'This router is not an InHand router, so COS cannot restart it.');
  end if;
  if coalesce(v_r.status_source, '') like 'Held:%' then
    return jsonb_build_object('ok', false, 'code', 'held', 'message', 'This router''s reading is on hold in COS, so it is not restarted from here.');
  end if;
  if v_r.inhand_device_id is null then
    return jsonb_build_object('ok', false, 'code', 'no_device_id', 'message', 'COS has not read this router''s InHand ID yet. It is saved on the next router read, within 30 minutes.');
  end if;
  if not (coalesce(v_r.status_source, '') = 'InHand live pull' and v_r.reported_status = 'online'
          and v_r.status_observed_at > now() - interval '45 minutes') then
    return jsonb_build_object('ok', false, 'code', 'offline', 'message', 'InHand shows this router offline, or its reading is old. A restart only reaches a router that is online. Check power, the SIM and the antenna.');
  end if;
  if p_shop_only and (
       not exists (select 1 from public.camera_devices d where d.unit_key = v_unit)
       or exists (select 1 from public.camera_devices d left join lateral app_private.cos_camera_place_v1(d.id) p on true
                   where d.unit_key = v_unit and coalesce(p.placement, '') <> 'SHOP')) then
    return jsonb_build_object('ok', false, 'code', 'not_shop', 'message', 'A test restart is only for a unit in the shop.');
  end if;
  select asked_at, asked_by_name into v_last from inhand_private.router_restarts
   where serial = v_serial and state in ('started', 'sent') and asked_at > now() - interval '30 minutes'
   order by asked_at desc limit 1;
  if found then
    return jsonb_build_object('ok', false, 'code', 'too_soon', 'message', 'This router was restarted at '
      || to_char(v_last.asked_at at time zone 'America/Chicago', 'FMHH12:MI AM') || ' by ' || v_last.asked_by_name || '. Wait 30 minutes between restarts.');
  end if;
  select count(*) into v_n from inhand_private.router_restarts where serial = v_serial and asked_at > now() - interval '10 minutes';
  if v_n >= 3 then
    return jsonb_build_object('ok', false, 'code', 'too_many_tries', 'message', 'Three tries on this router in 10 minutes did not go through. Wait a few minutes, then try again.');
  end if;
  select count(*) into v_n from inhand_private.router_restarts where state in ('started', 'sent') and asked_at > now() - interval '1 hour';
  if v_n >= 6 then
    return jsonb_build_object('ok', false, 'code', 'hour_limit', 'message', 'Six routers were restarted from COS in the last hour. That is the limit. Try again later.');
  end if;
  select count(*) into v_n from inhand_private.router_restarts where state in ('started', 'sent') and asked_at > now() - interval '24 hours';
  if v_n >= 30 then
    return jsonb_build_object('ok', false, 'code', 'day_limit', 'message', 'Thirty routers were restarted from COS in the last day. That is the limit.');
  end if;
  -- The restart never signs in to InHand itself. It borrows the session the 30-minute pull keeps, so there is
  -- only ever one place that renews it (two renewing at once is how a saved sign-in gets cancelled).
  select s.access_token into v_token from inhand_private.oauth_state s
   where s.id = 1 and s.access_token is not null and s.access_expires_at > now() + interval '45 seconds';
  if v_token is null then
    return jsonb_build_object('ok', false, 'code', 'signin_renewing', 'message', 'COS is renewing its InHand sign-in. Try again in a few minutes.');
  end if;
  insert into inhand_private.router_restarts (unit_key, serial, device_id, asked_by, asked_by_name)
  values (v_unit, v_serial, v_r.inhand_device_id, p_actor_id, v_who) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'unit', v_unit, 'serial', v_serial, 'device_id', v_r.inhand_device_id, 'token', v_token);
end $fn$;

create or replace function public.cos_router_restart_finish_v1(p_id bigint, p_state text, p_detail text)
returns void language plpgsql security definer set search_path to '' as $fn$
begin
  if p_state not in ('sent', 'refused', 'failed') then raise exception 'bad state'; end if;
  update inhand_private.router_restarts
     set state = p_state, detail = left(nullif(btrim(coalesce(p_detail, '')), ''), 200), finished_at = now()
   where id = p_id and state = 'started';
end $fn$;

revoke all on function public.cos_router_restart_begin_v1(text, uuid, text, boolean) from public, anon, authenticated;
revoke all on function public.cos_router_restart_finish_v1(bigint, text, text) from public, anon, authenticated;
grant execute on function public.cos_router_restart_begin_v1(text, uuid, text, boolean) to service_role;
grant execute on function public.cos_router_restart_finish_v1(bigint, text, text) to service_role;

-- 4. The card learns whether a restart is possible and when the last one was. Anchored on the live text.
do $do$
declare
  v_def text := pg_get_functiondef('public.cos_router_details_v1()'::regprocedure);
  v_anchor text := E'        ''detailsAt'', r.inhand_details_at,\n';
begin
  if md5(v_def) <> 'd266d1b8db6a25f4cfc01f1cc59ae9c5' then raise exception 'cos_router_details_v1 changed (md5 %); re-read before editing', md5(v_def); end if;
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then raise exception 'anchor not found exactly once'; end if;
  execute replace(v_def, v_anchor, v_anchor
    || E'        ''canRestart'', nullif(r.inhand_device_id is not null and coalesce(r.status_source, '''') not like ''Held:%''\n'
    || E'            and lower(coalesce(r.router_type, '''')) not in (''mofi'', ''cradlepoint'') and coalesce(r.router_model, '''') !~* ''(mofi|cradlepoint)'', false),\n'
    || E'        ''restartAt'', (select x.asked_at from inhand_private.router_restarts x where x.serial = upper(btrim(r.inhand_serial)) and x.state = ''sent'' order by x.asked_at desc limit 1),\n'
    || E'        ''restartBy'', (select x.asked_by_name from inhand_private.router_restarts x where x.serial = upper(btrim(r.inhand_serial)) and x.state = ''sent'' order by x.asked_at desc limit 1),\n');
end $do$;

-- 5. Shop trial (migration cos_router_restart_shop_trial_v1).
create table if not exists inhand_private.restart_settings (
  singleton boolean primary key default true check (singleton),
  shop_only boolean not null default true,
  updated_at timestamptz not null default now()
);
insert into inhand_private.restart_settings (singleton, shop_only) values (true, true) on conflict (singleton) do nothing;
revoke all on inhand_private.restart_settings from public, anon, authenticated;

do $do$
declare
  v_def text := pg_get_functiondef('public.cos_router_restart_begin_v1(text,uuid,text,boolean)'::regprocedure);
  v_a text := E'  if p_shop_only and (\n';
  v_b text := E'''A test restart is only for a unit in the shop.''';
begin
  if (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1 or (length(v_def) - length(replace(v_def, v_b, ''))) / length(v_b) <> 1 then
    raise exception 'anchor not found exactly once';
  end if;
  v_def := replace(v_def, v_a, E'  if (p_shop_only or coalesce((select s.shop_only from inhand_private.restart_settings s where s.singleton), true)) and (\n');
  v_def := replace(v_def, v_b, E'''Router restart is in its shop trial. Until the first one is confirmed, COS only restarts a router on a unit in the shop.''');
  execute v_def;
end $do$;

do $do$
declare
  v_def text := pg_get_functiondef('public.cos_router_details_v1()'::regprocedure);
  v_anchor text := E'    ''unmatched'', coalesce((select jsonb_agg(jsonb_build_object(''serial'', u.serial,';
begin
  if md5(v_def) <> 'e0e2a2e46f53b818226d3b23450ff765' then raise exception 'cos_router_details_v1 changed (md5 %); re-read before editing', md5(v_def); end if;
  if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then raise exception 'anchor not found exactly once'; end if;
  execute replace(v_def, v_anchor,
    E'    ''restartShopOnly'', coalesce((select s.shop_only from inhand_private.restart_settings s where s.singleton), true),\n' || v_anchor);
end $do$;
