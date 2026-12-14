# Footage search and retrieval failures — release record

Status at this record revision: `cos-camera-desk` v11 is ACTIVE, deployed on 14 December 2026 at approximately 19:05 UTC (1:05 PM Central) from exact functional commit `2649ac600be525cc95629c3fc6cd10a86fa69304`. A fresh authenticated recorder export passed full native decoding. The frontend is prepared for publication after final review and exact-artifact verification; it has not yet been merged at this revision. This documentation-only update does not change functional bytes, and the edge pin remains `2649ac600be525cc95629c3fc6cd10a86fa69304`. The PR also records a separate, already-applied registry activation and audit-compatibility repair below. The code repair does not change credentials, permissions, schedules or camera settings.

## Separate live registry repair

The exact verified Spotter 236 registry record was restored to active under audit 104 after current inventory and provider identity checks. Its new audit action initially triggered the endpoint-history safety hold. The session owner corrected both action allow-lists with an atomic, MD5-guarded compatibility change that validates the exact activation metadata shape and keeps all other unknown actions blocked. The normal COS refresh then recovered the watchdog to `ok`, with 37 of 45 eligible readings fresh, matching the prior baseline.

This live repair is recorded in `20261214_spotter236_activation_repair.sql`, including its chronology and guarded rollback. That SQL is an already-applied record; its old-definition guards intentionally reject reapplication. Do not remove support for the retained audit action during a frontend/edge rollback, because that would reinstate the global hold. No endpoint, credential or schedule changed in the live repair.

## Problem and resulting behavior

The customer picker previously required one contiguous normalized string and searched customer/unit labels without the street address. A query whose words span the customer and the address could return nothing. The picker now matches separate terms across the existing customer, site, address and unit fields. Customer, site and address searches require choosing a real unit before footage retrieval, even when only one candidate matches. A typed unit family and number must resolve exactly: an absent Spotter cannot select a Solar Spotter with the same number, a longer number or a different decimal suffix. Avigilon, Reconeyez and unlinked inventory entries remain discoverable with their retrieval limitations stated.

The free picture finder recognizes a small set of common object classes in sampled stills. It does not understand customer identities, actions, colors or arbitrary incident descriptions. Unsupported text now explains the correct field and supported subjects. Camera search failures, video-transfer failures, decoding failures and detector failures remain distinct; none becomes a successful negative detection. Sample limits (24 per camera, 72 total), incomplete lists and recorder-channel discovery failures are visible. Script/model startup and client requests have deadlines. Changing the unit or time invalidates old search results, and a clip transfer retains its original request/unit identity even if the form changes while it is downloading.

Watchful reads use the selected Central date/time unless a relative period is explicitly selected. The backend uses the existing `openedAfter` API and filters returned occurrence times locally; it does not invent a provider endpoint or unsupported date parameter. Pagination follows cursors, checks repeated pages and reports bounded/interrupted reads as incomplete. The UI never interprets that result as proof that no dispatch occurred. Even a completed read is scoped to incidents opened after the start, so older-opened or reopened incidents can require a separate Watchful review. A guard request is labeled as a request, not a confirmed arrival.

Watchful incident metadata is explicitly separate from Watchful video and from direct camera recordings. The Watchful action does not export its video clips. A button beside an incident opens the direct camera time window. COS signed links describe their seven-day expiry, and Drive links describe existing-access requirements without changing sharing permissions.

Camera login refusal is classified before generic connection refusal. Safe diagnostics contain a request reference, allowed action, camera ID, numeric time window, error code and status; they omit credentials, tokens, raw provider error text and customer/address labels. The existing Owner/IT authentication and region routing remain intact.

## Recorder export correction

Two preserved H.264 Main-profile exports contained standalone 407-byte type-21 payloads with the exact header `15 01 94 00`, interspersed with ordinary picture access units. The replay parser retained them, and the muxer assigned each a normal picture duration while smoothing their unrelated timestamps. The files therefore contained non-picture samples, decoder errors and excess duration. The inflated duration also fed the existing Keep in Drive re-pull through `Math.round(c.seconds)`, so a second export could request too long a window.

The separate media correction removes only standalone access units consisting entirely of that observed signature, only for Main profile 77, and only when no AVC extension signalling was observed. Extension signalling is remembered even before the first IDR. Type 21 can carry pictures in H.264 extension profiles, so this is deliberately not a blanket type filter. Picture-containing units, parameter-set handling, other signatures/profiles and the HEVC mux path are preserved. Compaction happens in the original access-unit array before cadence calculation; the caller therefore reports duration from the corrected timeline and still releases muxed NAL buffers.

Native validation used the current production `clip.ts`/helper and real `mp4-muxer` 5.2.2 on samples extracted from the unchanged originals:

| Local validation sample | Original samples | Preserved pictures | Removed non-picture units | Original duration | Corrected duration |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 1,131 | 943 | 188 | 45.24 s | 37.72 s |
| B | 1,181 | 984 | 197 | 47.24 s | 39.36 s |

Both corrected MP4s decoded completely with zero decoder warnings. Every decoded-frame hash matched the corresponding original frame in the same order, and both original file hashes remained unchanged. The original RTP timestamps cannot be recovered from those old MP4s; local remux timing was reconstructed from each SPS's verified progressive fixed 25 fps. The committed synthetic RTSP fixture separately exercises the actual parser and muxer timing with known picture RTP timestamps: 30 input access units become 25 picture samples totaling exactly one second. No customer recording is committed. This establishes the observed Main-profile/type-21 correction; it does not certify other malformed streams or HEVC playback.

After v11 deployment, authenticated COS discovered all four channels on the verified recorder and retrieved a fresh Cam 1 clip. The unchanged saved Drive original was 1,830,243 bytes, H.264 at 1280×720 and 25 fps, with a 32.36-second container. Its 809 container samples, 809 packets and 809 decoded frames agreed. Drive's SHA-256 matched the downloaded original. `ffmpeg -xerror -err_detect explode` completed with exit 0 and zero warnings, and ffprobe also produced no warnings. The original could be read directly by the native video analysis tool without the re-encoding required for the earlier failed file.

The initial phone request was 30 seconds; the phone reported 31 seconds, which Keep in Drive used for its separate re-pull. The final 32.36 seconds includes the recorder's keyframe-boundary overrun. This is not a claim of frame-exact requested boundaries. The verified defect is resolved in that fresh file: every sample is a decodable picture, without the extra non-picture samples or repeated export inflation demonstrated earlier.

## Review and release

The audited prior `cos-camera-desk` v10 was a loader pinned to `7d32bf08625e0c184feab53827b5267600499681`. Its backend source matched the starting main revision `b69d03592d09408bd709f526bbf8d67db90faae0` for this function. V11 now pins `2649ac600be525cc95629c3fc6cd10a86fa69304`; the existing `verify_jwt=false` deployment setting, in-function Owner/IT authentication and region behavior were preserved. The existing `incident-clip` function is not changed.

1. Review the source, focused tests and committed `operations/dist` artifact in the PR.
2. The backend-first deployment and fresh authenticated full-file export verification are complete as described above. Keep the reviewed v11 edge pin when publishing this documentation-only revision; no redeployment is needed for documentation changes.
3. Release the frontend artifact using the explicit reviewed SHA and exact committed build verification. The new client rejects a historical Watchful answer if the server does not confirm the requested range, so it cannot silently reuse the old relative-only endpoint.
4. After publication, verify a known customer-plus-street query, exact unit selection, a known camera/date/time, and Watchful's echoed absolute range in a signed-in supported browser. Check exported clips in the intended player and review Watchful video separately when it is required for a report.

Repository release requirements were checked directly. The [main branch API](https://api.github.com/repos/cypressriveroasis2023-sudo/neon-oasis-game/branches/main) reported `protected: false`, `protection.enabled: false`, and required status checks with enforcement `off`, empty `contexts` and empty `checks`. The [repository rulesets API](https://api.github.com/repos/cypressriveroasis2023-sudo/neon-oasis-game/rulesets) returned an empty list. The integration cannot read the separate admin-only protection endpoint (403); the permitted branch metadata explicitly reports protection disabled. `CLAUDE.md` requires an explicit merge SHA, rebuilt/verified committed artifact, deployed-pin checks and records for shared/database changes. No instruction makes the entire browser regression workflow a prerequisite for this release. No protection, workflow, test assertion or gate was disabled or changed.

Code rollback: restore the reviewed prior frontend artifact/revert the application changes and return the edge loader to the prior audited pin above. The separately applied activation/audit repair has its own guarded rollback in the SQL record; a code rollback must retain its audit compatibility.

## Validation scope

Final local checks passed:

- `npm run typecheck`.
- Focused unit files `camera-desk.test.mjs`, `footage-search.test.mjs`, `camera-desk-mux.test.mjs`, `camera-firmware.test.mjs` and `cos-board-source.test.mjs`: 46/46 passed. These include five new media tests and the Firmware/shared-board checks needed after merging current main `bfc4bfe5c29bc413753bb280bee6d77197408d29` (#799).
- `npm run build`: passed; the existing large-chunk advisory remains.
- Focused Playwright files `footage-requests.browser.spec.mjs` and `footage-failures.browser.spec.mjs`: 42/42 passed against the completed combined artifact (14 cases at three widths, 33.8 seconds). The runner used Node 22.16.0, matching the project's CI major version, with three workers and zero retries. This includes an absent exact Spotter versus a sole Solar Spotter, explicit selection of a sole customer match, and customer-plus-street discovery.
- `git diff --check`: passed.

The repository's `.github/scripts/verify-cos-build-artifact.mjs` verified all 1,072 committed build files and the unchanged lockfile against exact functional commit `2649ac600be525cc95629c3fc6cd10a86fa69304`. Re-run it against the final documentation-only release commit, confirming identical application/edge/test/build bytes. Broader GitHub workflows remain in progress; these focused results are not a claim that the complete suite passed, and those workflows are not configured as enforced merge checks.

The pre-PR main baseline's full browser run completed with six failures: the native Wall decoder case and the older Footage detector case at each of three widths. The Wall traces use bundled Chromium 134.0.6998.35 and receive HTTP 200 with a byte-identical copy of the repository fixture, then fall back to the hidden video element without producing a JPEG. A separate diagnostic on that exact browser build and unmodified production `mp4Frame`/`mp4Still` functions parsed the fixture correctly but reported `VideoDecoder.isConfigSupported` false for `avc1.4d4016`, empty HTML video codec support, and no JPEG. This supports a baseline codec-runtime diagnosis; the trace does not itself log a codec exception. [Playwright's official media-codec guidance](https://playwright.dev/docs/browsers#media-codecs) explains that official Chrome/Edge may be needed for codecs missing from bundled Chromium. No browser runtime or native-test assertion was changed in this repair.

The focused unit tests cover discovery across fields, exact-unit distinctions, malformed and partial service answers, Central time conversion including invalid dates/DST gaps, historical Watchful scope, pagination/truncation, site ambiguity and authentication error classification. Browser tests cover the footage workflow at 390, 1024 and 1440 pixel widths, plus recording/transfer/detection failure handling and stale-request identity.

The installed headless Chromium reports H.264 unsupported for both the repository test fixture and a verified saved camera clip. Therefore, two finder orchestration cases use an explicitly documented synthetic decoder frame; these cases do not certify native video decoding. The invalid-video case exercises the actual decode-failure path. No customer footage, extracted still, downloaded model weight, dependency or lockfile is committed.

A separate diagnostic loaded the exact pinned TensorFlow.js 4.22.0 and COCO-SSD 2.2.3 scripts with their verified integrity hashes and actual `mobilenet_v2` weights. It successfully ran the production `ImageBitmap` inference path on a still extracted from the unchanged saved clip: 5.574 seconds startup, 3.436 seconds inference, CPU backend, a valid empty detection array for that particular picture. This verifies the model path can run; it does not establish that an event was absent or certify playback on the user's phone.

Remaining limits: Avigilon/Reconeyez direct recording retrieval, native Watchful video export and a single combined incident report/export are not added by this bounded repair. Successful source retrieval and exact historical camera identity still need verification for each requested incident.
