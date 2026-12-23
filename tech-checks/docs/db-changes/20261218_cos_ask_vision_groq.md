# cos-ask-vision: moved to Groq free Chat Completions API

**2026-12-18 — deployed live (James chose Groq after OpenAI ran out of credit).**
Tech Check project `goqrnolcvqnirjmzaeyk`, edge function `cos-ask-vision`, now **version 4**
(`ezbr_sha256` `a26556edbef05b6fc55e61fe1970768734dbb136d3fa4a90f78ee520efd4ea01`), `verify_jwt` off.

## Why
The OpenAI account behind `OPENAI_API_KEY` is out of credit — every model returned HTTP 429
`credit_balance_exhausted` (confirmed in `cos_ask_vision_events` for turn
`1e35dc05-40a7-4ba2-85a0-5081a1ec09fa`: the model-fallback chain tried gpt-6.3-astra →
gpt-6.2-sol → gpt-5.6-sol, all 429). James did not want to pay, so Vision now runs on Groq's
free, OpenAI-compatible inference API (no credit card; ~1,000 requests / 200k tokens a day per
model; Groq does not train on submitted data).

## What changed (index.ts only)
- Endpoint: `https://api.openai.com/v1/responses` → `https://api.groq.com/openai/v1/chat/completions`.
- Request/response format: OpenAI **Responses API** → **Chat Completions** (messages instead of
  input; `tools[].function.{name,description,parameters}`; `tool_calls` parsed from
  `choices[0].message`; tool results pushed as `{role:'tool',tool_call_id,content}` after the
  assistant message that carried the calls).
- Model chain: `[COS_ASK_VISION_MODEL?, 'openai/gpt-oss-120b', 'openai/gpt-oss-20b']` (free Groq
  models with tool calling). Round-0 fallback through the whole chain on any failure; later rounds
  never fall back.
- Key: reads **`GROQ_API_KEY`** (was `OPENAI_API_KEY`). Until that secret is set, submit fails
  cleanly with "Vision has no AI model configured yet. Add the GROQ_API_KEY secret to turn it on."
- Dropped the `public_ai_reference` web-search tool and all its helpers — open models can't browse,
  so the "current AI news" lookup is gone. The three COS tools (fleet_health, equipment_snapshot,
  approved_knowledge) are unchanged, including their argument validation and fences.
- Images: the free gpt-oss models are text-only, so an attached image is noted but not sent to the
  model.
- Preserved unchanged: all auth / actor re-checks per round, the equipment_snapshot source fence,
  rate limits, stale-job marking, audit event logging, origin allow-list.

## Activation (owner step — not done by Claude)
Set the Supabase edge secret `GROQ_API_KEY` to a Groq API key (Edge Functions → Secrets). Claude
does not set live credentials. The key James pasted in chat on 2026-12-18 is considered exposed and
should be revoked in the Groq console; use a freshly generated key for the secret.

## Deploy mechanics
Only `index.ts` deployed. Its two imports are pinned to GitHub raw at SHA `e2601066` for
`cos-ask-vision/policy.ts` and `onsite-vision-agent/fleetIntelligence.ts` (unchanged shared files).
`intelligence.ts` is no longer imported.

## Rollback
Redeploy the previous `index.ts` (version 3, OpenAI Responses API) — but note it depends on
`OPENAI_API_KEY` having credit, which it does not, so rollback returns Vision to the 429 failure.
No DB object, cron, table, or other function was touched.
