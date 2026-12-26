# Time-limited Ask Vision credit pilot

The owner approved hybrid mode for explicitly submitted screenshots or a typed
`/advanced` prompt, with six global credited HTTP attempts per rolling 24 hours.
The existing authenticated Supabase database/Edge deployment integration permits
operating a **non-secret** pilot setting. No API key is copied, read out, set or
replaced; existing server-side credentials and authorization remain unchanged.

Apply the reviewed SQL migration, which creates a singleton disabled by default.
The service role can **only read** it; anonymous and authenticated clients have
no table privileges. Existing explicit provider environment flags always take
precedence. Ordinary text keeps the existing free route, with no extra DB lookup.
Image/advanced requests and the owner status read the setting; every paid attempt
checks it again, then reserves through the existing atomic six-call allowance.
No automatic customer footage processing or shadow worker is enabled.

Before enabling, verify exact deployed code and dark status, table privileges,
existing free route, no billing plan/payment method and included credit balance.
Enable only the singleton row with expiry no later than 2027-01-02 00:00 UTC.
The code also enforces that hard expiry. Do not extend without renewed approval.
The rollback is `UPDATE public.cos_ask_vision_credit_pilot SET enabled=false,
updated_at=now() WHERE singleton;` or restoration of prior function version.
No paid model test required after prior synthetic tests; verify the authenticated
status read and actual reservation ledger without calling a model.
