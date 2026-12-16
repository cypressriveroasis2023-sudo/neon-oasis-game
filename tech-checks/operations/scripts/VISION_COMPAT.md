# Vision offline playback copies

Use `vision_compat.py` when an archived camera MP4 contains recognized supplemental data that prevents a browser from playing the video. Run it in a private working directory with Python 3.10 or newer, FFmpeg and ffprobe 6 or newer. The script uses local files only.

Keep the original file, its archival digest, its side data and the receipt private. Choose new file names for the output MP4 and receipt. The SHA-256 argument must come from the original evidence manifest.

```sh
umask 077
python /path/to/scripts/vision_compat.py original.mp4 playback.mp4 "$ORIGINAL_SHA256" > playback.json
```

A successful run creates a private MP4 and prints a JSON receipt. A failed run exits with a nonzero status and leaves any existing MP4 untouched. Redirection may leave an empty receipt on failure.

## Supported recordings

This utility handles one AVC camera export format with a single H.264 video track, 1920 × 1080 or 2688 × 1520 pixels, four-byte NAL lengths and 57,600 ticks per second. It requires continuous presentation and decode timestamps, an initial keyframe and one compressed picture slice per video sample. Input is limited to 200 MB and 100,000 packets. For the separate legacy 25 fps export with standalone 411-byte packets, see `vision_repair.py`.

The script recognizes supplemental camera data by exact length and byte prefix. It identifies units in length-prefixed MP4 samples because camera metadata may contain sequences that resemble video start codes. It removes recognized units from a temporary copy without re-encoding pictures. Unknown data, interior samples with no picture, unexpected timestamps and decode failures stop processing. A metadata-only final sample contributes no picture and is omitted.

Before publishing a local copy, the script compares every retained compressed picture digest, presentation timestamp, decode timestamp, duration, keyframe and position in sequence. It checks the video configuration, decodes the entire copy with strict error handling and rechecks the source digest. It never pads, stretches, loops or replaces missing footage.

## Partial recovery

Try a complete copy first. If decoding fails, inspect the original with the camera records, identify the damaged interval and seek another recording. Only use one of the following explicit options when the recorded problem meets its conditions.

- `--prefix N` retains the first N pictures. The next picture must be an independent keyframe. This lets a reviewer omit a damaged final group and all later footage. Record the excluded interval as a gap.
- `--invalid-tail-sha256 DIGEST` excludes one identified damaged final packet. The digest covers the entire length-prefixed packet including the four-byte length. The packet must contain a single invalid non-keyframe unit with its H.264 forbidden bit set.

Label a partial copy with its available duration and missing interval. Keep the original available to the authorized reviewer. Recheck the selected picture against the retained interval and replace any selection outside it with a verified retained frame. Report a single retained frame as a picture. A clip shorter than five seconds must be identified as partial.

## Audit fields

- `originalSHA256` and `sha256` identify the source and playback copy.
- `pictureTimingAndSha256` contains one row per retained picture in display order. Each row gives presentation ticks, decode ticks, duration ticks, NAL type and the SHA-256 of the compressed picture unit.
- `decodedSha256` contains decoded frame digests from the output. `keyframes` lists the retained keyframe offsets in seconds.
- `omitted` counts supplemental units by NAL type and byte length. `omittedFinalMetadataSeconds` identifies the duration assigned to a metadata-only last packet.
- `excludedTrailingVideoSeconds` records the recording interval excluded during partial recovery. When supplied, `excludedInvalidPacketSHA256` identifies the damaged final packet.

The receipt verifies the copy against its source. Separately verify the camera clock, monitoring times, still-frame selection and browser playback before using the evidence in a report. This utility performs no upload, approval, report delivery or case update.
