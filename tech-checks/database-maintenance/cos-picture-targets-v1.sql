-- Pictures follow the camera, not the mHelp hold (James Martin, 26 Dec 2026 1:00 PM CT: "A").
--
-- Before: the 15-minute picture rotation (cron job 55, public.cos_wall_batch_v1), the card's Update picture
-- (public.cos_wall_card_claim_v1) and the recorder camera 2-4 pictures (cos_nvr_batch_v1 / cos_nvr_card_claim_v1)
-- all read app_private.cos_pulse_targets, the list the minute check, the offline alerts and the down-unit emails use.
-- That list leaves out a unit mHelp does not show as FIELD, or that has an mHelp hold or a COS hold. So 31 online
-- cameras on 10 units (Solar Spotter 044, 006, 034, 039, 012, Ranger 029, Spotter 304, Helios 012, Solar Spotter 058,
-- ...) got no new picture and the card said Overdue.
--
-- After: the four picture functions read app_private.cos_picture_targets: the same camera checks as cos_pulse_targets
-- (one A# per unit, a VCC camera matched by serial, its address the one Star4Live reports, one camera per socket,
-- monitoring on, not do-not-use, a known port), WITHOUT the mHelp placement / lifecycle / hold / COS hold conditions.
-- A picture is only shown on that camera's own card, so it needs to know it is photographing the right camera, not
-- which customer the unit belongs to.
-- cos_pulse_targets itself is NOT changed, so the minute check, offline alerts and down-unit emails still skip held
-- and shop units exactly as before.
--
-- Guarded: each function is changed only if its source md5 is the one read on 26 Dec; anything else aborts.

create or replace view app_private.cos_picture_targets as
with mapped as (
  select d.*,
    case when d.unit_key like 'RANGER %' and d.device_model like 'ALI-PT%' and count(*) over (partition by d.public_ip) = 1 then 80
         else app_private.cos_camera_port_v1(d.id, d.source_metadata->>'localIp') end as endpoint
  from public.camera_devices d
  where d.source = 'vigilant_control_center' and d.activation_state = 'active'
    and (d.source_metadata->>'localIp') ~ '^192[.]168[.]10[.][0-9]{1,3}$'
), devices as (
  select m.*,
    count(*) over (partition by lower(trim(m.device_serial))) as serials,
    count(*) over (partition by m.public_ip, m.endpoint) as sockets,
    count(*) over (partition by m.unit_key, m.source_metadata->>'localIp') as ports
  from mapped m
), links as (
  select l.*, count(*) over (partition by l.mhelp_product_id) as claims, count(*) over (partition by l.unit_key) as units
  from app_private.cos_mhelp_unit_link l
)
select d.id, d.unit_key as unit, l.mhelp_product_id as pid, host(d.public_ip) as ip, d.device_serial as serial,
  case when (d.source_metadata->>'localIp') ~ '^192[.]168[.]10[.]1[4-79]$'
       then right(d.source_metadata->>'localIp', 2)::integer * 100 else d.endpoint end as port,
  md5(concat_ws('|', d.id, d.unit_key, l.mhelp_product_id, d.device_serial, d.public_ip, d.source_metadata->>'localIp',
    d.connection_revision, d.endpoint)) as binding,
  d.endpoint as socket, d.device_name as name
from devices d
join links l on d.unit_key = l.unit_key
cross join app_private.cos_pulse_scope s
where l.claims = 1 and l.units = 1 and d.ports = 1 and d.serials = 1
  and (d.sockets = 1 or (d.sockets = 2 and md5(concat_ws('|', d.id, d.unit_key, l.mhelp_product_id, d.device_serial, d.public_ip,
        d.source_metadata->>'localIp', d.connection_revision, d.endpoint)) = any (s.proven)))
  and (d.mhelp_product_id is null or d.mhelp_product_id = l.mhelp_product_id)
  and d.monitoring_enabled and not coalesce(d.do_not_use, false)
  and d.source_metadata->>'identityStatus' = 'verified' and d.source_metadata->>'matchedBy' = 'device_serial'
  and trim(d.device_serial) <> '' and d.device_serial = d.source_metadata->>'resourceSerial'
  and family(d.public_ip) = 4 and host(d.public_ip) = replace(d.source_metadata->>'publicIp', '/32', '')
  and d.endpoint = any (array[80, 81, 1400, 1500, 1600, 1700, 1900])
  -- a camera the alerts' list already takes stays in as before; one it leaves out is taken only while Star4Live
  -- shows it online (an offline shop unit would only fail every 15 minutes)
  and (d.source_status = 'online' or exists (select from app_private.cos_pulse_targets o where o.id = d.id));

revoke all on app_private.cos_picture_targets from public, anon, authenticated;

do $$
declare want jsonb := jsonb_build_object(
    'cos_wall_batch_v1', '38cccdba74dad444014730cb3cc1da88',
    'cos_wall_card_claim_v1', '8086fc7093882ba70a560afc78c36726',
    'cos_nvr_batch_v1', '14d97d709f2bc7a00c49889d2cf22a7b',
    'cos_nvr_card_claim_v1', '6a56f162c9e566a39cb824985baac52a');
  r record; def text; done integer := 0;
begin
  for r in select p.oid, p.proname, md5(p.prosrc) m from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('cos_wall_batch_v1','cos_wall_card_claim_v1','cos_nvr_batch_v1','cos_nvr_card_claim_v1') loop
    if r.m is distinct from want->>r.proname then
      raise exception '% changed since 26 Dec (md5 %); not replaced', r.proname, r.m;
    end if;
    def := pg_get_functiondef(r.oid);
    if (select count(*) from regexp_matches(def, 'app_private\.cos_pulse_targets\M', 'g')) <> 1 then
      raise exception '% does not read cos_pulse_targets exactly once', r.proname;
    end if;
    execute replace(def, 'app_private.cos_pulse_targets', 'app_private.cos_picture_targets');
    done := done + 1;
  end loop;
  if done <> 4 then raise exception 'expected 4 functions, replaced %', done; end if;
end $$;

-- Rollback: run the same block with the two names swapped (cos_picture_targets -> cos_pulse_targets) and the md5 guard
-- removed, then: drop view app_private.cos_picture_targets;
