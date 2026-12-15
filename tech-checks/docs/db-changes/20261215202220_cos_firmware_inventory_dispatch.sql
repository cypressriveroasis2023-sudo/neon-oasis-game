-- Install after the inventory SQL and the matching Edge release.
-- Only read missing, serial-bound cameras with a recent online provider signal.
-- No call when the backlog is empty. The server selects at most three identities.
-- Rollback: select cron.unschedule('cos-firmware-missing');
select cron.schedule('cos-firmware-missing','29 0-7,9-23 * * *',$cron$
  select net.http_post(
    url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-firmware?forceFunctionRegion=us-east-1',
    headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1',
      'x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
    body:='{"action":"inventory"}'::jsonb,timeout_milliseconds:=110000)
  where exists (select 1 from app_private.fw_missing_v1);
$cron$);
