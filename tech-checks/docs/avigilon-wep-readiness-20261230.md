# Avigilon WEP credential-neutral readiness (2026-12-30)
This draft does NOT implement WEP login, connect to recorders, request media, modify monitoring, or activate a rollout. Existing camera-wall, legacy notifications, and independent shadow collector remain unchanged.

## Secure setup
- Supabase production project → Edge Functions → Secrets. Owner/Admin enters the vendor's exact values from their own verified correspondence under `AVIGILON_WEP_USER_NONCE` and `AVIGILON_WEP_USER_KEY`. Leave `AVIGILON_WEP_INTEGRATION_ID` unset unless Avigilon actually provided an integration identifier. Do not put values in Git, SQL, diagnostic responses, chat, logs or browser frontend. Use an existing authorized recorder read-only account only after least privilege and exact identity have been established.
- Official guide: https://supabase.com/docs/guides/functions/secrets . These are project-level Edge Function secrets, not public config. This PR does not store or retrieve values.
- The authenticated existing camera-wall endpoint optionally accepts POST `{"action":"wep_status"}`. It returns configuration-present booleans only; all actual authentication, channel inventory, live video and recorded-playback flags explicitly false; pilot disabled. No cron caller, unauthenticated caller, disabled profile, or non-Owner/IT role may read the status.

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
