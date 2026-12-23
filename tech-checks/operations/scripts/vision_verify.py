#!/usr/bin/env python3
"""Offline checks for a single Vision case. Requires Python 3.10+, Pillow and FFmpeg 6+.

python vision_verify.py /private/media /private/entries.json /private/check.json

entries.json is the work.evidence array. Stage each <entry.id>.mp4 and
<sample.id>.jpg in media. A still-only entry needs only its JPEGs. Checks include
all samples, including the selected JPEG. The report contains private IDs and
hashes. Exit 0 means clean, 1 means review needed, 2 means validation failed.
A visual match verifies the recorded picture, never the camera's wall clock.
"""
import argparse
from collections import Counter
import datetime as dt
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

MOV = ["-protocol_whitelist", "file", "-f", "mov", "-enable_drefs", "0", "-threads", "2"]
ID = re.compile(r"[a-zA-Z0-9_-]{1,96}")
HASH = re.compile(r"[0-9a-fA-F]{64}")
METADATA = bytes.fromhex("0000019715019400")
SIZE = (100, 56)
BYTES = SIZE[0] * SIZE[1]
CATCH = (ValueError, TypeError, KeyError, IndexError, OSError, subprocess.SubprocessError,
         Image.DecompressionBombError, OverflowError)


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def run(args, timeout=180):
    return subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, check=True, timeout=timeout)


def sha(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def check_file(path, item, report):
    require(path.is_file() and not path.is_symlink(), "Missing or indirect media file")
    require(0 < path.stat().st_size <= (200_000_000 if path.suffix == ".mp4" else 15_000_000),
            "Empty or oversized media file")
    actual = report["sha256"] = sha(path)
    declared = [item["sha256"]] if item.get("sha256") else []
    suffix = re.search(r"([a-fA-F0-9]{64})\.(?:mp4|jpe?g)$", item.get("path") or "", re.I)
    if suffix:
        declared.append(suffix[1])
    if not declared:
        report["shaMatch"] = None
        report["warnings"].append("No declared digest")
    else:
        report["shaMatch"] = all(HASH.fullmatch(h) and h.lower() == actual for h in declared)
        require(report["shaMatch"], "SHA-256 mismatch")


def inspect_movie(path):
    params = ("packet=pos,pts_time,duration_time,flags,size:stream=codec_name,codec_type,profile,"
              "nal_length_size,width,height,has_b_frames,r_frame_rate,start_time,duration,nb_frames")
    raw = run(["ffprobe", "-v", "error", *MOV, "-show_entries", params, "-of", "json", str(path)])
    info = json.loads(raw.stdout)
    require(len(info["streams"]) == 1, "Expected one video track")
    stream = info["streams"][0]
    require(stream["codec_type"] == "video" and stream["codec_name"] in ("h264", "hevc")
            and 0 < stream["width"] * stream["height"] <= 4096 * 2160, "Unsupported camera stream")
    packets = info["packets"]
    require(0 < len(packets) <= 100000 and 0 < float(stream["duration"]) <= 1800, "Invalid video length")
    # Match the exact standalone COS replay signature. A 411-byte picture, a
    # mixed access unit, or a type-21 extension alone is not evidence of this bug.
    legacy = set()
    if (stream["codec_name"] == "h264" and stream.get("profile") in ("Main", "High")
            and str(stream.get("nal_length_size")) == "4"):
        with path.open("rb") as f:
            for i, packet in enumerate(packets):
                if int(packet["size"]) == 411:
                    f.seek(int(packet["pos"]))
                    if f.read(8) == METADATA:
                        legacy.add(i)
    return stream, packets, legacy


def avc_units(data):
    """Yield length-prefixed NAL units without stripping any type by default."""
    start = 0
    while start < len(data):
        length = int.from_bytes(data[start:start+4], "big")
        start += 4
        require(0 < length <= len(data) - start, "Invalid AVC access unit length")
        yield data[start:start+length]
        start += length


def supplemental(path, stream, packets):
    # Some 12 fps field exports end with an SEI-only packet, carrying no picture.
    # Do not count such a packet as playback or as a dropped picture.
    if stream["codec_name"] != "h264" or str(stream.get("nal_length_size")) != "4":
        return set()
    result = set()
    with path.open("rb") as source:
        for i, packet in enumerate(packets):
            if int(packet["size"]) > 4096:
                continue
            source.seek(int(packet["pos"]))
            data = source.read(int(packet["size"]))
            types = {u[0] & 31 for u in avc_units(data)}
            if types == {6}:
                result.add(i)
    return result


def decode(path, stream, packets, legacy, report):
    # One full decode. Keep small keyframe proxies only. Compare full-frame
    # checksums for repeats without labeling a quiet scene a loop. The checksum
    # output is separate from diagnostics, which multiple threads can interleave.
    cmd = ["ffmpeg", "-nostdin", "-nostats", "-loglevel", "level+error", "-filter_threads", "1"]
    # Continue past bad packets for a complete failure inventory. Validate the
    # resulting picture count and every diagnostic below.
    cmd += ["-max_error_rate", "1.0"]
    cmd += [*MOV, "-i", str(path), "-map", "0:v:0", "-an", "-sn", "-dn",
            "-vf", f"select=key,scale={SIZE[0]}:{SIZE[1]}:flags=area,format=gray",
            "-fps_mode", "passthrough", "-threads", "1", "-f", "rawvideo", "pipe:1",
            "-map", "0:v:0", "-threads", "1", "-fps_mode", "passthrough",
            "-enc_time_base", "demux", "-f", "framecrc"]
    with tempfile.TemporaryDirectory() as tmp:
        audit = Path(tmp) / "frames"
        result = run([*cmd, str(audit)])
        lines = audit.read_text(encoding="utf8").splitlines()
    scale = next((line[7:] for line in lines if line.startswith("#tb 0: ")), "")
    num, den = (int(v) for v in scale.split("/"))
    require(num > 0 and den > 0, "Invalid video timebase")
    rows = [line.split(",") for line in lines if line.startswith("0,")]
    report["decodedFrames"] = len(rows)
    metadata = legacy | supplemental(path, stream, packets)
    report["supplementalPackets"] = len(metadata - legacy)
    if metadata - legacy:
        report["warnings"].append("Non-picture timing samples in the recording")
    errors = Counter()
    for line in result.stderr.splitlines():
        if b"[error]" not in line and b"[fatal]" not in line:
            continue
        if b"SEI type 5 size " in line and b" truncated at " in line:
            errors["supplementalData"] += 1
        elif b"Frame num change from " in line or b"A non-intra slice in an IDR NAL unit." in line:
            errors["frameNumber"] += 1
        elif metadata and any(x in line for x in (b"no frame!", b"missing picture in access unit",
                               b"Invalid data found when processing input")):
            errors["nonPicturePacket"] += 1
        else:
            errors["other"] += 1
    report["diagnostics"] = dict(errors)
    if errors["supplementalData"] or errors["frameNumber"]:
        report["warnings"].append("Decoder reported supplemental data or frame numbering issues")
    if errors["other"]:
        report["errors"].append("Unexpected decoder diagnostics")
    require(rows, "No decoded pictures")
    complete = len(rows) == len(packets) - len(metadata)
    if not complete:
        # Earlier decodable keyframes still matter when a final packet is bad.
        report["errors"].append("Incomplete picture decode")
    require(len(packets) == int(stream.get("nb_frames", len(packets))), "Incomplete packet index")
    times = [int(r[2]) * num / den for r in rows]
    require(all(math.isfinite(t) for t in times) and all(b > a for a, b in zip(times, times[1:])),
            "Non-increasing picture timestamps")
    base = times[0]
    # Preserve fractional seconds at full packet precision for sample matching.
    indexed_keys = sorted(float(p["pts_time"]) for i, p in enumerate(packets)
                          if i not in metadata and "K" in p["flags"])
    actual_keys = [t - float(stream.get("start_time", 0)) for t in indexed_keys]
    positions = {round(t - base, 6) for t in times}
    require(all(round(t, 6) in positions for t in actual_keys), "Missing decoded keyframe position")
    require(actual_keys and len(result.stdout) == len(actual_keys) * BYTES, "Unusable keyframe index")
    report["keyframes"] = len(actual_keys)
    checksums = [r[5] for r in rows]
    report["duplicateFrames"] = len(rows) - len(set(checksums))
    report["adjacentRepeats"] = sum(a == b for a, b in zip(checksums, checksums[1:]))
    if report["duplicateFrames"] == len(rows) - 1 and len(rows) > 1:
        report["warnings"].append("All decoded frames have the same pixel checksums")
    gaps = [round(b - base, 6) for a, b in zip(times, times[1:]) if b - a > .50001]
    report["breaks"] = sorted(set(report["breaks"] + gaps))
    if report["breaks"]:
        report["warnings"].append("Clock discontinuity or picture interval above 0.5 seconds")
    report["decoded"] = complete
    picture_end = max(float(p["pts_time"]) + float(p.get("duration_time", 0))
                      for i, p in enumerate(packets) if i not in metadata)
    report["pictureEnd"] = round(picture_end - float(stream.get("start_time", 0)), 6)
    return [(t, Image.frombytes("L", SIZE, result.stdout[i*BYTES:(i+1)*BYTES]))
            for i, t in enumerate(actual_keys)]


def movie(path, item, report):
    check_file(path, item, report)
    stream, packets, legacy = inspect_movie(path)
    duration = float(stream["duration"])
    report.update(seconds=duration, codec=stream["codec_name"], packets=len(packets),
                  legacyPackets=len(legacy), dimensions=[stream["width"], stream["height"]],
                  breaks=list(item.get("breaks") or []))
    if legacy:
        report["warnings"].append("Legacy metadata timed as pictures. Check the camera clock before use")
    if duration < 5:
        report["warnings"].append("Recording shorter than five seconds")
    if item.get("posterOnly"):
        report["warnings"].append("Preview withheld by the case")
    # Historical COS entries rounded file duration to tenths and still times to whole seconds.
    declared = item.get("seconds")
    if declared is not None and abs(float(declared) - duration) > .051:
        report["warnings"].append("Duration differs from the recorded index")
    keys = decode(path, stream, packets, legacy, report)
    if report["pictureEnd"] < 5 <= duration:
        report["warnings"].append("Non-picture packets leave less than five seconds of footage")
    return keys


def similarity(a, b):
    diff = ImageChops.difference(a, b)
    d = ImageStat.Stat(diff)
    sa, sb = ImageStat.Stat(a), ImageStat.Stat(b)
    va, vb = sa.var[0], sb.var[0]
    # E[(a-b)^2] = Va + Vb - 2Cov(a,b) + (mean(a)-mean(b))^2.
    corr = ((va + vb + (sa.mean[0] - sb.mean[0])**2 - d.rms[0]**2)
            / (2 * math.sqrt(va * vb))) if va * vb > 0 else 0
    return d.mean[0], max(-1, min(1, corr)), max(va, vb) < 16


def seconds(text):
    parsed = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    require(parsed.tzinfo, "Missing timestamp zone")
    return parsed.timestamp()


def sample(path, item, source, keys, report, selected):
    check_file(path, item, report)
    with Image.open(path) as image:
        require(image.format == "JPEG" and 0 < image.width * image.height <= 25_000_000,
                "Invalid evidence picture")
        image.load()
        report.update(dimensions=list(image.size), decoded=True)
        small = image.convert("L").resize(SIZE, Image.Resampling.BOX)
    if keys is None:
        report["kind"] = "standalone"
        return
    require(keys, "No decoded video for this picture")
    offset = item.get("offset")
    if offset is None and selected:
        offset = source.get("offset")
    exact = offset is not None
    if not exact and item.get("at") and source.get("at"):
        offset = seconds(item["at"]) - seconds(source["at"])
    if offset is None:
        report["warnings"].append("No picture position supplied")
    else:
        require(math.isfinite(offset), "Invalid picture position")
        report["expectedOffset"] = round(offset, 6)
    # Compare all available intra pictures. Prefer the frame nearest the requested
    # time when several pictures show the same stationary scene.
    candidates = []
    for time, frame in keys:
        error, corr, flat = similarity(small, frame)
        distance = abs(time - offset) if offset is not None else 0
        candidates.append((time, error, corr, flat, distance))
    best = min(candidates, key=lambda x: (x[1], x[4]))
    plausible = [x for x in candidates if x[1] <= best[1] + .12 and x[2] >= best[2] - .003]
    time, error, corr, flat, delta = min(plausible, key=lambda x: (x[4], x[1]))
    report.update(offset=round(time, 6), bestOffset=round(best[0], 6), meanAbsoluteError=round(error, 4),
                  correlation=round(corr, 6), matched=error <= 9 and (corr >= .93 or (flat and error <= 3)))
    require(report["matched"], "JPEG does not match a video keyframe")
    if flat:
        report["warnings"].append("Too little image detail for a distinct visual match")
    if offset is not None:
        report["timeError"] = round(delta, 6)
        report["timeMatched"] = delta <= (.002 if exact else .501)
        if not report["timeMatched"]:
            report["warnings"].append("Picture match differs from recorded time")


def record(name):
    return dict(id=name, errors=[], warnings=[])


def problem(error):
    return str(error) if type(error) is ValueError else "Invalid media or failed decoding"


def verify(folder, entries):
    require(isinstance(entries, list) and entries, "Missing evidence entries")
    reports, videos, images, expected = [], {}, {}, set()
    seen = set()
    for entry in entries:
        name = entry["id"]
        require(ID.fullmatch(name) and name not in seen, "Duplicate or unsafe entry ID")
        seen.add(name)
        video = record(name)
        reports.append(video)
        video["samples"] = []
        path = folder / (name + ".mp4")
        has_video = bool(entry.get("video") or entry.get("path") or path.exists())
        video["video"] = has_video
        keys = None
        if has_video:
            keys = []
            expected.add(path.name)
            try:
                keys = movie(path, entry, video)
                dup = videos.setdefault(video["sha256"], name)
                if dup != name:
                    video["duplicateOf"] = dup
            except CATCH as e:
                video["errors"].append(problem(e))
        samples = entry.get("samples") or []
        if not samples:
            video["warnings"].append("No stored stills")
        if entry.get("selected") and not any(s["id"] == entry["selected"] for s in samples):
            video["errors"].append("Selected sample is missing from the manifest")
        for still in samples:
            ident = still["id"]
            require(ID.fullmatch(ident), "Unsafe picture ID")
            image = record(ident)
            image["selected"] = ident == entry.get("selected")
            video["samples"].append(image)
            path = folder / (ident + ".jpg")
            expected.add(path.name)
            try:
                sample(path, still, entry, keys, image, image["selected"])
                dup = images.setdefault(image["sha256"], ident)
                if dup != ident:
                    image["duplicateOf"] = dup
            except CATCH as e:
                image["errors"].append(problem(e))
        video["previewEligible"] = bool(has_video and video.get("decoded") and
            min(video["seconds"], video["pictureEnd"]) >= 5
            and not video.get("legacyPackets") and not entry.get("posterOnly") and not video.get("breaks")
            and not video["errors"] and any(s.get("matched") and s.get("timeMatched") and
              not s["errors"] and (s["selected"] or not entry.get("selected")) for s in video["samples"]))
    # Unexpected files cannot be assigned to a case by filename alone.
    extra = sorted(p.name for p in folder.iterdir()
                   if p.suffix.lower() in (".jpg", ".jpeg", ".mp4") and p.name not in expected)
    samples = [s for r in reports for s in r["samples"]]
    movies = [r for r in reports if r["video"]]
    counts = dict(entries=len(reports), videos=len(movies), decodedVideos=sum(bool(v.get("decoded")) for v in movies),
                  images=len(samples), decodedImages=sum(bool(s.get("decoded")) for s in samples),
                  matched=sum(bool(s.get("matched")) for s in samples),
                  standalone=sum(s.get("kind") == "standalone" for s in samples),
                  selected=sum(s["selected"] for s in samples),
                  duplicateImages=sum("duplicateOf" in s for s in samples),
                  duplicateVideos=sum("duplicateOf" in v for v in movies),
                  legacyVideos=sum(bool(v.get("legacyPackets")) for v in movies),
                  previews=sum(r["previewEligible"] for r in reports),
                  repeatedFrames=sum(v.get("duplicateFrames", 0) for v in movies),
                  errors=sum(len(r["errors"]) for r in reports + samples) + len(extra),
                  warnings=sum(len(r["warnings"]) for r in reports + samples))
    return dict(summary=counts, unassigned=extra, entries=reports)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for field in ("media", "entries", "report"):
        parser.add_argument(field, type=Path)
    args = parser.parse_args()
    folder = args.media.resolve(strict=True)
    require(folder.is_dir() and args.report.suffix == ".json" and
            args.report.resolve() != args.entries.resolve() and not args.report.is_symlink(),
            "Use a distinct JSON report and a local media folder")
    result = verify(folder, json.loads(args.entries.read_text(encoding="utf8")))
    with tempfile.TemporaryDirectory(dir=args.report.parent) as temp:
        staged = Path(temp) / "check.json"
        staged.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf8")
        staged.replace(args.report)
    summary = result["summary"]
    print(json.dumps(summary))
    return 2 if summary["errors"] else 1 if summary["warnings"] else 0


if __name__ == "__main__":
    os.umask(0o077)
    try:
        sys.exit(main())
    except CATCH as exc:
        print(problem(exc), file=sys.stderr)
        sys.exit(2)
