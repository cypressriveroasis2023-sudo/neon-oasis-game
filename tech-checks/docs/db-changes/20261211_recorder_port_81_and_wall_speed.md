# Recorders default to web port 81; video wall faster; All web ports fold (11 Dec 2026)

James Martin: "Get them all but hide them in a collapsing area. 80-81-1400-1500-1600-1700. You fix it."

- **Live (Tech Check), migration `cos_camera_port_recorder_default_81`:** `app_private.cos_camera_port_v1` (anchored edit)
  returns 81, not 1900, for a recorder (inside address .19) that has no proven port. All 51 recorders proven by the holiday
  tool answer on 81 and none on 1900; 1900 sent the wall, the SD check and the before-offline clips to video port 1954,
  closed on every router. Callers: `cos_wall_targets_v1`, `cos_sd_targets_v1`, `cos_drop_clips_due_v1`.
  Rollback: replace `case when split_part(p_local, '.', 4) = '19' then 81 else (split_part(p_local, '.', 4))::int * 100 end`
  with `(split_part(p_local, '.', 4))::int * 100` (and drop the added comment lines).
- After: SPOTTER 261 and 222 now connect on 554 and accept the login but send no video (same as HELIOS 020). Not the
  carrier (38.246 units work); a unit setting, on Monday's IT sheet via the COS repair paper doc.
- `cos-camera-wall` v13 (recorder channels 1-4, branch `claude/wall-recorder-channels` 96bc061) did not help and was
  rolled back the same hour: **v14 is a loader pinned to main's 4b4f22f**, the same code as v12.
- Board (this PR): video wall finds units through one map, keeps its rows until data changes, keeps each tile's picture
  player, opens the big picture without rebuilding the grid, and waits 250 ms while typing a search. Card: every
  Star4Live unit has "All web ports (80, 81, 1400, 1500, 1600, 1700)", folded.

## Later the same night (12 Dec ~00:00 CT)

- **Live, migration `cos_wall_targets_known_low_port`:** `public.cos_wall_targets_v1` (anchored edit on md5 `a5912d7c…`,
  now `a336c751…`) also takes a camera whose known web port is 80 or 81 even when its inside address is not .14-.19
  (RANGER 022 at .159, SPOTTER 221 at .24). RANGER 022 got its first picture at once (`/media/video2`).
  Rollback: put back `and d.unit_key is not null and d.source_metadata->>'localIp' ~ '\.(14|15|16|17|19)$'`.
- Read-only diagnosis (`cos-wall-diag-20261211`, now a 410 stub; can be deleted): from **us-east-1** SPOTTER 261 sent a
  picture, so the recorders' "camera stopped sending" was mostly the region (#750 moved the wall there). HELIOS 020 sends
  no video on either stream even from us-east-1 (good signal, same models as working Helios). SOLARSPOTTER 018 cam 1 and
  SPOTTER 263 cam 2: the router refuses the video port from us-east-1 too (a router port forward).
- James: no IT jobs for these; the COS repair paper note was cancelled.
