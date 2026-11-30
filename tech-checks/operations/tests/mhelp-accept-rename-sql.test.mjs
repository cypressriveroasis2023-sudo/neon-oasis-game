import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

// Applies database-maintenance/mhelp-accept-rename-v1.sql to a disposable PGlite
// that carries the live cos_mhelp_inventory_baseline() text (read 2026-11-29)
// over minimal stand-ins for the tables it reads.
const file=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const LIVE=file('./fixtures/cos-mhelp-inventory-baseline-live-20261129.sql');
const SQL=file('../../database-maintenance/mhelp-accept-rename-v1.sql');
const AT='2026-11-28T15:04:36.0353094+00:00';
const rec=(id,name,extra={})=>({productId:id,unitNumber:name,lifecycle:'UNFLAGGED',placement:'FIELD',binding:null,holdReason:'api_equipment_label_changed',sourceDates:{apiUpdatedAt:AT},...extra});
const SETUP=`
do $$begin create role anon; exception when duplicate_object then null; end$$;
do $$begin create role authenticated; exception when duplicate_object then null; end$$;
do $$begin create role service_role; exception when duplicate_object then null; end$$;
create schema cos_mhelp_placement_private; create schema cos_sheets_placement_private; create schema cos_operational_private; create schema app_private;
create table cos_mhelp_placement_private.upload_batches(source_sha256 text,payload_sha256 text,receipt jsonb,records jsonb,admitted_at timestamptz default now());
create table cos_mhelp_placement_private.upload_control(singleton boolean,active_sha256 text);
create table cos_mhelp_placement_private.links(equipment_id text,tracker_id uuid,native_unit_id uuid,baseline_guard text,observed_at timestamptz,observation jsonb);
create function cos_mhelp_placement_private.upload_snapshot() returns jsonb language sql as $f$ select jsonb_build_object('sourceSha256',c.active_sha256,'records',b.records) from cos_mhelp_placement_private.upload_control c join cos_mhelp_placement_private.upload_batches b on b.source_sha256=c.active_sha256 $f$;
create function cos_mhelp_placement_private.guard(uuid,uuid) returns text language sql as $f$ select null::text $f$;
create table cos_sheets_placement_private.refresh_requests(equipment_id text,requested_at timestamptz);
create table cos_sheets_placement_private.bindings(equipment_id text,pending_cells jsonb);
create table cos_operational_private.current_placements(product_id text);
create table public.equipment_units(id uuid,organization_id uuid,unit_number text,status text);
create table app_private.cos_geocode_sources(native_unit_id uuid,tracker_id uuid);
create table app_private.cos_archived_representations(archived_tracker_id uuid,canonical_tracker_id uuid);
create table app_private.vision_tracker_locations(id uuid,organization_id uuid,unit_number text,family text,source_name text,imported_at timestamptz,source_verified_at timestamptz);
create table public.vision_vigilant_unit_matches(id uuid,organization_id uuid,equipment_unit_id uuid,vigilant_device_id uuid,camera_key text,match_method text,confidence numeric);
create table public.vision_vigilant_devices(id uuid,organization_id uuid,external_device_id text,device_name text,device_type text,source text);
create function app_private.cos_owner_identity_snapshot_value(uuid) returns jsonb language sql as $f$ select '{}'::jsonb $f$;
`;
async function db(records){
 const pg=new PGlite();await pg.exec(SETUP);await pg.exec(LIVE);
 await pg.query(`insert into cos_mhelp_placement_private.upload_batches(source_sha256,records) values('a',$1)`,[JSON.stringify(records)]);
 await pg.exec(`insert into cos_mhelp_placement_private.upload_control values(true,'a')`);
 return pg;
}
const one=async(pg,q,p=[])=>(await pg.query(q,p)).rows[0];
const accept=(pg,id,label,by='James (in chat)')=>one(pg,`select public.cos_mhelp_accept_rename_v1($1,$2,$3) v`,[id,label,by]).then(r=>r.v);
const baseline=pg=>one(pg,`select public.cos_mhelp_inventory_baseline() v`).then(r=>r.v);

test('applies over the exact live baseline, keeps its output and adds only accepted renames',async()=>{
 const pg=await db([rec('1832148','Sniper 318')]);
 const before=await baseline(pg);
 await pg.exec(SQL);
 const after=await baseline(pg);
 assert.deepEqual(after.acceptedLabelChanges,[]);
 const {acceptedLabelChanges,...rest}=after;assert.deepEqual(rest,before);
 assert.equal((await one(pg,`select count(*)::int n from cos_mhelp_placement_private.function_backups`)).n,1);
 const r=await accept(pg,'1832148','Sniper  318 ');
 assert.equal(r.ok,true);assert.equal(r.label,'Sniper 318');assert.equal(r.apiUpdatedAt,AT);
 assert.deepEqual((await baseline(pg)).acceptedLabelChanges,[{productId:'1832148',label:'Sniper 318',apiUpdatedAt:AT}]);
});

test('refuses anything that is not a current, in-use rename hold with the same name',async()=>{
 const pg=await db([rec('1','Sniper 318'),rec('2','Sniper 244 - DO NOT USE',{lifecycle:'DO_NOT_USE'}),rec('3','Spotter 1',{holdReason:null}),rec('4','Spotter 2',{sourceDates:{}})]);
 await pg.exec(SQL);
 assert.equal((await accept(pg,'1','Sniper 319')).reason,'name_differs');
 assert.equal((await accept(pg,'2','Sniper 244 - DO NOT USE')).reason,'not_in_use');
 assert.equal((await accept(pg,'3','Spotter 1')).reason,'not_held_for_rename');
 assert.equal((await accept(pg,'4','Spotter 2')).reason,'no_mhelp_edit_time');
 assert.equal((await accept(pg,'9','X')).reason,'product_not_in_active_upload');
 assert.equal((await accept(pg,'1','Sniper 318',' ')).reason,'who_accepted_required');
 assert.equal((await one(pg,`select count(*)::int n from cos_mhelp_placement_private.accepted_label_changes`)).n,0);
});

test('acceptances are append-only, latest wins, and only service_role may accept',async()=>{
 const pg=await db([rec('1','Sniper 318')]);await pg.exec(SQL);
 await accept(pg,'1','Sniper 318');await accept(pg,'1','Sniper 318');
 assert.equal((await baseline(pg)).acceptedLabelChanges.length,1);
 await assert.rejects(pg.exec(`delete from cos_mhelp_placement_private.accepted_label_changes`),/append-only/);
 await assert.rejects(pg.exec(`update cos_mhelp_placement_private.accepted_label_changes set label='x'`),/append-only/);
 const grants=(await pg.query(`select grantee from information_schema.routine_privileges where routine_name='cos_mhelp_accept_rename_v1'`)).rows.map(r=>r.grantee);
 assert.ok(grants.includes('service_role'));for(const g of ['anon','authenticated','PUBLIC'])assert.ok(!grants.includes(g),g);
});

test('refuses to edit a baseline that no longer matches the live text',async()=>{
 const pg=await db([rec('1','Sniper 318')]);
 await pg.exec(`create or replace function public.cos_mhelp_inventory_baseline() returns jsonb language sql as $f$ select '{}'::jsonb $f$`);
 await assert.rejects(pg.exec(SQL),/changed/);await pg.exec('rollback');
 assert.equal((await one(pg,`select to_regclass('cos_mhelp_placement_private.accepted_label_changes') t`)).t,null);
});
