# Native Ask Vision model upgrade (staged)

The existing Owner/IT Ask Vision entry point remains intact. On Dec 24 the private turn ledger showed 10 completed `openai/gpt-oss-120b` turns in the prior seven days. This is Groq inference, not a paid OpenAI connection. The Dec 18 rollout records the prior OpenAI credit exhaustion. The existing model receives text only; it did not read submitted screenshots.

## Configuration and activation
Default is the existing Groq text route, with no paid usage change. Keep `GROQ_API_KEY` server-side. An owner-approved Groq image pilot may set `COS_ASK_VISION_GROQ_IMAGES=true`; image turns use the documented image/tool model `qwen/qwen3.8-27b`. First verify the key's access, actual plan and quota; no paid plan or overages are authorized by the code. That route does not silently fall back to a text-only model. Text-only turns keep their existing model order.

An OpenAI pilot needs an owner-approved dedicated API project with access, funding, and a monitored spending limit. Set `COS_ASK_VISION_PROVIDER=openai`, `COS_ASK_VISION_PAID_ENABLED=true`, and `COS_ASK_VISION_OPENAI_MODEL=gpt-5.6-terra` (the balanced image-and-function model). Supported explicitly configured alternatives: `gpt-5.6-sol`, `gpt-5.6-luna`. Store access keys only in Edge secrets; never in browser, source control or chat. There is no automatic cross-provider fallback. Each request has finite rounds, call cap, deadline and output-token cap; token totals are audited without logging model reasoning, keys or screenshot data. These per-request limits do not constitute a monthly spending cap. Confirm actual project billing controls before enabling.

## Boundaries
Only the existing submitted screenshot and authorized read-only COS tools are available. No raw camera video, direct camera connections, external web search, customer contact or settings changes. Existing Owner/IT identity and fleet permissions, audit records, one active turn and scoped conversation history are unchanged. Exact unit evidence and confirmed vs unknown health still govern answers. Screenshots are unverified supporting evidence and never establish playback by themselves. A model failure is an explicit failed turn. Private owner and IT chats remain separate.

## Release gate
1. Review branch, run full release tests and confirm no conflicting COS changes.
2. Deploy a private edge preview with synthetic screenshot and mock evidence; prove real image interpretation and a read-only tool round trip, check invalid/expired credentials and access denials.
3. Confirm actual returned model ID, usage and provider access. Validate Owner and IT from their app entry point, plus non-authorized Service denial. Confirm no settings or device changes, no data leak, no false completion.
4. Obtain exact provider/funding approval where needed before production configuration. Deploy edge bundle including modelProvider.ts and boardCount.ts; verify the deployed version and the COS frontend. No live rollout or secret changes in this candidate.
5. Rollback by restoring prior edge bundle and server configuration; retain all audit rows.

References: https://console.groq.com/docs/vision ; https://developers.openai.com/api/docs/models/gpt-5.6-terra ; https://developers.openai.com/api/docs/guides/images-vision?api-mode=chat .

Real COS-hosted synthetic test on Dec 24 found Chat Completions function tools reject Terra when reasoning_effort is low. The adapter uses none for its Chat Completions tool loop; a separate future Responses API reasoning mode requires its own verification. No existing live function configuration changed.
