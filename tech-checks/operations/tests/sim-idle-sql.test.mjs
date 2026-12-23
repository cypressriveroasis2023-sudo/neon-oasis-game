// The Idle SIMs SQL record (docs/db-changes/20261223_sim_idle.sql) runs on a blank PostgreSQL with stand-in tables:
// browsers are locked out, only routers dark 14 days or more are listed, placement follows mHelp, InHand's own last
// connection wins, and a Keep is saved, read back and removed.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261223_sim_idle.sql', import.meta.url), 'utf8');
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const S = n => 'RF30' + String(n).padStart(11, '0');

test('the idle SIM record installs, locks out browsers and lists only what it can vouch for', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema app_private; create schema inhand_private;
    create table inhand_private.pull_runs (id bigserial primary key, started_at timestamptz, ok boolean);
    create table inhand_private.router_watch (serial text primary key, unit_key text, status text, since timestamptz, offline_pulls int, seen_online boolean, updated_at timestamptz);
    create table inhand_private.signal_history (serial text, unit_key text, at timestamptz, rsrp numeric, level smallint, online boolean);
    create table inhand_private.unmatched_routers (serial text primary key, name text, model text, online boolean, last_seen timestamptz, observed_at timestamptz);
    create table app_private.cos_mhelp_unit_link (unit_key text, mhelp_product_id bigint, decided_by text);
    create table app_private.cos_mhelp_field_list (mhelp_product_id text primary key, unit_number text, placement text, lifecycle text, category text, customer text, source_address text, hold_reason text, placement_observed_at timestamptz);
    create table app_private.vendor_requests (id uuid primary key, kind text, unit_name text, state text, sent_at timestamptz);
    create table app_private.sim_drawer (sim_number text primary key, carrier text, status text, added_at timestamptz);
    create table public.camera_devices (id bigserial primary key, unit_key text, mhelp_product_id text, activation_state text);
    create table public.camera_inventory_audit (id bigserial primary key, action text, unit_key text, created_at timestamptz);
    create table public.camera_unit_routers (id bigserial primary key, unit_key text, router_model text, router_type text, inhand_serial text, inhand_carrier text,
      current_status text, status_source text, status_observed_at timestamptz, last_online_at timestamptz, created_at timestamptz);

    insert into inhand_private.pull_runs (started_at, ok) values (now() - interval '40 minutes', true), (now() - interval '10 minutes', true), (now() - interval '1 minute', false);
    -- One row per case. Every dark router was offline in the newest pull.
    insert into public.camera_unit_routers (unit_key, router_model, router_type, inhand_serial, inhand_carrier, current_status, status_source, status_observed_at, last_online_at, created_at) values
      ('SPOTTER 101', 'InHand IR300', null, '${S(101)}', 'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', null, '2026-09-22'),
      ('SPOTTER 102', 'InHand IR300', null, ' ${S(102).toLowerCase()} ', 'T-Mobile', 'offline', 'InHand live pull', now() - interval '10 minutes', now() - interval '40 days', '2026-09-22'),
      ('SPOTTER 103', 'InHand IR300', null, '${S(103)}', 'Verizon',  'offline', 'InHand live pull', now() - interval '10 minutes', now() - interval '18 days', '2026-09-22'),
      ('SPOTTER 104', 'InHand IR300', null, '${S(104)}', 'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', now() - interval '5 days', '2026-09-22'),
      ('SPOTTER 105', 'InHand IR300', null, '${S(105)}', 'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', null, '2026-09-22'),
      ('SPOTTER 106', 'InHand IR300', null, '${S(106)}', 'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', null, '2026-09-22'),
      ('SPOTTER 107', 'InHand IR300', null, '${S(107)}', 'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', null, '2026-09-22'),
      ('SPOTTER 098', 'InHand IR300', null, '${S(98)}',  'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', null, '2026-09-22'),
      ('SPOTTER 108', 'InHand IR300', null, '${S(108)}', 'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', null, '2026-09-22'),
      ('SPOTTER 109', 'InHand IR300', null, '${S(109)}', 'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', null, '2026-09-22'),
      ('SPOTTER 110', 'InHand IR300', null, '${S(110)}', 'AT&T',     'online',  'InHand live pull', now() - interval '10 minutes', now() - interval '3 days', '2026-09-22'),
      ('SPOTTER 111', 'InHand IR300', null, '${S(111)}', 'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', null, '2026-09-22'),
      ('SPOTTER 112', 'InHand IR300', null, '${S(112)}', 'AT&T',     'offline', 'InHand live pull', now() - interval '10 minutes', null, '2026-09-22'),
      ('RANGER 001',  'MoFi 5500',    'mofi', null,      null,       null,      null, null, null, '2026-11-17'),
      ('RANGER 002',  null,           null,   null,      null,       'unknown', 'InHand portal export', null, null, '2026-11-17');
    insert into inhand_private.router_watch (serial, unit_key, status, since, seen_online) values
      ('${S(101)}', 'SPOTTER 101', 'offline', null, false),                              -- never online since the watch began
      ('${S(102)}', 'SPOTTER 102', 'offline', now() - interval '20 days', true),          -- went dark at a known pull
      ('${S(103)}', 'SPOTTER 103', 'offline', null, false),                              -- InHand's last connection is newer than the watch start
      ('${S(104)}', 'SPOTTER 104', 'offline', null, false),                              -- connected 5 days ago between pulls: not idle
      ('${S(105)}', 'SPOTTER 105', 'offline', now() - interval '6 days', true),           -- dark under 14 days
      ('${S(106)}', 'SPOTTER 106', 'offline', now() - interval '22 days', true),          -- in the field
      ('${S(107)}', 'SPOTTER 107', 'offline', null, false),                              -- mHelp record on hold
      ('${S(98)}',  'SPOTTER 098', 'offline', null, false),                              -- not on mHelp
      ('${S(108)}', 'SPOTTER 108', 'offline', null, false),                              -- linked 3 days ago: COS cannot vouch for 14 days
      ('${S(109)}', 'SPOTTER 109', 'offline', null, false),                              -- online in the saved signal history
      ('${S(110)}', 'SPOTTER 110', 'online',  now() - interval '3 days', true),
      ('${S(111)}', 'SPOTTER 111', 'offline', null, false),                              -- two mHelp records share its name: no placement by name
      ('${S(112)}', 'SPOTTER 112', 'offline', null, false),                              -- cancel emailed, and kept
      ('RF30WATCHSTART', 'OLD', 'online', now() - interval '27 days', true);              -- the oldest pull the watch remembers
    insert into inhand_private.signal_history (serial, unit_key, at, online) values ('${S(109)}', 'SPOTTER 109', now() - interval '2 days', true), ('${S(101)}', 'SPOTTER 101', now() - interval '2 days', false);
    insert into public.camera_inventory_audit (action, unit_key, created_at) values ('ADD_ROUTER_LINK', 'SPOTTER 108', now() - interval '3 days'), ('rename_device', 'SPOTTER 101', now());
    insert into public.camera_devices (unit_key, mhelp_product_id, activation_state) values
      ('SPOTTER 101', '5101', 'active'), ('SPOTTER 101', '5101', 'active'), ('SPOTTER 102', null, 'active'), ('SPOTTER 106', '5106', 'active'), ('SPOTTER 107', '5107', 'active'), ('SPOTTER 103', '5103', 'deactivated');
    insert into app_private.cos_mhelp_unit_link values ('SPOTTER 103', 5103, 'hand'), ('SPOTTER 112', 5112, 'hand');
    insert into app_private.cos_mhelp_field_list (mhelp_product_id, unit_number, placement, lifecycle, customer, hold_reason, placement_observed_at) values
      ('5101', 'Spotter 101', 'SHOP', 'UNFLAGGED', 'Cameras OnSite', null, now() - interval '1 hour'),
      ('5102', 'SPOTTER-102', 'SHOP', 'UNFLAGGED', 'Cameras OnSite', null, now() - interval '1 hour'),      -- found by name: letters and digits only
      ('5103', 'Spotter 103', 'SHOP', 'UNFLAGGED', 'Cameras OnSite', null, now() - interval '1 hour'),
      ('5106', 'Spotter 106', 'FIELD', 'UNFLAGGED', ' Synthetic Yard ', null, now() - interval '1 hour'),
      ('5107', 'Spotter 107', 'SHOP', 'UNFLAGGED', 'Cameras OnSite', 'api_equipment_label_changed', now() - interval '1 hour'),
      ('5108', 'Spotter 108', 'SHOP', 'UNFLAGGED', 'Cameras OnSite', null, now() - interval '1 hour'),
      ('6111', 'Spotter 111', 'SHOP', 'UNFLAGGED', 'Cameras OnSite', null, now() - interval '1 hour'),
      ('6112', 'SPOTTER 111', 'FIELD', 'UNFLAGGED', 'Somewhere', null, now() - interval '1 hour'),
      ('5112', 'Spotter 112', 'SHOP', 'UNFLAGGED', 'Cameras OnSite', null, now() - interval '1 hour'),
      ('5098', 'Spotter 098', 'SHOP', 'UNFLAGGED', 'Cameras OnSite', null, now() - interval '3 days');   -- an old mHelp read does not place a unit
    insert into app_private.vendor_requests values ('${U(1)}', 'sim_cancel_vendera', 'Spotter 112', 'sent', now() - interval '2 days'),
      ('${U(2)}', 'sim_cancel_simetry', 'Spotter 101', 'failed', null), ('${U(3)}', 'monitor_remove', 'Spotter 102', 'sent', now());
    insert into inhand_private.unmatched_routers values
      ('${S(900)}', '${S(900)}', 'IR300', false, '2024-09-24T19:24:50Z', now() - interval '10 minutes'),
      ('${S(901)}', 'Spotter 016', 'IR300', false, null, now() - interval '10 minutes'),
      ('${S(902)}', 'Live spare', 'IR300', true, now(), now() - interval '10 minutes'),                    -- online
      ('${S(903)}', 'Recent', 'IR300', false, now() - interval '4 days', now() - interval '10 minutes'),  -- dark under 14 days
      ('${S(904)}', 'Left the account', 'IR300', false, '2025-01-01', now() - interval '5 days');         -- not in the newest pull
    insert into app_private.sim_drawer values ('8901000000000000001', 'Smart SIM 2.0', 'in_drawer', '2026-11-25T16:04:32Z'), ('8901000000000000002', ' ', 'in_drawer', '2026-12-01'), ('8901000000000000003', 'Smart SIM 2.0', 'on_truck', '2026-11-25');
  `);
  await db.exec(sql);
  await db.exec(sql);                                              // safe to run twice
  const one = async q => (await db.query(q)).rows[0];
  assert.deepEqual(await one(`select relrowsecurity r, (select count(*) from pg_policy p where p.polrelid = c.oid)::int n from pg_class c where relname = 'sim_idle_keeps'`), {r: true, n: 0});
  for (const f of ['cos_sim_idle_v1()', 'cos_sim_idle_keep_v1(text,boolean,text,uuid,text)'])
    assert.deepEqual(await one(`select has_function_privilege('anon', 'public.${f}', 'execute') a, has_function_privilege('authenticated', 'public.${f}', 'execute') b, has_function_privilege('service_role', 'public.${f}', 'execute') c`), {a: false, b: false, c: true}, f);
  assert.deepEqual(await one(`select has_table_privilege('authenticated', 'app_private.sim_idle_keeps', 'select') a, has_table_privilege('anon', 'app_private.sim_idle_keeps', 'insert') b`), {a: false, b: false});

  const read = async () => (await one(`select public.cos_sim_idle_v1() r`)).r;
  const keep = async (serial, on, actor = `'${U(9)}'`) => (await one(`select public.cos_sim_idle_keep_v1(${serial === null ? 'null' : `'${serial}'`}, ${on}, 'Spotter 101', ${actor}, ' Synthetic Owner ') r`)).r;
  let r = await read();
  const by = Object.fromEntries(r.routers.map(x => [x.unit, x]));
  assert.deepEqual(Object.keys(by).sort(), ['SPOTTER 098', 'SPOTTER 101', 'SPOTTER 102', 'SPOTTER 103', 'SPOTTER 106', 'SPOTTER 107', 'SPOTTER 111', 'SPOTTER 112'],
    'not listed: connected 5 days ago, dark 6 days, linked 3 days ago, online in the history, online now, no InHand serial');
  const days = iso => Math.round((Date.now() - Date.parse(iso)) / 864e5);
  // Never online since the watch began: counted from the watch's oldest pull, and marked "at least".
  assert.equal(days(by['SPOTTER 101'].since), 27); assert.equal(by['SPOTTER 101'].atLeast, true);
  assert.equal(new Date(r.watchSince).getTime(), new Date(by['SPOTTER 101'].since).getTime());
  assert.deepEqual([by['SPOTTER 101'].placement, by['SPOTTER 101'].mhelpName, by['SPOTTER 101'].site, by['SPOTTER 101'].cameras, by['SPOTTER 101'].onMhelp, by['SPOTTER 101'].held], ['SHOP', 'Spotter 101', 'Cameras OnSite', 2, true, false]);
  // A known pull is exact; the serial is matched whatever its case and spacing; mHelp is found by name when no ID is linked.
  assert.equal(days(by['SPOTTER 102'].since), 20); assert.equal(by['SPOTTER 102'].atLeast, false);
  assert.deepEqual([by['SPOTTER 102'].serial, by['SPOTTER 102'].placement, by['SPOTTER 102'].mhelpName, by['SPOTTER 102'].carrier], [S(102), 'SHOP', 'SPOTTER-102', 'T-Mobile']);
  assert.equal(days(by['SPOTTER 102'].inhandLast), 40);
  // InHand's own last connection wins over the watch's start.
  assert.equal(days(by['SPOTTER 103'].since), 18); assert.equal(by['SPOTTER 103'].cameras, 0, 'a deactivated camera is not counted');
  assert.deepEqual([by['SPOTTER 106'].placement, by['SPOTTER 106'].site], ['FIELD', 'Synthetic Yard']);
  // A held mHelp record gives no placement; a name two records share gives none; an old mHelp read gives none.
  assert.deepEqual([by['SPOTTER 107'].placement, by['SPOTTER 107'].held, by['SPOTTER 107'].onMhelp], [undefined, true, true]);
  assert.deepEqual([by['SPOTTER 111'].placement, by['SPOTTER 111'].onMhelp, by['SPOTTER 111'].held], [undefined, true, true], 'two records, one name: a record to check, not a retired unit');
  assert.equal(Math.round((Date.now() - Date.parse(r.mhelpAt)) / 6e4), 60, 'when mHelp\u2019s list was last read');
  assert.deepEqual([by['SPOTTER 098'].placement, by['SPOTTER 098'].onMhelp], [undefined, false]);
  // Only a sent SIM cancellation counts as asked.
  assert.equal(days(by['SPOTTER 112'].askedAt), 2);
  assert.equal(by['SPOTTER 101'].askedAt, undefined); assert.equal(by['SPOTTER 102'].askedAt, undefined);
  assert.deepEqual(r.routers.map(x => x.unit).slice(0, 2).sort(), ['SPOTTER 098', 'SPOTTER 101'].sort().slice(0, 2), 'longest dark first');

  assert.deepEqual(r.unlinked.map(u => [u.serial, u.name, u.lastSeen ? u.lastSeen.slice(0, 10) : null]), [[S(901), 'Spotter 016', null], [S(900), S(900), '2024-09-24']]);
  assert.deepEqual(r.other, {mofi: 1, noSerial: 1, watched: 13, online: 1});
  assert.deepEqual({...r.drawer, oldest: r.drawer.oldest.slice(0, 10)}, {inDrawer: 2, onTruck: 1, total: 3, oldest: '2026-11-25', carriers: {'Smart SIM 2.0': 1, 'Not named': 1}});
  assert.equal(Math.round((Date.now() - Date.parse(r.pullAt)) / 6e4), 10, 'the newest pull that worked');

  // Keep: saved for 90 days, read back on the row, replaced on a second tap, removed on Stop keeping.
  assert.deepEqual(await keep('bad serial', true), {ok: false, error: 'bad_request'});
  assert.deepEqual(await keep(null, true), {ok: false, error: 'bad_request'});
  assert.deepEqual(await keep(S(101), true, 'null'), {ok: false, error: 'bad_request'});
  assert.deepEqual(await keep('RF30NOTAROUTER1', true), {ok: false, error: 'unknown_router'});
  const kept = await keep(' ' + S(101).toLowerCase() + ' ', true);
  assert.deepEqual([kept.ok, kept.serial, kept.kept, Math.round((Date.parse(kept.until) - Date.now()) / 864e5)], [true, S(101), true, 90]);
  assert.equal((await keep(S(101), true)).ok, true);
  assert.equal((await keep(S(900), true)).ok, true, 'a router on no unit can be kept too');
  assert.equal((await one(`select count(*)::int n from app_private.sim_idle_keeps`)).n, 2);
  r = await read();
  const k = r.routers.find(x => x.unit === 'SPOTTER 101');
  assert.deepEqual([k.keptBy, days(k.keptAt), Math.round((Date.parse(k.keptUntil) - Date.now()) / 864e5)], ['Synthetic Owner', 0, 90]);
  assert.equal(r.unlinked.find(u => u.serial === S(900)).keptBy, 'Synthetic Owner');
  assert.equal(r.routers.find(x => x.unit === 'SPOTTER 102').keptAt, undefined);
  // A keep that has run out is no longer read back.
  await db.exec(`update app_private.sim_idle_keeps set until = now() - interval '1 minute' where serial = '${S(900)}'`);
  assert.equal((await read()).unlinked.find(u => u.serial === S(900)).keptAt, undefined);
  assert.deepEqual(await keep(S(101), false), {ok: true, serial: S(101), kept: false});
  assert.equal((await read()).routers.find(x => x.unit === 'SPOTTER 101').keptAt, undefined);

  // When the InHand feed is behind, no router on a unit is listed: COS cannot say it is still dark.
  await db.exec(`update public.camera_unit_routers set status_observed_at = now() - interval '3 hours'; update inhand_private.unmatched_routers set observed_at = now() - interval '3 hours';
    update inhand_private.pull_runs set started_at = started_at - interval '3 hours'`);
  r = await read();
  assert.deepEqual([r.routers.length, r.unlinked.length], [0, 0]);
  assert.equal(Math.round((Date.now() - Date.parse(r.pullAt)) / 6e4), 190);
});
