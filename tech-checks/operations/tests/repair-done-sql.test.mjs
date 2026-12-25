import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

// "Fixed. Back on the shelf." (James, 24 Dec 2026: a perfect flow back and forth.) A unit IT checked in with a Problem had
// no way back to the Check Out list. The file is run on a blank PostgreSQL whose tables carry the live column names,
// left the way the live check-in functions leave them.
const josh = '00000000-0000-4000-8000-0000000000a1', teddy = '00000000-0000-4000-8000-0000000000b1', james = '00000000-0000-4000-8000-0000000000c1';
const file = readFileSync(new URL('../../database-maintenance/techcheck-repair-done-v1.sql', import.meta.url), 'utf8');
let db;

before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema app_private;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
    create type public.app_role as enum ('pending','it','service','owner');
    create table public.profiles(user_id uuid primary key, role public.app_role, active boolean default true, archived_at timestamptz, full_name text, username text);
    create table public.equipment_master(equipment_key text primary key, unit_tag text not null, canonical_family text not null, workflow_type text, tracker_state text);
    create table public.unit_registry(unit_key text primary key, unit_tag text, equipment_type text, lifecycle_status text, current_holder_id uuid,
      current_holder_name text, current_site text, last_event text, updated_at timestamptz default now());
    create table public.unit_returns(id uuid primary key default gen_random_uuid(), equipment_type text, unit_tag text, status text);
    create table app_private.techcheck_transfers(id uuid primary key, it_actor uuid, service_actor uuid, it_name text, service_name text, manifest jsonb,
      state text, revision integer default 1, created_at timestamptz default now(), updated_at timestamptz default now(), purpose text);
    create table app_private.techcheck_transfer_reservations(equipment_key text primary key, transfer_id uuid);
    create table app_private.techcheck_transfer_events(id uuid primary key default gen_random_uuid(), transfer_id uuid, actor_id uuid, actor_name text, kind text,
      request jsonb, snapshot jsonb, photos jsonb, signed_at timestamptz default now());
    create table app_private.techcheck_ticketfree_returns_v1(id uuid primary key, service_tech_id uuid, service_tech_name text, returned_key text, family text,
      unit_tag text, state text, registry_key text, received_at timestamptz, it_tech_id uuid, it_tech_name text, checks jsonb, intake_notes text, revision integer default 1);
    -- the live actor check, word for word
    create function app_private.techcheck_ticketfree_actor_v1() returns public.profiles language plpgsql stable security definer set search_path='' as $f$
declare p public.profiles%rowtype;
begin
 select * into p from public.profiles where user_id=auth.uid() and active and archived_at is null and role::text in ('service','it','owner');
 if not found then raise exception 'Sign in with an active Service, IT or Owner account.' using errcode='42501';end if;
 return p;
end $f$;
    grant usage on schema auth, app_private, public to authenticated; grant execute on function auth.uid() to authenticated;
    grant execute on function app_private.techcheck_ticketfree_actor_v1() to authenticated;
  `);
  await db.query(`insert into public.profiles values ($1,'service',true,null,'Josh Mireles','josh'), ($2,'it',true,null,'Teddy Hopper','teddy'), ($3,'owner',true,null,'James Martin','james')`, [josh, teddy, james]);
  for (const [family, tag] of [['Sniper', '329'], ['Sniper', '330'], ['Ranger', '008'], ['Spotter', '268']])
    await db.query("insert into public.equipment_master values($1,$2,$3,$3,'shop')", [family.toLowerCase() + ':' + tag, tag, family]);
  await db.exec(file);
  await db.exec(file); // running it twice changes nothing
});
after(async () => db?.close());

async function as(who, fn) {
  await db.exec('reset role'); await db.query("select set_config('test.actor',$1,false)", [who]); await db.exec('set role authenticated');
  try { return await fn(); } finally { await db.exec('reset role'); }
}
const repairs = who => as(who, async () => (await db.query('select public.techcheck_repairs_v1() r')).rows[0].r);
const fixed = (who, key, notes, request = randomUUID()) => as(who, async () => (await db.query('select public.techcheck_repair_done_v1($1,$2,$3) r', [request, key, notes])).rows[0].r);
// a signed handoff that IT checked in with a failed check, the way the live check-in leaves it
async function handoffInRepair(keys, failedKey, note) {
  const id = randomUUID();
  await db.query("insert into app_private.techcheck_transfers(id,it_actor,service_actor,it_name,service_name,manifest,state,purpose) values($1,$2,$3,'Teddy Hopper','Josh Mireles',$4,'returned_repair','installation')",
    [id, teddy, josh, JSON.stringify(keys.map(k => ({equipment_key: k, family: k.split(':')[0], unit_tag: k.split(':')[1]})))]);
  for (const k of keys) await db.query('insert into app_private.techcheck_transfer_reservations values($1,$2)', [k, id]);
  const pass = {physical_condition_ok: true, accessories_ok: true, batteries_ok: true, sd_cards_ok: true, electronics_ok: true, power_functions_ok: true};
  await db.query("insert into app_private.techcheck_transfer_events(transfer_id,actor_id,actor_name,kind,snapshot) values($1,$2,'Teddy Hopper','return',$3)",
    [id, teddy, JSON.stringify({notes: note, checks: Object.fromEntries(keys.map(k => [k, k === failedKey ? {...pass, power_functions_ok: false} : pass]))})]);
  return id;
}

test('only IT and the Owner can see the repair shelf or put a unit back; nobody reads the table directly', async () => {
  await assert.rejects(repairs(josh), /Only IT or the Owner can see the repair shelf/);
  await assert.rejects(fixed(josh, 'sniper:329', 'Fixed it'), /Only IT or the Owner can put a repaired unit back/);
  assert.deepEqual(await repairs(teddy), {open: [], done: []});
  assert.deepEqual(await repairs(james), {open: [], done: []});
  await assert.rejects(as(teddy, () => db.query('select * from app_private.techcheck_repairs_done_v1')), /permission denied/);
  const {rows: [grant]} = await db.query(`select has_function_privilege('anon','public.techcheck_repair_done_v1(uuid,text,text)','execute') anon,
    has_function_privilege('authenticated','public.techcheck_repair_done_v1(uuid,text,text)','execute') signed_in,
    has_function_privilege('authenticated','app_private.techcheck_repairs_open_v1()','execute') inner_read`);
  assert.deepEqual(grant, {anon: false, signed_in: true, inner_read: false});
});

test('a handoff checked in with a failed check: listed with what failed, then back on the shelf with a note', async () => {
  const id = await handoffInRepair(['sniper:329'], 'sniper:329', 'Will not power on from 120V.');
  await db.query("insert into public.unit_registry(unit_key,unit_tag,equipment_type,lifecycle_status,current_holder_id,current_holder_name) values('329','329','Sniper','assigned_to_tech',$1,'Josh Mireles')", [josh]);
  const {open} = await repairs(teddy);
  assert.equal(open.length, 1);
  assert.deepEqual({...open[0], since: null}, {equipment_key: 'sniper:329', family: 'Sniper', unit_tag: '329', source: 'handoff', source_id: id, since: null,
    checked_in_by: 'Teddy Hopper', came_from: 'Josh Mireles', problem: 'Will not power on from 120V.', failed: ['power_functions_ok']});
  // a note saying what was fixed is required
  await assert.rejects(fixed(teddy, 'sniper:329', '   '), /Say what was fixed/);
  await assert.rejects(fixed(teddy, 'sniper:329', 'x'.repeat(2001)), /under 2000 characters/);
  assert.equal((await db.query('select count(*)::int n from app_private.techcheck_transfer_reservations')).rows[0].n, 1);
  const request = randomUUID();
  assert.deepEqual(await fixed(teddy, 'sniper:329', ' Replaced the power supply. ', request), {equipment_key: 'sniper:329', state: 'shelf', released: 1});
  // the hold is gone, the registry no longer has it under the Service tech, and the handoff record itself is untouched
  assert.equal((await db.query('select count(*)::int n from app_private.techcheck_transfer_reservations')).rows[0].n, 0);
  const {rows: [reg]} = await db.query("select lifecycle_status,current_holder_id,current_holder_name,last_event from public.unit_registry where unit_key='329'");
  assert.deepEqual(reg, {lifecycle_status: 'shop_inventory', current_holder_id: null, current_holder_name: null, last_event: 'Repaired and put back on the shelf by Teddy Hopper'});
  assert.equal((await db.query('select state from app_private.techcheck_transfers where id=$1', [id])).rows[0].state, 'returned_repair');
  const after = await repairs(james);
  assert.deepEqual(after.open, []);
  assert.equal(after.done.length, 1);
  assert.deepEqual({...after.done[0], fixed_at: null}, {equipment_key: 'sniper:329', family: 'Sniper', unit_tag: '329', source: 'handoff', fixed_at: null,
    fixed_by_name: 'Teddy Hopper', notes: 'Replaced the power supply.', problem: 'Will not power on from 120V.'});
  // a lost answer can be sent again; the same request cannot carry something else; a second tap finds nothing to do
  assert.deepEqual(await fixed(teddy, 'sniper:329', 'Replaced the power supply.', request), {equipment_key: 'sniper:329', state: 'shelf', replayed: true});
  await assert.rejects(fixed(teddy, 'sniper:329', 'Something else', request), /already used for different information/);
  await assert.rejects(fixed(james, 'sniper:329', 'Replaced the power supply.', request), /already used for different information/);
  await assert.rejects(fixed(teddy, 'sniper:329', 'Again'), /Sniper 329 is not waiting on a repair/);
});

test('two units on one handoff: each goes back on its own, and a unit that passed is listed with nothing failed', async () => {
  await handoffInRepair(['sniper:330', 'ranger:008'], 'ranger:008', 'Ranger mast is bent.');
  const {open} = await repairs(teddy);
  assert.deepEqual(open.map(o => [o.equipment_key, o.failed]).sort(), [['ranger:008', ['power_functions_ok']], ['sniper:330', []]]);
  assert.deepEqual(await fixed(james, 'sniper:330', 'Nothing wrong with this one.'), {equipment_key: 'sniper:330', state: 'shelf', released: 1});
  assert.deepEqual((await db.query('select equipment_key from app_private.techcheck_transfer_reservations')).rows, [{equipment_key: 'ranger:008'}]);
  assert.deepEqual((await repairs(teddy)).open.map(o => o.equipment_key), ['ranger:008']);
  assert.equal((await fixed(teddy, 'ranger:008', 'Straightened the mast.')).released, 1);
  assert.deepEqual((await repairs(teddy)).open, []);
});

test('a unit Service brought back and IT checked in as Needs repair: maintenance until IT puts it back', async () => {
  const id = randomUUID();
  await db.query("insert into public.unit_registry(unit_key,unit_tag,equipment_type,lifecycle_status,last_event) values('268','268','Spotter','maintenance','Physically checked in by Teddy Hopper')");
  await db.query(`insert into app_private.techcheck_ticketfree_returns_v1(id,service_tech_id,service_tech_name,returned_key,family,unit_tag,state,registry_key,received_at,it_tech_id,it_tech_name,checks,intake_notes,revision)
    values($1,$2,'Josh Mireles','spotter:268','Spotter','268','repair','268',now(),$3,'Teddy Hopper',$4,'Camera 2 has no picture.',2)`,
    [id, josh, teddy, JSON.stringify({physical_condition_ok: true, accessories_ok: true, batteries_ok: true, sd_cards_ok: false, electronics_ok: false, power_functions_ok: true})]);
  const {open} = await repairs(teddy);
  assert.equal(open.length, 1);
  assert.deepEqual([open[0].source, open[0].source_id, open[0].came_from, open[0].problem, open[0].failed], ['return', id, 'Josh Mireles', 'Camera 2 has no picture.', ['electronics_ok', 'sd_cards_ok']]);
  // an older return the Owner still holds open stops it, in plain words
  const old = (await db.query("insert into public.unit_returns(equipment_type,unit_tag,status) values('Spotter','268','needs_replacement') returning id")).rows[0].id;
  await assert.rejects(fixed(teddy, 'spotter:268', 'Swapped camera 2.'), /Spotter 268 still has an older return open\. James closes that one/);
  await db.query("update public.unit_returns set status='completed' where id=$1", [old]);
  assert.deepEqual(await fixed(teddy, 'spotter:268', 'Swapped camera 2 and the SD card.'), {equipment_key: 'spotter:268', state: 'shelf', released: 1});
  assert.equal((await db.query("select lifecycle_status from public.unit_registry where unit_key='268'")).rows[0].lifecycle_status, 'shop_inventory');
  // the return record is not edited; it simply is not waiting any more
  assert.deepEqual((await db.query('select state,revision from app_private.techcheck_ticketfree_returns_v1 where id=$1', [id])).rows[0], {state: 'repair', revision: 2});
  assert.deepEqual((await repairs(teddy)).open, []);
  await assert.rejects(fixed(teddy, 'spotter:268', 'Again'), /Spotter 268 is not waiting on a repair/);
});

test('a unit the Owner already moved back to the shelf is not listed, and a made-up unit is refused', async () => {
  const id = randomUUID();
  await db.query("insert into public.equipment_master values('spotter:261','261','Spotter','Spotter','shop')");
  await db.query("insert into public.unit_registry(unit_key,unit_tag,equipment_type,lifecycle_status) values('261','261','Spotter','shop_inventory')");
  await db.query("insert into app_private.techcheck_ticketfree_returns_v1(id,service_tech_name,returned_key,family,unit_tag,state,registry_key,received_at,it_tech_name,checks,intake_notes) values($1,'Josh Mireles','spotter:261','Spotter','261','repair','261',now(),'Teddy Hopper','{}','Old one')", [id]);
  assert.deepEqual((await repairs(teddy)).open, []);
  await assert.rejects(fixed(teddy, 'spotter:261', 'Fixed'), /Spotter 261 is not waiting on a repair/);
  await assert.rejects(fixed(teddy, 'sniper:999', 'Fixed'), /not on the equipment list/);
  await assert.rejects(fixed(teddy, '  ', 'Fixed'), /Choose the unit you fixed/);
});
