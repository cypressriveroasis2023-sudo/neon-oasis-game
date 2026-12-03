# 2026-12-03 — mHelpDesk auto reconnect (LIVE 14:50 UTC)

James (3 Dec): "Yes" to building it, then "go live". He does not want a second mHelpDesk user, so COS repairs
the connection itself with his existing login.

**Live state (3 Dec 2026):**
- Operations migration `cos_mhelp_auto_reconnect_limiter_20261203` applied (the table and two functions in step 1).
- Operations function `cos-mhelp-auto-reconnect` **v1**, `verify_jwt` off, a loader pinned to commit
  `c26fea512eafd60741430289f751df549421c3e4`.
- Tech Check cron **job 17** `cos-mhelp-auto-reconnect` at `2,17,32,47 * * * *` (scheduled 14:50 UTC).
- First call, with mHelpDesk connected, answered `{"ok":true,"action":"none","state":"connected","loginConfigured":true}`:
  the shared token runtime at that commit reads the live store, and both of James's secrets are present.
- **Not yet proven:** a real sign-in and the reconnect that follows. That first happens the next time mHelpDesk
  rejects the saved key. Check then: `select * from cos_mhelp_placement_private.auto_reconnect_attempts order by id desc`.

## Why

mHelpDesk has rejected COS's saved renewal key 11 times since 29 Oct (`cos_mhelp_placement_private.rejected_refresh_grant`).
COS is not the cause (one store, one leased renewal). mHelpDesk refuses key-only sign-in for COS's client
(`client_credentials` -> `unauthorized_client`) but allows sign-in with a user name and password (`password` ->
`invalid_grant` for a made-up user, i.e. the grant itself is open). Not proven with a real sign-in yet; a login
with two-step verification would be refused.

## What it does

`cos-mhelp-auto-reconnect` (Operations), called every 15 minutes by Tech Check cron:

1. Asks the shared token runtime whether mHelpDesk is connected (`getPartnerConfig`). Connected: stops. Nothing
   is sent to mHelpDesk.
2. Only on `MhelpReconnectRequiredError` (the saved key was rejected): asks the limiter, signs in once with the
   saved user name and password, and hands the pair to the existing `reconnect` path (`reconnect_claim`, portal
   check, one renewal, `reconnect_commit`), exactly what the Owner's Reconnect form does.
3. Limiter (so a wrong or changed password can never hammer the login): one attempt per 10 minutes; after a
   refused sign-in, 6 hours before the next; three refused sign-ins on one token revision and it stops until
   someone reconnects by hand (a new revision starts clean).

Source: `tech-checks/supabase/functions/cos-mhelp-auto-reconnect/` (`index.ts`, `serve.ts`).
Tests: `tech-checks/operations/tests/mhelp-auto-reconnect.test.mjs` (9 pass).

## Secrets James sets himself (Operations project `tughscoxralhofrckvxy`, Edge Function secrets)

- `COS_MHELP_LOGIN_USERNAME`
- `COS_MHELP_LOGIN_PASSWORD`

Never typed in a chat, a file or a log. Until both exist the function answers `login_not_configured` and does
nothing. Changing the mHelpDesk password means updating the second secret.

## Go-live steps, in the order they were run

**1. Operations database** (dry-run in a rolled-back block on 3 Dec: every rule answered as written above):

```sql
create table cos_mhelp_placement_private.auto_reconnect_attempts(
  id bigint generated always as identity primary key,
  token_revision bigint not null,
  started_at timestamptz not null default now(),
  outcome text not null default 'started',
  finished_at timestamptz);
alter table cos_mhelp_placement_private.auto_reconnect_attempts enable row level security;

create function public.cos_mhelp_auto_reconnect_gate(p_revision bigint) returns jsonb
language plpgsql security definer set search_path to '' as $fn$
declare v_id bigint; v_refused integer; v_last_refused timestamptz; v_recent timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext('cos_mhelp_auto_reconnect'));
  if p_revision is null or p_revision < 1 then return jsonb_build_object('allowed', false, 'reason', 'bad_revision'); end if;
  select count(*) filter (where outcome = 'sign_in_refused'), max(started_at) filter (where outcome = 'sign_in_refused'), max(started_at)
    into v_refused, v_last_refused, v_recent
    from cos_mhelp_placement_private.auto_reconnect_attempts where token_revision = p_revision;
  if v_refused >= 3 then return jsonb_build_object('allowed', false, 'reason', 'refused_too_often'); end if;
  if v_last_refused > now() - interval '6 hours' then return jsonb_build_object('allowed', false, 'reason', 'refused_recently'); end if;
  if v_recent > now() - interval '10 minutes' then return jsonb_build_object('allowed', false, 'reason', 'attempted_recently'); end if;
  insert into cos_mhelp_placement_private.auto_reconnect_attempts (token_revision) values (p_revision) returning id into v_id;
  return jsonb_build_object('allowed', true, 'attempt', v_id);
end $fn$;

create function public.cos_mhelp_auto_reconnect_result(p_attempt bigint, p_outcome text) returns jsonb
language plpgsql security definer set search_path to '' as $fn$
declare n integer;
begin
  if p_outcome is null or p_outcome not in ('reconnected','sign_in_refused','sign_in_unavailable','login_not_configured','client_not_configured','reconnect_unconfirmed','reconnect_failed') then
    return jsonb_build_object('recorded', false);
  end if;
  update cos_mhelp_placement_private.auto_reconnect_attempts set outcome = p_outcome, finished_at = now() where id = p_attempt and outcome = 'started';
  get diagnostics n = row_count;
  return jsonb_build_object('recorded', n = 1);
end $fn$;

revoke all on function public.cos_mhelp_auto_reconnect_gate(bigint) from public, anon, authenticated;
revoke all on function public.cos_mhelp_auto_reconnect_result(bigint, text) from public, anon, authenticated;
grant execute on function public.cos_mhelp_auto_reconnect_gate(bigint) to service_role;
grant execute on function public.cos_mhelp_auto_reconnect_result(bigint, text) to service_role;
```

**2. Operations edge function** `cos-mhelp-auto-reconnect`, `verify_jwt` off (it checks the cron secret with
Tech Check itself, like `cos-mhelp-renewal-check`): a one-line loader pinned to the merge commit of this PR,

```ts
import 'https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/<MERGE_SHA>/tech-checks/supabase/functions/cos-mhelp-auto-reconnect/serve.ts';
```

Check before trusting it: the shared `cos-operations-pages/mhelp*.ts` files at that commit must still speak the
live `cos_mhelp_token_session` / `cos_mhelp_renewal_guard` contract (they are what `cos-mhelp-renewal-check`
bundles). First call with mHelpDesk connected must answer `{"ok":true,"action":"none","state":"connected"}`.

**3. Tech Check cron** (free minutes 2,17,32,47; one minute after the hourly renewal at :01):

```sql
select cron.schedule('cos-mhelp-auto-reconnect', '2,17,32,47 * * * *', $$select net.http_post(url := 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-mhelp-auto-reconnect', headers := jsonb_build_object('Content-Type','application/json','x-camera-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='camera_health_cron_secret')), body := '{"action":"auto_reconnect"}'::jsonb, timeout_milliseconds := 75000);$$);
```

**4. James adds the two secrets.** The real proof is the next rejection: the attempts table should show
`reconnected` within 15 minutes and the token revision should move.

## Rollback

```sql
-- Tech Check
select cron.unschedule('cos-mhelp-auto-reconnect');
-- Operations
drop function public.cos_mhelp_auto_reconnect_result(bigint, text);
drop function public.cos_mhelp_auto_reconnect_gate(bigint);
drop table cos_mhelp_placement_private.auto_reconnect_attempts;
```

Then redeploy `cos-mhelp-auto-reconnect` as a 410 stub and remove the two secrets. The Reconnect form and the
hourly renewal are untouched by all of this.

## Watch

- COS signing in may cancel keys anything else holds on the same mHelpDesk login. Not confirmed either way.
- The "mHelpDesk needs reconnecting" alert may still fire once before the repair lands; "reconnected" follows.
