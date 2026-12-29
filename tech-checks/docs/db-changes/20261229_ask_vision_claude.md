# Ask Vision on Claude, and its count follows the Board (29 Dec 2026)

Tech Check (`goqrnolcvqnirjmzaeyk`). James: "Okay let's try it out", then "a" to fixing the count.

Applied by hand:

```sql
create table if not exists public.cos_ai_switch(feature text primary key, enabled boolean not null default false, updated_at timestamptz not null default now());
alter table public.cos_ai_switch enable row level security;
revoke all on public.cos_ai_switch from anon, authenticated;
insert into public.cos_ai_switch(feature) values ('ask_vision'),('morning_summary'),('reply_check'),('tech_check_review') on conflict do nothing;
update public.cos_ai_switch set enabled=true where feature='ask_vision';
```

Turn Claude off: `update public.cos_ai_switch set enabled=false where feature='ask_vision';`
Rollback of the table: `drop table public.cos_ai_switch;`

Edge secret `ANTHROPIC_API_KEY` was added by James (30-day expiry, about 28 Jan 2027).
`cos-ask-vision` is a loader pinned to a commit. Rollback: a loader of
`39f19fb742b267f50d3d00fb038f7c480b48565b` `index.ts` alone.
`cos-claude-check` is a retired stub (410) from the key test.
