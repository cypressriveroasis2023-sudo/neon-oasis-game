"""Render an offline synthetic case; test still-only, chronology and exact timecodes."""
import hashlib
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from PIL import Image

OPS = Path(__file__).resolve().parents[1]
LOGO = OPS / "public/resources/company-logo-poster.webp"
RENDER = OPS / "scripts/vision_render.py"


class DownloadReport(unittest.TestCase):
    def test_moving_evidence_and_stills_in_same_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            clip = root / "source.mp4"
            still = root / "source.jpg"
            subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                            "testsrc2=duration=8:size=320x180:rate=25", "-c:v", "libx264",
                            "-pix_fmt", "yuv420p", str(clip)], check=True)
            Image.new("RGB", (320, 180), "navy").save(still)
            def event(id, file, stamp, **more):
                return dict(id=id, file=file.name, at=stamp, clock=stamp,
                            sha256=hashlib.sha256(file.read_bytes()).hexdigest(),
                            camera="Spotter 007 / Cam 1", headline="Test evidence",
                            caption="Synthetic camera fixture.", **more)
            a = event("first-still", still, "2026-12-14T11:05:00Z")
            b = event("movement", clip, "2026-12-14T11:08:00Z", offset=3.0)
            c = event("last-still", still, "2026-12-14T11:09:00Z")
            manifest = dict(case="aaaaaaaa-1111-4111-8111-111111111111", shortSite="Test warehouse",
                            site="Test warehouse", begin=1797246000, end=1797256800,
                            report=dict(customer="Synthetic test evidence.", coverage="Test footage only."),
                            events=[c, b, a])
            def render(name):
                (root / "manifest.json").write_text(json.dumps(manifest))
                out = root / name
                subprocess.run(["python", str(RENDER), str(root / "manifest.json"), str(LOGO), str(out)],
                               check=True)
                return out, json.loads((out / "result.json").read_text())
            out, result = render("mixed")
            self.assertEqual(result["duration"], 25)
            self.assertEqual(result["clips"], 1)
            self.assertEqual([(e["id"], e.get("videoOffset"), e.get("cardOffset")) for e in result["events"]],
                             [("first-still", None, 10), ("movement", 15, None), ("last-still", None, 20)])
            text = subprocess.check_output(["pdftotext", str(out / "report.pdf"), "-"], text=True)
            for label in ("Still at 00:10", "Video at 00:15", "Still at 00:20"):
                self.assertIn(label, text)
            # Decode an early and a late frame from the moving segment; the camera region must change.
            def picture(time):
                return subprocess.check_output(["ffmpeg", "-nostdin", "-v", "error", "-ss", str(time),
                    "-i", str(out / "video.mp4"), "-an", "-frames:v", "1",
                    "-vf", "crop=1280:720:0:268", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
            self.assertNotEqual(picture(15.25), picture(17.25))
            manifest["events"] = [a, c]
            out, result = render("stills")
            self.assertEqual(result["duration"], 0)
            self.assertFalse((out / "video.mp4").exists())
            self.assertTrue((out / "report.pdf").is_file())


if __name__ == "__main__":
    unittest.main()
