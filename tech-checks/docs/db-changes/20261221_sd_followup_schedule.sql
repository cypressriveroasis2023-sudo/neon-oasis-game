-- Run after deploying and testing the worker. Shared camera-wall slots
-- are avoided; 27/57 overlap lightweight geocoding, no free minute remains.
-- Rollback: select cron.unschedule('cos-sd-followup');
select cron.schedule('cos-sd-followup','27,57 0-4,11-23 * * *',$job$
select net.http_post(
 url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-sd-check',
 headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1',
  'x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
 body:='{"action":"followup"}'::jsonb,timeout_milliseconds:=150000);
$job$);
