# Text a tech from COS (30 Dec 2026)

James Martin, 30 Dec 2026 11:36 AM CT: "He needs to get texted when ever we need to do it and we need to be able to text the
techs also so they are getting what we need".

Applied live on Tech Check `goqrnolcvqnirjmzaeyk` as migration `cos_tech_text_v1`; text in
`tech-checks/database-maintenance/cos-tech-text-v1.sql`. Edge function `cos-tech-text` v1 deployed from
`tech-checks/supabase/functions/cos-tech-text/index.ts` (repo = deployed, verify_jwt off: it checks the caller's own sign-in).

- `app_private.tech_texts` (RLS on, no policy): who sent, to whom, when, last four digits, length and Dialpad's answer.
  **No message words and no whole number.**
- `public.cos_tech_text_people_v1(actor)`, `cos_tech_text_claim_v1(actor, to, chars)`, `cos_tech_text_finish_v1(id, status)`:
  service_role only. Only an active Owner or IT account may send; recipients are active IT and Service accounts with a phone
  in `app_private.techcheck_tech_phones` (the numbers the handoff notices already use), never the sender, never a Test
  account. At most 40 texts an hour from one sender.
- The function names recipients by account id; a phone number is never taken from the request. Sent from the office line
  (`COS_TEXT_FROM` or +1 281 517 7600) as "COS: <words> - <sender's first name>". A timeout is saved as `unknown` and never
  sent again by itself. Any hour (James: "whenever we need").
- No cron, no audit action, no existing object changed.

Checked: an owner read lists Alonzo, Josh, Teddy and Victor (all with a phone); a Service account reads nothing; a claim in a
rolled-back trial returned the right name and sender; no sign-in and a made-up token both answer 401. No text was sent at
release.

Screens (PR): `operations/src/techText.ts` (one sheet: pick techs, ready-made messages, type, send, "Sent lately"),
**Text a tech** on the Manager tab header and in a box on the Shelf tab (with **Text Victor about the shelf**, filled in with
what is short), and a **Text a tech** tile on the manager's phone after Shelf stock.

Rollback:

```sql
drop function public.cos_tech_text_finish_v1(uuid, text), public.cos_tech_text_claim_v1(uuid, uuid, integer),
  public.cos_tech_text_people_v1(uuid), app_private.cos_tech_text_actor_v1(uuid);
drop table app_private.tech_texts;
```
and replace `cos-tech-text` with a 410 stub; revert the screen merge.
