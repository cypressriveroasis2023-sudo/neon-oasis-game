-- 2026-11-28 Tech Check (goqrnolcvqnirjmzaeyk): run the camera sweep from Supabase's us-east-1
-- edge region. APPLIED 2026-11-28 22:33 UTC (16:33 CT, James's go).
--
-- Why: the "checker refused" dips (8 of 45 fresh, 30-60 minutes, three times since 27 Nov
-- evening) all came from sweep workers whose outbound address was in 77.113.x / 77.114.x.
-- Edge logs 27 Nov 22:30 to 28 Nov 22:20 UTC, per worker address:
--   77.113.31.222 16 of 16 runs refused, 77.114.40.18 16 of 16, 77.113.90.147 8 of 8;
--   every AWS address (3.x, 13.x, 18.x, 52.x) 0 of 388.
-- The refusal comes back within a millisecond, so it is that outbound path, not the units.
-- Test, 28 Nov 22:25 UTC, during a dip: the same sweep called once with header
-- x-region: us-east-1 ran root and all 4 shards in us-east-1 from 3.237.180.93 and
-- published 38 of 45 (35 online, 3 offline), back to the normal level; the scheduled runs
-- either side, in us-east-2, were refused.
--
-- What: cron job 2 and the Refresh button's sweep call (public.cos_check_now_v1) send
-- 'x-region': 'us-east-1'. The shards follow (the root's fetch to itself lands in the same
-- region). Nothing else changes: same function v104, same schedule, same body.
-- Cost: database calls cross from us-east-1 to us-east-2 (a few ms each); the test run
-- finished in about 52 s, inside the 95 s budget.
--
-- Rollback: run the same two replaces the other way (drop the x-region entry).

do $$
declare c text := (select command from cron.job where jobid = 2);
        a text := $a$headers:=jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',$a$;
        d text := pg_get_functiondef('public.cos_check_now_v1()'::regprocedure);
        b text := $b$net.http_post(url := c_base || 'camera-health-sweep', headers := v_headers,$b$;
begin
  if position('x-region' in c) = 0 then
    if position(a in c) = 0 then raise exception 'job 2 is not as expected'; end if;
    perform cron.alter_job(2, command := replace(c, a, $r$headers:=jsonb_build_object('Content-Type','application/json','x-region','us-east-1','x-camera-cron-secret',$r$));
  end if;
  if position('x-region' in d) = 0 then
    if position(b in d) = 0 then raise exception 'cos_check_now_v1 is not as expected'; end if;
    execute replace(d, b, $r$net.http_post(url := c_base || 'camera-health-sweep', headers := v_headers || jsonb_build_object('x-region', 'us-east-1'),$r$);
  end if;
end $$;
