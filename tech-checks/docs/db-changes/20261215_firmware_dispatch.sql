-- A short due-index check only. No calls to the function when the queue is empty.
-- Rollback after draining jobs: select cron.unschedule('cos-firmware-pending');
select cron.schedule('cos-firmware-pending','20 seconds',$cron$
  select net.http_post(
    url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-firmware?forceFunctionRegion=us-east-1',
    headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1',
      'x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
    body:='{"action":"tick"}'::jsonb,timeout_milliseconds:=110000)
  where exists(select from app_private.firmware_jobs j where j.finished_at is null and j.due_at<=now()
    and (j.lease_until is null or j.lease_until<=now()) and not exists(
      select from app_private.firmware_jobs x where x.unit=j.unit and x.position<j.position and x.finished_at is null));
$cron$);
