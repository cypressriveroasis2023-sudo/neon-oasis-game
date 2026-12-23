# cos-ask-vision: model fallback through the whole chain on a round-0 failure

**2026-12-17 — deployed live (James: "Your pick 👍🏼").**
Tech Check project `goqrnolcvqnirjmzaeyk`, edge function `cos-ask-vision`, now **version 3** (`ezbr_sha256` `4a02c9f4de60705e6cd439270daf80189317dd074cdd52c16135306cf73ce2d7`), `verify_jwt` off.

## Why
Ask Vision defaults to `COS_ASK_VISION_MODEL` → `gpt-6.3-astra` (FLAGSHIP). The account cannot
use that model, so the first `/v1/responses` call returned an HTTP error whose body carried **no**
`model_unavailable`-class code. The old guard only fell back on a narrow set of codes, so any
other failure on round 0 threw `MODEL_REQUEST_FAILED` and the turn went **QUEUED → FAILED** with
no `model_unavailable` event (confirmed in `cos_ask_vision_turns` / `cos_ask_vision_events`:
`model_request` round 1 → request failed ~1.4 s later, no fallback event).

Setting the `COS_ASK_VISION_MODEL` secret to a working model was **blocked**: the Supabase
dashboard shows "Storing keys is paused" and `create_edge_function_secret` times out. So the fix
is in code, not config.

## What changed (index.ts only)
In `processTurn`'s model loop, round 0 now falls back through the **entire** model chain on ANY
request failure (not just the narrow unavailable-codes set), because no model work or COS tool has
run yet, so switching models is safe. Rounds 1+ still never fall back (never replay a successful
model turn or a COS tool on another model). A `model_fallback` event is recorded on each hop and a
`request_failed` event (with status + code) is recorded when the chain is exhausted.

Net effect: a flagship the account cannot use now lands on the next working model in
`modelChain(...)` — in practice `gpt-5.6-sol` (the model the working `onsite-vision-agent` uses) —
so IT/Owner fleet questions complete instead of hard-failing.

## Deploy mechanics
Only `index.ts` was deployed. Its three local imports were repointed to pinned GitHub raw URLs at
SHA `089380175080256b77e50f25eae9820a011fd4cf` (the standard COS loader pattern), so the shared
files (`cos-ask-vision/policy.ts`, `cos-ask-vision/intelligence.ts`,
`onsite-vision-agent/fleetIntelligence.ts`) load from GitHub unchanged and byte-identical to the
live deployed copies. No DB object, cron job, table, or other function was touched.

## Rollback
Redeploy the previous `index.ts` (version 2) from before this change — the only delta is the
round-0 fallback condition and the two added audit records; the pinned imports resolve the same
shared files either way. No DB rollback is required (no schema or data change).
