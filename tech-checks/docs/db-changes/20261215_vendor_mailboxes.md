# Camera card vendor mail and Eyeforce details

## Release

1. Apply `tech-checks/database-maintenance/cos-vendor-requests-v4.sql` in Tech Check after v3. It preserves role checks and makes the current profile's company notification address available to the service only. The owner retains all five actions. Approved IT retains account additions and swaps.
2. Use a Google web OAuth client with the COS origin `https://cypressriveroasis2023-sudo.github.io` authorized for the JavaScript popup flow. Set the vendor-specific pair `COS_VENDOR_GOOGLE_CLIENT_ID` and `COS_VENDOR_GOOGLE_CLIENT_SECRET` if the existing Tech Check client does not support this origin. The original refresh grant is available only for its matching owner UUID and verified mailbox. No employee refresh tokens are stored. The popup requests openid, email and gmail.send.
3. Deploy `cos-vendor-request` from the reviewed directory including serve.ts, deno.json and its relative dependencies. Keep JWT verification enabled. Check the deployed sources. Publish the matching Operations bundle. Older clients without a sender-bound preview cannot send.
4. Load reviewed Eyeforce records privately into `app_private.vendor_verified_accounts` only for current confirmed product, unit, customer and address combinations. Keep the source message ID with each row and exclude held, disputed, retired or changed records. Never commit site data. Verify each result using `public.cos_vendor_details_v1(unit, product)`. The number belongs to that assignment. A different customer or address prevents reuse. The card does not infer ICCIDs from router IDs or job numbers from product IDs.
5. Preview a request as the owner and an approved employee. Verify From, CC, attachment and site. Use **Check Gmail without sending** in the employee preview to test Google consent and the mailbox match. No live vendor email is needed for this check.

## Rollback

Keep vendor delivery paused if mailbox verification fails. Restore the prior board and a send-disabled function before reverting any SQL. Reapply the v2 actor and v1 claim definitions and v3 functions, then remove only the v4 details and swap functions and private assignment helper. Retain the audit records and private evidence. The former v6 function used one mailbox across profiles and should stay disabled.

## Verification

Tests in operations/tests/vendor-request.test.mjs and vendor-site.test.mjs run with PGlite and simulated Google endpoints. The vendor card and manager browser tests use simulated COS data. They cover sender isolation, wrong and missing accounts, no-send checks, single-use code exchange, preview changes, permissions, duplicate requests, field moves, shared sites, account confirmation, swap conflicts, attachments and the cancellation log. Real consent and live delivery are separate from these tests.
