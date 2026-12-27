import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
const imported=await import('../../supabase/functions/cos-staff-text/pilot-config.ts');
const {ownerPilotConfig}=imported.default??imported;
test('explicit off wins; absent environment uses only a true database lease; invalid results reject',async()=>{
 for(const flag of ['COS_STAFF_OWNER_TEST_ENABLED','COS_STAFF_REPLIES_ENABLED','COS_STAFF_INTAKE_ENABLED'])assert.deepEqual(await ownerPilotConfig(k=>k===flag?'false':undefined,async()=>true),{active:false,db:false});
 assert.deepEqual(await ownerPilotConfig(()=>undefined,async()=>false),{active:false,db:false});
 assert.deepEqual(await ownerPilotConfig(()=>undefined,async()=>true),{active:true,db:true});
 await assert.rejects(()=>ownerPilotConfig(()=>undefined,async()=>null));
});
test('private administrator-only lease defaults off, is short-lived, denies unauthorized writes and expires',async()=>{
 const db=new PGlite();
 try{
 await db.exec('create schema app_private;create role anon;create role authenticated;create role service_role;');
 await db.exec(readFileSync(new URL('../../docs/db-changes/20261227_owner_pilot_private_config.sql',import.meta.url),'utf8'));
 const query=async()=> (await db.query('select public.cos_staff_owner_pilot_config_v1() as active')).rows[0].active;
 assert.equal(await query(),false);
 await db.exec("update app_private.staff_owner_pilot_config set enabled=true,approved_at=now(),expires_at=now()+interval '60 minutes'");
 assert.equal(await query(),true);
 const p=(await db.query("select has_function_privilege('service_role','public.cos_staff_owner_pilot_config_v1()','execute') reader,has_function_privilege('authenticated','public.cos_staff_owner_pilot_config_v1()','execute') public_reader,has_table_privilege('service_role','app_private.staff_owner_pilot_config','update') service_write")).rows[0];
 assert.deepEqual(p,{reader:true,public_reader:false,service_write:false});
 await assert.rejects(()=>db.exec("update app_private.staff_owner_pilot_config set expires_at=now()+interval '3 hours'"));
 await db.exec("update app_private.staff_owner_pilot_config set approved_at=now()-interval '90 minutes',expires_at=now()-interval '1 minute'");
 assert.equal(await query(),false);
 }finally{await db.close()}
});
