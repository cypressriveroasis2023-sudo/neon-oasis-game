-- Shelf low: COS tells Victor when a kind on the shelf drops below what is wanted (James Martin, 30 Dec 2026: "A").
-- Uses the handoff notice line that already exists (techcheck-handoff-notices-v1.sql): a phone notification at once,
-- and a text from the office line if he has not opened Tech Check in 15 minutes (texts only 6 AM to 9 PM Central).
-- At most one notice a Central day. Checked once an hour, weekdays, 7 AM to 3 PM Central (cron job techcheck-shelf-low).
-- If the shelf is full again before the text goes, the notice is closed and no text follows.
-- Wanted per kind = the same rule as the shelf screen (start-here/shelf.js shelfWant): at least 2, or one per active
-- Service tech. Kinds = start-here/shelf.js KINDS. A change to either must change this too.
-- Who: the active IT account vgarcia (Victor Garcia), who runs the shelf.
-- Changes one existing object: the kind check on app_private.techcheck_notices also allows 'shelf_low'.

alter table app_private.techcheck_notices drop constraint techcheck_notices_kind_check;
alter table app_private.techcheck_notices add constraint techcheck_notices_kind_check
  check (kind in ('handoff', 'return', 'move', 'shelf_low'));

create or replace function app_private.techcheck_shelf_low_v1() returns jsonb
language sql stable security definer set search_path = '' as $$
  with want as (
    select greatest(2, (select count(*) from public.profiles p where p.role::text = 'service' and p.active and p.archived_at is null
      and coalesce(nullif(p.full_name, ''), p.username) !~* '^test'))::int n),
  kinds(family, plural, ord) as (values ('Sniper', 'Snipers', 1), ('Ranger', 'Rangers', 2), ('Spotter', 'Spotters', 3), ('Solar Spotter', 'Solar Spotters', 4)),
  have as (select s.family, count(*)::int n from app_private.shelf_ready_v1() s group by s.family)
  select coalesce(jsonb_agg(jsonb_build_object('family', k.family, 'plural', k.plural, 'have', coalesce(h.n, 0), 'want', w.n) order by k.ord), '[]'::jsonb)
    from kinds k cross join want w left join have h on h.family = k.family
   where coalesce(h.n, 0) < w.n
$$;

create or replace function app_private.techcheck_shelf_low_tick_v1() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  low jsonb := app_private.techcheck_shelf_low_v1();
  day date := (now() at time zone 'America/Chicago')::date;
  ref uuid := md5('shelf_low:' || day::text)::uuid;
  who uuid := (select p.user_id from public.profiles p where p.username = 'vgarcia' and p.role::text = 'it' and p.active and p.archived_at is null limit 1);
  words text;
begin
  if jsonb_array_length(low) = 0 then
    perform app_private.techcheck_notice_close_v1('shelf_low', ref);
    return jsonb_build_object('low', 0);
  end if;
  if who is null then return jsonb_build_object('low', jsonb_array_length(low), 'note', 'no IT account vgarcia'); end if;
  select string_agg(x->>'plural' || ' (' || (x->>'have') || ' of ' || (x->>'want') || ')', ', ' order by ord)
    into words from jsonb_array_elements(low) with ordinality as t(x, ord);
  perform app_private.techcheck_notice_open_v1('shelf_low', ref, who, 'The shelf is low',
    'the shelf needs ' || words || '. Please test some onto the shelf today: Tech Check, Shelf stock, + Add. Pick any that are free in the shop.');
  return jsonb_build_object('low', jsonb_array_length(low), 'words', words);
end $$;

revoke all on function app_private.techcheck_shelf_low_v1() from public, anon, authenticated;
revoke all on function app_private.techcheck_shelf_low_tick_v1() from public, anon, authenticated;

-- 30 Dec 2026: Victor was already texted by hand at 11:22 AM CT, so today's notice starts closed.
insert into app_private.techcheck_notices(kind, ref_id, recipient, title, body, pushed_at, texted_at, text_status, closed_at)
select 'shelf_low', md5('shelf_low:2026-12-30')::uuid, p.user_id, 'The shelf is low', 'Texted by hand 30 Dec 11:22 AM CT', now(), now(), 'sent_by_hand', now()
  from public.profiles p where p.username = 'vgarcia' and p.active
on conflict (kind, ref_id, recipient) do nothing;

-- Cron (minute 7 is shared with the light InHand pull; no minute is free):
-- select cron.schedule('techcheck-shelf-low', '7 13-21 * * 1-5', 'select app_private.techcheck_shelf_low_tick_v1();');

-- Rollback: select cron.unschedule('techcheck-shelf-low');
--   drop function app_private.techcheck_shelf_low_tick_v1(), app_private.techcheck_shelf_low_v1();
--   delete from app_private.techcheck_notices where kind = 'shelf_low';
--   alter table app_private.techcheck_notices drop constraint techcheck_notices_kind_check;
--   alter table app_private.techcheck_notices add constraint techcheck_notices_kind_check check (kind in ('handoff', 'return', 'move'));
