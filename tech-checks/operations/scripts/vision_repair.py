#!/usr/bin/env python3
"""Offline derivative for one known legacy 25 fps COS export format only.

python vision_repair.py source.mp4 new.mp4 ORIGINAL_SHA256 --verified-fps 25

Run only after verifying that the camera clock advances one second per 25
decoded pictures across this recording. A nominal MP4 frame rate is insufficient.
Requires vision_verify.py alongside this file. Prints a JSON receipt including the
source-to-copy keyframe offsets. No re-encoding, interpolation or replacement.
"""
import argparse
import hashlib
import json
import os
import sys
import tempfile
from pathlib import Path

from vision_verify import (CATCH, HASH, MOV, avc_units, inspect_movie, problem,
                           require, run, sha)


def pictures(path, packets, metadata):
    digests, keys = [], []
    with path.open("rb") as src:
        for i, p in enumerate(packets):
            time = float(p["pts_time"])
            require(abs(time - i / 25) < .00001, "Irregular packet timing")
            if i in metadata:
                continue
            src.seek(int(p["pos"]))
            data = src.read(int(p["size"]))
            units = list(avc_units(data))
            # Exactly one slice or the specific standalone 411-byte packet.
            require(len(units) == 1, "Mixed video packet")
            picture = units[0]
            require(picture[0] & 31 in (1, 5), "Unknown payload or extension")
            if picture[0] & 31 == 5:
                keys.append(time)
            digests.append(hashlib.sha256(picture).digest())
    require(keys and keys[0] == 0, "Missing initial intra picture")
    return digests, keys


def repair(source, target, declared, verified_fps):
    require(verified_fps == 25, "Only verified 25 fps footage is supported")
    require(not source.is_symlink() and source.is_file() and source.stat().st_size <= 200_000_000,
            "Invalid source")
    require(not target.exists() and not target.is_symlink() and target.suffix.lower() == ".mp4",
            "Provide a new, unused MP4 destination")
    require(HASH.fullmatch(declared) and sha(source) == declared.lower(), "Original digest mismatch")
    source = source.resolve()
    stream, packets, metadata = inspect_movie(source)
    indexes = sorted(metadata)
    require(stream["codec_name"] == "h264" and not stream["has_b_frames"] and
            stream["r_frame_rate"] == "25/1" and len(metadata) >= 2 and
            all(b - a == 6 for a, b in zip(indexes, indexes[1:])) and
            indexes[0] < 6 and len(packets) - indexes[-1] <= 6, "Unrecognized legacy recording")
    frames, keys = pictures(source, packets, metadata)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        output = Path(temp) / "checked.mp4"
        # Only drop the exact positions checked above. Keep the original length-
        # prefixed slices intact. Annex B conversion can split a valid payload.
        packet_filter = f"noise=amount=0:drop='eq(mod(n,6),{indexes[0]})',setts=ts=N*DURATION"
        run(["ffmpeg", "-nostdin", "-v", "quiet", "-xerror", *MOV, "-i", str(source),
             "-map", "0:v:0", "-c", "copy", "-bsf:v", packet_filter, "-movflags", "+faststart", str(output)])
        after, new_packets, leftover = inspect_movie(output)
        require(not leftover and abs(float(after["duration"]) - len(frames) / 25) < .00001,
                "Wrong number of picture seconds")
        new_frames, new_keys = pictures(output, new_packets, leftover)
        require(frames == new_frames and len(keys) == len(new_keys), "Picture content or order changed")
        test = run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", *MOV, "-i", str(output),
                    "-map", "0:v:0", "-fps_mode", "passthrough", "-f", "framehash", "pipe:1"])
        count = sum(line.startswith(b"0,") for line in test.stdout.splitlines())
        require(not test.stderr and count == len(frames), "Strict decode of derivative failed")
        require(sha(source) == declared.lower(), "Source changed during conversion")
        result = dict(sourceSha256=declared.lower(), sha256=sha(output), pictures=count,
                      seconds=count / 25, omittedMetadata=len(metadata), verifiedFps=25,
                      keyframes=[dict(source=a, derivative=b) for a, b in zip(keys, new_keys)])
        # Exclusive creation, even if the destination appeared during processing.
        os.link(output, target)
        return result


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("sha256")
    parser.add_argument("--verified-fps", type=int, choices=[25], required=True)
    args = parser.parse_args()
    try:
        print(json.dumps(repair(args.source, args.target, args.sha256, args.verified_fps)))
    except CATCH as exc:
        print(problem(exc), file=sys.stderr)
        sys.exit(2)
