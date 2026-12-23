# View as IT / Service, and the manager's Tech Check in the tech look

23 Dec 2026. James, 9:55 AM: "I just don't like the way it looks and feels between the techs and IT and service and me
if I am testing from my account." Asked what: "Just everything. The look and feel and flow back and forth ... easy but
thorough and smart and cos theme." He chose a switch that shows the exact IT and Service screens.

No database, cron or edge function change. Screens only.

## What was found

- IT and Service open on four big lit tiles ("What do you need to do?"). The Owner's phone opened on plain rows, and
  the Owner's desk on a list of 14 same-looking buttons.
- To see what a tech sees, the Owner had to sign out and sign in as a test tech, or use the older Owner test centre,
  which shows the older ticket screens and none of the tiles, the handoff steps or the truck count.

## What changed

- **View as** (`tech-checks/view-as/`): the switch Me · IT · Service on the manager's Tech Check (phone and desk) asks
  the Tech Check page around the COS app (`COS_VIEW_AS_OPEN`); `view-as/host.js` (imported by
  `owner-transfer-host.js`, Owner only) lays the real `index.html?viewas=it|service` over the page in a frame, one per
  role, kept so going back and forth is one tap. A bar on top: IT / Service, Back to me, and one line saying who is
  signed in there.
- **Its own sign-in**: `view-as/session.js` runs before `app.js` and acts only when the page was opened with
  `?viewas=it|service` inside a frame of this same site. It gives that copy's sign-in its own storage key
  (`cos-view-as-it`, `cos-view-as-service`), so it never replaces the Owner's, and it hides `Notification` /
  `PushManager` there so the phone is not signed up for a test tech's alerts. Nothing signs anyone in: the frame shows
  the ordinary sign-in screen the first time and the person types the test login.
- **Manager phone home** (`ManagerPhone.tsx`, `managerPhoneTiles.css`): the same lit tiles as the tech homes, two
  across, one COS icon and colour per job (`CosIcon.tsx`, `cosIcons.ts`, a word-for-word copy of
  `cos-look/icons.js` checked by `tests/cos-icons.test.mjs`). Same buttons, names and order as before.
- `index.html`: new tag `view-as/session.js?v=view-as-20261223` after the Supabase library;
  `owner-transfer-host.js?v=view-as-20261223`. Pins in `tests/company-host-dark.test.mjs`.

## Known limits, said on the screen where it matters

- It is the real app on a real login. A test login's handoff uses a real shop unit and is saved like any tech's work;
  the unit is free again when the handoff is checked back in or cancelled. Practice-only units need a database change
  and are not part of this.
- A real tech's login typed into the frame works as that tech. The bar says so in red.
- The IT view shows the COS board inside it; links there that open over the whole window (Ask Vision, the Watchful
  setup check) talk to the outer page. Not changed.
- The Owner's desk Tech Check still lists its 14 buttons under the switch. Not restyled here.

## Tests

`tests/view-as.browser.spec.mjs` (5 tests, 3 widths: the frame's own sign-in key, IT / Service / back, Owner only,
the bar on a phone, and the switch end to end in the compiled app), `tests/cos-icons.test.mjs`.

## Rollback

Remove the `view-as/host.js` import from `owner-transfer-host.js` and the `view-as/session.js` tag from `index.html`
(put both tags and pins back to `accounts-says-why-20261223`), and revert `ManagerPhone.tsx` / `ManagerDoor.tsx`;
rebuild `operations/dist`. The storage keys left on a device hold only the test logins' own sign-ins.
