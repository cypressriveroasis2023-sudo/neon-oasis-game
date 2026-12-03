# Helios speaker check — capture of live state

Read from Tech Check (`goqrnolcvqnirjmzaeyk`) on 3 Dec 2026. Nothing here was applied, deployed, or scheduled by this change. The SQL file beside this one is the same capture and is **not** a migration.

No branch, open pull request, or commit contained `cos-helios-speaker-check` or `cos_helios_speaker_*`. The Helios prep checklist already asks whether port 1700 is forwarded to the speaker, and the Victron note (PR #617) says the speaker is on the 24 V output. Neither is this job.

## What it does

Cron job **21**, `cos-helios-speaker-check`, schedule `22,52 * * * *` (every hour at :22 and :52). Those minutes are not used by another Tech Check cron job. It is active. The command posts an empty JSON body to edge function `cos-helios-speaker-check` with `x-region: us-east-1` and the existing camera-sweep scheduler secret (read from the vault by name; the value is not in this repo).

The edge function is deployed **version 1**, `verify_jwt` off, created 2026-12-03 16:45:00 UTC. Bundle sha256 `25f7f34ad8105df0d2cbf8f8fd46748e82f9c403a2e73395d46500fbac2784f1`. Source is `tech-checks/supabase/functions/cos-helios-speaker-check/index.ts`.

On the scheduler path it checks the secret, asks `cos_helios_speaker_targets_v1` for one public address per Helios, opens a TCP connection to port **1700**, closes it, and saves the result with `cos_helios_speaker_save_v1`. Eight units are probed at a time. A connect that finishes is `ok`. A refusal, a 6 second timeout, or anything else is saved as `refused`, `timeout`, or `unreachable`. No bytes are written on that socket.

A second path, `action: "read"`, is for a signed-in Owner or IT account. It returns `cos_helios_speakers_v1`: the latest row per unit, including the stored public address. Nothing in the repo calls this path. The Cameras tab merged the same afternoon (PR #684) does not.

The first scheduled run was 2026-12-03 16:52:00 UTC (10:52 AM CT). pg_cron reported success. The function answered HTTP 200: 11 checked, 10 connected, 11 saved. A call at 16:45:54 UTC, a minute after the function was created, saved the same 11 before the cron existed. The table then held 22 rows, 11 units, 20 connections and 2 timeouts. Rows older than 8 days are deleted on each save.

## What it touches

| Object | Access |
| --- | --- |
| `cron.job` id 21 `cos-helios-speaker-check` | calls the edge function |
| Edge function `cos-helios-speaker-check` v1 | TCP probe and the read |
| `public.camera_devices` | read: Helios units with a public address, not deactivated, organization not `root` |
| `public.cos_helios_speaker_targets_v1()` | read targets. service_role |
| `public.cos_helios_speaker_save_v1(jsonb)` | insert, then delete rows older than 8 days. service_role |
| `public.cos_helios_speakers_v1()` | latest row per unit. service_role |
| `app_private.helios_speaker_checks` | the only table written. Owner-only grants, RLS off. Not exposed by PostgREST |
| `verify_camera_health_cron_secret` | existing check, unchanged |
| Vault name `camera_health_cron_secret` | read by the cron command. Shared with the camera sweep |

It does not write `camera_inventory_audit`, so the sweep allow-list is unchanged. It does not change `equipment_master` or `camera_devices`.

The only address in the captured source is the private speaker address already named in the Helios prep checklist (last octet `.17`). No public address and no IMEI was copied.

## Device login

**It does not log in.** There is no username, password, or request sent to a speaker, a camera, or an Avigilon Sniper.

It does open a TCP connection to each Helios unit's public address on port 1700 and then closes it. The function comment calls that port the speaker. Targets are `unit_key ilike 'helios%'` only, so a Sniper is not probed. Ports 1743 and 1754, and the speaker's own ports 81 and 554, are not checked.

## Undo (not run)

Stop the schedule first. Then remove the function, then the SQL. Leave the vault secret in place.

```sql
select cron.unschedule('cos-helios-speaker-check');
```

`cron.unschedule(21)` is the same job only while it is still job 21.

```bash
supabase functions delete cos-helios-speaker-check --project-ref goqrnolcvqnirjmzaeyk
```

```sql
drop function if exists public.cos_helios_speakers_v1();
drop function if exists public.cos_helios_speaker_targets_v1();
drop function if exists public.cos_helios_speaker_save_v1(jsonb);
drop table if exists app_private.helios_speaker_checks;
```

Dropping the table removes the saved checks and the id sequence.
