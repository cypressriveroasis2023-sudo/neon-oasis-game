-- Recorder certificates signed by COS (James, 30 Dec 2026: "Yes" to a Recorder certificate section on each Sniper card).
-- Tech Check. The COS WEP CA's private key is made by cos-camera-wall on the server and kept in Vault as
-- 'cos_wep_ca_key'; only service_role can read it and no screen ever gets it. Each signed recorder certificate is logged,
-- and a recorder is switched on for Recorder video only after COS reached it over its new certificate.
-- No camera, recorder, monitoring, cron or audit change. All functions service_role only.

create table if not exists app_private.wep_ca(
  id bigint generated always as identity primary key,
  cert_pem text not null check (cert_pem like '-----BEGIN CERTIFICATE-----%' and cert_pem not like '%PRIVATE%'),
  fingerprint text not null unique check (fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(), created_by uuid, retired_at timestamptz);
alter table app_private.wep_ca enable row level security;

create table if not exists app_private.wep_certs(
  id bigint generated always as identity primary key,
  unit_key text not null, product_id text not null, ip text not null,
  serial text not null check (serial ~ '^[0-9a-f]{32}$'), fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  not_after timestamptz not null, ca_fingerprint text not null,
  issued_by uuid, issued_at timestamptz not null default now());
alter table app_private.wep_certs enable row level security;

create table if not exists app_private.wep_units(
  unit_key text primary key, product_id text not null, ip text not null,
  enabled_at timestamptz not null default now(), enabled_by uuid, checked_at timestamptz not null default now());
alter table app_private.wep_units enable row level security;

create or replace function public.cos_wep_ca_v1() returns table(cert_pem text, fingerprint text)
language sql stable security definer set search_path='' as $$
  select c.cert_pem, c.fingerprint from app_private.wep_ca c where c.retired_at is null order by c.id;
$$;

create or replace function public.cos_wep_ca_key_v1() returns text
language sql stable security definer set search_path='' as $$
  select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'cos_wep_ca_key' limit 1;
$$;

-- One live CA. Saves the key in Vault and the certificate in wep_ca together; false when one already exists.
create or replace function public.cos_wep_ca_save_v1(p_cert text, p_key text, p_fp text, p_by uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtext('cos_wep_ca'));
  if exists (select 1 from app_private.wep_ca where retired_at is null) or exists (select 1 from vault.secrets where name = 'cos_wep_ca_key') then
    return false;
  end if;
  if coalesce(length(p_key), 0) < 100 or p_cert not like '-----BEGIN CERTIFICATE-----%' then raise exception 'bad CA'; end if;
  perform vault.create_secret(p_key, 'cos_wep_ca_key', 'COS WEP CA private key (PKCS#8, base64). Read only by cos-camera-wall; never shown.');
  insert into app_private.wep_ca(cert_pem, fingerprint, created_by) values (p_cert, p_fp, p_by);
  return true;
end $$;

create or replace function public.cos_wep_cert_log_v1(p_unit text, p_product text, p_ip text, p_serial text, p_fp text,
  p_not_after timestamptz, p_ca_fp text, p_by uuid) returns bigint
language sql security definer set search_path='' as $$
  insert into app_private.wep_certs(unit_key, product_id, ip, serial, fingerprint, not_after, ca_fingerprint, issued_by)
  values (p_unit, p_product, p_ip, p_serial, p_fp, p_not_after, p_ca_fp, p_by) returning id;
$$;

create or replace function public.cos_wep_unit_enable_v1(p_unit text, p_product text, p_ip text, p_by uuid) returns void
language sql security definer set search_path='' as $$
  insert into app_private.wep_units(unit_key, product_id, ip, enabled_by) values (p_unit, p_product, p_ip, p_by)
  on conflict (unit_key) do update set product_id = excluded.product_id, ip = excluded.ip, checked_at = now(),
    enabled_by = coalesce(app_private.wep_units.enabled_by, excluded.enabled_by);
$$;

-- The unit's own key when it is switched on, compared on letters and digits; else nothing.
create or replace function public.cos_wep_unit_on_v1(p_unit text) returns text
language sql stable security definer set search_path='' as $$
  select u.unit_key from app_private.wep_units u
  where length(coalesce(p_unit, '')) between 3 and 40
    and upper(regexp_replace(u.unit_key, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(p_unit, '[^A-Za-z0-9]', '', 'g'))
  limit 1;
$$;

-- What the card shows: switched on, and the newest certificate COS signed for the unit.
create or replace function public.cos_wep_unit_state_v1(p_unit text) returns jsonb
language sql stable security definer set search_path='' as $$
  with k as (select upper(regexp_replace(coalesce(p_unit, ''), '[^A-Za-z0-9]', '', 'g')) as k)
  select jsonb_build_object(
    'on', (select jsonb_build_object('at', u.enabled_at, 'checked', u.checked_at) from app_private.wep_units u, k
           where upper(regexp_replace(u.unit_key, '[^A-Za-z0-9]', '', 'g')) = k.k limit 1),
    'issued', (select jsonb_build_object('at', c.issued_at, 'notAfter', c.not_after, 'ip', c.ip) from app_private.wep_certs c, k
               where upper(regexp_replace(c.unit_key, '[^A-Za-z0-9]', '', 'g')) = k.k order by c.id desc limit 1));
$$;

revoke all on function public.cos_wep_ca_v1(), public.cos_wep_ca_key_v1(), public.cos_wep_ca_save_v1(text, text, text, uuid),
  public.cos_wep_cert_log_v1(text, text, text, text, text, timestamptz, text, uuid), public.cos_wep_unit_enable_v1(text, text, text, uuid),
  public.cos_wep_unit_on_v1(text), public.cos_wep_unit_state_v1(text) from public, anon, authenticated;
grant execute on function public.cos_wep_ca_v1(), public.cos_wep_ca_key_v1(), public.cos_wep_ca_save_v1(text, text, text, uuid),
  public.cos_wep_cert_log_v1(text, text, text, text, text, timestamptz, text, uuid), public.cos_wep_unit_enable_v1(text, text, text, uuid),
  public.cos_wep_unit_on_v1(text), public.cos_wep_unit_state_v1(text) to service_role;

-- Rollback: drop function if exists public.cos_wep_unit_state_v1(text), public.cos_wep_unit_on_v1(text),
--   public.cos_wep_unit_enable_v1(text,text,text,uuid), public.cos_wep_cert_log_v1(text,text,text,text,text,timestamptz,text,uuid),
--   public.cos_wep_ca_save_v1(text,text,text,uuid), public.cos_wep_ca_key_v1(), public.cos_wep_ca_v1();
--   drop table if exists app_private.wep_units, app_private.wep_certs, app_private.wep_ca;
--   delete from vault.secrets where name = 'cos_wep_ca_key';   -- only once no recorder relies on this CA
