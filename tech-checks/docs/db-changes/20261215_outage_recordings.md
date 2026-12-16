# Before-offline video for supported cameras

**Review only, December 15, 2026.** No live SQL, function release, scheduled job, device change, permission change or replay-target approval was performed. This proposal builds on #744. The old SS039 test used a simulated event. A previously pulled row can outlive its media object.

## What counts as evidence

The source cutoff is the last Star4Live contact or the first matching failed TCP check. A returning connection establishes reachability only. The equipment may have stopped recording earlier. Exact loss of power, the people present and the cause require independent evidence.

| Source | Outage detection and playback |
| --- | --- |
| Alibi fixed cameras and PTZ | Preserve source transitions even between Wall runs. Verify serial with Camera Desk. Search the previous 20 minutes of the recording index and take up to 30 seconds of the latest continuous segment. Never join across a gap. |
| Alibi recorders | Verify the recorder and expand connected channels. Check each channel serial again before a channel-specific replay. |
| Sniper and CAM V | Reconcile 30 days of connection history on the same endpoint and revision. Try only a separately approved, date-valid channel. Check the recorder serial, recording token and advertised ONVIF replay service before timed RTSP playback. A rejected time range allows selected earlier windows, with no guarantee that the recorder retained footage. |
| Reconeyez | Keep pictures and video separate. No supported continuous recording route here. |

No approved Sniper or CAM V replay rows ship with the change. A tracker row, an alarm photograph or a working live feed is insufficient. Approval requires the exact product, camera device, connection revision, address, recorder, physical channel, recording token, approved service ports and login slot. Record the reviewer and the earliest proven assignment time. The recording interval must fall within that assignment. A recorder that requires a proprietary ACC / Unity export, a different authority or an unsupported replay protocol needs further integration. Never infer a route from a picture or a nearby unit.

## Queue and media

- Use `database-maintenance/cos-drop-clips-v2.sql` on Tech Check only after approval. The additional source trigger captures VCC transitions in a private queue without making network requests. Polling reconciles the latest state and imports eligible pending v1 jobs up to seven days old. Upstream outages that were never observed cannot be recovered from this data.
- Require active monitored Field inventory, an exact product, no hold, and the same assignment on completion. Use COS's saved playback credentials and existing Avigilon secret slots server-side. A refused login stops the job and pauses sibling claims for 24 hours. No password cycling.
- One two-minute lease at a time. The existing Wall run services one claim before stills. A separate approved recorder can try three times before recovery. Other routes need a fresh recovery. Allow up to seven total attempts over 30 days, starting with a five-minute delay and doubling after transient failures. Actual execution follows the existing Wall schedule, including its overnight gap. Backlogs and slow transfers can delay pictures and video. There is no additional cron job.
- Bound compressed media to 8 MiB, file size to 9 MiB and retry the latest 10, 5 or 2 seconds after memory pressure. Reject unproven timestamps, broken packets, unfinished fragments and single-frame pictures. The history reports actual duration and marks short or earlier footage as partial. Only two consecutive complete empty Alibi indexes qualify as no recording in the search window.
- Store each attempt at a unique private path. Confirm lease, binding, time, object size and MIME before saving the incident index and queue state atomically. A timed-out acknowledgement leaves the object for existing retention. Keep Owner/IT authorization and one-hour links. The newest 300 results cover the last 14 days by recovery or drop, plus outstanding jobs. Missing objects and legacy timing remain explicit.

## Verification

Node 24, FFmpeg with libx264 and libx265, ffprobe, and a temporary package directory were used. From the repository root run the following with Operations dependencies installed.

```sh
tmp=$(mktemp -d)
npm install --prefix "$tmp" --no-save sax@1.6.1 mp4-muxer@5.2.2
export NODE_PATH="$tmp/node_modules"
export COS_MP4_MUXER="$tmp/node_modules/mp4-muxer/build/mp4-muxer.mjs"
(
  cd tech-checks/supabase/functions/cos-camera-wall
  node --experimental-transform-types --test *_test.mjs
  node --experimental-transform-types --max-old-space-size=32 --test --test-name-pattern='limits|budget|unfinished|fragmented|memory' live_test.mjs
)
(
  cd tech-checks/operations
  node --import tsx --test tests/drop-queue.test.mjs tests/offline-clips.test.mjs tests/camera-wall.test.mjs tests/camera-card-parity.test.mjs
  npm run typecheck
  npm run build
)
node .github/scripts/verify-cos-build-artifact.mjs
```

70 worker tests and 36 Operations tests passed. The latter include 22 isolated PostgreSQL tests with a simulated CAM V claim, transfer, save and card read. Two synthetic H.264 and H.265 recordings round-tripped through simulated RTSP and actual MP4 muxing and decoding. Three memory cases also passed with a 32 MiB Node old-space limit. This limit does not measure total Edge runtime memory.

Six Chromium checks passed against the built preview at 390, 1024 and 1440 pixels, covering the CAM V history in `unit-wall-pictures.browser.spec.mjs` and the Wall in `cos-board-landing.browser.spec.mjs`. The local Deno check used a cached import map with a Web Crypto shim and sax declaration because the native registry was unavailable. Repeat with the deployment runtime and native dependencies before release.

## Release review and rollback

1. In isolation, validate the SQL against current Tech Check schema, review transition-trigger latency and queue load, and confirm access denials for app roles. The SQL is a one-time additive transaction. Keep v1 intact.
2. Before fleet use, validate the exact recorder/channel assignment and read-only protocol on authorized equipment. Verify the time, first and last frames and duration of a known recording on a fixed camera, a high-bitrate PTZ, a recorder, a Sniper and a CAM V. Check runtime memory, still freshness and overnight backlog. No such field validation is claimed here.
3. A separately approved release would require the v2 SQL, the matching `cos-camera-wall` pin with its imports and unchanged authentication, and the reviewed Operations build. Check for newer unrelated Wall changes first. Avoid running v1 and v2 retrieval concurrently.
4. To roll back after a release, restore the previous Wall pin and Operations build, then detach the observer with `drop trigger if exists cos_drop_vcc_transition_v2 on public.camera_devices`. Allow in-flight leases to expire. Keep v2 tables, route history and private media for review. The old worker uses only the original v1 functions. Reconcile any outstanding v2 work before retrying a deployment.
