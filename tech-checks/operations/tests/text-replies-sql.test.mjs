// The text replies SQL record (docs/db-changes/20261224_text_replies.sql) runs on a blank PostgreSQL: browsers are locked
// out, the signing secret lives in the vault, a number is matched only to open holidays it was asked about, a reply is
// taken once, floods stop, and what needs the Owner is told apart from what COS handled.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261224_text_replies.sql', import.meta.url), 'utf8');
const sends = readFileSync(new URL('../../docs/db-changes/20261223_text_blast.sql', import.meta.url), 'utf8');   // the sends table this record reads
const H = c => c.repeat(64), TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';
// A stand-in for Supabase Vault and the holiday tables this record reads.
const BEFORE = `create role anon; create role authenticated; create role service_role; create schema app_private; create schema vault;
  create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text);
  create view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
  create function vault.create_secret(new_secret text, new_name text, new_description text) returns uuid language sql as $$ insert into vault.secrets (name, secret) values (new_name, new_secret) returning id $$;
  create function vault.update_secret(secret_id uuid, new_secret text) returns void language sql as $$ update vault.secrets set secret = new_secret where id = secret_id $$;
  create table public.holiday_calendar (label text primary key, name text not null, status text not null, practice boolean not null default false, answer_by date not null, end_local timestamp not null);
  create table public.holiday_form_sends (holiday_label text, site_label text, status text not null default 'sent', answer_token text);`;

test('the replies record installs, locks out browsers and keeps the secret in the vault', async () => {
  const db = new PGlite();
  await db.exec(BEFORE);
  await db.exec(sends);
  await db.exec(sql);
  await db.exec(sql);   // running it twice changes nothing
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];

  for (const t of ['text_reply_settings', 'text_reply_asks', 'text_replies']) {
    const r = await one(`select c.relrowsecurity as rls, (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
      has_table_privilege('anon', c.oid, 'select') as anon, has_table_privilege('authenticated', c.oid, 'select') as auth from pg_class c where c.oid = 'app_private.${t}'::regclass`);
    assert.deepEqual(r, {rls: true, policies: 0, anon: false, auth: false}, t);
  }
  for (const f of ['cos_text_reply_settings_v1()', 'cos_text_reply_settings_set_v1(boolean,text,text,text,text)', 'cos_text_reply_secret_v1()', 'cos_text_reply_asks_v1(jsonb)', 'cos_text_reply_open_v1(text)',
    'cos_text_reply_claim_v1(text,text,text,text,text)', 'cos_text_reply_finish_v1(bigint,text,text,text,text,text,text)', 'cos_text_replies_v1()', 'cos_text_reply_handle_v1(bigint,text)', 'cos_text_reply_confirm_v1(bigint,text)']) {
    const r = await one(`select has_function_privilege('anon', 'public.${f}', 'execute') as anon, has_function_privilege('authenticated', 'public.${f}', 'execute') as auth, has_function_privilege('service_role', 'public.${f}', 'execute') as svc`);
    assert.deepEqual(r, {anon: false, auth: false, svc: true}, f);
  }

  // Off until turned on, and turning on needs real ids and a long secret.
  let s = (await one('select public.cos_text_reply_settings_v1() as s')).s;
  assert.equal(s.enabled, false); assert.equal(s.open, 0);
  const set = async (...a) => (await one('select public.cos_text_reply_settings_set_v1($1,$2,$3,$4,$5) as r', a)).r;
  assert.equal((await set(true, 'abc', '5620703441190912', 'x'.repeat(64), 'O')).ok, false, 'an id that is not a number');
  assert.equal((await set(true, '6183653394612224', '5620703441190912', 'short', 'O')).ok, false, 'a short secret');
  assert.equal((await one('select public.cos_text_reply_secret_v1() as k')).k, null);
  assert.equal((await set(true, '6183653394612224', '5620703441190912', 'x'.repeat(64), ' Synthetic Owner ')).ok, true);
  s = (await one('select public.cos_text_reply_settings_v1() as s')).s;
  assert.equal(s.enabled, true); assert.equal(s.webhook_id, '6183653394612224'); assert.equal(s.subscription_id, '5620703441190912'); assert.equal(s.on_by, 'Synthetic Owner'); assert.equal(s.proven_at, null);
  assert.equal((await one('select public.cos_text_reply_secret_v1() as k')).k, 'x'.repeat(64));
  // Turning it on again replaces the secret (one row in the vault, never two).
  assert.equal((await set(true, '7', '8', 'y'.repeat(64), 'O')).ok, true);
  assert.equal((await one('select public.cos_text_reply_secret_v1() as k')).k, 'y'.repeat(64));
  assert.equal((await one('select count(*)::int as n from vault.secrets')).n, 1);
  // No table of this record holds the secret.
  assert.equal((await one(`select count(*)::int as n from information_schema.columns where table_schema = 'app_private' and table_name like 'text_repl%' and column_name ilike '%secret%'`)).n, 0);
});

test('a number is matched only to open holidays it was asked about, and a reply is taken once', async () => {
  const db = new PGlite();
  await db.exec(BEFORE);
  await db.exec(sends);
  await db.exec(sql);
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];
  await db.exec(`insert into public.holiday_calendar values ('memorial_day_2027', 'Memorial Day', 'approved', false, current_date + 5, now() + interval '10 days'),
      ('old_day_2026', 'Old Day', 'approved', false, current_date - 20, now() - interval '10 days'), ('draft_day_2027', 'Draft Day', 'planned', false, current_date + 5, now() + interval '10 days'),
      ('cancelled_2027', 'Cancelled', 'cancelled', false, current_date + 5, now() + interval '10 days');
    insert into public.holiday_form_sends values ('memorial_day_2027', 'ACE Spring', 'sent', '${TOKEN}'), ('memorial_day_2027', 'ACE Tomball', 'removed', '${TOKEN}2'), ('memorial_day_2027', 'No Token', 'sent', null),
      ('old_day_2026', 'ACE Spring', 'sent', '${TOKEN}3'), ('draft_day_2027', 'ACE Spring', 'ready', '${TOKEN}4'), ('cancelled_2027', 'ACE Spring', 'sent', '${TOKEN}5');`);
  const asks = async rows => (await one('select public.cos_text_reply_asks_v1($1::jsonb) as n', [JSON.stringify(rows)])).n;
  const row = (label, site, extra = {}) => ({hash: H('a'), last4: '0142', name: ' Pat Lee ', label, site, sites: 1, practice: false, ...extra});
  assert.equal(await asks([row('memorial_day_2027', 'ACE Spring'), row('memorial_day_2027', 'ACE Tomball'), row('memorial_day_2027', 'No Token'), row('old_day_2026', 'ACE Spring'),
    row('draft_day_2027', 'ACE Spring'), row('cancelled_2027', 'ACE Spring'), {hash: 'nope', last4: '0142', label: 'memorial_day_2027', site: 'X'}, row('Bad Label!', 'X'), row('memorial_day_2027', ''),
    row('memorial_day_2027', 'ACE Spring', {sites: 'lots'})]), 7, 'bad rows are left out, good ones kept');
  // Only the approved holiday that is not over, and only a site still on its list with a link.
  let open = (await one('select public.cos_text_reply_open_v1($1) as o', [H('a')])).o;
  assert.equal(open.length, 1);
  assert.deepEqual({label: open[0].label, holiday: open[0].holiday, site: open[0].site, person: open[0].person, sites: open[0].sites, practice: open[0].practice, token: open[0].token},
    {label: 'memorial_day_2027', holiday: 'Memorial Day', site: 'ACE Spring', person: 'Pat Lee', sites: 1, practice: false, token: TOKEN});
  assert.match(open[0].answer_by, /^\d{4}-\d{2}-\d{2}$/);
  assert.deepEqual((await one('select public.cos_text_reply_open_v1($1) as o', [H('b')])).o, [], 'a number COS never asked');
  // A reminder to the same person about the same site is one row, refreshed.
  assert.equal(await asks([row('memorial_day_2027', 'ACE Spring', {sites: 3})]), 1);
  assert.equal((await one(`select count(*)::int as n from app_private.text_reply_asks where holiday_label = 'memorial_day_2027' and site_label = 'ACE Spring'`)).n, 1);
  open = (await one('select public.cos_text_reply_open_v1($1) as o', [H('a')])).o;
  assert.equal(open[0].sites, 3);

  const claim = async (event, hash, body) => (await one('select public.cos_text_reply_claim_v1($1,$2,$3,$4,$5) as id', [event, hash, '0142', '7600', body])).id;
  // A number COS never texted is not a reply to COS: nothing is kept. One it texted from Text customers is.
  assert.equal(await claim('0900', H('9'), 'lunch?'), null);
  assert.equal((await one('select count(*)::int as n from app_private.text_replies')).n, 0);
  await db.exec(`insert into app_private.text_sends (request_id, phone_hash, last4, template, state, actor, actor_name) values
    ('00000000-0000-4000-8000-000000000001', '${H('c')}', '0103', 'tech_on_way', 'sent', '00000000-0000-4000-8000-000000000007', 'O'),
    ('00000000-0000-4000-8000-000000000001', '${H('d')}', '0104', 'tech_on_way', 'sent', '00000000-0000-4000-8000-000000000007', 'O'),
    ('00000000-0000-4000-8000-000000000001', '${H('e')}', '0105', 'tech_on_way', 'sent', '00000000-0000-4000-8000-000000000007', 'O'),
    ('00000000-0000-4000-8000-000000000001', '${H('f')}', '0106', 'tech_on_way', 'sent', '00000000-0000-4000-8000-000000000007', 'O');
    insert into app_private.text_sends (request_id, phone_hash, last4, template, state, actor, actor_name, created_at) values
    ('00000000-0000-4000-8000-000000000002', '${H('8')}', '0108', 'tech_on_way', 'sent', '00000000-0000-4000-8000-000000000007', 'O', now() - interval '40 days');`);
  assert.equal(await claim('0901', H('8'), 'hello'), null, 'texted 40 days ago: no longer a reply');
  const first = await claim('1001', H('a'), '1');
  assert.ok(first > 0);
  assert.equal(await claim('1001', H('a'), '1'), null, 'Dialpad sent the same event twice');
  assert.equal(await claim('', H('a'), '1'), null);
  assert.equal(await claim('1002', 'nope', '1'), null);
  let s = (await one('select public.cos_text_reply_settings_v1() as s')).s;
  assert.ok(s.proven_at, 'a reply with words proves the words arrive'); assert.equal(s.wordless_at, null);
  const bare = await claim('1003', H('c'), null);
  s = (await one('select public.cos_text_reply_settings_v1() as s')).s;
  assert.ok(s.wordless_at, 'a reply without words is noticed');

  const finish = async (id, kind, choice = '', result = '') => (await one('select public.cos_text_reply_finish_v1($1,$2,$3,$4,$5,$6,$7) as ok', [id, kind, 'Pat Lee', 'memorial_day_2027', 'ACE Spring', choice, result])).ok;
  assert.equal(await finish(first, 'made_up'), false);
  assert.equal(await finish(first, 'answer', 'closed', '24-hour monitoring.'), true);
  assert.equal(await finish(first, 'late'), false, 'a finished reply is not finished twice');
  assert.equal(await finish(bare, 'wordless', '', 'No words.'), true);
  assert.equal((await one('select public.cos_text_reply_confirm_v1($1,$2) as ok', [first, 'sent'])).ok, true);
  assert.equal((await one('select public.cos_text_reply_confirm_v1($1,$2) as ok', [first, 'maybe'])).ok, false);
  const odd = await claim('1004', H('a'), 'we close at noon friday');
  assert.equal(await finish(odd, 'unclear', '', 'Could not read it.'), true);

  // The Owner's list: what needs reading apart from what COS handled.
  let list = (await one('select public.cos_text_replies_v1() as r')).r;
  assert.deepEqual(list.open.map(r => r.kind).sort(), ['unclear', 'wordless']);
  assert.deepEqual(list.done.map(r => r.kind), ['answer']);
  assert.equal(list.settings.open, 2);
  const mine = list.open.find(r => r.kind === 'unclear');
  assert.deepEqual({last4: mine.last4, person: mine.person, words: mine.words, holiday: mine.holiday, site: mine.site}, {last4: '0142', person: 'Pat Lee', words: 'we close at noon friday', holiday: 'Memorial Day', site: 'ACE Spring'});
  assert.equal(list.done[0].confirm, 'sent'); assert.equal(list.done[0].choice, 'closed');
  assert.ok(!JSON.stringify(list).includes(TOKEN), 'the answer link never reaches a screen');
  assert.ok(!JSON.stringify(list).includes(H('a')), 'nor the number\u2019s hash');
  assert.equal((await one('select public.cos_text_reply_handle_v1($1,$2) as ok', [mine.id, ' Synthetic Owner '])).ok, true);
  assert.equal((await one('select public.cos_text_reply_handle_v1($1,$2) as ok', [mine.id, 'O'])).ok, false, 'once');
  list = (await one('select public.cos_text_replies_v1() as r')).r;
  assert.equal(list.settings.open, 1);
  assert.equal(list.done.find(r => r.id === mine.id).handled_by, 'Synthetic Owner');

  // A reply left unfinished (the function died mid-way) shows up for the Owner after five minutes, not before.
  const stuck = await claim('1005', H('d'), '1');
  assert.equal((await one('select public.cos_text_reply_settings_v1() as s')).s.open, 1);
  await db.query(`update app_private.text_replies set received_at = now() - interval '6 minutes' where id = $1`, [stuck]);
  assert.equal((await one('select public.cos_text_reply_settings_v1() as s')).s.open, 2);

  // One number cannot flood the list: twenty a day, then nothing more is taken.
  for (let i = 0; i < 25; i += 1) await claim('flood' + i, H('e'), 'x');
  assert.equal((await one(`select count(*)::int as n from app_private.text_replies where phone_hash = $1`, [H('e')])).n, 20);
  // Words are kept thirty days; the next reply clears older ones.
  await db.query(`update app_private.text_replies set received_at = now() - interval '31 days' where id = $1`, [first]);
  await claim('2001', H('f'), '2');
  assert.equal((await one('select count(*)::int as n from app_private.text_replies where id = $1', [first])).n, 0);
  // Turning reply reading off forgets the Dialpad ids and that words were proven.
  assert.equal((await one('select public.cos_text_reply_settings_set_v1(false, null, null, null, $1) as r', ['O'])).r.ok, true);
  s = (await one('select public.cos_text_reply_settings_v1() as s')).s;
  assert.equal(s.enabled, false); assert.equal(s.webhook_id, null); assert.equal(s.proven_at, null);
});
