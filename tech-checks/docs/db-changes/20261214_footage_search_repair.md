# Footage search and retrieval failures — prepared repair

Status: the application/edge code repair is prepared for review and has not been merged or deployed. The PR also records a separate, already-applied registry activation and audit-compatibility repair described below. The code repair does not change credentials, permissions, schedules or camera settings.

## Separate live registry repair

The exact verified Spotter 236 registry record was restored to active under audit 104 after current inventory and provider identity checks. Its new audit action initially triggered the endpoint-history safety hold. The session owner corrected both action allow-lists with an atomic, MD5-guarded compatibility change that validates the exact activation metadata shape and keeps all other unknown actions blocked. The normal COS refresh then recovered the watchdog to `ok`, with 37 of 45 eligible readings fresh, matching the prior baseline.

This live repair is recorded in `20261214_spotter236_activation_repair.sql`, including its chronology and guarded rollback. That SQL is an already-applied record; its old-definition guards intentionally reject reapplication. Do not remove support for the retained audit action during a frontend/edge rollback, because that would reinstate the global hold. No endpoint, credential or schedule changed in the live repair.

## Problem and resulting behavior

The customer picker previously required one contiguous normalized string and searched customer/unit labels without the street address. A query whose words span the customer and the address could return nothing. The picker now matches separate terms across the existing customer, site, address and unit fields. Customer, site and address searches require choosing a real unit before footage retrieval, even when only one candidate matches. A typed unit family and number must resolve exactly: an absent Spotter cannot select a Solar Spotter with the same number, a longer number or a different decimal suffix. Avigilon, Reconeyez and unlinked inventory entries remain discoverable with their retrieval limitations stated.

The free picture finder recognizes a small set of common object classes in sampled stills. It does not understand customer identities, actions, colors or arbitrary incident descriptions. Unsupported text now explains the correct field and supported subjects. Camera search failures, video-transfer failures, decoding failures and detector failures remain distinct; none becomes a successful negative detection. Sample limits (24 per camera, 72 total), incomplete lists and recorder-channel discovery failures are visible. Script/model startup and client requests have deadlines. Changing the unit or time invalidates old search results, and a clip transfer retains its original request/unit identity even if the form changes while it is downloading.

Watchful reads use the selected Central date/time unless a relative period is explicitly selected. The backend uses the existing `openedAfter` API and filters returned occurrence times locally; it does not invent a provider endpoint or unsupported date parameter. Pagination follows cursors, checks repeated pages and reports bounded/interrupted reads as incomplete. The UI never interprets that result as proof that no dispatch occurred. Even a completed read is scoped to incidents opened after the start, so older-opened or reopened incidents can require a separate Watchful review. A guard request is labeled as a request, not a confirmed arrival.

Watchful incident metadata is explicitly separate from Watchful video and from direct camera recordings. The Watchful action does not export its video clips. A button beside an incident opens the direct camera time window. COS signed links describe their seven-day expiry, and Drive links describe existing-access requirements without changing sharing permissions.

Camera login refusal is classified before generic connection refusal. Safe diagnostics contain a request reference, allowed action, camera ID, numeric time window, error code and status; they omit credentials, tokens, raw provider error text and customer/address labels. The existing Owner/IT authentication and region routing remain intact.

## Review and release

The audited deployed `cos-camera-desk` v10 was a loader pinned to `7d32bf08625e0c184feab53827b5267600499681`. Its backend source matched the starting main revision `b69d03592d09408bd709f526bbf8d67db90faae0` for this function. The existing `incident-clip` function is not changed.

1. Review the source, focused tests and committed `operations/dist` artifact in the PR.
2. Coordinate the edge deployment separately: deploy `cos-camera-desk` from the reviewed commit, preserving its current authentication configuration, credentials and deployment-region behavior. Verify the action `alarms` echoes the exact selected range and returns explicit completeness/source metadata.
3. Release the frontend artifact after the backend is ready. The new client rejects a historical Watchful answer if the server does not confirm the requested range, so it cannot silently reuse the old relative-only endpoint.
4. Verify a known customer-plus-street query and an exact known camera/date/time in a signed-in supported browser. Check the full exported clip in the intended player and review Watchful video separately when it is required for a report.

Code rollback: restore the reviewed prior frontend artifact/revert the application changes and return the edge loader to the prior audited pin above. The separately applied activation/audit repair has its own guarded rollback in the SQL record; a code rollback must retain its audit compatibility.

## Validation scope

Final local checks passed:

- `npm run typecheck`.
- `node --import tsx --test tests/camera-desk.test.mjs tests/footage-search.test.mjs`: 17/17 passed.
- `npm run build`: passed; the existing large-chunk advisory remains.
- Focused Playwright files `footage-requests.browser.spec.mjs` and `footage-failures.browser.spec.mjs`: 42/42 passed (14 cases at three widths, 35.4 seconds). The runner used Node 22.16.0, matching the project's CI major version, with three workers and zero retries. This includes an absent exact Spotter versus a sole Solar Spotter, explicit selection of a sole customer match, and customer-plus-street discovery.
- `git diff --check`: passed.

After committing, run the repository's `.github/scripts/verify-cos-build-artifact.mjs` to verify the published artifact bytes and unchanged lockfile against the exact reviewed commit.

The focused unit tests cover discovery across fields, exact-unit distinctions, malformed and partial service answers, Central time conversion including invalid dates/DST gaps, historical Watchful scope, pagination/truncation, site ambiguity and authentication error classification. Browser tests cover the footage workflow at 390, 1024 and 1440 pixel widths, plus recording/transfer/detection failure handling and stale-request identity.

The installed headless Chromium reports H.264 unsupported for both the repository test fixture and a verified saved camera clip. Therefore, two finder orchestration cases use an explicitly documented synthetic decoder frame; these cases do not certify native video decoding. The invalid-video case exercises the actual decode-failure path. No customer footage, extracted still, downloaded model weight, dependency or lockfile is committed.

A separate diagnostic loaded the exact pinned TensorFlow.js 4.22.0 and COCO-SSD 2.2.3 scripts with their verified integrity hashes and actual `mobilenet_v2` weights. It successfully ran the production `ImageBitmap` inference path on a still extracted from the unchanged saved clip: 5.574 seconds startup, 3.436 seconds inference, CPU backend, a valid empty detection array for that particular picture. This verifies the model path can run; it does not establish that an event was absent or certify playback on the user's phone.

Remaining limits: Avigilon/Reconeyez direct recording retrieval, native Watchful video export and a single combined incident report/export are not added by this bounded repair. Successful source retrieval and exact historical camera identity still need verification for each requested incident.
