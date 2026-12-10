# Work Updates #730: read-only release preparation

**No release is performed by these files.** The prepared candidate is pinned to the exact active Operations Pages v173 archive. If any pin changes, stop and review the new baseline; do not just refresh hashes. Nothing calls the deploy tool, SQL, service endpoints, or customer systems. The code never emits, writes, or uploads fetched bytes or auth values. No workflow event or credential is configured by this branch.

Run the fixture-only checks (no network or token):

```sh
node --test .github/scripts/verify-work-updates-v173.test.mjs
```

Once this script and its exact reviewed revision are approved in a trusted executor, set the protected environment secret `SUPABASE_READ_ACCESS_TOKEN` with only the management API read access needed for function metadata/body, then run:

```sh
node .github/scripts/verify-work-updates-v173.mjs
```

Do not give a production token to PR code, ad hoc commands, or a synthetic test job. Do not place the Supabase archive, file bytes, copied environment state, browser credentials, or a bearer in the repo, logs, or workflow artifacts. The read step exits silently (0 exact, nonzero no proof). The test suite validates reason codes without any genuine cloud credential. If the platform cannot return the two permitted Management API GET endpoints or does not serve pinned metadata/files, this proof stops.

## What has and has not been exercised

- Exact v173 handler with the Work Updates overlay and actual proposed SQL: previously rehearsed end-to-end from synthetic HTTP Owner/IT requests through a disposable PGlite database with the exported role guard and synthetic dependencies. Owner and IT reopened each other's saved rows. Held and inactive Product IDs, spoofed actor, untrusted origin, missing bearer, Service role, and direct authenticated RPC access did not pass; retry did not append a duplicate.
- PR #730's browser test uses the real Fleet card UI with synthetic state and a mocked work transport. A green test there is not proof that hosted Supabase Auth, the Edge gateway, and the browser all work together.
- The safe environment prerequisite for full-stack rehearsal is a Docker-enabled authorized local machine or trusted CI runner, using ephemeral local-only Supabase with newly created synthetic Auth users, browser requests, seeded fixture identities, and no link to either active COS project. The DOT cloud executor has no Docker runtime; the two visible hosted projects are not staging and report no branches. Do not create a hosted branch or attach a paid integration to fill this gap.
- A fully synthetic rehearsal job must never receive the live Supabase read token, real passwords, cloud URL, or deployment secret. A separate read-only verifier may prove exact parity against the live archive on trusted reviewed code, but it never exports the archive to the synthetic job. Use a separately authorized private runtime if it is necessary to combine an exact gateway replay with the recorded backend.

## Release gate (not implemented as automation here)

Perform the hosted integration check only after authorization and isolation. Preserve an approved private copy of the entire exact eight-file baseline and platform configuration for rollback before changing production. Confirm the SQL transaction and role/privilege readback before publishing the exact nine-file backend candidate. Verify the served files again and check the protected read path; only then consider the separate unchanged, green #730 merge and production verification. Revert the release as needed using the pinned original backend and prior frontend. Leave any partially written append-only evidence in place during rollback, and do not drop the log.
