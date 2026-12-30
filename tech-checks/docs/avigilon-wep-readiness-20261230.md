# Avigilon WEP credential-neutral readiness (2026-12-30)
This draft does NOT implement WEP login, connect to recorders, request media, modify monitoring, or activate a rollout. Existing camera-wall, legacy notifications, and independent shadow collector remain unchanged.

## Secure setup
- Supabase production project → Edge Functions → Secrets. Owner/Admin enters the vendor's exact values from their own verified correspondence under `AVIGILON_WEP_USER_NONCE` and `AVIGILON_WEP_USER_KEY`. Leave `AVIGILON_WEP_INTEGRATION_ID` unset unless Avigilon actually provided an integration identifier. Do not put values in Git, SQL, diagnostic responses, chat, logs or browser frontend. Use an existing authorized recorder read-only account only after least privilege and exact identity have been established.
- Official guide: https://supabase.com/docs/guides/functions/secrets . These are project-level Edge Function secrets, not public config. This PR does not store or retrieve values.
- The authenticated existing camera-wall endpoint optionally accepts POST `{"action":"wep_status"}`. It returns configuration-present booleans only; all actual authentication, channel inventory, live video and recorded-playback flags explicitly false; pilot disabled. No cron caller, unauthenticated caller, disabled profile, or non-Owner/IT role may read the status.

## Exact pilot metadata and TLS boundary
- The draft service-only SQL lookup `cos_av_wep_target_v1(product_id,device_id,revision)` requires the same exact verified active Field scope as COS native shadow watch, fresh matching endpoint result on 443, a fresh unique InHand live pull whose public IP agrees, unique InHand serial and global active IP claim. No caller IP is accepted. The separate Owner/IT-only POST `wep_preflight` reads this metadata and returns only the exact IDs and source timestamps; it does not reveal the address, does not request TLS, and leaves every real proof false. The migration is not deployed.
- On 30 Dec, read-only SQL against the exact candidate found Sniper 166 / A#2223245 / COS device 545 / revision 1, successful endpoint record 18:00:12 UTC, matching unique InHand source 18:07:13 UTC. This is a current candidate, not a permanent hardcoded target. Revalidate before any pilot.
- A separate unused `probeWepLanding` helper can later perform a single bounded HTTPS GET on an **internally issued immutable** exact current target, default certificate verification, no redirects, no credential headers, 5-second deadline, bounded 16 KiB inspection and response-body cleanup. It recognizes the documented vendor landing-page marker only; no actual endpoint has been contacted. No arbitrary caller URL, no skipped TLS validation, no inferred video proof. Application and recorder/session credentials are not sent.
- Local synthetic tests now cover original token/status behavior plus exact preflight gate, stale/mismatched/duplicate target evidence, disallowed addresses, unissued target, no redirects/auth fields, certificate failure, bounded body and actual COS request handler. Separate isolated PostgreSQL test covers SQL grants and source scope. No production write, deployment, camera traffic or fleet changes.

## Vendor references and remaining dependency
- Authorization: https://docs.avigilon.com/bundle/web-endpoint-api/page/authorization.htm . Token parts are nonce, Unix-seconds timestamp, lower-case SHA-256 hex of timestamp concatenated with key, and optional vendor integration identifier. The pure tested helper only prepares these values in memory; no complete token or session is emitted to the frontend.
- Reference routes: https://docs.avigilon.com/bundle/web-endpoint-api/page/wep-routes.htm . The vendor's signed-in partner reference is required for the exact login body, response/session schema, session termination, enumeration and bounded playback contract. Public documentation identifies HTTPS `/mt/api/rest/v1`, but does not publish those necessary route schemas. Do not guess them or disable TLS validation.
- Media: https://docs.avigilon.com/bundle/web-endpoint-api/page/media-api.htm . Vendor documents JPEG/live/fMP4 formats; this does not establish any particular recorder's auth, channels or recordings.
- Quick start: https://docs.avigilon.com/bundle/web-endpoint-api/page/quick-start.htm . 443 on ES appliances; typical Windows endpoint 8443. A reachable port is not proof of WEP identity or working video. Official vendor reference and verified target TLS are prerequisites.

## Future narrow pilot (requires verified credentials and authorized API contract)
1. Select one exact active Field (or verified Shop test) recorder, matching mHelp Product ID, COS device ID, current connection revision and IP source. Validate trusted HTTPS endpoint identity first; no insecure TLS or guesses.
2. Authenticate once using existing restricted read-only recorder account and server-side app token; no retries on refusal, no secret/session logging. Enumerate real recorder/channel IDs and record source and observed timestamps only.
3. Read one small fresh still and bounded recorded clip from one verified channel if supported, confirm timestamps and format/readback. Terminate session according to vendor API. Separate endpoint online, live view, recording and schedule proof. No live streams, fleet scans, configuration changes or monitoring changes.
4. Verify results and exact identity before a separately authorized staged rollout with budgets and bounded cellular concurrency. No camera writes.

## TLS finding and secure trust design (Claude, 30 Dec ~1:30 PM CT)
- Vision's 12:39 PM landing GET to Sniper 166 on 443 failed standard certificate verification (curl 60). This is expected: Avigilon states the ES appliance ships a **self-signed** web certificate for the ACC ES Admin UI and the WebEndpoint service (AI/ES appliance user guide, "Managing Certificates"), and the appliance sits behind the unit's cellular router, so its certificate cannot name the public IP COS dials.
- Avigilon's documented fix, "Set up TLS trust between Unity Access and the Unity Video web endpoint (WEP)" (docs.avigilon.com, Dec 2026): a private CA issues the endpoint a server certificate whose subjectAltName holds the address clients use (`IP.1 = <address>`), the certificate is installed on the endpoint (ES appliance: Certificates > Web Certificate > Replace), and each client trusts only that CA.
- COS side, added in `cos-camera-wall/wepTls.ts`: Edge secrets `AVIGILON_WEP_TRUST_PEM` (one to three public certificates, never a key) and optional `AVIGILON_WEP_TRUST_SHA256` (pin); `wepHttpClient` builds a Deno client with `caCerts` only. Hostname/IP checking stays on; there is no bypass option in the code, and a test fails if one is added. `probeWepLanding` accepts only that client.
- Two ways to supply the trust, both need James's go: **A (Avigilon's documented way)** install a COS-CA certificate naming the public IP on Sniper 166's ES appliance (a recorder certificate change, not a camera setting). **B (no recorder change)** pin the appliance's current self-signed certificate; this only works if that certificate already names the address COS dials, which is unlikely. A one-off read-only probe that reads the certificate Sniper 166 presents (no login) would decide between them; auto mode refused deploying it without James's approval.
- Still missing for login, live view, snapshot, playback, health and events: the partner route schemas (the public routes page only gives base URL `https://<host>:443/mt/api/rest/v1`; full routes are for Technology Partner Program members). Sonny has not answered the 12:07 PM request yet. Nothing is guessed.

## Sniper 166 certificate, read 30 Dec 2026 ~19:03 UTC (James's go, 1:00 PM CT)
- One-off read-only probe `cos-wep-cert-probe-20261230` (no login, no credentials, one TCP connection to 443 from us-east-1, retired to a 410 stub right after, v2).
- What the recorder presents: subject `CN=AVIGILON-VMA-RPA-4P2-KSA2615857, OU=ES, O=Avigilon Corp.`, self-signed, **Basic Constraints CA:TRUE (critical)**, **no subjectAltName**, valid 2023-05-23 to 2054-11-15, SHA-256 `EF:15:A9:60:C8:8C:E7:ED:D4:10:B2:2D:C3:99:CF:6A:6D:FF:74:D7:5F:4B:5E:2C:AB:56:7D:CF:88:EB:D8:09`.
- Default trust: refused, `invalid peer certificate: CaUsedAsEndEntity`. Trusting that exact certificate (Deno `createHttpClient({caCerts})`, which exists in this runtime): refused the same way. So **option B (pin the current certificate) cannot work** with validation on: the certificate is a CA used as a server certificate, and it names neither the IP nor any DNS name COS could dial.
- The only way with full validation is Avigilon's documented one (option A): issue Sniper 166's ES appliance a real server certificate (CA:FALSE, serverAuth, subjectAltName = the name COS dials) from a COS private CA, install it on the appliance (Certificates > Web Certificate > Replace), and put only the CA's public certificate in `AVIGILON_WEP_TRUST_PEM`. A DNS name (e.g. one record per recorder pointing at its router's public IP) is better than the IP in the SAN, because cellular IPs change; COS then dials that name. This changes the recorder's web certificate (not camera settings or monitoring) and needs James's go and IT on the appliance.

## Option A started (James 1:06 PM CT: "OKAY LETS DO IT")
- COS WEP Internal CA made 30 Dec (EC P-256, 10 years, pathlen 0). Public certificate: `tech-checks/docs/wep/cos-wep-ca.crt`, SHA-256 `7A:E4:EB:90:BF:4D:70:85:C5:B0:7D:6F:7E:7F:71:F9:43:D6:88:1D:1D:42:16:5E:A0:9B:5D:46:C2:C4:9E:95`. **Its private key is not in Git, Supabase or any message**; it is kept only in Claude's workspace for signing. If it is lost, make a new CA, re-sign, and change `AVIGILON_WEP_TRUST_PEM`.
- The recorder makes its own key: Management Interface > General > Certificates > Web Certificate > **Certificate Signing Request** (Avigilon's documented button), so the private key never leaves the appliance. COS signs that CSR with `tech-checks/docs/wep/sign-recorder.sh <csr> <public ip> <out.crt>`, which always sets CA:FALSE, serverAuth and `subjectAltName=IP:<public ip>`, whatever the CSR asked for. IT uploads the .crt (no key needed when it matches the latest CSR) and clicks its name to enable it. **Rollback: click the old default certificate's name to enable it again.**
- Proven locally with Deno's own TLS checker: a server using a certificate signed this way is accepted by a client that trusts only the COS CA at the right IP; refused with default trust, with a wrong host name and with another CA.
- IP in the SAN, not a DNS name, for the pilot: the only Cloudflare zone is James's personal site, and COS is moving off personal accounts. A changed router IP means a new certificate until a company DNS name is set up.
- Before enabling: confirm nothing else (Watchful, Becklar, a phone app) opens this recorder's Management Interface / Web Endpoint and trusted the old certificate. The Web Certificate does not control ACC server-to-server or client connections (Avigilon's Managing Certificates page).
- Then `AVIGILON_WEP_TRUST_PEM` = the CA certificate above, and the one-recorder landing check goes through `wepHttpClient`.

## New certificate live on Sniper 166 (30 Dec 2026, ~19:26 UTC, James switched it on)
- James generated the CSR on the appliance, Claude signed it (`Sniper166-WEP.crt`, SHA-256 `05:3E:A8:4F:4B:68:A9:9F:C5:63:BF:7B:EB:3A:72:1F:BD:25:FA:7D:93:99:19:8A:D3:02:7F:FB:44:72:64:E9`, SAN IP 38.246.195.68, CA:FALSE, to 2029-04-03), James uploaded and enabled it. The default "Avigilon Edge Appliance" certificate is still on the appliance, switched off (rollback = switch it back on).
- COS check (one-off, retired to 410 after, v4): the recorder now presents exactly that certificate; default trust refuses it (UnknownIssuer, as expected); **trusting only the COS WEP CA, full validation on: HTTP 200, text/html, title "Avigilon"** (the ES management page at `/`; not the WEP landing marker, so the WEP landing path is still to be found from the partner reference).
- Watchful (read in James's browser, nothing changed): Sniper 166 is an Avigilon NVR device whose two cameras are added as **Avigilon (ONVIF)** cameras, source email; health green, both cameras "Monitoring is enabled", snapshots current after the switch. Watchful does not use the appliance's web certificate. Becklar not checked from COS.

## Routes found without the partner guide (30 Dec, ~1:45 PM CT)

Sonny has not answered. The routes below come from three public sources that agree with each
other, checked against Sniper 166 itself where no sign-in is needed:

- Avigilon's own "Web Endpoint API Playground v1" Swagger file, as published in the public repo
  `josiah-nelson/UnityTools` (`ACCswagger 2.json`, base path `/mt/api/rest/v1`).
- `skeeeon/avigilon-cli` (Go) and the PyPI package `accapi` (Python). Both turn TLS checking off;
  COS does not copy that.

Checked live on Sniper 166 with the COS WEP CA, full validation, no sign-in (one-off probe, now a
410 stub):

| Route | Answer |
| --- | --- |
| `GET /mt/api/rest/v1/health` | 200 `GOOD` |
| `GET /mt/api/rest/v1/wep-capabilities` | 200, WEP **24.17.0**, ACC 7.14.32.8; includes `LOGIN`, `MEDIA`, `TIMELINE`, `UTILITY_HEALTH`, `WEBHOOK_EVENTS`, `EVENT_QUERY_SERVER` |

Routes the pilot will use (all read only):

| Need | Route |
| --- | --- |
| Sign in | `POST /login` JSON `{username, password, clientName, authorizationToken}` → `result.session` |
| Sign out | `POST /logout` JSON `{session}` |
| Cameras and their health | `GET /cameras?verbosity=LOW` (header `x-avg-session`) |
| Snapshot | `GET /media?cameraId=…&format=jpeg&t=live` |
| Live video | `GET /media?cameraId=…&format=fmp4&t=live&range=PT5S` (short clip, never a held stream) |
| Recorded playback | `GET /timeline?cameraIds=…&scope=…` to find recordings, then `GET /media?…&format=fmp4&t=<ISO time>&range=PT5S` |
| Events | `GET /events/search?queryType=TIME_RANGE&from=…&limit=…` |

Not used, ever: every PUT/POST/DELETE except login/logout (camera settings, PTZ, reboot, PoE,
recording schedules, webhooks, firmware).

**Still needed before the pilot:** an ACC user account on Sniper 166's recorder. The WEP nonce and
key say which integration is calling; ACC still wants its own user name and password. A viewer
account (live, playback, no setup rights) is enough. It goes in Edge Function secrets as
`AVIGILON_WEP_ACC_USER` / `AVIGILON_WEP_ACC_PASSWORD`, never in code, chat or logs.

## First sign-in try (30 Dec, ~1:45 PM CT)

James chose the existing Avigilon account (`avigilon_username`, `avigilon_password`, `avigilon_password_2`).
The recorder answered the sign-in with 400 before it checked any password: the authorization token
was over its 128-character limit. A shape check (lengths and character types only, never values)
shows `AVIGILON_WEP_USER_NONCE` and `AVIGILON_WEP_USER_KEY` are each 84 characters with a colon and
a space in them, so each holds a label or both values, not the bare value. No password attempt was
used, nothing else was sent. `wepConfigurationPresence` now reports `nonceClean` / `keyClean` and
is not `configured` until both are bare values (no colon, no space, 96 characters or fewer).
Next: James re-saves each secret with the bare value only, then the same read-only pilot runs again.

## Pilot on Sniper 166: verified (30 Dec, ~2:00 PM CT)

James re-saved the nonce (15 characters) and key (64 characters) as bare values. Two read-only runs
of a one-off function (now a 410 stub), trusting only the COS WEP CA with full TLS validation,
signed in with the existing `avigilon_username` / `avigilon_password` (first password, no failed
attempts), and signed out each time (logout 200).

| Check | Result |
| --- | --- |
| Sign-in (WEP token + ACC user) | 200, session received |
| Cameras and health | 2 cameras, "166 - Camera 1 (new)" and "166 - Camera 2 (new)", both CONNECTED, active, 6.0C-H5A-BO1-IR |
| Snapshot | Both JPEG 768x432, current picture |
| Live video | `t=live&quality=high` stream read for 6 s then closed: both decode in Chrome, 768x432, 6.4 s, moving picture. A `range` on live is not honoured; the stream must be cut by the reader. |
| Recording timeline | Both cameras record continuously since 7 Dec 2026 (14:45/14:50 UTC) up to now, with motion periods listed |
| Recorded playback | Camera 1: 8 s clip from 1 hour back, 768x432, 7.7 s, decodes. Camera 2: the same request returned one key frame only (decodes, 0 s long). Not yet explained; may be the camera's idle frame rate. Needs a check before relying on Camera 2 playback. |
| Events | `serverId` is required (from `/server/ids`: one server, "Sniper 166"). Returns recording-trigger events with camera, time and linked ids. |

Without `quality=high` the clips come back at 384x216.
Nothing changed on the recorder, the cameras, Watchful or COS monitoring.
Pilot files are in the private `camera-wall` bucket under `wep-pilot-20261230/` (signed links expire after 2 hours).

## Recorder video on the unit card (built 30 Dec, a PR, not live)

James 2:10 PM CT: "A" = build the WEP connection into COS for Sniper 166 only.

- **Server** `cos-camera-wall` action `wep {unit, op, camera?, at?, seconds?}`, Owner/IT sign-in only (the cron secret is refused).
  `wepClient.ts`: `WEP_PILOT_UNITS = ['SNIPER 166']`; ops `cameras` (list, state, 30-day recording range, motion in 24 h,
  recorder health), `snapshot` (JPEG), `live` (stream read 6 s then cut), `clip` (recorded, 3-30 s, `quality=high`, a time
  at least 30 s ago and within 30 days), `events` (24 h, needs the server id). The target comes from the new
  `public.cos_av_wep_unit_v1(unit)` + `cos_av_wep_target_v1` (exact current Field row, fresh InHand IP match, port 443 up).
  Sign-in: one try per saved password, on to the next only after a plain refusal. Camera ids must be in the recorder's own
  list from the same session. Login/logout are the only POSTs; nothing else writes. Media goes straight back to the phone.
- **Card** `boardWep.ts` section **Recorder video** (only for Sniper 166; reads nothing until opened): per camera Picture
  now, Live video, Play recorded (time + 5/10/30 s), and Events, last 24 hours. Hook `wep` in `CosBoardLanding.tsx`,
  client `src/avigilonWep.ts`.
- **Needs before it works live:** apply `20261230_cos_av_wep_target_v1.sql`; secret `AVIGILON_WEP_TRUST_PEM` =
  `tech-checks/docs/wep/cos-wep-ca.crt` (public); deploy `cos-camera-wall` as a loader pinned to this PR's head.
- Tests: `avigilon-wep-client.test.mjs` (8), `avigilon-wep-card.test.mjs` (3), `avigilon-wep-target-sql.test.mjs`
  (+ unit helper), full unit suite 7270, 0 failed. `operations/dist` rebuilt, artifact check passes.

## COS doing the recorder certificates itself (James 2:19 PM CT: "A")

Read only, from the recorder's own admin page script (a public static file, fetched with full TLS validation):
the ES appliance's management API is on the same address.
- `POST /api/system/auth/login {username, password}` → token used as header `X-Jwt-Token`; `POST /api/system/auth/logout`.
  The admin account the page changes passwords for is `administrator`.
- `GET /api/system/certs` (list), `GET /api/system/certs?type=&name=` (details),
  `POST /api/system/certs` (JSON; the CSR form has country, state, locality, organization, unit, common name, key size),
  `POST /api/system/certs/upload?type=&name=` (the certificate file), `DELETE /api/system/certs?type=&name=` (never used by COS).
Not yet known: the exact CSR and enable bodies and what they return; checked on one recorder before anything is built.
Needs: the appliance `administrator` password as an Edge Function secret (typed by James in the dashboard).
The COS WEP CA key is still only in the Claude workspace; the plan moves signing into Supabase with a new CA made there
(the key never leaves the server) and re-signs Sniper 166 with it.

## Recorder certificate on every Sniper card (30 Dec 2026, PR, not live until James's go)

James 4:07 PM CT chose "A" (COS trusts each recorder's factory certificate once). Tried and stopped, nothing changed:
the Supabase runtime cannot read a recorder's real certificate (`node:tls` `getPeerCertificate` returns a placeholder
"localhost" certificate for every host, Sniper 166's COS one included, from us-east-1 and us-west-1), and its strict TLS
client refuses a factory certificate even when pinned. James 4:09 PM: "if it stops working I can put that on the units
like we did directly"; 4:10 PM "Yes" to this build.

- **Card:** the Recorder video section now shows on every Avigilon unit (Sniper, CAM V). A recorder that is not set up
  (`wep` answers 404) shows five steps: open its admin page (link to the COS-confirmed address), make a certificate
  request with that address as Common name, give COS the request file (read on the phone, only its text is sent),
  save the certificate COS signs and upload it in the admin page, press Check. Phone and desktop.
- **Server (`cos-camera-wall`, Owner/IT):** action `wep_cert` with `step` `info` / `sign` / `check`. `sign`: `wepCert.ts`
  checks the request's own signature (RSA 2048+ or EC P-256/P-384), then signs a server certificate with the COS WEP CA:
  CN and SAN = the address COS has confirmed for that recorder (`cos_av_wep_unit_v1` + `cos_av_wep_target_v1`), never
  what the request asks, CA:FALSE, server use only, 825 days. `check`: reaches `/mt/api/rest/v1/health` over strict TLS;
  if it answers, the unit is switched on (`app_private.wep_units`) and its Recorder video works from then on.
- **The CA:** made on the server the first time a request is signed (ECDSA P-256, 10 years, pathlen 0); its key goes into
  Vault as `cos_wep_ca_key` and never leaves the server. The built-in COS WEP Internal CA (Sniper 166) stays trusted.
- **Database:** `tech-checks/docs/db-changes/20261230_wep_recorder_certs.sql` (tables `wep_ca`, `wep_certs`, `wep_units`,
  seven service_role functions). Not applied.
- **Nothing here signs in to a recorder's admin page or changes a recorder, a camera or monitoring.**
- Tests: `avigilon-wep-cert.test.mjs` (Sniper 166's real request is the fixture; openssl verified the result),
  `avigilon-wep-card` +2, `avigilon-wep-readiness` +1, `wep-cert-card.browser.spec.mjs` (3 widths), parity pin +1.
