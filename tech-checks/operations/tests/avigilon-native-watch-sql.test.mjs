import test from 'node:test';
import {readFileSync} from 'node:fs';
test('Avigilon exact outage and unknown events persist, notify once, and recover distinctly',async()=>{

const {PGlite}=await import('@electric-sql/pglite');
const assert=(await import('node:assert/strict')).default;
const db=new PGlite();
await db.exec("\ncreate schema app_private; create schema storage;\ncreate role anon; create role authenticated; create role service_role;\ncreate table public.camera_devices(id bigint primary key,unit_key text,device_name text,device_model text,device_type text,source text,activation_state text,monitoring_enabled bool,do_not_use bool,public_ip inet,mhelp_product_id text,connection_revision bigint,public_ip_mapped_at timestamptz,monitoring_profile text);\ncreate table app_private.cos_mhelp_unit_link(unit_key text,mhelp_product_id text,linked_at timestamptz);\ncreate table app_private.cos_mhelp_field_list(mhelp_product_id text,placement text,lifecycle text,hold_reason text,refreshed_at timestamptz);\ncreate table app_private.cos_pulse_scope(held text[]); insert into app_private.cos_pulse_scope values('{}');\ncreate table public.camera_health_current(camera_device_id bigint primary key,overall_status text,checked_at timestamptz,first_failed_at timestamptz,last_recovered_at timestamptz,confirmed_outage bool,port_status jsonb,consecutive_failures integer);\ncreate table public.profiles(user_id uuid primary key,active bool,role text); insert into public.profiles values('11111111-1111-1111-1111-111111111111',true,'owner'),('22222222-2222-2222-2222-222222222222',true,'it'),('33333333-3333-3333-3333-333333333333',true,'service');\ncreate table public.app_notifications(id uuid primary key default gen_random_uuid(),recipient_user_id uuid,kind text,title text,body text,unit_tag text,created_at timestamptz);\ncreate table storage.objects(bucket_id text,name text,updated_at timestamptz);\ninsert into public.camera_devices values\n(1,'SNIPER 001','Sniper 001','Sniper','Sniper','2026_unit_tracker','active',true,false,'192.0.2.1','1001',1,now()-interval '10 days','sniper'),\n(2,'SNIPER 002','Sniper 002','Sniper','Sniper','2026_unit_tracker','active',true,false,'192.0.2.2','1002',1,now()-interval '10 days','sniper'),\n(3,'SNIPER 003','Sniper 003','Sniper','Sniper','2026_unit_tracker','active',true,false,'192.0.2.3','1003',1,now()-interval '10 days','sniper'),\n(4,'SNIPER 004','Sniper 004','Sniper','Sniper','2026_unit_tracker','active',true,false,'192.0.2.4','1004',1,now()-interval '10 days','sniper');\ninsert into app_private.cos_mhelp_unit_link select unit_key,mhelp_product_id,now()-interval '10 days' from public.camera_devices;\ninsert into app_private.cos_mhelp_field_list select mhelp_product_id,case when id=3 then 'SHOP' else 'FIELD' end,'UNFLAGGED',null,now() from public.camera_devices;\ninsert into public.camera_health_current select d.id,'online',now(),null,null,false,jsonb_build_object('_connection',jsonb_build_object('revision','1','ip',host(public_ip),'status','online')),0 from public.camera_devices d;\n");
await db.exec(readFileSync(new URL('../../docs/db-changes/20261225_cos_av_watch_v1.sql',import.meta.url),'utf8'));
const q=async(s)=>(await db.query(s)).rows;
const count=async(s)=>Number((await q(s))[0].n);
await db.exec("update app_private.cos_av_watch_gate_v1 set mode='shadow'");
const initialSweep=(await q("select app_private.cos_av_watch_collect_v1(null) as result"))[0].result;
assert.equal(initialSweep.eligible,3);
assert.equal(initialSweep.exactAnswered,3);
assert.equal(initialSweep.unknown,0);
assert.equal(initialSweep.coverageEmpty,false);
assert.equal(await count("select count(*) n from app_private.cos_av_watch_events_v1 where kind='snapshot_evidence_gap'"),3);
assert.equal(await count("select count(*) n from public.app_notifications"),0);
await db.exec("update app_private.cos_av_watch_gate_v1 set mode='active',activated_at=now()-interval '1 hour'");
const change=async(id,status,first,confirmed,rev=1)=>db.exec("update public.camera_health_current set overall_status='"+status+"', checked_at=now(), first_failed_at="+first+", confirmed_outage="+confirmed+",consecutive_failures="+(status==='offline'?2:0)+", port_status=jsonb_build_object('_connection',jsonb_build_object('revision','"+rev+"','ip','192.0.2."+id+"','status','"+status+"')) where camera_device_id="+id);
await change(1,'offline',"now()-interval '10 minutes'",true);
assert.equal(await count("select count(*) n from app_private.cos_av_watch_events_v1 where kind='endpoint_outage'"),1);
assert.equal(await count("select count(*) n from public.app_notifications"),2);
await db.exec("update public.camera_health_current set consecutive_failures=3 where camera_device_id=1");
await q("select app_private.cos_av_watch_collect_v1(null)");
assert.equal(await count("select count(*) n from public.app_notifications"),2);
await change(2,'offline',"now()-interval '10 minutes'",false);
await change(3,'offline',"now()-interval '10 minutes'",true);
await change(4,'offline',"now()-interval '10 minutes'",true,9);
assert.equal(await count("select count(*) n from app_private.cos_av_watch_events_v1 where kind='endpoint_outage'"),1);
await db.exec("update public.camera_health_current set overall_status='online',checked_at=now(),last_recovered_at=now(),confirmed_outage=false,consecutive_failures=0,port_status=jsonb_build_object('_connection',jsonb_build_object('revision','1','ip','192.0.2.1','status','online')) where camera_device_id=1");
assert.equal(await count("select count(*) n from app_private.cos_av_watch_events_v1 where kind='endpoint_outage' and resolved_at is not null"),1);
assert.equal(await count("select count(*) n from public.app_notifications"),4);
await change(1,'offline',"now()-interval '1 second'",true);
assert.equal(await count("select count(*) n from app_private.cos_av_watch_events_v1 where kind='endpoint_outage'"),2);
assert.equal(await count("select count(*) n from public.app_notifications"),6);
await q("select app_private.cos_av_watch_collect_v1(null)");
assert.equal(await count("select count(*) n from public.app_notifications"),10); // unknown for 2 and 4; neither outage
await q("select app_private.cos_av_watch_collect_v1(null)");
assert.equal(await count("select count(*) n from public.app_notifications"),10);
assert.equal(await count("select count(*) n from app_private.cos_av_watch_events_v1 where kind='endpoint_unknown' and resolved_at is null"),2);
assert.equal(await count("select count(*) n from app_private.cos_av_watch_notices_v1 v join public.app_notifications n on n.id=v.app_notification_id"),10);
// A collector failure must not suppress the legacy outage transition or roll back health.
await change(2,'online','null',false);
const beforeFallback=await count("select count(*) n from public.app_notifications");
await db.exec("create or replace function app_private.cos_av_notice_v1(p_event bigint,p_kind text) returns void language plpgsql as $$ begin raise exception 'synthetic notice failure'; end $$");
await change(2,'offline',"now()-interval '1 second'",true);
assert.equal(await count("select count(*) n from public.camera_health_current where camera_device_id=2 and overall_status='offline'"),1);
assert.equal(await count("select count(*) n from public.app_notifications"),beforeFallback+2);
await db.exec("update app_private.cos_mhelp_field_list set placement='SHOP'");
const emptySweep=(await q("select app_private.cos_av_watch_collect_v1(null) as result"))[0].result;
assert.equal(emptySweep.eligible,0);
assert.equal(emptySweep.coverageEmpty,true);
console.log('PASS: exact Field scope; non-confirmed/stale/mismatched/Shop excluded; owner+IT notification dedup; recovery distinct; next outage; shadow baseline and unknown separate');
await db.close();

});
