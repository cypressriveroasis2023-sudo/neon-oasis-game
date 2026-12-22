import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import * as Native from '../functions/_shared/holiday-native-transaction.ts';
import * as Calendar from '../functions/_shared/holiday-approved-window.ts';
import * as Match from '../functions/cos-match-watchful/match.ts';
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
  assert.equal(await val("select public.cos_holiday_native_claim_v1('apply')"),null);
  await db.exec('RESET ROLE');await db.exec('update app_private.holiday_native_release_gate_v1 set enabled=true');await role('service_role');
  const claim=await val("select public.cos_holiday_native_claim_v1('apply')");
  assert.equal(claim.run_id,run);assert.equal(claim.phase,'applying');
  assert.equal(await val("select public.cos_holiday_native_claim_v1('apply')"),null);
  assert.equal(await val("select public.cos_holiday_native_fence_v1($1,1,'apply')",[run]),true);
  assert.equal(await val("select public.cos_holiday_native_fence_v1($1,0,'apply')",[run]),false);
  await db.exec('RESET ROLE');await db.exec('update app_private.holiday_native_release_gate_v1 set enabled=false');await role('service_role');
  assert.equal(await val("select public.cos_holiday_native_fence_v1($1,1,'apply')",[run]),false);
  await db.exec('RESET ROLE');await db.exec('update app_private.holiday_native_release_gate_v1 set enabled=true');await role('service_role');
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
  await db.exec('update app_private.holiday_native_release_gate_v1 set enabled=false');
  await role('service_role');
  const restore=await val("select public.cos_holiday_native_claim_v1('restore')");
  assert.equal(restore.run_id,run);assert.equal(restore.revision,2);
  assert.equal(await val("select public.cos_holiday_native_fence_v1($1,2,'restore')",[run]),true);
  assert.equal(await save({...attempted,restored:['intrusionPlan']},'restored',2),false);
  assert.equal(await save({...attempted,restored:['intrusionPlan','intrusionLink'],restoreErrors:['unknown']},'restored',2),false);
  assert.equal(await save({...attempted,restored:['intrusionPlan','intrusionLink']},'restored',2),true);
  assert.equal(await val("select public.cos_holiday_native_writer_acquire_v1('UNIT A',$1)",[token]),true);
  await role('authenticated');
  await assert.rejects(val("select public.cos_holiday_native_claim_v1('apply')"),/permission denied/);
  await assert.rejects(q("select * from app_private.holiday_native_camera_runs_v1"),/permission denied/);
 } finally {await db.close()}
});

// End-to-end rehearsal using an isolated database, synthetic FIELD equipment,
// synthetic calendar reads, and in-memory camera pages. It is deliberately NOT
// a 058 live test: the production identity guard must reject its SHOP placement.
test('three-camera approval, durable claims, native/legacy readback and independent end-of-window restore',async()=>{
 const db=new PGlite(); const copy=structuredClone;
 try{
  await db.exec(bootstrap);await db.exec(migration);
  await db.exec(`
   CREATE TABLE public.holiday_schedule_choices(id bigint,holiday_label text,unit_key text,site_label text,choice text,approved_at timestamptz,responded_at timestamptz);
   CREATE TABLE public.holiday_site_units(holiday_label text,unit_key text,site_label text,send_status text);
   CREATE TABLE public.holiday_watchful_sites(holiday_label text,site_label text,confirmed bool,watchful_project_id text,watchful_timezone text);
   CREATE TABLE public.holiday_watchful_events(id bigint,holiday_label text,site_label text,event_name text,live bool,observed_at timestamptz,action text,watchful_event_id text,watchful_project_id text,start_local text,end_local text);
   UPDATE public.camera_devices SET device_model='ALI-PB50-LUAIS' WHERE id=1;
   INSERT INTO public.camera_devices VALUES(3,'UNIT A','123','serial-C','ALI-PB50-LUAIS','active',true,false,1,'Camera 3'),(4,'UNIT A','123','serial-D','ALI-PB50-LUAIS','active',true,false,1,'Camera 4');
   INSERT INTO public.camera_devices VALUES(37,'SOLARSPOTTER 058',null,'fixture37','ALI-PB50-LUAIS','active',true,false,1,'Camera 4'),(38,'SOLARSPOTTER 058',null,'fixture38','ALI-PB50-LUAIS','active',true,false,1,'Camera 3'),(39,'SOLARSPOTTER 058',null,'fixture39','ALI-PB50-LUAIS','active',true,false,1,'Camera 2'),(40,'SOLARSPOTTER 058',null,'fixture40','ALI-PB50-LUAIS','active',true,false,1,'Camera 1');
   INSERT INTO app_private.cos_mhelp_unit_link VALUES('SOLARSPOTTER 058','2300347');
   INSERT INTO app_private.cos_mhelp_field_list VALUES('2300347','SHOP','UNFLAGGED',null,now());
   INSERT INTO public.holiday_schedule_choices VALUES(1,'christmas_newyear_2026','UNIT A','S','closed_whole_break','2026-12-01T12:00:00Z',now());
   INSERT INTO public.holiday_site_units VALUES('christmas_newyear_2026','UNIT A','S','sent');
   INSERT INTO public.holiday_watchful_sites VALUES('christmas_newyear_2026','S',true,'00000000-0000-4000-8000-000000000001','Etc/UTC');
   INSERT INTO public.holiday_watchful_events VALUES(1,'christmas_newyear_2026','S','break',true,now(),'added','E','00000000-0000-4000-8000-000000000001','start-local','end-local');`);
  await db.exec(approvalMigration);
  const q=async(sql,params=[]) => (await db.query(sql,params)).rows;
  const val=async(sql,params=[]) => Object.values((await q(sql,params))[0])[0];
  const role=async(r)=>db.exec('SET ROLE '+r);
  // Real database clock for approval and application; only the fixture's end
  // boundary is advanced below. Never sleep for or pretend to run a real 30m pilot.
  const now=Date.now(),start=Math.ceil((now+3500)/1000)*1000,end=start+30*60000;
  const startLocal=new Date(start).toISOString().slice(0,19),endLocal=new Date(end).toISOString().slice(0,19);
  await q('update public.holiday_watchful_events set start_local=$1,end_local=$2',[startLocal,endLocal]);
  const a={project:'00000000-0000-4000-8000-000000000001',eventId:'E',zone:'Etc/UTC',eventName:'break',startLocal,endLocal,sourceChoiceId:1,sourceApprovedAt:'2026-12-01T12:00:00Z',sourceChoice:'closed_whole_break',phaseName:'apply_christmas'};
  const event={id:'E',name:'break',armingEventType:'Armed',isEnabled:true,startDate:startLocal,endDate:endLocal};
  const window=Calendar.exactWindow(a,{project:a.project,zone:a.zone,at:now,events:[event]},now);
  const normal=Object.fromEntries(Array.from({length:7},(_,d)=>[String(d),d===0||d===6?['00:00:00-23:59:59']:['00:00:00-07:00:00','18:00:00-23:59:59']]));
  const week=()=>({Enabled:1,Num:7,Days:Array.from({length:7},(_,i)=>{const slots=normal[String((i+1)%7)].map(t=>{const [Begin,End]=t.split('-');return {Enabled:1,Begin,End}});while(slots.length<4)slots.push({Enabled:0,Begin:'24:00:00',End:'24:00:00'});return {ID:i+1,Num:4,TimeSectionInfos:slots}})});
  const link=()=>({Num:5,Actions:[{ActID:24,Enabled:1,ActParam:{Enabled:1,AudioID:3}},{ActID:25,Enabled:1,ActParam:{Enabled:1,Brightness:50}},{ActID:28,Enabled:1,ActParam:{TimeMode:0,AudioCustomInfo:week()}},{ActID:29,Enabled:1,ActParam:{TimeMode:0,LightCustomInfo:{LightWeekPlanInfo:week()}}},{ActID:4,Enabled:1,ActParam:{Other:17}}]});
  const legacy=hours=>({DayNum:7,Day:Array.from({length:7},(_,i)=>{const TimeSection=hours[String(i)].map(t=>{const [Begin,End]=t.split('-');return {Begin,End}});return {ID:i,SectionNum:TimeSection.length,TimeSection}})});
  const cameras=new Map(),receipts=[],writes=[],freshReads=[];
  await role('service_role');
  // Explicitly show that Shop (including Cam1) cannot enter the production RPC.
  for(const id of [37,38,39,40])assert.equal(await val("select public.cos_holiday_native_exact_target_v1('SOLARSPOTTER 058','2300347',$1)",[id]),null);
  for(const [id,serial] of [[1,'serial-A'],[3,'serial-C'],[4,'serial-D']]){
    const identity={camera:id,product:'123',unit:'UNIT A',serial,model:'ALI-PB50-LUAIS',port:1400};
    const s={identity,placement:'FIELD',verified:true,at:Date.now(),pages:{intrusionPlan:week(),intrusionLink:link()},legacy:legacy(normal),ruleEnabled:1,disarmMode:0,caps:{IsSupportedAudioAlarm:1,IsSupportedLightAlarm:1}};
    assert.throws(()=>Native.prepare(identity,{...s,placement:'SHOP'},normal,window,Date.now()),/FIELD identity/);
    const p=Native.prepare(identity,s,normal,window,Date.now());
    cameras.set(id,{snapshot:s,original:copy(s),prepared:p});
    const receipt=await val("select public.cos_holiday_native_preview_save_v1($1,'christmas_newyear_2026','UNIT A','123',$2,'S',1,$3,$4,$5)",[token,id,a,p,new Date(s.at).toISOString()]);
    receipts.push({preview_id:receipt.preview_id,digest:receipt.digest});
  }
  const approve=items=>val('select public.cos_holiday_native_preview_approve_v1($1,$2)',[token,items]);
  const scope=()=>val("select public.cos_holiday_native_operator_scope_v1($1,'UNIT A')",[token]);
  await assert.rejects(approve(receipts),/not enabled/);
  await db.exec('RESET ROLE');
  await db.exec("update app_private.holiday_native_release_gate_v1 set enabled=true; insert into cron.job values ('cos-holiday-native-restore-v1',true,'* * * * *','select public.cos_holiday_native_dispatch_v1(''restore'');'),('cos-holiday-native-apply-v1',true,'* * * * *','select public.cos_holiday_native_dispatch_v1(''apply'');')");
  await role('service_role');assert.equal(await val("select public.cos_holiday_native_claim_v1('restore')"),null);
  await assert.rejects(approve(receipts.slice(0,2)),/all current monitoring cameras/);
  const queued=await approve(receipts);assert.equal(queued.status,'queued_not_applied');assert.equal(queued.camera_ids.length,3);
  assert.ok((await scope()).runs.every(x=>x.phase==='ready'&&x.checked_at===null));
  assert.equal(await val("select public.cos_holiday_native_writer_acquire_v1('UNIT A',$1)",[token]),false);
  assert.equal(writes.length,0);assert.equal(await val("select public.cos_holiday_native_claim_v1('apply')"),null);
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,start-Date.now()+10)));
  await db.exec('RESET ROLE');await db.exec('update app_private.holiday_native_release_gate_v1 set enabled=false');await role('service_role');
  assert.equal(await val("select public.cos_holiday_native_claim_v1('apply')"),null);
  assert.equal(writes.length,0);
  await db.exec('RESET ROLE');await db.exec('update app_private.holiday_native_release_gate_v1 set enabled=true');await role('service_role');
  const runOne=async(source)=>{
    const run=await val('select public.cos_holiday_native_claim_v1($1)',[source]);
    if(!run){
      await db.exec('RESET ROLE');
      const evidence=await q("select camera_id,phase,start_at,end_at,lease_until,clock_timestamp() as db_now from app_private.holiday_native_camera_runs_v1 order by camera_id");
      assert.fail(source+' claim unexpectedly missing: '+JSON.stringify(evidence));
    }
    const id=Number(run.camera_id),cam=cameras.get(id),p=run.prepared,journal=run.journal;
    assert.ok(cam);assert.equal(await val('select public.cos_holiday_native_claim_v1($1)',[source]),null);
    const persist=(next,final=null)=>val('select public.cos_holiday_native_save_v1($1,$2,$3,$4,null)',[run.run_id,run.revision,next,final]);
    let durable=copy(journal);
    const adapter={now:()=>Date.now(),read:async(fresh)=>{if(fresh)freshReads.push([id,source]);return {...copy(cam.snapshot),at:Date.now()};},
      restoreArmed:()=>val('select public.cos_holiday_native_restore_ready_v1($1,$2)',[run.run_id,run.revision]),
      calendarVerified:async()=>Match.same(Calendar.exactWindow(a,{project:a.project,zone:a.zone,at:Date.now(),events:[event]},Date.now()),p.window),
      persist:async(next)=>{assert.equal(await persist(next),true);durable=copy(next);},
      write:async(k,expected,target,phase)=>{
        assert.equal(await val('select public.cos_holiday_native_fence_v1($1,$2,$3)',[run.run_id,run.revision,phase]),true);
        assert.ok(durable.attempted.includes(k));assert.deepEqual(cam.snapshot.pages[k],expected);writes.push([id,phase,k]);
        cam.snapshot.pages[k]=copy(target);
        if(k==='intrusionPlan')cam.snapshot.legacy=legacy(phase==='apply'?p.holiday:p.normal);
        // A synthetic firmware variant compacts disabled trailing warning slots.
        if(id===3&&k==='intrusionLink'&&phase==='apply'){
          const actions=cam.snapshot.pages[k].Actions;
          for(const d of [actions[2].ActParam.AudioCustomInfo.Days[6],actions[3].ActParam.LightCustomInfo.LightWeekPlanInfo.Days[5]]){d.TimeSectionInfos.length=1;d.Num=1;}
        }
      }};
    const outcome=await Native.execute(p,journal,adapter,source);
    assert.equal(outcome,source==='apply'?'active':'restored');assert.equal(await persist(journal,outcome),true);
    // A terminal save releases at PostgreSQL now(); the claim deliberately
    // uses a strict lease_until < clock_timestamp() guard. Fast PGlite runners
    // can execute the next statement in the very same millisecond. Verify the
    // terminal phase and released lease first, then wait ONLY for the database
    // clock to cross that exact boundary (never retry a failed claim or wait
    // for a still-live 180s writer lease).
    await db.exec('RESET ROLE');
    const [released]=await q("select phase,lease_until<=clock_timestamp() as released,lease_until<clock_timestamp() as strictly_past from app_private.holiday_native_camera_runs_v1 where run_id=$1",[run.run_id]);
    assert.equal(released.phase,outcome);assert.equal(released.released,true);
    let past=released.strictly_past;
    for(let i=0;!past&&i<20;i++){
      await new Promise(resolve=>setTimeout(resolve,2));
      past=await val("select lease_until<clock_timestamp() from app_private.holiday_native_camera_runs_v1 where run_id=$1",[run.run_id]);
    }
    assert.equal(past,true,'terminal release boundary must pass before next claim');
    await role('service_role');
  };
  for(let i=0;i<3;i++)await runOne('apply');
  assert.equal(writes.length,6);assert.ok((await scope()).runs.every(x=>x.phase==='active'&&x.applied.length===2&&!x.apply_error));
  assert.equal(await val("select public.cos_holiday_native_claim_v1('restore')"),null);
  assert.equal(writes.length,6);
  // Advance only the fixture clocks/immutable window to model the scheduled end.
  // This is NOT a production ledger edit or a wall-clock 30-minute observation.
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,start+2000-Date.now())));
  await db.exec('RESET ROLE');
  const dbNow=Number(await val("select floor(extract(epoch from clock_timestamp())*1000)::bigint"));
  const fixtureEnd=Math.min(Date.now(),dbNow)-1000;
  assert.ok(fixtureEnd>start,'fixture end must follow the original start');
  await q("update app_private.holiday_native_camera_runs_v1 set end_at=to_timestamp($1::numeric/1000),prepared=jsonb_set(prepared,'{window,end}',to_jsonb($1::numeric)),lease_until=now()-interval '1 second'",[fixtureEnd]);
  await db.exec('update app_private.holiday_native_release_gate_v1 set enabled=false');
  await role('service_role');for(let i=0;i<3;i++)await runOne('restore');
  assert.equal(writes.length,12);assert.equal(freshReads.length,6);
  for(const cam of cameras.values()){assert.deepEqual(cam.snapshot.pages,cam.original.pages);assert.deepEqual(cam.snapshot.legacy,cam.original.legacy);}
  assert.ok((await scope()).runs.every(x=>x.phase==='restored'&&x.restored.length===2&&!x.apply_error&&x.restore_error_count===0&&Date.parse(x.checked_at)>=fixtureEnd));
  assert.equal(await val("select public.cos_holiday_native_writer_acquire_v1('UNIT A',$1)",[token]),true);
 }finally{await db.close()}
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
  const scope=(who=token,unit='UNIT A')=>val("select public.cos_holiday_native_operator_scope_v1($1,$2)",[who,unit]);
  await assert.rejects(scope(run),/owner scope service only/);
  await assert.rejects(scope(token,'UNKNOWN'),/not in this holiday campaign/);
  const originalScope=await scope();
  assert.equal(originalScope.product,'123');assert.equal(originalScope.site,'S');assert.equal(originalScope.release_enabled,false);
  assert.deepEqual(originalScope.cameras.map(c=>c.camera),[1,3]);assert.ok(originalScope.cameras.every(c=>c.eligible));
  assert.equal(originalScope.hold_reason,null);assert.deepEqual(originalScope.runs,[]);
  assert.ok(!JSON.stringify(originalScope).includes('serial-A'));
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
  const queued=await scope();assert.equal(queued.restore_ready,true);assert.equal(queued.runs.length,2);
  assert.ok(queued.runs.every(r=>r.phase==='ready'&&r.checked_at===null&&r.attempted.length===0&&r.product==='123'&&r.current_binding===true));
  assert.deepEqual(queued.runs.map(r=>r.run_id).sort(),out.run_ids.sort());
  assert.ok(!JSON.stringify(queued).includes('baseline'));assert.ok(!JSON.stringify(queued).includes(x.digest));
  await db.exec('RESET ROLE');
  await db.exec("update public.camera_devices set mhelp_product_id='9999' where id=3");
  await role('service_role');const moved=await scope();
  assert.equal(moved.product,null);assert.ok(moved.hold_reason);assert.equal(moved.runs.length,2);assert.ok(moved.runs.every(r=>!r.current_binding));
  await db.exec('RESET ROLE');await db.exec("update public.camera_devices set mhelp_product_id='123' where id=3");await role('service_role');
  await db.exec('RESET ROLE');assert.equal(await val("select count(*)::int from app_private.holiday_native_camera_runs_v1 where phase='ready'"),2);
  await role('authenticated');await assert.rejects(approve(selected),/permission denied/);await assert.rejects(scope(),/permission denied/);
 }finally{await db.close()}
});
