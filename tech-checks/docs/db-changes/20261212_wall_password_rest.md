# 2026-12-12 — Video wall: a refused login rests 6 hours

Applied live 12 Dec 2026 ~2:00 PM CT (Tech Check, migration `cos_wall_targets_password_rest`), on James's
"Find a way to get me results" after SPOTTER 222 and SPOTTER 268 (recorders) began refusing COS's password at
11:46 AM. The wall retried every 30 min with up to three passwords, which can keep a recorder's account locked.

Change: `public.cos_wall_targets_v1` (md5-guarded anchored edit, 662f3716… → 1e8ef325…). In the run's due time,
a camera whose last wall error mentions the password now waits 6 hours (was 25 minutes for an online field camera).
A single-camera call (`p_camera`, the Desk and "Take a new picture") is unchanged.

Rollback (restores the 25-minute retry):

```sql
do $do$ declare d text := pg_get_functiondef('public.cos_wall_targets_v1(integer,bigint)'::regprocedure); begin
  execute regexp_replace(d, $r$case when w\.error ilike '%password%' then interval '6 hours'[^\n]*\n\s*when$r$, 'case when'); end $do$;
```
