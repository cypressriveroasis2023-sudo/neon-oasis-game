-- Apply only after verifying the private worker and GPT task. No polling of cameras when idle.
-- Rollback: select cron.unschedule('cos-investigations');
create function app_private.investigation_tick() returns void language plpgsql security invoker set search_path='' as $$
begin
  delete from public.cos_investigation_frames where created_at < now()-interval '1 day';
  update public.cos_investigations set status='failed',phase='done',stage='Investigation interrupted',lease_until=null,
    question='A background step did not finish. The request was preserved. Retry or narrow the window.'
    where status in ('queued','running') and updated_at<now()-interval '5 hours' and app_private.investigation_owner(owner_id);
  if exists(select from public.cos_investigations where status='running' and phase in ('sources','search','collect')
     and app_private.investigation_owner(owner_id) and (lease_until is null or lease_until<=now()))
    and not exists(select from public.cos_investigations where status='running' and lease_until>now()) then
    perform net.http_post(
      url:='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-investigations?forceFunctionRegion=us-east-1',
      headers:=jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',
        (select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')),
      body:='{"action":"run"}'::jsonb,timeout_milliseconds:=140000);
  end if;
end $$;
revoke all on function app_private.investigation_tick() from public,anon,authenticated,service_role;
select cron.schedule('cos-investigations','25 seconds','select app_private.investigation_tick()');
