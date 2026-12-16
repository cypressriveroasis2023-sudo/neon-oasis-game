import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const sql=readFileSync(new URL('../../docs/db-changes/20261216_firmware_cancel_queue.sql',import.meta.url),'utf8');
const ids={owner:'00000000-0000-4000-8000-000000000001',it:'00000000-0000-4000-8000-000000000002',other:'00000000-0000-4000-8000-000000000003',disabled:'00000000-0000-4000-8000-000000000004',job:'00000000-0000-4000-8000-000000000123'};
test('only exact unclaimed queued job cancels; claimed, transmitted and other IT requests stay unchanged',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema app_private;
    create table public.profiles(user_id uuid,active boolean,archived_at timestamptz,role text);
    insert into public.profiles values ('${ids.owner}',true,null,'owner'),('${ids.it}',true,null,'it'),
     ('${ids.other}',true,null,'it'),('${ids.disabled}',false,null,'owner');
    create table app_private.firmware_jobs(id uuid primary key,unit text,camera_id bigint,by_user uuid,
      state text,started_at timestamptz,finished_at timestamptz,lease uuid,lease_until timestamptz,note text,updated_at timestamptz);
    insert into app_private.firmware_jobs values ('${ids.job}','SS009',42,'${ids.it}','queued',null,null,null,null,null,null);`);
  await db.exec(sql);
  const cancel=async(actor=ids.it,unit='SS009',camera=42)=>(await db.query('select public.cos_fw_cancel_queued_v1($1,$2,$3,$4) as result',[ids.job,unit,camera,actor])).rows[0].result;
  const row=async()=>(await db.query('select * from app_private.firmware_jobs')).rows[0];
  assert.equal(await cancel(ids.other),null);
  assert.equal(await cancel(ids.disabled),null);
  assert.equal(await cancel(ids.owner,'OTHER'),null);
  assert.equal(await cancel(ids.owner,'SS009',43),null);
  await db.exec('SET ROLE authenticated');
  await assert.rejects(cancel(ids.owner),/permission denied/);
  await db.exec('RESET ROLE');
  await db.exec("update app_private.firmware_jobs set state='checking',lease=gen_random_uuid(),lease_until=now()+interval '2 minutes'");
  assert.equal(await cancel(ids.owner),null);
  assert.equal((await row()).state,'checking');
  await db.exec("update app_private.firmware_jobs set state='downloading',started_at=now(),lease=null,lease_until=null");
  assert.equal(await cancel(ids.owner),null);
  assert.equal((await row()).state,'downloading');
  await db.exec("update app_private.firmware_jobs set state='queued',started_at=null,lease=gen_random_uuid()");
  assert.equal(await cancel(ids.owner),null);
  await db.exec('update app_private.firmware_jobs set lease=null');
  await db.exec('SET ROLE service_role');
  const done=await cancel(ids.owner);
  assert.equal(done.state,'held');
  assert.equal(done.cancelled_by,ids.owner);
  assert.equal(done.started_at,null);
  assert.match(done.note,/No firmware command was sent/);
  assert.equal(await cancel(ids.owner),null);
  await db.exec('RESET ROLE');
  assert.notEqual((await row()).finished_at,null);
 } finally { await db.close(); }
});
