> **Status, 4 Dec 2026 04:40 UTC: the limiter replacement below is LIVE.** Gate md5 `97b3ea265937ab546da9b0474423c093`, `cos_mhelp_auto_reconnect_still_current` md5 `2463bdce458f38891a5aab16588c5868`, result md5 `ee20806e5b0b4bb5bd0b7cd34a0216e4`; Operations function `cos-mhelp-auto-reconnect` v2 (deployed 18:46 UTC) is a loader pinned to the #687 merge `5479c1f96fac62bca568df88172ee6c2abf0fdc4`. The SQL was applied by hand (no `schema_migrations` row). "NOT APPLIED" below and in the two file names is history; the rollback still runs from those files, v1 loader first.

# 2026-12-03 — mHelpDesk auto reconnect (LIVE 14:50 UTC)

James (3 Dec): "Yes" to building it, then "go live". He does not want a second mHelpDesk user, so COS repairs
the connection itself with his existing login.

**PR #672 is live.** It merged at 16:26 UTC as `2a0ca4d76aa604a13f2587898ca6276370b6cb3c`. The pull request
title said "prepared, not live". That description is out of date: the function, the limiter migration, and
Tech Check cron job 17 are on. Two QA blockers are fixed in the repo and are **NOT APPLIED** and not deployed.

**Live state (3 Dec 2026):**
- Operations migration `cos_mhelp_auto_reconnect_limiter_20261203` applied (the table and two functions in step 1).
- Operations function `cos-mhelp-auto-reconnect` **v1**, `verify_jwt` off. Its loader fetches `serve.ts` at
  `c26fea512eafd60741430289f751df549421c3e4`. The loader comment says that commit is reviewed. It is not: that
  commit is an intermediate one, not the #672 merge `2a0ca4d76aa604a13f2587898ca6276370b6cb3c`.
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
   saved user name and password, and hands the pair to the existing `reconnect` function (`reconnect_claim`,
   portal check, one renewal, `reconnect_commit`). That is the same function the Owner's Reconnect form calls.
   It is not the same check. The form's reauthorize step re-reads the signed-in Owner. Auto reconnect's
   reauthorize step is `cos_mhelp_auto_reconnect_still_current`: it throws 403, and saves nothing, unless this
   attempt is still the newest row, still `started`, and under 3 minutes old. Live v1 passes a no-op there
   (`async () => {}`) and casts the reconnect call with `as never`. Both are fixed in the repo and not deployed.
3. Limiter. What is live counts only `sign_in_refused`, and only on the current token revision. A sign-in that
   is unavailable, a reconnect that fails or does not commit, a row left at `started`, or a new token revision
   does not count, so those cases can sign in on every 15-minute run (96 times in 24 hours). The replacement
   file below counts every row the gate inserts. It is **NOT APPLIED**.

Source: `tech-checks/supabase/functions/cos-mhelp-auto-reconnect/` (`index.ts`, `serve.ts`, `loader.ts`).
Tests: `tech-checks/operations/tests/mhelp-auto-reconnect.test.mjs` and `mhelp-auto-reconnect-limiter.test.mjs`.

## Secrets James sets himself (Operations project `tughscoxralhofrckvxy`, Edge Function secrets)

- `COS_MHELP_LOGIN_USERNAME`
- `COS_MHELP_LOGIN_PASSWORD`

Never typed in a chat, a file or a log. Until both exist the function answers `login_not_configured` and does
nothing. Changing the mHelpDesk password means updating the second secret. On this project, Edge Function
secrets are project-wide: every function in Operations can read them. That was the owner's decision. Nothing
here moves or copies them.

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
Tech Check itself, like `cos-mhelp-renewal-check`). What was deployed is a one-line loader. Its comment says
"pinned to a reviewed commit". The import is commit `c26fea512eafd60741430289f751df549421c3e4`, which is not
a reviewed merge. The repo copy `tech-checks/supabase/functions/cos-mhelp-auto-reconnect/loader.ts` corrects
that comment and still imports `c26fea5` on purpose, so it is not something to deploy as the fix.

## Limiter replacement — NOT APPLIED

`tech-checks/docs/db-changes/20261203_mhelp_auto_reconnect_limits_NOT_APPLIED.sql` replaces the gate and adds
`public.cos_mhelp_auto_reconnect_still_current(bigint)` (service_role only). It does not touch cron job 17.
The `verify` workflow pins `tech-checks/supabase/migrations/` to four files since `f9725fc7`; a new file there
fails that check, so this SQL stays under `docs/db-changes`.

**SQL first, then deploy; never the function alone.** The replacement function signs in before it asks
`still_current`. If that function is deployed while the live gate is still the #672 gate, `still_current` is
missing, every run records `reconnect_failed`, and nothing is saved. The live gate does not count that
outcome, so the schedule can make up to 96 password logins a day. Apply the SQL first, so the new gate and
`still_current` are there, and only then deploy the function.

The apply refuses to run when the gate is missing, so it cannot half-create the replacement on a database
that does not already have #672. It also refuses unless the gate md5 is `61226382140893c003810df5fd9fe30b` or
already `97b3ea265937ab546da9b0474423c093`, and unless `cos_mhelp_auto_reconnect_result` is still
`ee20806e5b0b4bb5bd0b7cd34a0216e4`. Go-live step 1 above is the historical apply. Do not run it again:
`create function` fails with "already exists", and that block has no guard and no transaction.

Rules the replacement enforces, for every opened attempt, including `sign_in_unavailable`, `reconnect_failed`,
`reconnect_unconfirmed`, a row left at `started`, and a new token revision:

- at most 3 in any rolling 24 hours, which is also at most 3 on one America/Chicago calendar day
- at most 3 on one token revision inside that same 24 hours, so a new revision does not get another budget
  that day. Unavailable, failed, unconfirmed, and a row left at `started` can open again the next day
- 3 `sign_in_refused` on one token revision stops for good (`refused_too_often`), checked before the 6-hour
  wait. That stop does not reset the next day. A new token revision starts that count over, and still shares
  the day's budget of 3
- 10 minutes, then 1 hour, then 4 hours between attempts
- 6 hours after `sign_in_refused` on that same token revision

`cos_mhelp_auto_reconnect_still_current(p_attempt)` returns true only while that id is the newest row, still
`started`, and under 3 minutes old. `serve.ts` passes that as the reconnect reauthorize check. A false answer
throws 403 and the reconnect function does not claim or commit the token pair.

## After this fix is reviewed: SQL first, then repin or bundle

Do not deploy from this PR. **SQL first, then deploy; never the function alone.** Apply
`20261203_mhelp_auto_reconnect_limits_NOT_APPLIED.sql` before any deploy of this function. The function alone,
on the live #672 gate, allows up to 96 password logins a day with nothing saved: the sign-in runs before
`still_current`, that call fails because the function does not exist yet, and the old gate does not count the
`reconnect_failed` row.

After the owner merges it, the reviewed commit is that merge. Write the full SHA
on the line below before changing what is deployed.

Reviewed merge commit for this fix: `(write the full SHA here after merge, before any repin or bundle)`

Either:

1. **Repin.** Deploy a one-line loader whose import is that merge commit and whose comment does not claim a
   review it does not have:

```ts
import 'https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/<reviewed-merge-sha>/tech-checks/supabase/functions/cos-mhelp-auto-reconnect/serve.ts';
```

2. **Bundle.** Deploy the files from that same commit (`serve.ts`, `index.ts`, and the `cos-operations-pages`
   modules they import) with relative imports and no `raw.githubusercontent.com` URL.

Check before trusting either one: the shared `cos-operations-pages/mhelp*.ts` files at that commit must still
speak the live `cos_mhelp_token_session` / `cos_mhelp_renewal_guard` contract (they are what
`cos-mhelp-renewal-check` bundles). `verify_jwt` stays off. First call with mHelpDesk connected must answer
`{"ok":true,"action":"none","state":"connected"}`.

### Drift checks

Read the deployed function (metadata, then the body) and compare it to the record. A mismatch is drift. Do not
edit the recorded hash to match a deploy that was not the reviewed commit.

Live v1, read 3 Dec 2026, not changed by the fix:

| What | Recorded value |
| --- | --- |
| status | ACTIVE |
| version | 1 |
| verify_jwt | false |
| archive sha256 | `cad0d021d575b596645566cbee55f252cfbd84d42217063748f0b78cb3093200` |
| `index.ts` sha256 | `c425736fe6965aebc0faffc4a46cd4b30c6f607b7055c13b5b0bb2502b1b8919` (411 bytes) |

Until the owner deploys the reviewed commit, those values are the drift baseline. After that deploy, replace
this table with the new version, archive sha256, and one sha256 per served file, and keep the merge SHA above.
The check is equality with that table: status ACTIVE, `verify_jwt` false, archive hash, and each file hash.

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

Rollback of the NOT APPLIED limiter only, and only if it was applied. Do not re-run go-live step 1. That block
uses `create function`, which fails with "already exists", and it has no guard and no transaction.

Order:

1. FIRST redeploy the v1 loader (commit `c26fea512eafd60741430289f751df549421c3e4`, or the v1 archive
   `cad0d021d575b596645566cbee55f252cfbd84d42217063748f0b78cb3093200`).
2. THEN run `tech-checks/docs/db-changes/20261203_mhelp_auto_reconnect_limits_rollback_NOT_APPLIED.sql`.

That file is one transaction. It runs only when the gate md5 is the replacement
(`97b3ea265937ab546da9b0474423c093`) or already #672 (`61226382140893c003810df5fd9fe30b`), restores the #672
gate with `create or replace`, drops `cos_mhelp_auto_reconnect_still_current`, and checks the restored md5.
It does not drop the attempts table, does not replace the result function, and does not unschedule cron job 17.
Dropping `still_current` before the v1 loader is back is the 96-login case above.

## Watch

- COS signing in may cancel keys anything else holds on the same mHelpDesk login. Not confirmed either way.
- The "mHelpDesk needs reconnecting" alert may still fire once before the repair lands; "reconnected" follows.
