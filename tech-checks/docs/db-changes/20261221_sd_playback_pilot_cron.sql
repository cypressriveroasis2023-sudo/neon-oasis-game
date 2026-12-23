-- Temporary pilot schedule. 08:05-17:45 Central (December CST).
select cron.schedule('cos-sd-playback-pilot','5,15,35,45 14-23 * * *',$job$
 select cron.unschedule('cos-sd-playback-pilot') where (now() at time zone 'America/Chicago')::date>date '2026-12-22';
 with next as materialized (select public.cos_sd_playback_pilot_next_v1() body)
 select net.http_post(url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-sd-playback',
 headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1',
 'x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
 body:=next.body,timeout_milliseconds:=150000) from next where next.body is not null;
$job$);
