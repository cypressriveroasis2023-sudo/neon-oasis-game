import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
test('credit pilot row defaults off; only database administrator can change nonsecret setting',async()=>{
 const db=new PGlite();
 try{
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  await db.exec(readFileSync(new URL('../../docs/db-changes/20261225_ask_vision_credit_pilot.sql',import.meta.url),'utf8'));
  const one=async(sql)=>(await db.query(sql)).rows[0];
  assert.equal((await one('select enabled from public.cos_ask_vision_credit_pilot')).enabled,false);
  assert.equal((await one("select relrowsecurity from pg_class where oid='public.cos_ask_vision_credit_pilot'::regclass")).relrowsecurity,true);
  for(const role of ['anon','authenticated','service_role']){
   assert.equal((await one("select has_table_privilege('"+role+"','public.cos_ask_vision_credit_pilot','select') allowed")).allowed,role==='service_role');
   for(const verb of ['insert','update','delete','truncate'])assert.equal((await one("select has_table_privilege('"+role+"','public.cos_ask_vision_credit_pilot','"+verb+"') allowed")).allowed,false);
  }
  await assert.rejects(()=>db.exec("update public.cos_ask_vision_credit_pilot set expires_at='2027-01-03'"));
  await db.exec("update public.cos_ask_vision_credit_pilot set enabled=true");
  await db.exec('set role service_role');
  assert.equal((await one('select enabled from public.cos_ask_vision_credit_pilot')).enabled,true);
  await assert.rejects(()=>db.exec('update public.cos_ask_vision_credit_pilot set enabled=false'));
 }finally{await db.close()}
});
