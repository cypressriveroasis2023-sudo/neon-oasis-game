# Footage incident context, requested windows and High-profile exports

Prepared 14 December 2026. This record contains **no database change** and records
no new production deployment. The branch starts from main
`ca24ade86ac95737c9f48aa6c1e5f8d9ad0ea34a`, preserving the native date/time repair
and the newer Match Watchful schedule changes.

## Problems confirmed

The existing Watchful integration reads site records and incident summaries from
`monitoring/incidents/search`. An incident's occurrence and its later observation
can describe different moments or cameras. COS previously displayed them
together and offered footage on the selected COS unit without explaining that
the individual event camera/time was unknown. It also retained only the earliest
response timestamp, which could label a keyholder response time as a police-call
time.

The existing Keep in Drive action retrieves video from the camera again. It used
the returned MP4 duration as the second request length. A requested 30-second
window returning 14 seconds therefore became a 14-second Drive request.

Two saved AVC High-profile streams contained the same standalone 407-byte
non-picture payload already proven in the Main-profile repair. The v11 profile
guard preserved that payload for profile 100, creating invalid MP4 samples. The
actual decoded pictures remain valid.

## Prepared changes

- Label the Watchful occurrence and latest incident observation separately.
  State that event times/cameras are unavailable in the current summary API and
  that the Watchful time and camera's on-screen clock can differ. No offset is
  inferred or applied.
- Preserve each existing response's `{kind, at}` and use a police response's own
  timestamp for the police-call heading. An older response without these fields
  says the call time is unavailable. Dispatch is not proof of police arrival.
- Offer the observed normal Watchful site Alerts route, filtered by the returned
  A-reference. The server uses its existing configured customer/tenant and the
  actual selected site ID; the client rejects another host, site or reference.
  No alert UUID or event-camera mapping is guessed. The separate camera action
  names the selected unit and searches near the incident occurrence only.
- Carry the original requested seconds independently of MP4 seconds. Keep in
  Drive repeats that original window. Save / Send preserves the downloaded
  file; Drive remains a new camera retrieval. Old saved records retain unknown
  original-window status, and no storage schema changes.
- Apply the existing exact metadata signature repair to profiles 77 and 100
  only, before cadence calculation. Picture-containing units, parameters,
  unknown signatures/profiles, AVC extension signalling and HEVC are preserved.
  No general type-21 filter or frame-rate change is introduced.

## Validation

- 26 focused unit tests passed: requested/returned duration separation, safe
  Watchful links and per-action timestamps, historical range/search guards, and
  the actual replay parser/mux path for Main and High synthetic pictures.
- 45 focused browser cases passed at 390, 1024 and 1440 pixels. These include
  native sequential time entry/stale-result removal, the shorter-clip Drive
  regression, explicit selected-unit camera search, event-context labels and
  fallback when a server supplies no per-action time. After the final clock
  distinction wording, the three Watchful browser cases passed again.
- TypeScript typecheck and production build passed. The committed artifact must
  pass `.github/scripts/verify-cos-build-artifact.mjs` at the review commit.
- Offline use of the revised production muxer on the two preserved failing
  originals removed 139 and 98 metadata-only samples. The resulting files have
  544 and 99 samples/decoded pictures respectively. Strict full-file decoding
  emitted zero warnings; every decoded picture hash and its order matched the
  original. Original SHA-256 values stayed unchanged. No customer media or
  credentials are committed.

The offline remux uses the existing container picture timestamps. Raw RTP time
cannot be recovered from those saved files. Their exported SPS declares a
different nominal cadence from the MP4; this validation makes no claim about
real-world clock coverage or an arrival time. The repair does not replace the
recorder's existing cadence smoothing, keyframe behavior or retrieval limits.

## Capability boundary and release

No verified event-list, event-detail or Watchful video-export API contract was
found in the repository or public documentation searched. This change provides
an authenticated portal handoff, **not automatic Watchful playback downloads**.
The existing summary API and GET-only automation authentication remain unchanged.
Individual events must be reviewed in Watchful before selecting camera footage.

Current production remains Camera Desk v11 pinned to
`2649ac600be525cc95629c3fc6cd10a86fa69304`. Backend and frontend changes here are
prepared for separate root review. No merge, deployment, camera write, schema,
permission, paid-model, dependency or workflow change was performed by this work.

If approved for release, publish the reviewed backend pin first, preserving its
own Owner/IT authorization, `verify_jwt=false` and `us-east-1` routing. Then merge
the reviewed frontend with an explicit head SHA and verify the actual Operations
iframe/bundle publication. Roll back the backend loader to the v11 pin above and
revert this frontend commit if necessary; no database rollback is required.
