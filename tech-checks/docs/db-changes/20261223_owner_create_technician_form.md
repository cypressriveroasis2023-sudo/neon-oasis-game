# Owner's Create Technician form: could not be typed in, and refused in silence

23 Dec 2026. James, adding the new Service tech Alonzo Parker (`aparker`): "It won't let me add him".

No database, cron or edge function change. Screen files only.

## What was found

- No call to `admin-user-management` reached Tech Check that morning, and no login has been created since 22 Sep 2026.
- `app.js` `ownerAppRender()` puts the current page on the whole Owner view (`#view-owner[data-owner-route]`, used by
  `styles.css`). The Owner page's click router (`bindOwnerAppRouter`, on `#ownerApp`) takes the nearest
  `[data-owner-route]` of any tap, so a tap that is not on a menu button finds the view itself and redraws the page.
  The Create Technician form is part of the redrawn page, so a tap on one of its boxes emptied the form and took the
  cursor away.
- `createTech()` writes every refusal and its success line to `#userMessage`, inside a closed `<details>` in
  `index.html`. Nobody sees it.
- The server function is unchanged and was not at fault: Owner only, role `it` / `service` / `owner`, password of 8 or
  more, `must_change_password` set on the new profile.

## What changed

- New `tech-checks/owner-accounts-host.js`, imported by `owner-transfer-host.js` (`index.html` tag
  `owner-transfer-host.js?v=accounts-says-why-20261223`, pin in `operations/tests/company-host-dark.test.mjs`).
  `app.js` is a protected file and is not edited.
- A click inside `.ownerAppAccountCreate` stops at `#ownerRouteView`, before the router. The button's own handler has
  already run by then.
- For the signed-in Owner, `window.ownerAppCreateTech` is replaced: it checks name, username and password length, says
  which is wrong under the form (`#ownerAppCreateMessage`), sends the same `create` request, shows the server's own
  reason on a refusal and keeps what was typed. On success it refreshes, redraws and says the login is ready.
  Any other role gets the page's own function.

## Not changed

- The router still redraws the page on a tap elsewhere on an Owner page (the Owner Quick Find box is likely affected
  the same way; not tested). Fixing it at the root is one line in `bindOwnerAppRouter` (ignore a match outside
  `#ownerApp`), which needs a new pair in `operations/tests/verify-techcheck-auth-preservation.mjs`.
- Nobody but the Owner types a password. This change creates no account.

## Tests

`operations/tests/owner-accounts-says-why.browser.spec.mjs` (6 tests, 3 widths). The test page carries the real
router cut out of `app.js`, and the first test shows the fault without the fix.

## Rollback

Remove the import line from `owner-transfer-host.js` and put the `index.html` tag and its pin back to
`owner-transfer-host.js?v=owner-handoff-desk-20261022`.
