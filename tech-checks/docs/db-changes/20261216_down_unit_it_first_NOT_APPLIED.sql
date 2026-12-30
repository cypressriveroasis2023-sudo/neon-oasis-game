-- Draft only. Apply before opt-in; never activate a job or mode here.
begin;
alter table app_private.down_email_config drop constraint down_email_config_mode_check;
alter table app_private.down_email_config add constraint down_email_config_mode_check
  check (mode in ('off', 'dry_run', 'live', 'it_first'));
commit;
-- On separately approved activation set mode='it_first' with a fresh UTC ISO
-- timestamp in settings.it_first_since; restart only the outage job, not digest.
