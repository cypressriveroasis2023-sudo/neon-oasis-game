# Abel Cervantes removed from COS (2026-12-03, ~23:15 UTC)

James: "abel doesnt work here anymore so he needs to be removed from the program."

## Applied (Operations `tughscoxralhofrckvxy`)

```sql
update public.user_profiles set active=false, updated_at=now()
 where user_id='7b3b8561-5dc1-46ff-8cdd-129ce2a2afb8' and display_name='Abel Cervantes';
update auth.users set banned_until='2999-12-31'::timestamptz
 where id='7b3b8561-5dc1-46ff-8cdd-129ce2a2afb8' and email='acervantes@cameronsite.com';
```

Nothing deleted: his one visit assignment (completed, Oct 6), 9 audit events, role row and truck check stay as history.
He had never signed in. Checked before: no open work tied to him.

Tech Check (`goqrnolcvqnirjmzaeyk`) has no profile, auth user, truck slot, extra unit, handoff, return or move for him.

After: the Team page shows 4 active profiles (Josh Mireles, Teddy Hopper, Test IT, Victor Garcia).

## Rollback

```sql
update public.user_profiles set active=true, updated_at=now() where user_id='7b3b8561-5dc1-46ff-8cdd-129ce2a2afb8';
update auth.users set banned_until=null where id='7b3b8561-5dc1-46ff-8cdd-129ce2a2afb8';
```
