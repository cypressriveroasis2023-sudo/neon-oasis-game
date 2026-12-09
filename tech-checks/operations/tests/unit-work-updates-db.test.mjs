import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const schema=await fs.readFile(new URL('../db/cos-unit-work-updates-proposed.sql',import.meta.url),'utf8');
test('work log saves across reads, separates email and dispatch, scopes org and grants, retries idempotently',async()=>{
 const db=new PGlite(),actor='00000000-0000-4000-8000-000000000001',org='00000000-0000-4000-8000-000000000010',other='00000000-0000-4000-8000-000000000011';
 const request=(kind,status,n)=>[actor,org,'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),'2223456',kind,status,'2026-12-14','Test record','Fixture Owner'];
 try{
  await db.exec(`create schema app_private; create role anon; create role authenticated; create role service_role; create function app_private.cos_owner_identity_assert_actor(uuid,uuid,boolean) returns void language plpgsql as $$begin if $1 <> '${actor}'::uuid then raise exception 'Fixture actor denied'; end if; end$$;`);
  await db.exec(schema);
  const append=(args)=>db.query('select public.cos_unit_work_updates_append_v1($1,$2,$3,$4,$5,$6,$7,$8,$9) as data',args);
  const read=async(orgId)=> (await db.query('select public.cos_unit_work_updates_read_v1($1,$2) as data',[actor,orgId])).rows[0].data.rows;
  await db.exec('set role service_role');
  const p=request('pickup','planned',100);
  assert.equal((await append(p)).rows[0].data.id,p[2]);
  assert.equal((await append(p)).rows[0].data.id,p[2]);
  await assert.rejects(append(request('service','planned',100)),/did not match/);
  await assert.rejects(append(request('customer_email','planned',101)),/check constraint/);
  await append(request('customer_email','done',102));
  await append(request('pickup','done',103));
  assert.deepEqual((await read(org)).map(row=>[row.kind,row.status,row.actor]),[['pickup','done','Fixture Owner'],['customer_email','done','Fixture Owner']]);
  assert.deepEqual(await read(other),[]);
  await assert.rejects(db.query('select * from app_private.cos_unit_work_update_log'),/permission denied/);
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int as n from app_private.cos_unit_work_update_log')).rows[0].n,3);
  await db.exec('set role authenticated');
  await assert.rejects(read(org),/permission denied/);
 }finally{await db.close();}
});
