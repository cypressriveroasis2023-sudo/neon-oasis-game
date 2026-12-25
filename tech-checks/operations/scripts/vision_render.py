#!/usr/bin/env python3
"""Compile one private Vision case. No network, signing, delivery or approval.

Usage: python vision_render.py manifest.json company-logo-poster.webp output
Requires Python 3.10+, ReportLab, Pillow, ffmpeg and ffprobe. Stage only
authorized media and the JSON in a private folder. Output must be empty.
When a compilation is available, the PDF links to the signed-in COS case.
The link carries the case UUID only. Playback still requires authorization.

Manifest: case (UUID), shortSite, site, begin/end (epoch seconds), report
(customer, coverage, optional response and findings) and events. Each selected
event has id, file (local MP4 or JPEG basename), camera, at, headline, caption,
optional verified clock (both timestamps ISO with zone), offset in seconds to
the chosen frame, optional previewStart, posterOnly, sha256, stillAt, event
(the reviewer's angle grouping) and breaks (cut offsets in seconds). Never infer a
verified camera clock from a recording request or a station timestamp.
"""
import datetime as dt
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import unicodedata
import uuid
from pathlib import Path
from xml.sax.saxutils import escape
from zoneinfo import ZoneInfo

from PIL import Image as PILImage
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (Image, KeepTogether, PageBreak, Paragraph,
                                SimpleDocTemplate, Spacer)

CT = ZoneInfo("America/Chicago")
PRIVATE = re.compile(
    r"(?i)gpt|watchful|becklar|\bstages\b|eyeforce|star4live|supabase|inhand|"
    r"avigilon|reconeyez|openai|://|www\.|@|(?:\d{1,3}\.){3}\d{1,3}|"
    r"(?:https?|mailto|javascript|data|tel):|\b(?:token|api_?key|password|signature)\s*[=:]|"
    r"\bbearer\s+|\b(?:[a-z0-9-]+\.)+(?:com|co|net|io|org|app|dev)\b|"
    r"(?:\+?1[. -]?)?\(?\d{3}\)?[. -]?\d{3}[. -]?\d{4}\b|[\x00-\x08\x0b\x0c\x0e-\x1f]"
)
ID = re.compile(r"[a-zA-Z0-9_-]{1,64}")
FF = ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-y", "-filter_complex_threads", "2"]
MOV = ["-protocol_whitelist", "file", "-f", "mov", "-enable_drefs", "0", "-threads", "2"]
INK = "#101b2c"
MUTED = "#41516a"
ACCENT = "#b41428"
COS_CASE = "https://cypressriveroasis2023-sudo.github.io/neon-oasis-game/tech-checks/?visionCase="


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def public(text, limit=10000):
    require(isinstance(text, str), "Invalid customer-facing text")
    text = "".join(c for c in unicodedata.normalize("NFKC", text) if unicodedata.category(c) != "Cf")
    require(0 < len(text.strip()) <= limit and not PRIVATE.search(text), "Invalid or private text")
    return text.strip()


def call(args, cwd):
    result = subprocess.run(args, cwd=cwd, stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=150)
    require(result.returncode == 0 and not result.stderr, "Media processing or decode failed")
    return result.stdout


def fonts(work):
    for name, weight, alt in (("Body", "400Regular", ""), ("Bold", "700Bold", "-Bold")):
        ttf = Path("/usr/share/fonts/truetype/artifacts/inter/Inter_" + weight + ".ttf")
        if not ttf.exists():
            ttf = Path("/usr/share/fonts/truetype/dejavu/DejaVuSans" + alt + ".ttf")
        (work / (name + ".ttf")).write_bytes(ttf.read_bytes())
        pdfmetrics.registerFont(TTFont(name, str(work / (name + ".ttf"))))


def event_time(event):
    observed = event.get("clock") or event.get("stillAt") or event["at"]
    when = dt.datetime.fromisoformat(observed.replace("Z", "+00:00"))
    require(when.tzinfo, "Missing timezone")
    return when.astimezone(CT)


def camera_label(value):
    value = re.sub(r"\s*·\s*(saved clip|archive)\s*$", "", public(value, 180), flags=re.I)
    value = re.sub(r"(?i)^(?:solar)?spotter\s*(\d+(?:\.\d+)?)HD\b", r"Spotter \1", value)
    value = re.sub(r"(?i)^solarspotter\s*(\d+)\s*·\s*SS\1_(\d+)$", r"Spotter \1 / Cam \2", value)
    value = re.sub(r"(?i)^SS([0-9.]+)_(\d+)$", r"Spotter \1 / Cam \2", value)
    return " ".join(value.replace("·", "/").split())


def source(folder, event):
    name = event["file"]
    require(re.fullmatch(r"[a-zA-Z0-9_.-]{1,200}\.(mp4|jpe?g)", name, re.I), "Invalid asset name")
    path = folder / name
    require(not path.is_symlink() and path.is_file() and path.stat().st_size <= 200_000_000,
            "Missing or unexpected asset")
    if event.get("sha256"):
        require(hashlib.sha256(path.read_bytes()).hexdigest() == event["sha256"], "Asset mismatch")
    return path


def frames(file, work):
    """Use decoded presentation timestamps, never the nominal request length."""
    obj = json.loads(call(["ffprobe", "-v", "error", *MOV, "-select_streams", "v:0",
                           "-show_entries", "frame=best_effort_timestamp_time,duration_time,pkt_duration_time",
                           "-of", "json", str(file)], work))
    rows = obj["frames"]
    times = [float(row["best_effort_timestamp_time"]) for row in rows]
    require(times and all(math.isfinite(t) for t in times), "No decodable pictures")
    times = [t - times[0] for t in times]
    tail = float(rows[-1].get("duration_time") or rows[-1].get("pkt_duration_time") or 0)
    return times, times[-1] + min(0.5, max(0.0, tail))


def label(work, name, text, x, y, size, width, font="Bold", color="F4F6FA"):
    # Only generated filenames enter ffmpeg's filter syntax. Text expansion is disabled.
    text = " ".join(text.split())
    while size > 25 and pdfmetrics.stringWidth(text, font, size) > width:
        size -= 1
    if pdfmetrics.stringWidth(text, font, size) > width:
        text = text[:150]
        while pdfmetrics.stringWidth(text + "…", font, size) > width:
            text = text[:-1]
        text = text.rsplit(" ", 1)[0] + "…"
    (work / (name + ".txt")).write_text(text, encoding="utf-8")
    return (f"drawtext=fontfile={font}.ttf:textfile={name}.txt:expansion=none:"
            f"fontsize={size}:fontcolor=0x{color}:x={x}:y={y}")


def clip(work, original, photo, window, site, entry, target):
    """The upper view moves at source speed. The lower view is a labeled still."""
    date = entry["when"].strftime("%b %d, %Y").upper()
    stamp = entry["stamp"] + ("" if entry["verified"] else "  (est.)")
    fit = "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1"
    tracks = (
        f"[0:v:0]{window},{fit},"
        "pad=1280:2000:0:268:color=0x0B111C[base];"
        "[1:v]scale=344:-2[brand];[2:v]" + fit + "[still];"
        "[base][brand]overlay=36:16[branded];[branded][still]overlay=0:1080:eof_action=repeat"
    )
    graphic = [
        tracks, "drawbox=0:153:iw:2:0x334155:t=fill", "drawbox=40:201:15:30:0xFF313B:t=fill",
        label(work, "site", site, "w-tw-42", 34, 49, 827),
        label(work, "cam", date + "  /  " + entry["camera"].upper(), "w-tw-44", 102, 29, 825, "Bold", "B9C8D9"),
        label(work, "type", "VIDEO  /  5 SECONDS", 75, 199, 36, 760),
        label(work, "speed", "Normal speed", "w-tw-44", 198, 36, 440, "Body", "C4D1E0"),
        "drawbox=40:1019:15:30:0xC9D7E6:t=fill",
        label(work, "still", "STILL FROM VIDEO", 75, 1015, 36, 620),
        label(work, "stamp", stamp, "w-tw-44", 1015, 36, 530),
        label(work, "headline", entry["headline"], 42, 1843, 44, 1190),
        label(work, "caption", entry["caption"], 42, 1915, 34, 1190, "Body", "C4D1E0"),
    ]
    call([*FF, *MOV, "-i", str(original), "-i", "logo.png", "-i", str(photo),
          "-filter_complex", ",".join(graphic), "-an", "-sn", "-dn",
          "-map_metadata", "-1", "-map_chapters", "-1", "-r", "25",
          "-fps_mode", "cfr", "-frames:v", "125", "-c:v", "libx264", "-threads", "3",
          "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
          str(target)], work)


def process(event, folder, site, work, index):
    original = source(folder, event)
    photo = work / (event["id"] + ".jpg")
    moment = event_time(event)
    caption = public(event["caption"], 500).removeprefix("Key view · ")
    entry = dict(id=event["id"], group=event.get("event"), photo=photo,
                 when=moment, verified=bool(event.get("clock")),
                 camera=camera_label(event["camera"]), headline=public(event["headline"], 180),
                 stamp=moment.strftime("%I:%M:%S %p CT").lstrip("0"), caption=caption)
    if original.suffix.lower() != ".mp4":
        call([*FF, "-f", "mjpeg", "-i", str(original), "-frames:v", "1",
              "-vf", "scale='min(1280,iw)':-2", "-q:v", "2", str(photo)], work)
        entry["skip"] = "Still image only"
        return entry

    times, duration = frames(original, work)
    offset = event.get("offset")
    require(isinstance(offset, (float, int)) and 0 <= offset <= duration + .05,
            "Missing or invalid selected frame position")
    anchor = min(range(len(times)), key=lambda i: abs(times[i] - offset))
    entry.update(offset=round(times[anchor], 6), seconds=round(duration, 6))
    window, selected = "", anchor
    if duration < 5 - .000001:
        entry["skip"] = f"Partial footage · {duration:.3f}".rstrip("0").rstrip(".") + " s"
    elif event.get("posterOnly"):
        entry["skip"] = "Still only · playback unverified"
    else:
        preferred = event.get("previewStart")
        if preferred is None:
            preferred = max(0, times[anchor] - 2)
        require(isinstance(preferred, (int, float)) and math.isfinite(preferred), "Invalid clip start")
        # At a timestamp discontinuity, keep only frames on the anchor's side.
        lo, hi = 0, duration
        for i, (a, b) in enumerate(zip(times, times[1:])):
            if b - a > .5:
                if i < anchor:
                    lo = b
                else:
                    hi = a
                    break
        # Remuxing can make an original camera cut invisible in the MP4 clock.
        for cut in event.get("breaks") or []:
            require(isinstance(cut, (float, int)) and math.isfinite(cut) and cut >= 0,
                    "Invalid camera cut position")
            if cut <= times[anchor]:
                lo = max(lo, cut)
            else:
                hi = min(hi, cut)
        starts = [p for p in times if lo <= p <= times[anchor] < p + 5 <= hi + .000001]
        if not starts or any(b <= a for a, b in zip(times, times[1:])):
            entry["skip"] = "Still only · camera timing gap"
        else:
            start = min(starts, key=lambda p: abs(p - preferred))
            entry["previewStart"] = round(start, 6)
            # Normalize the cadence only *after* verifying five real seconds.
            # Both exports select from this same timebase, including 10/15/30 fps inputs.
            window = f"trim=start_frame={times.index(start)},setpts=PTS-STARTPTS,fps=25:eof_action=round"
            selected = min(124, int((times[anchor] - start) * 25 + .50001))
    select = f"select=eq(n\\,{selected}),scale='min(1280,iw)':-2"
    call([*FF, *MOV, "-i", str(original), "-an", "-frames:v", "1",
          "-vf", window + "," + select if window else select, "-q:v", "2", str(photo)], work)
    require(photo.is_file() and photo.stat().st_size, "Missing selected frame")
    if window:
        segment = work / f"part{index}.mp4"
        clip(work, original, photo, window, site, entry, segment)
        entry.update(video=segment, stillFrame=selected)
    return entry


def wrap(text, font, size, width, most):
    """Break report text into at most `most` lines that fit `width`."""
    lines, line = [], ""
    for word in " ".join(text.split()).split(" "):
        trial = (line + " " + word).strip()
        if line and pdfmetrics.stringWidth(trial, font, size) > width:
            lines.append(line)
            line = word
        else:
            line = trial
    if line:
        lines.append(line)
    if len(lines) > most:
        lines = lines[:most]
        lines[-1] = lines[-1].rsplit(" ", 1)[0] + "…"
    return lines


OPENING = 10  # seconds the title and summary stay up before the first evidence


def report_card(work, name, site, heading, blocks, seconds, entry=None):
    """Generate a labeled graphic, never pretend a still or graphic is camera footage.

    blocks: (text, face, color, size, most lines); a block with face None is a gap.
    """
    photo = entry["photo"] if entry else None
    base = "color=c=0x0B111C:s=1280x2000:r=25"
    inputs = ["-f", "lavfi", "-i", base, "-i", "logo.png"]
    graph = "[1:v]scale=344:-2[brand];[0:v][brand]overlay=36:16"
    if photo:
        inputs += ["-i", str(photo)]
        graph += ("[branded];[2:v]scale=1192:1100:force_original_aspect_ratio=decrease,setsar=1[still];"
                  "[branded][still]overlay=(W-w)/2:398+(1100-h)/2")
    labels = [
        graph, "drawbox=0:153:iw:3:0xFF313B:t=fill",
        label(work, "cardsite", site, "w-tw-42", 52, 44, 830),
        label(work, "cardhead", heading, 44, 210, 54, 1192, "Bold", "F4F6FA"),
    ]
    y, n = (1570 if photo else 340), 0
    for text, face, color, size, most in blocks:
        if face is None:
            y += size
            continue
        for line in wrap(text, face, size, 1192, most):
            if y > 1850:
                break
            labels.append(label(work, f"cardline{n}", line, 44, y, size, 1192, face, color))
            n += 1
            y += round(size * 1.5)
        y += 10
    labels.append(label(work, "cardfoot", "CAMERAS ONSITE  /  ALL TIMES CENTRAL",
                        44, 1910, 28, 1192, "Bold", "B9C8D9"))
    call([*FF, *inputs, "-filter_complex", ",".join(labels), "-an", "-sn", "-dn",
          "-map_metadata", "-1", "-map_chapters", "-1", "-r", "25", "-fps_mode", "cfr",
          "-frames:v", str(seconds * 25), "-c:v", "libx264", "-threads", "3",
          "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", name], work)
    return name


def compile_video(work, entries, site, begin, end, report):
    count = sum("video" in entry for entry in entries)
    if not count:
        return 0, 0
    window = " - ".join(t.strftime("%b %d, %Y  %I:%M %p") for t in (begin, end))
    # The same allowlisted fields as the PDF: the video is the whole report, not only the clips.
    opening = [(window, "Body", "E5EDF6", 42, 1), ("", None, "", 30, 0)]
    for field, heading in (("customer", "Summary"), ("response", "Monitoring response"),
                           ("findings", "Final findings"), ("coverage", "Recording coverage")):
        if report.get(field):
            opening += [(heading, "Bold", "FF5560", 40, 1),
                        (public(report[field]), "Body", "E5EDF6", 38, 9), ("", None, "", 24, 0)]
    opening.append((f"{len(entries)} pieces of camera evidence follow, in time order.",
                    "Body", "B9C8D9", 34, 2))
    playlist = [report_card(work, "opening.mp4", site, "Investigation report", opening, OPENING)]
    length = OPENING
    for index, entry in enumerate(entries):
        if "video" in entry:
            entry["videoOffset"] = length
            playlist.append(entry["video"].name)
            length += 5
        else:
            entry["cardOffset"] = length
            stamp = entry["when"].strftime("%b %d, %Y").upper() + "  /  " + entry["stamp"]
            if not entry["verified"]:
                stamp += "  (est.)"
            playlist.append(report_card(work, f"still{index}.mp4", site, "Still picture", [
                (stamp + "  /  " + entry["camera"], "Body", "B9C8D9", 34, 1),
                (entry["headline"], "Bold", "F4F6FA", 44, 1),
                (entry["caption"], "Body", "E5EDF6", 36, 3),
            ], 5, entry))
            length += 5
    # End on the last verified evidence, not a synthetic arrival, exit or dispatch.
    (work / "segments.txt").write_text("\n".join("file " + name for name in playlist) + "\n")
    call([*FF, "-protocol_whitelist", "file", "-f", "concat", "-safe", "1", "-i", "segments.txt",
          "-map", "0:v:0", "-map_metadata", "-1", "-c:v", "copy", "-movflags", "+faststart",
          "video.mp4"], work)
    times, actual = frames(work / "video.mp4", work)
    require(abs(actual - length) < .0001 and len(times) == length * 25 and
            all(abs(t - i / 25) < .0001 for i, t in enumerate(times)), "Preview timing mismatch")
    return count, length


def paragraph(text, size=11.5, line=16.5, face="Body", color=INK, after=8, keep=False):
    style = ParagraphStyle("report", fontName=face, fontSize=size, leading=line,
                           textColor=HexColor(color), spaceAfter=after, keepWithNext=keep,
                           allowWidows=0, allowOrphans=0)
    clean = escape(text).replace("\n", "<br/>")
    return Paragraph(clean, style)


def date_label(stamp):
    return stamp.strftime("%b %d, %Y").replace(" 0", " ")


def pdf(work, case, site, short, begin, end, report, entries):
    logo = ImageReader(str(work / "logo.png"))
    doc = SimpleDocTemplate(str(work / "report.pdf"), pagesize=(612, 792), leftMargin=35,
                            rightMargin=35, topMargin=83, bottomMargin=46, pageCompression=1,
                            author="Cameras Onsite", title="Incident report - " + short)

    def furniture(c, _):
        c.saveState()
        c.setFillColor(HexColor("#0B111C"))
        c.rect(0, 724, 612, 68, fill=1, stroke=0)
        c.drawImage(logo, 40, 734, 138, 49, mask="auto")
        c.setFillColor(HexColor("#ffffff"))
        c.setFont("Bold", 15)
        c.drawRightString(571, 762, "Incident report")
        c.setFillColor(HexColor("#c4d1e0"))
        c.setFont("Bold", 9)
        c.drawRightString(571, 743, "CAMERA EVIDENCE  /  TIMELINE")
        c.setFillColor(HexColor("#e22836"))
        c.rect(0, 721, 612, 3, fill=1, stroke=0)
        c.setStrokeColor(HexColor("#d3dbe4"))
        c.line(41, 40, 571, 40)
        c.setFillColor(HexColor(MUTED))
        c.setFont("Body", 9)
        c.drawString(41, 22, f"Cameras Onsite   /   Case {case[:8]}   /   Central time")
        c.drawRightString(571, 22, "Page " + str(c.getPageNumber()))
        c.restoreState()

    def span(stamp):
        return date_label(stamp) + "  " + stamp.strftime("%I:%M %p %Z").lstrip("0")

    has_video = any("videoOffset" in entry for entry in entries)
    story = [
        paragraph(short, 23, 28, "Bold", after=4, keep=True),
        paragraph(site, 11, 15, color=MUTED, after=7, keep=True),
        paragraph(span(begin) + "   -   " + span(end), 10.5, 14, "Bold",
                  after=7 if has_video else 15, keep=True),
    ]
    if has_video:
        # Use only the fixed login route and validated UUID. No media URL or access token.
        route = COS_CASE + str(uuid.UUID(case))
        style = ParagraphStyle("playback", fontName="Body", fontSize=10.5, leading=15,
                               textColor=HexColor(MUTED), spaceAfter=15, keepWithNext=True)
        story.append(paragraph("Open the accompanying MP4 and use the timecodes below.", 10.5, 15,
                               color=MUTED, after=4, keep=True))
        story.append(Paragraph(
            f'<link href="{route}" color="#12569A"><u><font name="Bold">'
            'Open secure playback in COS</font></u></link>'
            '&nbsp;&nbsp; · &nbsp;&nbsp;Authorized accounts only', style))
    # Allowlist fields. Never interpolate the full request, internal notes or raw timeline.
    for field, heading in (("customer", "Executive summary"), ("response", "Monitoring response"),
                           ("findings", "Final findings"), ("coverage", "Recording coverage")):
        if not report.get(field) and field not in ("customer", "coverage"):
            continue
        body = public(report.get(field))
        story.append(paragraph(heading, 14, 18, "Bold", ACCENT, 5, keep=True))
        for section in re.split(r"\n\s*\n", body):
            if section.strip():
                story.append(paragraph(section.strip()))
        story.append(Spacer(1, 4))

    story.append(PageBreak())
    story.append(paragraph("Chronological evidence", 17, 22, "Bold", after=9, keep=True))
    groups = {}
    for e in entries:
        groups.setdefault(("event", e["group"]) if e["group"] else ("view", e["id"]), []).append(e["id"])
    for i, entry in enumerate(entries, start=1):
        time = date_label(entry["when"]) + "   /   " + entry["stamp"]
        if not entry["verified"]:
            time += " (estimated)"
        if "videoOffset" in entry:
            minute, second = divmod(entry["videoOffset"], 60)
            status = f"Video at {minute:02}:{second:02}"
        elif "cardOffset" in entry:
            minute, second = divmod(entry["cardOffset"], 60)
            status = f"Still at {minute:02}:{second:02} in report video"
        else:
            status = entry["skip"]
        img = Image(str(entry["photo"]))
        scale = min(475 / img.imageWidth, 214 / img.imageHeight)
        img.drawWidth, img.drawHeight = img.imageWidth * scale, img.imageHeight * scale
        img.hAlign = "CENTER"
        group = ("event", entry["group"]) if entry["group"] else ("view", entry["id"])
        number = f"{list(groups).index(group) + 1:02}"
        if len(groups[group]) > 1:
            number += f" · View {groups[group].index(entry['id']) + 1}"
        story.append(KeepTogether([
            paragraph(f"{number}   /   {time}   /   {status}", 10.5, 14, "Bold", ACCENT, 4),
            paragraph(entry["camera"], 11, 14, "Bold", MUTED, 4), img, Spacer(1, 6),
            paragraph(entry["headline"], 12.5, 16, "Bold", after=3),
            paragraph(entry["caption"], 11, 14.5, color=MUTED, after=13),
        ]))
    doc.build(story, onFirstPage=furniture, onLaterPages=furniture)


def render(manifest, logo, output):
    manifest = Path(manifest).resolve(strict=True)
    data = json.loads(manifest.read_text(encoding="utf-8"))
    case = str(uuid.UUID(data["case"]))
    short, site = public(data["shortSite"], 110), public(data["site"], 250)
    begin, end = [dt.datetime.fromtimestamp(data[key], CT) for key in ("begin", "end")]
    require(data["begin"] < data["end"], "Invalid search window")
    events = data["events"]
    require(0 < len(events) <= 48 and all(ID.fullmatch(e["id"]) for e in events) and
            len({e["id"] for e in events}) == len(events), "Missing or duplicate event")
    events = sorted(events, key=lambda e: event_time(e).timestamp())
    output = Path(output).resolve()
    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(not any(output.iterdir()), "Use an empty output directory")
    # Publish only after all selected stills, the PDF, and the video have passed.
    with tempfile.TemporaryDirectory(dir=output) as tmp:
        work = Path(tmp)
        fonts(work)
        call([*FF, "-f", "webp_pipe", "-i", str(Path(logo).resolve(strict=True)),
              "-frames:v", "1", "-vf", "scale=700:-2", "logo.png"], work)
        entries = [process(e, manifest.parent, short, work, i) for i, e in enumerate(events)]
        count, duration = compile_video(work, entries, short, begin, end, data["report"])
        pdf(work, case, site, short, begin, end, data["report"], entries)
        result = {
            "case": case, "events": [
                {k: e[k] for k in ("id", "verified", "seconds", "offset", "previewStart",
                                   "videoOffset", "cardOffset", "stillFrame", "skip") if k in e} for e in entries
            ],
            "clips": count, "duration": duration, "timelineVersion": 2,
            "skipped": [{"id": e["id"], "reason": e["skip"]} for e in entries if "skip" in e],
        }
        outputs = [*(e["photo"] for e in entries), work / "report.pdf"]
        if count:
            outputs.append(work / "video.mp4")
        result["files"] = {p.name: {"bytes": p.stat().st_size,
                                    "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}
                           for p in outputs}
        (work / "result.json").write_text(json.dumps(result, indent=2) + "\n")
        for path in [*outputs, work / "result.json"]:
            path.replace(output / path.name)


if __name__ == "__main__":
    os.umask(0o077)
    if len(sys.argv) != 4:
        sys.exit("Usage: python vision_render.py manifest.json company-logo-poster.webp output")
    render(*sys.argv[1:])
