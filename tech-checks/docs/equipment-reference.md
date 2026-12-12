# COS equipment reference

Built 12 Dec 2026 (James: "learn everything you can about all of the equipment we have, especially the cameras").
Counts are live from Tech Check `camera_devices` / `camera_unit_routers` on that day. Findings marked **measured** come
from COS's own read-only checks of our units; the rest is from maker datasheets and dealer pages.

## What is on each unit

| Family | Cameras | Records to | Notes |
| --- | --- | --- | --- |
| SPOTTER (HD / HDC) | 4 × ALI-FB21-A (2MP) or 4 × ALI-FB41-UA-D (4MP) | Recorder at .19 (NR040F/NR041F/NR042F/NR080F/HR040F) | Cameras are not forwarded; everything goes through the recorder on web port 81 |
| SOLARSPOTTER / SS | ALI-PB81-AI-D, PB40-UAIS-D, PB50-LUAIS, FB41-UA-D, PB80-LUAIS | Each camera's own SD card | Cameras at .14–.17, web ports 1400–1700 |
| SS HYBRID | Spotter-style recorder plus solar | Recorder | mHelp names them "Spotter NNN HDC2/HDC4" |
| HELIOS | ALI-PB50-LUAIS-D (+ ALI-PZ40-UZAI-D PTZ) | SD card | Victron solar power; IP speaker on 1700 |
| RANGER | ALI-PT80-LUAIS(-D), PT50-LUAIS-D turrets | SD card | **Most Rangers answer on web port 80**, not 1400 |
| SNIPER | Avigilon | Avigilon | Checked by IP (direct TCP sweep), not LAPI |
| RII / Recon (Reconeyez) | DETECTOR_HDR_XRL battery detectors | Reconeyez cloud | PIR-triggered stills, no continuous video |

## Camera and recorder models (count in COS)

| Model | n | What it is |
| --- | --- | --- |
| ALI-PB81-AI-D | 110 | 8MP bullet, 98 ft IR, SmartSense AI, strobe + audio messaging. SD max per Alibi: 256 GB |
| ALI-NR040F-1 | 99 | 4-ch Vigilant Flex NVR, Ultra H.265, 4 PoE ports, 1 drive bay (up to 14 TB per dealer spec) |
| ALI-FB41-UA-D | 47 | 4MP Starlight mini bullet |
| ALI-PB50-LUAIS / -D | 42 / 36 | 5MP bullet (Helios uses -D) |
| SNIPER | 38 | Avigilon |
| ALI-PB40-UAIS-D | 38 | 4MP bullet. 1 TB cards proven in our fleet |
| ALI-FB21-A | 30 | 2MP Flex bullet (the Spotter recorder cameras) |
| ALI-PT80-LUAIS-D / ALI-PT80-LUAIS | 20 / 4 | 8MP turret (Ranger) |
| DETECTOR_HDR_XRL | 19 | Reconeyez detector |
| ALI-PZ40-UZAI-D | 18 | 4MP motorized-zoom (Helios) |
| ALI-NR041F-1 | 7 | 4-ch NVR, up to 8MP, 80 Mbps in / 64 Mbps out |
| ALI-NR042F-1-D / -1 | 7 / 1 | 4-ch NVR, 1 bay (2 TB and 4 TB drives seen) |
| ALI-PB80-LUAIS(-D) | 6 | 8MP bullet |
| ALI-PB50-UAI-D | 4 | 5MP bullet |
| ALI-PT50-LUAIS-D | 4 | 5MP turret (Ranger) |
| ALI-FB41-LUA-D | 3 | 4MP dual-light mini bullet, mic + speaker |
| ALI-HR040F-1 / ALI-NR080F-1 | 2 / 2 | 4-ch hybrid / 8-ch NVR |
| ALI-PB81-AI, ALI-FB81-LUA-D | 2 / 1 | 8MP |

Alibi (Vigilant) is a Uniview OEM: the web API is Uniview **LAPI** (`/LAPI/V1.0/...`, digest auth, GET and PUT only),
and Ultra H.265 / U-Code are Uniview features.

## Routers

InHand IR300 (240), IR302 (25), IR315 (18), IR305 (2), IR304 (1), MoFi 4500V2 (1). 9–36 V DC, dual SIM, cloud managed
through InHand Device Manager (COS pulls status at :07/:37). Port forwards on the router carry 1400–1700 (cameras),
81 (recorder), 554 (RTSP), 1700 (Helios speaker).

## Address and port map

- Unit LAN 192.168.10.x: cameras .14 .15 .16 .17 → public ports 1400 1500 1600 1700; recorder .19 → **81** (all proven
  recorders; `app_private.cos_camera_port_v1`). RTSP 554 behind a web port under 1000.
- Camera info always comes from COS (`camera_devices`), never from Watchful.

## LAPI paths COS uses (read only unless noted)

| Path | Use |
| --- | --- |
| `PUT /System/Security/Login` | sign-in (digest). Recorders return no session key |
| `GET /System/DeviceInfo` | model, firmware |
| `GET /Storage/Containers/DetailInfos` | SD card (`SDList`) or recorder drive (`LocalHDDList`, Status 3 = normal) |
| `GET /Channel/0/Media/Video/Streams/0/Records?Begin&End` | camera recordings (RecordType 1 = continuous) |
| `GET /Channels/System/DeviceInfos` | recorder channel list (empty serial = no camera) |
| `GET /Channels/{n}/Media/Video/Streams/0/Records` | recorder recordings (128 normal, 132 motion) |
| `GET /Channels/{n}/Media/Video/Streams/DetailInfos` | **stream settings per channel** (found 12 Dec) |
| `GET /Channel/0/Plan/WeekPlan/IntrosionZone` | intrusion schedule (Watchful check) |

Stream settings fields (`VideoStreamInfos[].VideoEncodeInfo`): `EncodeFormat` 1 = H.264, 2 = H.265; `BitRateType`
0 = CBR (constant), 1 = VBR (variable); `BitRate` kbps (max for VBR); `FrameRate`; `Resolution`; `SmartEncodeMode`
(U-Code; 0 = off; U-Code needs VBR). Entry with `MainStreamType` 0 = normal recording stream, 1 = event stream; ID 1 =
sub stream (720x576 @ 8 fps, 512 kbps on our units). Paths answering 599 = not supported on these recorders.

## Recording retention: why some 1 TB recorders keep under a week (measured 12 Dec 2026)

Same NR040F recorder, same 932 GB drive, same 4 × FB21-A cameras:

| Unit | Main stream | Days on drive |
| --- | --- | --- |
| SPOTTER 180 | 1080p 30 fps **CBR 4096** | 5 |
| SPOTTER 179 | 1080p 30 fps **CBR 4096** | 6 |
| SPOTTER 185 | 1080p 30 fps **VBR max 2048** | 14+ |
| SPOTTER 190 | 720p 5 fps VBR max 2048 | 14+ |

Fleet scan of every field recorder: the short ones are almost all **CBR 4096** (96 cameras on 27 units); the ones that
keep a week are almost all **VBR**. 4 cameras × 4 Mbps constant ≈ 173 GB/day → a 932 GB drive lasts about 5½ days.
The fix is a setting (VBR, max 2048, same resolution and frame rate), not a bigger drive. Uniview NVRs overwrite the
oldest video when full unless "automatic deletion" is set to a number of days (default Never).

Probe used: Tech Check `cos-rec-probe-20261212` (GET only + sign-in, one try per recorder with its known password).

## SD-card cameras: does the card hold a week? (measured 12 Dec 2026, from the nightly SD check)

Latest reached reading per camera (recorders left out). "Holds a week" = the card still had video from 7 days before.

| Model | Card | Cameras | Hold a week |
| --- | --- | --- | --- |
| ALI-PB81-AI-D (8MP) | 256 GB | 93 | 89 |
| ALI-PB81-AI-D | 128 GB | 4 | 4 |
| ALI-FB41-UA-D (4MP) | 256 GB | 28 | 25 |
| ALI-PB40-UAIS-D (4MP) | 1 TB | 26 | 26 |
| ALI-PB50-LUAIS (5MP) | 1 TB | 24 | 24 |
| ALI-PB50-LUAIS | 128 / 256 GB | 4 / 2 | **0 / 0** |
| ALI-PB50-LUAIS-D (Helios) | 1 TB / 512 / 256 / 128 GB | 20 / 3 / 3 / 6 | 20 / 3 / 2 / 4 |
| ALI-PT80-LUAIS-D (8MP Ranger) | 256 GB | 15 | **7** |
| ALI-PZ40-UZAI-D (Helios PTZ) | 1 TB / 512 / 256 / 128 GB | 9 / 2 / 1 / 4 | 9 / 2 / 0 / 3 |

Weak spots: 8MP Ranger turrets on 256 GB cards (half fall short) and 5MP PB50-LUAIS on 128/256 GB cards (none hold a
week). Every 1 TB card holds a week.

### Measured on the camera itself (12 Dec 2026, `cos-cam-probe-20261212`, read only)

Days held = time back to the oldest recording still on the card. All 21 are already VBR; what differs is the **bitrate
cap** of the main stream (`BitRate`, kbps). Same 256 GB card (238 GB usable) on every Ranger:

| Main stream cap | Resolution | Cameras | Days held |
| --- | --- | --- | --- |
| 8192 | 4K | Ranger 003, 016, 017 | 2.7, 2.7, 5.8 |
| 4096 | 4K | Ranger 001, 004, 005, 012 | 5.5, 4.2, 5.5, 6.0 |
| 4096 (20 fps) | 1080p | Ranger 011 | 5.0 (card 88 % empty: wiped or replaced about 5 days ago, not a setting problem) |
| 2048 | 4K | Ranger 002, 013 | 17.2, 10.7 |
| 2048 | 1440p | Ranger 018 | 25.9 |
| 2048 | 1080p | Ranger 009, 010, 029 cam 1 / 2 | 18.8, 31+, 16.4, 15.0 |
| 6144 | 2880x1620 | SolarSpotter 053 cams 1-4 (128 GB) | 4.6, 3.3, 2.7, 5.0 |
| 6144 | 2880x1620 | SolarSpotter 254 cams 2-3 (256 GB) | 6.0, 5.2 |

So the cap, not the card: at a 2048 cap even a 4K Ranger keeps 10-17 days on 256 GB; at 8192 it keeps under 3. The
nightly SD check only asks "is there video at noon 7 days ago" (yes/no); it does not give days held.

## Firmware in the fleet (`camera_devices.device_version`, from VCC/Star4Live)

| Model | Versions seen (cameras) |
| --- | --- |
| ALI-NR040F-1 | D039SP43C22915 (62), D039SP43C22910 (31), D038SP45 (4), D031SP56 (1), D031SP52 (1) |
| ALI-NR041F / NR042F | mixed: NVR-B3613.41–43 builds and GNVRV300R006B13 D041–D043 |
| ALI-PB81-AI-D | B6203.16.11 …251014 (85), …250812 (15), B6203.17.5 …260423 (10) |
| ALI-FB41-UA-D | B6202.17.10 …251014 (28), B6202.18.5 …260423 (12), older V600R002 (7) |
| ALI-PB40-UAIS-D | B6202.17.10 …250812 (30), B6202.18.5 (4), B6202.17.10 …251014 (4) |
| ALI-PB50-LUAIS(-D), PB80, PT50, PT80 | B6213.3.5 (241225) to B6213.6.6 L61 (260921); 22 PB50-LUAIS-D report none |
| ALI-FB21-A | DIPC-B1216.9.11 (23), older DIPCV100R002 (4) |
| ALI-PZ40-UZAI-D | CIPC-B2501.5.16 (7); 11 report none |

Most models run two or three builds side by side. Firmware is read only; no update has been made or planned.

## Rules that stay in force

- Recorders: one sign-in try with the `camera_login_hints` password. Never loop passwords at a recorder (lockout).
- Nothing is written to a camera or recorder without James's go for that change.
- Camera logins are used server-side only (`get_camera_playback_secrets()`), never printed or returned.
