# Watchful recovery/loss emails on COS cards (private replay)

The existing Watchful live-test section remains independent. The preview shows the last
Watchful-reported email transition for each separately mapped recorder or camera.
The preview accepts only verified vAlarm Gmail envelopes supplied directly by a trusted
mailbox caller. No mailbox headers, credentials, addresses, or customer messages are
included in the client bundle or test fixtures.

Run `node --import tsx --test tests/valarm-preview.test.mjs tests/watchful-card-status.test.mjs`.
For a dev-only replay: normalize Gmail messages to `MailEnvelope`, pass each through
`parseValarm`, and call `previewWatchfulByUnit` with verified UUID bindings. Insert only
the returned sanitized projection into `window.__cosValarmPreview` in the isolated
browser harness before loading the unit card. Do not insert production access tokens or
live Gmail data into source control. The production bundle excludes the preview hook.

A lasting pilot still needs durable, verified Watchful-device-to-COS-Product-ID bindings
and a read-only ingestion and delivery path. A recorded recovery does not clear a different
device, any unlisted channel, or Fleet status. Silence is not evidence. Keep outreach off.

The primary Fleet Board shows the Watchful alert on the closed field-unit row and
opens the channel breakdown on the same unit's detail panel. The board joins the
preview to current Field inventory by exact Product ID and stable COS UUID.
Ambiguous IDs, Shop records and excluded units show no alert. If a recorder or
camera still has a last failure, a different camera's newer recovery does not
replace that failure on the summary.
