# Native investigation shadow review — staged, no production changes

The existing camera collector is already native COS. This candidate adds a separate scheduler-authenticated shadow review action. It is off by default and cannot approve or modify a canonical investigation, change settings, fetch from cameras or contact anyone. No new cron or billing activation is included.

## Cost controls

- Zero inference and zero database calls when the shadow configuration is disabled. An empty eligible queue, non-review phase, missing verified evidence or revoked owner binding results in zero model calls.
- Use only exact bound-owner case samples previously saved by COS, scoped to a recorded camera and source digest. JPEG bytes are hashed, invalid and oversized pictures are skipped, and at most three distinct stills (early/middle/late) are passed per model call. This validates sample association and bytes, not continuous video.
- Reserve an allowance before inference. The private ledger serializes duplicate and global reservations, keyed by case ID, image digests, source digest, observable category and approved model/version. The same content and task category do not incur another call even across revisions. Failures and ambiguous delivery count toward the allowance; never automatically replay.
- One new request per worker invocation. Six attempted calls per case per rolling 24 hours and 24 total across all cases; 600 output tokens per request. Input is fixed instructions, coarse focus and bounded image samples, no raw pasted emails, addresses, person names, private contacts, access details or unbounded logs. Returned model ID and numeric usage are audited; actual provider billing limits must also be configured.
- Still samples cannot establish motion, entrance, exit, police arrival or playback. Invalid/stale results cannot be promoted. The canonical reports and current review tasks continue unchanged.

## Pilot and rollout

1. Keep the shadow route disabled. Test the exact code and SQL in a private staging project, including service-role-only access, stale case and budget behavior. Run production release checks.
2. Confirm OpenAI project access, funding, approved privacy/retention and spending limits before setting both COS_NATIVE_REVIEW_SHADOW and COS_ASK_VISION_PAID_ENABLED. Use the existing server-side key, never expose it. Verify with synthetic images first. The model is GPT-5.6 Terra; no alternative provider is called automatically.
3. Compare shadow results to human-reviewed cases, beginning with known synthetic sequences. Track token counts, accuracy and gaps. Do not turn on live customer footage until authorized and proven.
4. Next phase: deterministic intake/site matching, original-video decode and timestamp validation, motion/adjacent angle selection, source corroboration, and deterministic existing COS-branded PDF/MP4 renderer in a COS-owned private runtime. The model should only interpret novel verified evidence. Use the existing revision-aware follow and finish contracts; require whole report integrity checks. Promote only after parity across known cases and exact entry/exit coverage. Only then retire the four scheduled ChatGPT reviews; do not leave two active writers or create duplicate model work.
5. Rollback: disable the shadow flag, leave the old collector/report path active, retain reservations to prevent accidental replays.

The native sample worker is not yet a complete native video investigator. All local tests use synthetic evidence and mocked inference.
