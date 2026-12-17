#!/usr/bin/env python3
"""Build a verified offline playback copy of a supported single-track AVC export.

python vision_compat.py original.mp4 new-copy.mp4 ORIGINAL_SHA256 > receipt.json

Requires Python 3.10+, FFmpeg and ffprobe 6+. Preserve the original, including its
camera metadata. This tool verifies the compressed pictures and their timeline.
It cannot establish wall-clock accuracy, resolve a recording gap or add footage.
See VISION_COMPAT.md for validation rules, partial recovery and receipt fields.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

TICKS = 57600
MOV = ["-protocol_whitelist", "file", "-f", "mov", "-enable_drefs", "0", "-threads", "2"]
# Exact NAL length plus recognized byte prefix. Units of any other kind fail
# closed. In particular, type 16/17 is insufficient to classify camera data.
SIDE_DATA = {
    5: (bytes.fromhex("0621013380"), bytes.fromhex("0621013080")),
    15: (bytes.fromhex("10000c000000"),),
    21: (bytes.fromhex("060511200000"),),
    67: (bytes.fromhex("06053f200000"),),
    123: (bytes.fromhex("110078000000"),),
    163: (bytes.fromhex("06059f210000"),),
    319: (bytes.fromhex("0605ff3b1032"),),
    320: (bytes.fromhex("0605ff3c1032"),),
    365: (bytes.fromhex("0605ff691000"),),
}


def require(value, reason):
    if not value:
        raise ValueError(reason)


def run(args):
    return subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, check=True, timeout=180)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def probe(path, raw):
    fields = ("packet=pos,size,pts,dts,duration,flags:stream=codec_name,codec_type,"
              "codec_tag_string,nal_length_size,width,height,has_b_frames,time_base,"
              "nb_frames,start_pts,extradata_hash,duration_ts")
    result = run(["ffprobe", "-v", "fatal", *MOV, "-show_entries", fields,
                  "-show_data_hash", "sha256", "-of", "json", str(path)])
    info = json.loads(result.stdout)
    require(len(info["streams"]) == 1, "One camera stream required")
    stream = info["streams"][0]
    require(stream["codec_type"] == "video" and stream["codec_name"] == "h264"
            and stream["codec_tag_string"] == "avc1" and stream["has_b_frames"] in (0,1)
            and stream["nal_length_size"] == "4" and stream["start_pts"] == 0
            and stream["time_base"] == f"1/{TICKS}"
            and (stream["width"], stream["height"]) in {(1920, 1080), (2688, 1520)},
            "Unsupported stream format")
    pos = raw.find(b"avcC")
    require(pos > 4, "Missing AVC configuration")
    size = int.from_bytes(raw[pos - 4:pos], "big") - 8
    require(0 < size <= 256, "Unexpected AVC configuration size")
    config = raw[pos + 4:pos + 4 + size]
    require(stream["extradata_hash"] == "SHA256:" + digest(config),
            "AVC configuration mismatch")
    stream["config"] = config.hex()
    packets = info["packets"]
    require(1 <= len(packets) == int(stream["nb_frames"]) <= 100000, "Invalid packet count")
    return stream, packets


def inspect(path, raw, source, damaged_tail_hash=None):
    """Inspect length-prefixed MP4 samples. Only the in-memory source is modified."""
    stream, packets = probe(path, raw)
    frames, counts = [], Counter()
    tail = next_pts = last_end = 0
    for i, packet in enumerate(packets):
        start = int(packet["pos"])
        end = start + int(packet["size"])
        require(last_end <= start < end <= len(raw), "Unexpected video packet bounds")
        last_end = end
        require(next_pts == packet["pts"] == packet["dts"] and packet["duration"] > 0,
                "Unexpected timeline")
        next_pts += packet["duration"]
        final = i == len(packets) - 1
        key = "K" in packet["flags"]
        if final and damaged_tail_hash is not None:
            # Accept only one expressly identified invalid final NAL with the
            # H.264 forbidden_zero_bit set. Record its duration as lost video.
            require(source and digest(raw[start:end]) == damaged_tail_hash
                    and int.from_bytes(raw[start:start + 4], "big") == end - start - 4
                    and end - start > 6 and raw[start + 4] & 128 and not key,
                    "Final packet does not match the supplied damage record")
            stream["invalidTailTicks"] = packet["duration"]
            continue

        pictures = 0
        while start < end:
            size = int.from_bytes(raw[start:start + 4], "big")
            require(1 <= size <= end - start - 4, "Invalid length-prefixed NAL")
            start += 4
            unit = raw[start:start + size]
            kind = unit[0] & 31
            if kind in (1, 5):
                require(unit[0] in (0x61, 0x65) and (kind == 5) == key, "Keyframe mismatch")
                frames.append([packet["pts"], packet["dts"], packet["duration"], kind, digest(unit)])
                pictures += 1
            else:
                require(source and unit.startswith(SIDE_DATA.get(size, ())),
                        f"Unknown camera data in packet {i}")
                # Some metadata contains embedded Annex B start codes. Mark
                # recognized units as standard filler at the same byte offsets
                # in temporary storage. Stream copy removes these units entirely.
                raw[start:start + size] = b"\x0c" + b"\xff" * (size - 2) + b"\x80"
                counts[f"{kind}:{size}"] += 1
            start += size
        if pictures == 0:
            require(source and final, "Unexpected non-picture packet")
            tail = packet["duration"]
        else:
            require(pictures == 1, "Multiple slices in a video packet")
    require(frames and frames[0][3] == 5 and next_pts == stream["duration_ts"],
            "Incomplete AVC timeline")
    return frames, counts, tail, stream


def validate_copy(movie, original, before, excluded_ticks):
    data = movie.read_bytes()
    after, extras, tail, stream = inspect(movie, data, False)
    # FFmpeg may add the optional High-profile trailer to the avcC box. The
    # original SPS/PPS, picture bytes, order and all retained ticks must match.
    require(not extras and not tail and before == after
            and stream["config"] in (original["config"], original["config"] + "fdf8f800")
            and original["width"] == stream["width"] and original["height"] == stream["height"]
            and stream["duration_ts"] == original["duration_ts"] - excluded_ticks,
            "Video changed during copy")
    if original["has_b_frames"] or stream["has_b_frames"]:
        # Some exports declare one reorder slot but contain only I/P pictures.
        # Retain the single-slice and PTS == DTS requirements and independently
        # check the presentation order of every decoded frame in the output.
        frame_scan = run(["ffprobe", "-v", "error", *MOV, "-show_entries",
                          "frame=pts,pict_type", "-of", "json", str(movie)])
        rows = json.loads(frame_scan.stdout)["frames"]
        require(not frame_scan.stderr and len(rows) == len(before)
                and all(frame["pict_type"] in ("I","P") and frame["pts"] == packet[0]
                        for frame, packet in zip(rows, before)),
                "Decoded frame types or presentation order changed")
    scan = run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", *MOV, "-i", str(movie),
                "-map", "0:v:0", "-fps_mode", "passthrough", "-f", "framehash", "pipe:1"])
    decoded = [line.split(b",")[-1].strip().decode() for line in scan.stdout.splitlines()
               if line.startswith(b"0,")]
    require(len(decoded) == len(before) and not scan.stderr, "Incomplete or faulty final decode")
    return digest(data), stream["duration_ts"], decoded


def repair(source, target, expected, prefix=None, damaged_tail_hash=None):
    require(source.is_file() and not source.is_symlink() and 0 < source.stat().st_size <= 200_000_000,
            "Invalid or oversized source")
    require(not target.exists() and not target.is_symlink() and target.suffix.lower() == ".mp4",
            "Specify an unused MP4 destination")
    source = source.resolve()
    raw = bytearray(source.read_bytes())
    expected = expected.lower()
    require(re.fullmatch("[a-f0-9]{64}", expected) and digest(raw) == expected,
            "Original SHA-256 mismatch")
    before, counts, tail, stream = inspect(source, raw, True, damaged_tail_hash)
    require(counts, "No recognized camera side data")
    omit = stream.get("invalidTailTicks", 0)
    if damaged_tail_hash is not None:
        require(prefix is None and omit, "Invalid tail exclusion")
        prefix = len(before)
    elif prefix is not None:
        require(0 < prefix < len(before) and before[prefix][3] == 5,
                "Trim only at an independent picture boundary")
        omit = sum(row[2] for row in before[prefix:])
        before = before[:prefix]

    with tempfile.TemporaryDirectory(dir=target.parent) as work:
        staged = Path(work).resolve() / "staged.mp4"
        movie = staged.with_name("copy.mp4")
        staged.write_bytes(raw)
        limit = ["-frames:v", str(prefix)] if prefix is not None else []
        run(["ffmpeg", "-nostdin", "-v", "error", *MOV, "-i", str(staged),
             "-map", "0:v:0", "-c:v", "copy", "-bsf:v", "filter_units=remove_types=12",
             *limit, "-video_track_timescale", str(TICKS), "-movflags", "+faststart", str(movie)])
        sha, ticks, decoded = validate_copy(movie, stream, before, tail + omit)
        require(digest(source.read_bytes()) == expected, "Original changed during conversion")
        receipt = dict(originalSHA256=expected, excludedInvalidPacketSHA256=damaged_tail_hash,
                       sha256=sha, pictures=len(before), omitted=dict(counts),
                       extradata=stream["extradata_hash"], timeBase=stream["time_base"],
                       inputSeconds=stream["duration_ts"] / TICKS, duration=ticks / TICKS,
                       omittedFinalMetadataSeconds=tail / TICKS,
                       excludedTrailingVideoSeconds=omit / TICKS,
                       keyframes=[row[0] / TICKS for row in before if row[3] == 5],
                       pictureBytesAndTicksMatch=True, pictureTimingAndSha256=before,
                       decodedSha256=decoded)
        # Link atomically without overwriting an existing file, even on a race.
        movie.chmod(0o600)
        os.link(movie, target)
        return receipt


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    parser.add_argument("sha256")
    recovery = parser.add_mutually_exclusive_group()
    recovery.add_argument("--prefix", type=int, help="Number of pictures to retain before a damaged group")
    recovery.add_argument("--invalid-tail-sha256", help="Digest of the single damaged final packet to exclude")
    args = parser.parse_args()
    try:
        print(json.dumps(repair(args.source, args.target, args.sha256,
                                args.prefix, args.invalid_tail_sha256)))
    except (ValueError, TypeError, IndexError, KeyError, OSError, subprocess.SubprocessError) as exc:
        message = "Media processing failed" if isinstance(exc, subprocess.SubprocessError) else str(exc)
        print(json.dumps({"error": message}), file=sys.stderr)
        sys.exit(1)
