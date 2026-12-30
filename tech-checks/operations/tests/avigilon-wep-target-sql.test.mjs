import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('exact WEP target requires Field identity, fresh InHand IP proof, current successful TCP and safe grants',async()=>{
 const {PGlite}=await import('@electric-sql/pglite');const db=new PGlite();
 try{
  await db.exec(`
create schema app_private; create role anon; create role authenticated; create role service_role;
create table app_private.cos_av_watch_field_v1(product_id text,id bigint,revision bigint,unit_key text,ip text,identity_since timestamptz);
create table public.camera_health_current(camera_device_id bigint,checked_at timestamptz,overall_status text,port_status jsonb);
create table public.camera_unit_routers(unit_key text,status_source text,inhand_public_ip text,inhand_details_at timestamptz,inhand_serial text);
create table public.camera_devices(id bigint,activation_state text,public_ip inet);
insert into app_private.cos_av_watch_field_v1 values('1234',10,1,'SYNTHETIC UNIT','8.8.8.8',now()-interval '1 day');
insert into public.camera_health_current values(10,now(),'online','{"_connection":{"status":"online","revision":"1","ip":"8.8.8.8"},"443":{"online":true}}');
insert into public.camera_unit_routers values('SYNTHETIC UNIT','InHand live pull','8.8.8.8',now(),'synthetic-router');
insert into public.camera_devices values(10,'active','8.8.8.8');
  `);
  await db.exec(readFileSync(new URL('../../docs/db-changes/20261230_cos_av_wep_target_v1.sql',import.meta.url),'utf8'));
  const select=async(pid='1234',device=10,revision=1)=>(await db.query('select * from public.cos_av_wep_target_v1($1,$2,$3)',[pid,device,revision])).rows;
  const valid=await select();assert.equal(valid.length,1);assert.equal(valid[0].product_id,'1234');assert.equal(valid[0].endpoint_port,443);
  assert.equal((await select('other')).length,0);assert.equal((await select('1234',11)).length,0);assert.equal((await select('1234',10,2)).length,0);
  const grants=(await db.query("select has_function_privilege('anon','public.cos_av_wep_target_v1(text,bigint,bigint)','EXECUTE') as anon,has_function_privilege('authenticated','public.cos_av_wep_target_v1(text,bigint,bigint)','EXECUTE') as auth,has_function_privilege('service_role','public.cos_av_wep_target_v1(text,bigint,bigint)','EXECUTE') as service")).rows[0];
  assert.deepEqual(grants,{anon:false,auth:false,service:true});
  for(const [modify,restore] of [
   ["update public.camera_health_current set checked_at=now()-interval '36 minutes'","update public.camera_health_current set checked_at=now()"],
   ["update public.camera_health_current set port_status=jsonb_set(port_status,'{443,online}','false')","update public.camera_health_current set port_status=jsonb_set(port_status,'{443,online}','true')"],
   ["update public.camera_health_current set port_status=jsonb_set(port_status,'{_connection,revision}','\"9\"')","update public.camera_health_current set port_status=jsonb_set(port_status,'{_connection,revision}','\"1\"')"],
   ["update public.camera_unit_routers set inhand_public_ip='1.1.1.1'","update public.camera_unit_routers set inhand_public_ip='8.8.8.8'"],
   ["update public.camera_unit_routers set inhand_details_at=now()-interval '36 minutes'","update public.camera_unit_routers set inhand_details_at=now()"],
   ["update public.camera_unit_routers set status_source='tracker'","update public.camera_unit_routers set status_source='InHand live pull'"],
   ["insert into public.camera_unit_routers values('OTHER UNIT','InHand live pull','1.1.1.1',now(),'synthetic-router')","delete from public.camera_unit_routers where unit_key='OTHER UNIT'"],
   ["insert into public.camera_devices values(11,'active','8.8.8.8')","delete from public.camera_devices where id=11"],
   ["update app_private.cos_av_watch_field_v1 set identity_since=now()+interval '1 second'","update app_private.cos_av_watch_field_v1 set identity_since=now()-interval '1 day'"]
  ]){
    await db.exec(modify);assert.equal((await select()).length,0,modify);
    await db.exec(restore);assert.equal((await select()).length,1,restore);
  }
  const unit=async u=>(await db.query('select * from public.cos_av_wep_unit_v1($1)',[u])).rows;
  const one=await unit('synthetic-unit');assert.equal(one.length,1);assert.deepEqual([one[0].product_id,Number(one[0].camera_device_id),Number(one[0].connection_revision)],['1234',10,1]);
  assert.equal((await unit('OTHER UNIT')).length,0);assert.equal((await unit('')).length,0);
  await db.exec("insert into app_private.cos_av_watch_field_v1 values('5678',12,1,'Synthetic Unit','9.9.9.9',now())");
  assert.equal((await unit('SYNTHETIC UNIT')).length,0,'two rows for one unit is never a guess');
  const ug=(await db.query("select has_function_privilege('authenticated','public.cos_av_wep_unit_v1(text)','EXECUTE') as auth,has_function_privilege('service_role','public.cos_av_wep_unit_v1(text)','EXECUTE') as service")).rows[0];
  assert.deepEqual(ug,{auth:false,service:true});
 }finally{await db.close();}
});
