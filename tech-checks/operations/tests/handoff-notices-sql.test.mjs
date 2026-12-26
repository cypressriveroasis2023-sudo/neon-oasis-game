import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

// James, 26 Dec 2026: "C" = a notification in the app as soon as a unit is sent, and a text if nobody opens it in
// 15 minutes. The file runs on a blank PostgreSQL whose tables carry the live column names.
const josh = '00000000-0000-4000-8000-0000000000a1', teddy = '00000000-0000-4000-8000-0000000000b1',
  victor = '00000000-0000-4000-8000-0000000000b2', james = '00000000-0000-4000-8000-0000000000c1';
const file = readFileSync(new URL('../../database-maintenance/techcheck-handoff-notices-v1.sql', import.meta.url), 'utf8');
let db;

before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema app_private;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
    create type public.app_role as enum ('pending','it','service','owner');
    create table public.profiles(user_id uuid primary key, role public.app_role, active boolean default true, archived_at timestamptz, full_name text);
    create table public.notification_preferences(user_id uuid primary key, returned_units boolean, equipment_ready_service boolean, browser_notifications boolean);
    create table public.push_subscriptions(id uuid primary key default gen_random_uuid(), user_id uuid, endpoint text, p256dh text, auth text, enabled boolean default true);
    create table public.app_notifications(id uuid primary key default gen_random_uuid(), recipient_user_id uuid, kind text, title text, body text);
    -- the live two, word for word where it matters
    create function public.notification_enabled(p_user_id uuid, p_kind text) returns boolean language sql security definer set search_path to 'public' as $f$
      select case p_kind
        when 'returned_unit' then coalesce((select returned_units from notification_preferences where user_id = p_user_id), true)
        when 'equipment_ready_service' then coalesce((select equipment_ready_service from notification_preferences where user_id = p_user_id), true)
        else true end $f$;
    create function public.enqueue_app_notification(p_recipient uuid, p_kind text, p_title text, p_body text, p_assignment_id uuid default null, p_ticket_no text default null, p_unit_tag text default null)
      returns void language plpgsql security definer set search_path to 'public' as $f$
      begin if public.notification_enabled(p_recipient, p_kind) then insert into app_notifications(recipient_user_id, kind, title, body) values (p_recipient, p_kind, p_title, p_body); end if; end $f$;
    create table app_private.techcheck_transfers(id uuid primary key, it_actor uuid, service_actor uuid, it_name text, service_name text, manifest jsonb,
      state text, revision integer default 1, created_at timestamptz default now(), updated_at timestamptz default now(), purpose text);
    create table app_private.techcheck_ticketfree_returns_v1(id uuid primary key, service_tech_id uuid, service_tech_name text, family text, unit_tag text, state text);
    create table app_private.truck_moves(id uuid primary key, from_tech uuid, from_name text, to_tech uuid, to_name text, equipment_type text, unit_tag text, state text);
    grant usage on schema auth, app_private, public to authenticated, service_role; grant execute on function auth.uid() to authenticated;
  `);
  for (const id of [josh, teddy, victor, james]) await db.query('insert into auth.users values ($1)', [id]);
  await db.query(`insert into public.profiles values ($1,'service',true,null,'Josh Mireles'), ($2,'it',true,null,'Teddy Hopper'),
    ($3,'it',true,null,'Victor Garcia'), ($4,'owner',true,null,'James Martin')`, [josh, teddy, victor, james]);
  await db.query(`insert into public.push_subscriptions(user_id, endpoint, p256dh, auth) values ($1,'https://push.example/josh','k','a')`, [josh]);
  await db.exec(file);
  await db.exec(file); // running it twice changes nothing
});
after(async () => db?.close());

async function as(who, fn) {
  await db.exec('reset role'); await db.query("select set_config('test.actor',$1,false)", [who]); await db.exec('set role authenticated');
  try { return await fn(); } finally { await db.exec('reset role'); }
}
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const take = async () => { await db.exec('set role service_role'); try { return (await one('select public.techcheck_notices_take_v1() r')).r; } finally { await db.exec('reset role'); } };
const textHours = async () => (await one("select extract(hour from (now() at time zone 'America/Chicago')) between 6 and 20 ok")).ok;
const age = (minutes) => db.query(`update app_private.techcheck_notices set created_at = now() - make_interval(mins => $1)`, [minutes]);
async function handoff(state = 'awaiting_service') {
  const id = randomUUID();
  await db.query(`insert into app_private.techcheck_transfers(id, it_actor, service_actor, it_name, service_name, manifest, state, purpose)
    values ($1,$2,$3,'Teddy Hopper','Josh Mireles',$4,$5,'installation')`, [id, teddy, josh, JSON.stringify([{family: 'Sniper', unit_tag: '1'}, {family: 'Ranger', unit_tag: '008'}]), state]);
  return id;
}

test('IT sends Josh a unit: one notice for Josh, a line in his inbox, and one push with his phone on it', async () => {
  await db.exec('delete from app_private.techcheck_notices; delete from public.app_notifications');
  const id = await handoff();
  const n = await one('select * from app_private.techcheck_notices where ref_id = $1', [id]);
  assert.equal(n.recipient, josh);
  assert.equal(n.kind, 'handoff');
  assert.equal(n.title, 'IT sent you Sniper 001, Ranger 008');
  assert.match(n.body, /^Teddy sent you Sniper 001, Ranger 008\. Open Tech Check and tap Receive a unit/);
  assert.equal((await one('select count(*)::int c from public.app_notifications where recipient_user_id = $1', [josh])).c, 1);
  assert.equal((await one('select public.techcheck_notices_pending_v1() p')).p, true);
  const first = await take();
  assert.equal(first.pushes.length, 1);
  assert.equal(first.pushes[0].allowed, true);
  assert.deepEqual(first.pushes[0].targets.map(t => t.endpoint), ['https://push.example/josh']);
  assert.equal(first.texts.length, 0, 'no text before 15 minutes');
  const again = await take();
  assert.equal(again.pushes.length, 0, 'a push is taken once');
});

test('a handoff saved straight to accepted, or a draft, sends nothing; signing closes the notice', async () => {
  await db.exec('delete from app_private.techcheck_notices');
  await handoff('accepted');
  await handoff('draft');
  assert.equal((await one('select count(*)::int c from app_private.techcheck_notices')).c, 0);
  const id = await handoff();
  await db.query("update app_private.techcheck_transfers set state = 'accepted' where id = $1", [id]);
  assert.ok((await one('select closed_at from app_private.techcheck_notices where ref_id = $1', [id])).closed_at);
  await age(20);
  assert.equal((await take()).texts.length, 0, 'a signed handoff is never texted');
});

test('no answer in 15 minutes: one text to the saved number, in the day hours only', async () => {
  await db.exec('delete from app_private.techcheck_notices; delete from app_private.techcheck_tech_phones');
  await handoff();
  await take(); // the push
  await age(20);
  assert.equal((await take()).texts.length, 0, 'no number saved, no text');
  assert.deepEqual(await as(josh, async () => (await one("select public.techcheck_my_phone_set_v1('(832) 555-0142') r")).r), {saved: true, last4: '0142'});
  const due = await take();
  if (await textHours()) {
    assert.equal(due.texts.length, 1);
    assert.equal(due.texts[0].phone, '+18325550142');
    assert.equal(due.texts[0].first, 'Josh');
    assert.equal((await take()).texts.length, 0, 'one text per notice');
  } else assert.equal(due.texts.length, 0, 'no texts at night');
});

test('Josh opened Tech Check: no text follows', async () => {
  await db.exec('delete from app_private.techcheck_notices');
  await handoff();
  await take();
  assert.equal(await as(josh, async () => (await one('select public.techcheck_notice_seen_v1() n')).n), 1);
  await age(20);
  assert.equal((await take()).texts.length, 0);
  assert.equal((await one('select public.techcheck_notices_pending_v1() p')).p, false);
});

test('a return goes to every IT tech; once one has it on screen the other is not texted', async () => {
  await db.exec('delete from app_private.techcheck_notices');
  const id = randomUUID();
  await db.query(`insert into app_private.techcheck_ticketfree_returns_v1 values ($1,$2,'Josh Mireles','Spotter','268','waiting_it')`, [id, josh]);
  const rows = (await db.query('select recipient, body from app_private.techcheck_notices where ref_id = $1 order by recipient', [id])).rows;
  assert.deepEqual(rows.map(r => r.recipient), [teddy, victor]);
  assert.match(rows[0].body, /^Josh sent back Spotter 268\. Open Tech Check and tap Check in a return\./);
  await as(teddy, () => db.query('select public.techcheck_notice_seen_v1()'));
  assert.equal((await one('select count(*)::int c from app_private.techcheck_notices where ref_id = $1 and seen_at is null', [id])).c, 0);
  await db.query("update app_private.techcheck_ticketfree_returns_v1 set state = 'checked_in' where id = $1", [id]);
  assert.equal((await one('select count(*)::int c from app_private.techcheck_notices where ref_id = $1 and closed_at is null', [id])).c, 0);
});

test('a truck-to-truck move tells the tech receiving it', async () => {
  await db.exec('delete from app_private.techcheck_notices');
  const id = randomUUID();
  await db.query(`insert into app_private.truck_moves values ($1,$2,'Alonzo Parker',$3,'Josh Mireles','Solar Spotter','12','waiting')`, [id, james, josh]);
  const n = await one('select recipient, title from app_private.techcheck_notices where ref_id = $1', [id]);
  assert.deepEqual(n, {recipient: josh, title: 'Alonzo is giving you Solar Spotter 012'});
});

test('turned-off alerts are honoured for the push; the inbox follows the same setting', async () => {
  await db.exec('delete from app_private.techcheck_notices; delete from public.app_notifications');
  await db.query('insert into public.notification_preferences values ($1, true, false, true)', [josh]);
  await handoff();
  assert.equal((await one('select count(*)::int c from public.app_notifications')).c, 0);
  assert.equal((await take()).pushes[0].allowed, false);
  await db.query('delete from public.notification_preferences');
});

test('numbers: only a real US cell is kept, only the last four come back, only the Owner sets someone else', async () => {
  await assert.rejects(as(josh, () => db.query("select public.techcheck_my_phone_set_v1('555-1234')")), /10-digit/);
  assert.deepEqual(await as(josh, async () => (await one('select public.techcheck_my_phone_v1() r')).r), {saved: true, last4: '0142'});
  await assert.rejects(as(teddy, () => db.query("select public.techcheck_tech_phone_set_v1($1,'2815550100')", [josh])), /Only the Owner/);
  assert.deepEqual(await as(james, async () => (await one("select public.techcheck_tech_phone_set_v1($1,'1-281-555-0100') r", [victor])).r), {saved: true, last4: '0100'});
  await assert.rejects(as(james, () => db.query("select public.techcheck_tech_phone_set_v1($1,'2815550100')", [james])), /not an active/);
  assert.deepEqual(await as(josh, async () => (await one("select public.techcheck_my_phone_set_v1('') r")).r), {saved: false, last4: null});
  await assert.rejects(as(josh, () => db.query('select public.techcheck_notices_take_v1()')), /permission denied/);
});

test('a broken row never stops the handoff', async () => {
  await db.exec('delete from app_private.techcheck_notices');
  const id = randomUUID();
  // a recipient who is not a user: the notice is skipped, the handoff is saved
  await db.query(`insert into app_private.techcheck_transfers(id, service_actor, it_name, manifest, state) values ($1, $2, 'Teddy', '"not a list"', 'awaiting_service')`, [id, randomUUID()]);
  assert.equal((await one('select count(*)::int c from app_private.techcheck_transfers where id = $1', [id])).c, 1);
  assert.equal((await one('select count(*)::int c from app_private.techcheck_notices')).c, 0);
});
