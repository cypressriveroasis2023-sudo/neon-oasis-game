# Match Watchful: unused warning-slot defaults

## Cause and change

A warning day can contain populated enabled periods alongside disabled or
`24:00:00-24:00:00` placeholder periods. Placeholder audio metadata may retain
different factory values. The matcher compared every slot and selected slot zero,
so inert defaults could block an otherwise unambiguous schedule update.

Choose the template from the populated, enabled slots already used to calculate
observed coverage. Require all such active profiles to agree. When no populated
enabled period exists, continue requiring every stored candidate to agree; do not
invent a clip, volume or warning count. Validate every slot before this selection.

Matching periods remain unchanged. Genuinely different active settings remain
held for review. Root light/sound switches, other actions and all retained fields
continue through original-page backup and exact observed readback checks.

## Verification

Pure regressions cover a real active profile after slot zero, one or two active
periods, numeric/boolean/string flags, differing inactive defaults, genuinely
different active profiles, ambiguous all-off plans and malformed inactive slots.
An actual-handler regression previews and applies a representative mixed-slot
fixture, preserves switches and audio settings, saves the exact baseline and
requires actual readback. Run the focused camera schedule workflow before release.

No frontend, database, inventory, cron or Watchful settings change. Deployment
alone does not change any device schedule. Production checks are read-only;
private device readings are kept outside this public record.

## Deployment and rollback

Deploy the existing Tech Check `cos-match-watchful` with its reviewed four files
and unchanged authorization configuration. The runtime change is only in
`match.ts`; retain the Central-zone correction from PR #800.

Rollback: redeploy all four function files from
`1808870fa1477f6c10228a8c13c2bba66f7e8741` (version 6 source).
Previously completed user changes remain recoverable through their existing Undo
backups and are not automatically altered by a code rollback.
