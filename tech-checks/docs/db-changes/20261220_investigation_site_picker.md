# Investigate: pick the site from COS (20 Dec 2026)

James: "A and B". The Inteplast speed test stopped twice on "No single COS site matches" because the
site and unit reached COS in Vision's words, not the register's.

- `cos-investigations` action `sites` (Owner only): the register (`cos_investigation_roster_v1`) for the
  chosen days, up to 3, as one entry per location with its units (`picked.ts` `siteList`). Read only.
- The form's site box lists matching COS sites as you type a name, street or unit; a tap picks one and the
  unit box becomes that site's units. The request then carries `COS site: <customer · address>` and
  `COS unit: <unit>` lines.
- The worker (`process.ts`, sources phase) uses those lines (`picked.ts` `pickedSite`, newest note wins)
  instead of Vision's site and unit. They can only name a site that is in the register: `resolveSite`
  still decides, and now also matches the exact "customer address" name.
- Typing without picking still works as before; a failed `sites` read leaves the form as it was.

No table, SQL function, cron or audit change.

Rollback: redeploy the `cos-investigations` loader pinned to `1f53ecf` (v19) and publish `dist` from main
before this change. Old requests with `COS site:` lines then go through Vision's reading again.
