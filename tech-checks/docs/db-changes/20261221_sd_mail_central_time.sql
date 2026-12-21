-- Preserve one SD email daily, at 6:59 AM America/Chicago year-round.
-- pg_cron uses GMT; only one of these two UTC minutes can match 6 AM Central.
-- Do not invoke the email worker here. Rollback: remove the appended WHERE
-- clause and restore schedule '59 12 * * *' on the existing job.
do $migration$
declare j record; original text; guarded text;
begin
  select jobid,schedule,command into strict j from cron.job where jobname='cos-sd-check-email';
  if j.schedule <> '59 12 * * *' then raise exception 'Unexpected SD email schedule'; end if;
  original := regexp_replace(j.command,'[[:space:];]+$','');
  if original !~* '^[[:space:]]*select[[:space:]]+net[.]http_post' or original !~ '[)]$'
     or original !~ 'vault[.]decrypted_secrets' or original not like '%"action":"email"%' or position(';' in original)>0 then
    raise exception 'Unexpected SD email command';
  end if;
  guarded := original || ' WHERE extract(hour from now() at time zone ''America/Chicago'') = 6;';
  execute 'explain ' || guarded;
  perform cron.alter_job(j.jobid,schedule := '59 11,12 * * *', command := guarded);
end $migration$;
