import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../../operations/package.json',import.meta.url));
const {PGlite}=require('@electric-sql/pglite');
const migration=readFileSync(new URL('../../../docs/db-changes/20261222_holiday_native_worker_candidate.sql',import.meta.url),'utf8');
const approvalMigration=readFileSync(new URL('../../../docs/db-changes/20261222_holiday_native_approval_candidate.sql',import.meta.url),'utf8');
const bootstrap=`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA app_private; CREATE SCHEMA cron; CREATE SCHEMA vault; CREATE SCHEMA net;
CREATE TABLE cron.job(jobname text,active boolean,schedule text,command text);
CREATE TABLE vault.decrypted_secrets(name text,decrypted_secret text);
CREATE FUNCTION net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$;
CREATE TABLE public.profiles(user_id uuid,role text,active bool,archived_at timestamptz);
CREATE TABLE public.camera_devices(id bigint,unit_key text,mhelp_product_id text,device_serial text,device_model text,
 activation_state text,monitoring_enabled bool,do_not_use bool,connection_revision bigint,device_name text);
CREATE TABLE app_private.cos_mhelp_unit_link(unit_key text,mhelp_product_id text);
CREATE TABLE app_private.cos_mhelp_field_list(mhelp_product_id text,placement text,lifecycle text,hold_reason text,placement_observed_at timestamptz);
CREATE FUNCTION public.cos_wall_targets_v1(int,bigint) RETURNS TABLE(camera_device_id bigint,unit_key text,host text,port int)
LANGUAGE sql AS $$ SELECT id,unit_key,'203.0.113.12',1400 FROM public.camera_devices WHERE id=$2 $$;
INSERT INTO public.profiles VALUES('11111111-1111-4111-8111-111111111111','owner',true,null);
INSERT INTO public.camera_devices VALUES(1,'UNIT A','123','serial-A','model-A','active',true,false,1,'Camera 1'),
 (2,'UNIT B','456','serial-B','model-B','active',true,false,1,'Camera 2');
INSERT INTO app_private.cos_mhelp_unit_link VALUES('UNIT A','123'),('UNIT B','456');
INSERT INTO app_private.cos_mhelp_field_list VALUES('123','FIELD','UNFLAGGED',null,now()),('456','FIELD','UNFLAGGED',null,now());
`;
const approval={project:'P',eventId:'E',zone:'America/Chicago'};
const j={attempted:[],applied:[],restored:[],error:null,restoreErrors:[]};
const token='11111111-1111-4111-8111-111111111111';
const run='22222222-2222-4222-8222-222222222222';
const run2='33333333-3333-4333-8333-333333333333';
const pages={intrusionPlan:{Enabled:1},intrusionLink:{Num:1}};
function prep(id,unit,product,start,end){return {identity:{camera:id,unit,product},window:{...approval,start,end},baseline:pages,target:pages}}
test('candidate migration: PostgreSQL verifies exact scope, exclusive writer fencing, independent restoration and monotonic journals',async()=>{
 const db=new PGlite();
 try {
  await db.exec(bootstrap);await db.exec(migration);
  const q=async(sql,params=[]) => (await db.query(sql,params)).rows;
  const val=async(sql,params=[]) => Object.values((await q(sql,params))[0])[0];
  const role=async(r)=>db.exec('SET ROLE '+r);
  const now=Date.now(),start=now-20000,end=now+600000;
  const insert=async(id,cam,unit,product,s,e,p=prep(cam,unit,product,s,e))=>q(`INSERT INTO app_private.holiday_native_camera_runs_v1(run_id,holiday_label,unit_key,product_id,camera_id,site_label,connection_revision,start_at,end_at,approval,prepared,approved_by,approved_at) 
  VALUES($1,'holiday',$2,$3,$4,'s',1,to_timestamp($5::numeric/1000),to_timestamp($6::numeric/1000),$7,$8,$9,now())`,[id,unit,product,cam,s,e,approval,p,token]);
  await role('service_role');
  assert.equal((await val("select public.cos_holiday_native_exact_target_v1('UNIT A','123',1)")).camera,1);
  assert.equal(await val("select public.cos_holiday_native_exact_target_v1('UNIT A','456',1)"),null);
  assert.equal(await val("select public.cos_holiday_native_writer_acquire_v1('UNIT A',$1)",[token]),true);
  assert.equal(await val("select public.cos_holiday_native_writer_acquire_v1('UNIT A',$1)",[run]),false);
  await db.exec('RESET ROLE');
  await assert.rejects(insert(run,1,'UNIT A','123',start,end),/exclusive stage gate/);
  await role('service_role');
  assert.equal(await val("select public.cos_holiday_native_writer_release_v1('UNIT A',$1)",[run]),false);
  assert.equal(await val("select public.cos_holiday_native_writer_release_v1('UNIT A',$1)",[token]),true);
  await db.exec('RESET ROLE');
  await assert.rejects(insert(run,1,'UNIT A','123',start,end,{...prep(1,'UNIT A','123',start,end),identity:{}}),/check constraint/);
  await insert(run,1,'UNIT A','123',start,end);
  await insert(run2,2,'UNIT B','456',now-600000,now-1000);
  await role('service_role');
  assert.equal(await val("select public.cos_holiday_native_writer_acquire_v1('UNIT A',$1)",[token]),false);
  const claim=await val("select public.cos_holiday_native_claim_v1('apply')");
  assert.equal(claim.run_id,run);assert.equal(claim.phase,'applying');
  assert.equal(await val("select public.cos_holiday_native_claim_v1('apply')"),null);
  assert.equal(await val("select public.cos_holiday_native_fence_v1($1,1,'apply')",[run]),true);
  assert.equal(await val("select public.cos_holiday_native_fence_v1($1,0,'apply')",[run]),false);
  assert.equal(await val("select public.cos_holiday_native_restore_ready_v1($1,1)",[run]),false);
  await val("select public.cos_holiday_native_claim_v1('restore')");
  await db.exec('RESET ROLE');
  await db.exec("insert into cron.job values ('cos-holiday-native-restore-v1',true,'* * * * *','select public.cos_holiday_native_dispatch_v1(''restore'');'),('cos-holiday-native-apply-v1',true,'* * * * *','select public.cos_holiday_native_dispatch_v1(''apply'');')");
  assert.equal(await val('select phase from app_private.holiday_native_camera_runs_v1 where run_id=$1',[run2]),'held');
  await role('service_role');
  assert.equal(await val("select public.cos_holiday_native_restore_ready_v1($1,1)",[run]),true);
  const save=(journal,phase=null,rev=1)=>val("select public.cos_holiday_native_save_v1($1,$2,$3,$4,null)",[run,rev,journal,phase]);
  assert.equal(await save({}),false);
  assert.equal(await save({...j,applied:['intrusionPlan','intrusionPlan']},'active'),false);
  assert.equal(await save({...j,applied:['intrusionPlan','other']},'active'),false);
  const attempted={...j,attempted:['intrusionPlan','intrusionLink'],applied:['intrusionPlan','intrusionLink']};
  assert.equal(await save(attempted,null,0),false);
  assert.equal(await save(attempted),true);assert.equal(await save(j),false);
  assert.equal(await save(attempted,'active'),true);
  assert.equal(await val("select public.cos_holiday_native_claim_v1('restore')"),null);
  await db.exec('RESET ROLE');
  // Advance only the fixture time; never modify a real run.
  await q("update app_private.holiday_native_camera_runs_v1 set end_at=now()-interval '1 second',prepared=jsonb_set(prepared,'{window,end}',to_jsonb(extract(epoch from (now()-interval '1 second'))*1000)),lease_until=now()-interval '1 second' where run_id=$1",[run]);
  await role('service_role');
  const restore=await val("select public.cos_holiday_native_claim_v1('restore')");
  assert.equal(restore.run_id,run);assert.equal(restore.revision,2);
  assert.equal(await save({...attempted,restored:['intrusionPlan']},'restored',2),false);
  assert.equal(await save({...attempted,restored:['intrusionPlan','intrusionLink'],restoreErrors:['unknown']},'restored',2),false);
  assert.equal(await save({...attempted,restored:['intrusionPlan','intrusionLink']},'restored',2),true);
  assert.equal(await val("select public.cos_holiday_native_writer_acquire_v1('UNIT A',$1)",[token]),true);
  await role('authenticated');
  await assert.rejects(val("select public.cos_holiday_native_claim_v1('apply')"),/permission denied/);
  await assert.rejects(q("select * from app_private.holiday_native_camera_runs_v1"),/permission denied/);
 } finally {await db.close()}
});

test('owner approval is disabled by default; exact complete live-preview receipts queue atomically only after verified worker readiness',async()=>{
 const db=new PGlite();
 try{
  await db.exec(bootstrap);await db.exec(migration);
  await db.exec(`
  CREATE TABLE public.holiday_schedule_choices(id bigint,holiday_label text,unit_key text,site_label text,choice text,approved_at timestamptz,responded_at timestamptz);
  CREATE TABLE public.holiday_site_units(holiday_label text,unit_key text,site_label text,send_status text);
  CREATE TABLE public.holiday_watchful_sites(holiday_label text,site_label text,confirmed bool,watchful_project_id text,watchful_timezone text);
  CREATE TABLE public.holiday_watchful_events(id bigint,holiday_label text,site_label text,event_name text,live bool,observed_at timestamptz,action text,watchful_event_id text,watchful_project_id text,start_local text,end_local text);
  INSERT INTO public.holiday_schedule_choices VALUES(1,'christmas_newyear_2026','UNIT A','S','closed_whole_break','2026-12-01T12:00:00Z',now());
  INSERT INTO public.holiday_site_units VALUES('christmas_newyear_2026','UNIT A','S','sent');
  INSERT INTO public.holiday_watchful_sites VALUES('christmas_newyear_2026','S',true,'P','Etc/UTC');
  INSERT INTO public.holiday_watchful_events VALUES(1,'christmas_newyear_2026','S','break',true,now(),'added','E','P','start-local','end-local');
  INSERT INTO public.camera_devices VALUES(3,'UNIT A','123','serial-C','model-C','active',true,false,1,'Camera 3');
  `);
  await db.exec(approvalMigration);
  const q=async(sql,params=[]) => (await db.query(sql,params)).rows;
  const val=async(sql,params=[]) => Object.values((await q(sql,params))[0])[0];
  const role=async(r)=>db.exec('SET ROLE '+r);
  const now=Date.now(),start=Math.floor((now+300000)/1000)*1000,end=Math.floor((now+600000)/1000)*1000;
  const startLocal=new Date(start).toISOString().slice(0,19),endLocal=new Date(end).toISOString().slice(0,19);
  await q("update public.holiday_watchful_events set start_local=$1,end_local=$2",[startLocal+'.000Z',endLocal+'.000Z']);
  const a={...approval,zone:'Etc/UTC',eventName:'break',startLocal,endLocal,sourceChoiceId:1,sourceApprovedAt:'2026-12-01T12:00:00Z',sourceChoice:'closed_whole_break',phaseName:'apply_christmas'};
  const prepared=(id,serial,model)=>({...prep(id,'UNIT A','123',start,end),window:{start,end,project:'P',eventId:'E',zone:'Etc/UTC'},identity:{camera:id,unit:'UNIT A',product:'123',serial,model,port:1400},legacy:{},normal:{},holiday:{},warnings:[]});
  const preview=(id,p,owner=token)=>val("select public.cos_holiday_native_preview_save_v1($1,'christmas_newyear_2026','UNIT A','123',$2,'S',1,$3,$4,$5)",[owner,id,a,p,new Date(now).toISOString()]);
  const approve=(items,owner=token)=>val("select public.cos_holiday_native_preview_approve_v1($1,$2)",[owner,items]);
  await role('service_role');
  await assert.rejects(preview(1,prepared(1,'serial-A','model-A'),run),/owner preview service only/);
  await assert.rejects(preview(1,prepared(1,'wrong','model-A')),/immutable baseline unavailable/);
  const x=await preview(1,prepared(1,'serial-A','model-A')), y=await preview(3,prepared(3,'serial-C','model-C'));
  assert.equal(x.status,'preview_only');assert.equal(x.digest.length,64);assert.equal(x.camera,1);
  const selected=[x,y].map(({preview_id,digest})=>({preview_id,digest}));
  await assert.rejects(approve(selected),/not enabled/);
  await db.exec('RESET ROLE');await db.exec("update app_private.holiday_native_release_gate_v1 set enabled=true");
  await role('service_role');await assert.rejects(approve(selected),/restoration not armed/);
  await val("select public.cos_holiday_native_claim_v1('restore')");
  await db.exec('RESET ROLE');
  await db.exec("insert into cron.job values ('cos-holiday-native-restore-v1',true,'* * * * *','select public.cos_holiday_native_dispatch_v1(''restore'');'),('cos-holiday-native-apply-v1',true,'* * * * *','select public.cos_holiday_native_dispatch_v1(''apply'');')");
  await role('service_role');
  await assert.rejects(approve([selected[0]]),/all current monitoring cameras/);
  await assert.rejects(approve([{...selected[0],digest:'wrong'},selected[1]]),/receipt missing/);
  await assert.rejects(approve([selected[0],selected[0]]),/duplicate receipt/);
  await db.exec('RESET ROLE');
  assert.equal(await val("select count(*)::int from app_private.holiday_native_camera_runs_v1"),0);
  await db.exec("update public.camera_devices set connection_revision=2 where id=3");
  await role('service_role');await assert.rejects(approve(selected),/identity changed/);
  await db.exec('RESET ROLE');await db.exec("update public.camera_devices set connection_revision=1 where id=3");
  await role('service_role');const out=await approve(selected);assert.equal(out.status,'queued_not_applied');assert.equal(out.run_ids.length,2);
  assert.deepEqual(out.camera_ids.sort(),[1,3]);await assert.rejects(approve(selected),/already consumed/);
  await db.exec('RESET ROLE');assert.equal(await val("select count(*)::int from app_private.holiday_native_camera_runs_v1 where phase='ready'"),2);
  await role('authenticated');await assert.rejects(approve(selected),/permission denied/);
 }finally{await db.close()}
});
