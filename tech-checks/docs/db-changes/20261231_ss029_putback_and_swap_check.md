# SOLARSPOTTER 029 put back; holiday swap check (31 Dec 2026, Tech Check)

James 11:10 AM CT: "a" (put SS029 back) and "when we swap units out ... we need a check to see if the sites have been
swapped out and the schedule it was before on the old one should be updated to the new one".

## SOLARSPOTTER 029 put back (LIVE 17:14 UTC)
- Applied to 24 hours on 24 Dec 21:07 UTC for Texan Dirt, taken off that list 21:26 UTC; nothing ever put it back
  (job 71 skips `not_on_list`, the writer holds a unit on no site).
- Data: `holiday_site_units` row (SOLARSPOTTER 029, site "Weisinger Inc - Harris Co MUD Well 10", send_status
  `PutbackOnly`, no `holiday_schedule_choices` row, so no apply ever reaches it; the Watchful sync reads form answers,
  not this table) and a `holiday_watchful_schedules` row copied from `app_private.sched_watchful`
  (project 01a2a4a3-e0ae-7962-b621-88345d91dc10, 6 PM to 6 AM daily).
- `holiday-schedule-window` phase `putback`, units [SOLARSPOTTER 029]: dry run run 3907 (4 would_write), then live:
  cameras 155, 156, 3338, 3339 restore verified 17:14:23 UTC, readback matches.
- Rollback: delete the two rows (`send_status='PutbackOnly'`; site "Weisinger Inc - Harris Co MUD Well 10").
  The cameras stay on the site's Watchful hours, which is correct.

## Holiday swap check (read only)
- `app_private.holiday_unit_key_v1(text)` and `public.holiday_swap_check_v1(label)` (service_role): listed units mHelp
  now has elsewhere (`moved_away`), camera units mHelp has at a listed site's customer that are not on the list
  (`not_on_list`), one-out / one-in at a site (`swap`), listed units not in the mHelp field list (`not_in_mhelp`).
  Migration `holiday_swap_check_v1` applied 17:20 UTC.
- v1b applied 17:27 UTC on James's "yes" (migration `holiday_swap_check_v1b`: Sniper 2-/4-, Spotter / Solar Spotter
  hybrids, no "Cameras OnSite" as a site customer, a `choice` column), then `holiday_swap_check_v1c_recon_key`
  (Recon II names: Postgres word boundary is `\y`, not `\b`). Live read 31 Dec: nothing on any site closed for New
  Year; real finds elsewhere (Heritage HELIOS 020 -> Helios 012, Bristol Friendswood Spotter 189 / 247 not on the
  list, Inteplast Spotter 202). Known limit: a name that exists twice in mHelp (SS023.1 vs Solar Spotter 023 at
  another customer) can pair wrongly; it reports, it changes nothing.
- Why a new unit already gets the right "before" schedule: the camera writers restore to the SITE's saved Watchful
  schedule (`holiday_watchful_schedules`), not the old camera's own plan, so a unit on the right site list goes back
  to the site's normal hours. The check keeps the site lists in step with mHelp.
- Rollback: `drop function public.holiday_swap_check_v1(text); drop function app_private.holiday_unit_key_v1(text);`
