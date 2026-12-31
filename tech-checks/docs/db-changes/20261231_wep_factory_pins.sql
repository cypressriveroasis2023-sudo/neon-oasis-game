-- Tech Check. APPLIED 31 Dec 2026 ~22:53 UTC (4:53 PM CT) on James's "yes" (4:52 PM CT), migration cos_wep_factory_pins_v1.
-- Checked after: both tables RLS on, 0 policies; both functions service_role only. Then wep_pin put 30 recorders on file
-- (30 different certificates, each reached over its pinned connection, health GOOD); SNIPER 321 was offline then. It came back ~5:04 PM CT, was switched to its factory certificate (wep_factory)
-- and put on file at 5:50 PM CT: 31 of 31.
-- COS trusts each recorder's OWN factory web certificate (James, 31 Dec 2026 4:09 PM CT: "build it that way where it trusts
-- the certificate"; 4:25 PM CT: the Windows-computer fallback is "unaceptable. figure out what to do").
-- One row per recorder: the SHA-256 of the exact certificate it presents. cos-camera-wall (wepPinned.ts) then accepts only
-- that certificate, with proof of its key, on every connection. A certificate is public; no key or password is kept here.
-- Additive: no existing table, function, cron job or audit action changes. Without this file the function finds no pin and
-- uses the COS-signed route exactly as before, so the function and this file may go live in either order.

create table if not exists app_private.wep_factory_pins(
  unit_key text primary key, product_id text not null, ip text not null,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  subject text not null default '', not_after timestamptz,
  pinned_at timestamptz not null default now(), pinned_by uuid);
alter table app_private.wep_factory_pins enable row level security;

-- Every pin ever put on file, so a replaced one is never lost.
create table if not exists app_private.wep_factory_pin_log(
  id bigint generated always as identity primary key, unit_key text not null, product_id text not null, ip text not null,
  fingerprint text not null, subject text not null default '', not_after timestamptz,
  pinned_at timestamptz not null default now(), pinned_by uuid, replaced text);
alter table app_private.wep_factory_pin_log enable row level security;

-- The fingerprint on file for a unit (compared on letters and digits), else nothing.
create or replace function public.cos_wep_pin_v1(p_unit text) returns text
language sql stable security definer set search_path='' as $$
  select p.fingerprint from app_private.wep_factory_pins p
  where length(coalesce(p_unit, '')) between 3 and 40
    and upper(regexp_replace(p.unit_key, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(p_unit, '[^A-Za-z0-9]', '', 'g'))
  limit 1;
$$;

create or replace function public.cos_wep_pin_save_v1(p_unit text, p_product text, p_ip text, p_fp text, p_subject text,
  p_not_after timestamptz, p_by uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_old text;
begin
  if p_fp is null or p_fp !~ '^[0-9a-f]{64}$' or length(coalesce(p_unit, '')) not between 3 and 40 then
    raise exception 'bad pin';
  end if;
  select p.fingerprint into v_old from app_private.wep_factory_pins p where p.unit_key = p_unit;
  if v_old is not distinct from p_fp then
    update app_private.wep_factory_pins set ip = p_ip, product_id = p_product where unit_key = p_unit;
    return;
  end if;
  insert into app_private.wep_factory_pin_log(unit_key, product_id, ip, fingerprint, subject, not_after, pinned_by, replaced)
    values (p_unit, p_product, p_ip, p_fp, coalesce(p_subject, ''), p_not_after, p_by, v_old);
  insert into app_private.wep_factory_pins(unit_key, product_id, ip, fingerprint, subject, not_after, pinned_by)
    values (p_unit, p_product, p_ip, p_fp, coalesce(p_subject, ''), p_not_after, p_by)
  on conflict (unit_key) do update set product_id = excluded.product_id, ip = excluded.ip, fingerprint = excluded.fingerprint,
    subject = excluded.subject, not_after = excluded.not_after, pinned_at = now(), pinned_by = excluded.pinned_by;
end;
$$;

revoke all on function public.cos_wep_pin_v1(text), public.cos_wep_pin_save_v1(text, text, text, text, text, timestamptz, uuid)
  from public, anon, authenticated;
grant execute on function public.cos_wep_pin_v1(text), public.cos_wep_pin_save_v1(text, text, text, text, text, timestamptz, uuid)
  to service_role;

-- Rollback (Recorder video then goes back to needing a COS-signed certificate, which recorders must not carry):
-- drop function if exists public.cos_wep_pin_save_v1(text, text, text, text, text, timestamptz, uuid), public.cos_wep_pin_v1(text);
-- drop table if exists app_private.wep_factory_pin_log, app_private.wep_factory_pins;
