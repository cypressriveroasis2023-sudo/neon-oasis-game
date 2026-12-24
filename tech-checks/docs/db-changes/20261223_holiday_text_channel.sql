-- Holiday calendar: a holiday can ask its customers by text instead of email. James Martin, 23 Dec 2026 (6:31 PM CT):
-- "I wanna do SMS blasts instead of emails for the holidays like we're doing now, but I wanna campaign the same way
-- we're doing emails right now."
--
-- STATUS: APPLIED 24 Dec 2026 ~01:35 UTC (23 Dec 7:35 PM CT), migration holiday_text_channel_v1, on James's "Yes" (7:20 PM CT). Was: Tech Check (goqrnolcvqnirjmzaeyk). Apply BEFORE deploying holiday-cal (its reads name the new
-- columns), on James's go.
--
-- Three new columns and nothing else. No function, cron job, audit action or existing row changes:
--   public.holiday_calendar.channel          'email' (every holiday so far, and the default) or 'text'.
--   public.holiday_form_sends.texted_at / texted      when the form went by text, and to how many people at the site.
--   public.holiday_reminder_sends.texted              how many people at the site got the reminder by text.
-- COS still keeps no message text. Which number got which holiday text is kept the way every text is: a keyed hash
-- and the last four digits in app_private.text_sends (template 'holiday').
--
-- ROLLBACK (after putting holiday-cal and cos-text-blast back to their earlier loaders, and only while no holiday has
-- channel 'text'):
--   alter table public.holiday_reminder_sends drop column if exists texted;
--   alter table public.holiday_form_sends drop column if exists texted, drop column if exists texted_at;
--   alter table public.holiday_calendar drop column if exists channel;

alter table public.holiday_calendar add column if not exists channel text not null default 'email';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'holiday_calendar_channel_check' and conrelid = 'public.holiday_calendar'::regclass) then
    alter table public.holiday_calendar add constraint holiday_calendar_channel_check check (channel in ('email', 'text'));
  end if;
end $$;
alter table public.holiday_form_sends add column if not exists texted_at timestamptz, add column if not exists texted integer;
alter table public.holiday_reminder_sends add column if not exists texted integer;
