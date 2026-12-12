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

## Rules that stay in force

- Recorders: one sign-in try with the `camera_login_hints` password. Never loop passwords at a recorder (lockout).
- Nothing is written to a camera or recorder without James's go for that change.
- Camera logins are used server-side only (`get_camera_playback_secrets()`), never printed or returned.
