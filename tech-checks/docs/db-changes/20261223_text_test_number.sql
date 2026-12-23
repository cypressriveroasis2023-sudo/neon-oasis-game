-- Text customers: the Owner's own test number. James Martin, 23 Dec 2026, 4:06 PM CT: "make my number ... so I can see if
-- the text works"; 4:11 PM "yes".
--
-- STATUS: APPLIED 23 Dec 2026, Tech Check (goqrnolcvqnirjmzaeyk), migration cos_text_test_number_v1. The number itself is
-- not in this file or anywhere in the repo: it was set once by hand with cos_text_test_number_set_v1.
--
-- One row at most: the one number "Send a test to my phone" may text. It is the only phone number COS keeps, and it is
-- the Owner's own. cos-text-blast reads it; a request can never name a number.
--   app_private.text_test_number          (RLS on, no policy)
--   public.cos_text_test_number_v1()      the number, or null. service_role only.
--   public.cos_text_test_number_set_v1()  set it (+1XXXXXXXXXX) or clear it (null). service_role only.
--
-- ROLLBACK: drop function if exists public.cos_text_test_number_set_v1(text, text), public.cos_text_test_number_v1();
--           drop table if exists app_private.text_test_number;
--           (the test button then hides itself; nothing else reads these)

create table if not exists app_private.text_test_number (
  one boolean primary key default true check (one),
  number text not null check (number ~ '^\+1[2-9][0-9]{9}$'),
  set_by text not null check (length(set_by) <= 80),
  set_at timestamptz not null default now()
);
alter table app_private.text_test_number enable row level security;
revoke all on app_private.text_test_number from public, anon, authenticated;

create or replace function public.cos_text_test_number_v1()
returns text language sql stable security definer set search_path = '' as $$
  select t.number from app_private.text_test_number t limit 1
$$;

create or replace function public.cos_text_test_number_set_v1(p_number text, p_by text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_number is null then delete from app_private.text_test_number where one; return true; end if;
  if p_number !~ '^\+1[2-9][0-9]{9}$' then return false; end if;
  insert into app_private.text_test_number (one, number, set_by) values (true, p_number, left(coalesce(nullif(btrim(p_by), ''), 'COS Owner'), 80))
    on conflict (one) do update set number = excluded.number, set_by = excluded.set_by, set_at = now();
  return true;
end $$;

revoke all on function public.cos_text_test_number_v1() from public, anon, authenticated;
revoke all on function public.cos_text_test_number_set_v1(text, text) from public, anon, authenticated;
grant execute on function public.cos_text_test_number_v1() to service_role;
grant execute on function public.cos_text_test_number_set_v1(text, text) to service_role;
