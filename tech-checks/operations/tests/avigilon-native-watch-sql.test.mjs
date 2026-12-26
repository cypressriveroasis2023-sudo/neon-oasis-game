import test from 'node:test';
import {readFileSync} from 'node:fs';
test('Avigilon shadow events persist, preserve legacy notifications, and recover distinctly',async()=>{

const {PGlite}=await import('@electric-sql/pglite');
const assert=(await import('node:assert/strict')).default;
const db=new PGlite();
await db.exec("\ncreate schema app_private; create schema storage;\ncreate role anon; create role authenticated; create role service_role;\ncreate table public.camera_devices(id bigint primary key,unit_key text,device_name text,device_model text,device_type text,source text,activation_state text,monitoring_enabled bool,do_not_use bool,public_ip inet,mhelp_product_id text,connection_revision bigint,public_ip_mapped_at timestamptz,monitoring_profile text);\ncreate table app_private.cos_mhelp_unit_link(unit_key text,mhelp_product_id text,linked_at timestamptz);\ncreate table app_private.cos_mhelp_field_list(mhelp_product_id text,placement text,lifecycle text,hold_reason text,refreshed_at timestamptz);\ncreate table app_private.cos_pulse_scope(held text[]); insert into app_private.cos_pulse_scope values('{}');\ncreate table public.camera_health_current(camera_device_id bigint primary key,overall_status text,checked_at timestamptz,first_failed_at timestamptz,last_recovered_at timestamptz,confirmed_outage bool,port_status jsonb,consecutive_failures integer);\ncreate table public.profiles(user_id uuid primary key,active bool,role text); insert into public.profiles values('11111111-1111-1111-1111-111111111111',true,'owner'),('22222222-2222-2222-2222-222222222222',true,'it'),('33333333-3333-3333-3333-333333333333',true,'service');\ncreate table public.app_notifications(id uuid primary key default gen_random_uuid(),recipient_user_id uuid,kind text,title text,body text,unit_tag text,created_at timestamptz);\ncreate table storage.objects(bucket_id text,name text,updated_at timestamptz);\ninsert into public.camera_devices values\n(1,'SNIPER 001','Sniper 001','Sniper','Sniper','2026_unit_tracker','active',true,false,'192.0.2.1','1001',1,now()-interval '10 days','sniper'),\n(2,'SNIPER 002','Sniper 002','Sniper','Sniper','2026_unit_tracker','active',true,false,'192.0.2.2','1002',1,now()-interval '10 days','sniper'),\n(3,'SNIPER 003','Sniper 003','Sniper','Sniper','2026_unit_tracker','active',true,false,'192.0.2.3','1003',1,now()-interval '10 days','sniper'),\n(4,'SNIPER 004','Sniper 004','Sniper','Sniper','2026_unit_tracker','active',true,false,'192.0.2.4','1004',1,now()-interval '10 days','sniper');\ninsert into app_private.cos_mhelp_unit_link select unit_key,mhelp_product_id,now()-interval '10 days' from public.camera_devices;\ninsert into app_private.cos_mhelp_field_list select mhelp_product_id,case when id=3 then 'SHOP' else 'FIELD' end,'UNFLAGGED',null,now() from public.camera_devices;\ninsert into public.camera_health_current select d.id,'online',now(),null,null,false,jsonb_build_object('_connection',jsonb_build_object('revision','1','ip',host(public_ip),'status','online')),0 from public.camera_devices d;\n");

// Reproduce the exact production legacy trigger semantics before the independent migration.
// The shadow release must not replace or alter any part of these definitions.
await db.exec(`
create or replace function public.notify_camera_health_change()
returns trigger language plpgsql security definer set search_path='public' as $$
declare n text; u record; src text; prof text; newf int; oldf int; notify_down boolean; notify_up boolean;
begin
 newf := coalesce(new.consecutive_failures,0);
 oldf := case when tg_op='UPDATE' then coalesce(old.consecutive_failures,0) else 0 end;
 select device_name, source, lower(coalesce(monitoring_profile,'')) into n, src, prof from public.camera_devices where id=new.camera_device_id;
 if src='vigilant_control_center' and prof not in ('sniper','camv') then return new; end if;
 notify_down := new.overall_status in ('offline','degraded') and newf >= 2 and oldf < 2;
 notify_up := tg_op='UPDATE' and new.overall_status='online' and old.overall_status in ('offline','degraded') and oldf >= 2;
 if notify_down then
   for u in select user_id from public.profiles where active=true and role in ('owner','it') loop
     insert into public.app_notifications(recipient_user_id,kind,title,body,unit_tag,created_at)
     values(u.user_id,'camera_health','Camera health: '||upper(new.overall_status),coalesce(n,'Camera')||' is '||new.overall_status||' (2 checks in a row)',coalesce(n,'Camera'),now());
   end loop;
 elsif notify_up then
   for u in select user_id from public.profiles where active=true and role in ('owner','it') loop
     insert into public.app_notifications(recipient_user_id,kind,title,body,unit_tag,created_at)
     values(u.user_id,'camera_recovered','Camera recovered',coalesce(n,'Camera')||' is back online',coalesce(n,'Camera'),now());
   end loop;
 end if;
 return new;
end $$;
create trigger camera_health_notify_change after insert or update of overall_status,consecutive_failures on public.camera_health_current for each row execute function public.notify_camera_health_change();
`);
const q=async(s)=>(await db.query(s)).rows;
const count=async(s)=>Number((await q(s))[0].n);
const defs=()=>q("select pg_get_functiondef('public.notify_camera_health_change()'::regprocedure) as f,pg_get_triggerdef(oid) as t from pg_trigger where tgname='camera_health_notify_change'");
const original=await defs();
await db.exec(readFileSync(new URL('../../docs/db-changes/20261225_cos_av_watch_v1.sql',import.meta.url),'utf8'));
assert.deepEqual(await defs(),original);
const all=()=>count("select count(*) n from public.app_notifications");
const receipts=()=>count("select count(*) n from app_private.cos_av_watch_notices_v1");
const events=(kind,extra='')=>count("select count(*) n from app_private.cos_av_watch_events_v1 where kind='"+kind+"' "+extra);
const sweep=async()=>(await q("select app_private.cos_av_watch_collect_v1(null) as result"))[0].result;
const gate=async()=>(await q("select mode,last_sweep_at,last_sweep_result from app_private.cos_av_watch_gate_v1"))[0];
assert.equal((await sweep()).disabled,true);
assert.equal((await gate()).last_sweep_at,null);
await assert.rejects(db.exec("update app_private.cos_av_watch_gate_v1 set mode='active'"),/check constraint/i);
assert.equal((await gate()).mode,'off');
await db.exec("update app_private.cos_av_watch_gate_v1 set mode='shadow'");
const initialSweep=await sweep();
assert.equal(initialSweep.eligible,3);
assert.equal(initialSweep.exactAnswered,3);
assert.equal(initialSweep.unknown,0);
assert.equal(initialSweep.coverageEmpty,false);
assert.deepEqual((await gate()).last_sweep_result,initialSweep);
assert.equal(await events('snapshot_evidence_gap'),3);
assert.equal(await all(),0);
const change=async(id,status,first,confirmed,rev=1)=>db.exec("update public.camera_health_current set overall_status='"+status+"', checked_at=now(), first_failed_at="+first+", confirmed_outage="+confirmed+",consecutive_failures="+(status==='offline'?2:0)+", port_status=jsonb_build_object('_connection',jsonb_build_object('revision','"+rev+"','ip','192.0.2."+id+"','status','"+status+"')) where camera_device_id="+id);
await change(1,'offline',"now()-interval '10 minutes'",true);
assert.equal(await all(),2); // unchanged legacy Owner and IT receipt
assert.equal((await sweep()).exactDown,1);
assert.equal(await events('endpoint_outage'),1);
await db.exec("update public.camera_health_current set consecutive_failures=3 where camera_device_id=1");
await sweep();
assert.equal(await all(),2);
assert.equal(await events('endpoint_outage'),1);
// Unconfirmed, Shop, and changed connection identities may still qualify for legacy transitions.
// The shadow collector neither creates false endpoint events nor suppresses these existing notices.
await change(2,'offline',"now()-interval '10 minutes'",false);
await change(3,'offline',"now()-interval '10 minutes'",true);
await change(4,'offline',"now()-interval '10 minutes'",true,9);
assert.equal(await all(),8);
assert.equal((await sweep()).unknown,2);
assert.equal(await events('endpoint_outage'),1);
assert.equal(await events('endpoint_unknown',"and resolved_at is null"),2);
await db.exec("update public.camera_health_current set overall_status='online',checked_at=now(),last_recovered_at=now(),confirmed_outage=false,consecutive_failures=0,port_status=jsonb_build_object('_connection',jsonb_build_object('revision','1','ip','192.0.2.1','status','online')) where camera_device_id=1");
assert.equal(await all(),10);
await sweep();
assert.equal(await events('endpoint_outage',"and resolved_at is not null and resolution='endpoint_recovered_video_unverified'"),1);
await change(1,'offline',"now()-interval '1 second'",true);
await sweep();
assert.equal(await events('endpoint_outage'),2);
assert.equal(await all(),12);
assert.equal(await receipts(),0);
// If independent collection fails, legacy transitions continue and the next successful
// sweep records the exact episode once, without delivering another notification.
await change(2,'online','null',false);
await sweep();
const beforeFailure=await all(), previousHeartbeat=(await gate()).last_sweep_at;
await db.exec("alter table app_private.cos_av_watch_events_v1 add constraint synthetic_failure check(product_id<>'1002' or kind<>'endpoint_outage')");
await change(2,'offline',"now()-interval '1 second'",true);
assert.equal(await all(),beforeFailure+2);
await assert.rejects(sweep(),/synthetic_failure/);
assert.deepEqual((await gate()).last_sweep_at,previousHeartbeat);
assert.equal(await count("select count(*) n from public.camera_health_current where camera_device_id=2 and overall_status='offline'"),1);
await db.exec("alter table app_private.cos_av_watch_events_v1 drop constraint synthetic_failure");
assert.equal((await sweep()).exactDown,2);
assert.equal(await events('endpoint_outage',"and product_id='1002'"),1);
await sweep();
assert.equal(await events('endpoint_outage',"and product_id='1002'"),1);
assert.equal(await all(),beforeFailure+2);
assert.equal(await receipts(),0);
await db.exec("update app_private.cos_mhelp_field_list set placement='SHOP'");
const emptySweep=await sweep();
assert.equal(emptySweep.eligible,0);
assert.equal(emptySweep.coverageEmpty,true);
assert.deepEqual((await gate()).last_sweep_result,emptySweep);
assert.equal(await all(),beforeFailure+2);
assert.deepEqual(await defs(),original);
assert.equal(await receipts(),0);
console.log('PASS: shadow gate refuses active; prior trigger preserved; exact Field scope and empty coverage; legacy threshold and recovery; independent failure then replay without dual notices');
await db.close();

});
