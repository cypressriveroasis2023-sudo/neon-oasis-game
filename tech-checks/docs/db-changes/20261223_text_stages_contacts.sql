-- Text customers: the Stages call list. James Martin, 23 Dec 2026, 4:29 PM CT: "you will check stages for customer phone
-- numbers."; 5:15 PM, asked which way to bring them in: "you do it i dont want ot".
--
-- STATUS: APPLIED 24 Dec 2026 ~00:13 UTC (23 Dec 6:13 PM CT) on James's "Go", Tech Check (goqrnolcvqnirjmzaeyk), migration
-- cos_text_stages_contacts_v1. The list was loaded once right after (195 people at 87 sites); no number is in this file.
--
-- Why: most Watchful sites list nobody to text, and Becklar's Stages portal lists a cell number for almost every
-- customer site (its Site Contacts report, phone type "Cell"). Stages has no feed COS can read, so the list is loaded
-- from that report and kept here. THIS IS THE FIRST TIME COS KEEPS CUSTOMER PHONE NUMBERS: until now it kept a keyed hash
-- and the last four digits only (text_optouts, text_sends still do). The numbers are in this one table and in no file of
-- the repo. A send still never takes a number from the request: cos-text-blast reads the number here or in Watchful.
--   app_private.text_stages_contacts       one row per person per Watchful site (RLS on, no policy)
--   public.cos_text_stages_people_v1(site)  the people kept for one Watchful site. service_role only.
--   public.cos_text_stages_summary_v1()     how many people and sites, and when it was loaded. service_role only.
--   public.cos_text_stages_load_v1(rows,by) replaces the whole list in one step; refuses a list with a bad row.
--                                           service_role only.
-- Only numbers Stages types "Cell" are loaded, only for an account matched to a Watchful site, and never a PIN, code
-- word, gate code, email or note.
--
-- ROLLBACK: drop function if exists public.cos_text_stages_load_v1(jsonb, text), public.cos_text_stages_summary_v1(),
--             public.cos_text_stages_people_v1(text);
--           drop table if exists app_private.text_stages_contacts;
--           (redeploy the cos-text-blast v2 loader first, or leave v3: with the functions gone it reads Watchful only)

create table if not exists app_private.text_stages_contacts (
  id bigint generated always as identity primary key,
  watchful_site text not null check (watchful_site ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  account text not null check (length(account) between 1 and 40),
  account_name text not null check (length(account_name) <= 160),
  name text not null check (length(name) <= 60),
  number text not null check (number ~ '^\+1[2-9][0-9]{9}$'),
  loaded_by text not null check (length(loaded_by) <= 80),
  loaded_at timestamptz not null default now(),
  unique (watchful_site, number)
);
alter table app_private.text_stages_contacts enable row level security;
revoke all on app_private.text_stages_contacts from public, anon, authenticated;

create or replace function public.cos_text_stages_people_v1(p_site text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'number', c.number, 'account', c.account_name) order by c.id), '[]'::jsonb)
  from app_private.text_stages_contacts c where c.watchful_site = lower(p_site)
$$;

create or replace function public.cos_text_stages_summary_v1()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('people', count(*), 'sites', count(distinct c.watchful_site), 'at', max(c.loaded_at))
  from app_private.text_stages_contacts c
$$;

-- p_rows: [{"site": "<watchful site id>", "account": "EYE...", "account_name": "...", "name": "...", "number": "+1XXXXXXXXXX"}]
-- All or nothing: one bad row and the list on file stays as it was. A person listed twice at a site is kept once.
create or replace function public.cos_text_stages_load_v1(p_rows jsonb, p_by text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_bad int; v_rows int; v_by text := left(coalesce(nullif(btrim(p_by), ''), 'COS Owner'), 80);
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_rows) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'rows');
  end if;
  select count(*) into v_bad from jsonb_array_elements(p_rows) r
  where jsonb_typeof(r) <> 'object'
     or coalesce(r->>'site', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
     or coalesce(r->>'number', '') !~ '^\+1[2-9][0-9]{9}$'
     or length(btrim(coalesce(r->>'account', ''))) not between 1 and 40;
  if v_bad > 0 then return jsonb_build_object('ok', false, 'error', 'bad_rows', 'bad', v_bad); end if;
  delete from app_private.text_stages_contacts where true;
  insert into app_private.text_stages_contacts (watchful_site, account, account_name, name, number, loaded_by)
  select distinct on (lower(r->>'site'), r->>'number') lower(r->>'site'), btrim(r->>'account'), left(btrim(coalesce(r->>'account_name', '')), 160),
         left(btrim(regexp_replace(coalesce(r->>'name', ''), '\s+', ' ', 'g')), 60), r->>'number', v_by
  from jsonb_array_elements(p_rows) with ordinality as t(r, n)
  order by lower(r->>'site'), r->>'number', n;
  get diagnostics v_rows = row_count;
  return jsonb_build_object('ok', true, 'people', v_rows,
    'sites', (select count(distinct c.watchful_site) from app_private.text_stages_contacts c),
    -- lets whoever loaded it prove that every number arrived as sent, without reading the numbers back
    'check', (select md5(string_agg(c.watchful_site || ':' || c.number, ',' order by c.watchful_site, c.number)) from app_private.text_stages_contacts c));
end $$;

revoke all on function public.cos_text_stages_people_v1(text) from public, anon, authenticated;
revoke all on function public.cos_text_stages_summary_v1() from public, anon, authenticated;
revoke all on function public.cos_text_stages_load_v1(jsonb, text) from public, anon, authenticated;
grant execute on function public.cos_text_stages_people_v1(text) to service_role;
grant execute on function public.cos_text_stages_summary_v1() to service_role;
grant execute on function public.cos_text_stages_load_v1(jsonb, text) to service_role;
