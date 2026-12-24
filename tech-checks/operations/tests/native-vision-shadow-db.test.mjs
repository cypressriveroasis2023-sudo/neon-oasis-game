import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
test('native review ledger atomically enforces exact revision, duplicates, daily cap and service-only access',async()=>{
 const db=new PGlite();
 const id='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',entry='00000000-0000-4000-8000-000000000003',sample='00000000-0000-4000-8000-000000000004';
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
  create schema app_private;
  create table public.cos_investigations(id uuid primary key,owner_id uuid,revision int,status text,phase text,approved_at timestamptz,work jsonb);
  create function app_private.investigation_owner(p uuid) returns boolean language sql as $$select p='${owner}'::uuid$$;
  insert into public.cos_investigations values('${id}','${owner}',1,'running','review',null,'{"evidence":[{"id":"${entry}","sha256":"test","samples":[{"id":"${sample}"}]}]}');`);
  await db.exec(readFileSync(new URL('../../docs/db-changes/20261224_native_vision_shadow.sql',import.meta.url),'utf8'));
  const q=async(s,a=[]) => (await db.query(s,a)).rows[0];
  const reserve=async(n,rev=1)=>(await q('select public.cos_native_vision_reserve_v1($1,$2,$3,$4,$5) a',[id,rev,n.toString(16).padStart(64,'0'),'gpt-5.6-terra',1])).a;
  assert.equal((await q("select has_function_privilege('anon','public.cos_native_vision_reserve_v1(uuid,int,text,text,int)','execute') x")).x,false);
  assert.equal((await q("select has_table_privilege('authenticated','app_private.cos_native_vision_attempts','select') x")).x,false);
  assert.equal((await reserve(1,2)).state,'stale');
  const first=await reserve(1);assert.equal(first.state,'reserved');assert.equal((await reserve(1)).state,'held');
  const candidate={entryId:entry,frameIds:[sample],observations:[{sample:1,visible:'Vehicle visible.',uncertainty:'Motion not established.'}],limitation:'Sampled stills only.'};
  const done=await q('select public.cos_native_vision_finish_v1($1,$2,$3,$4,$5) a',[first.id,JSON.stringify(candidate),100,40,'gpt-5.6-terra']);assert.equal(done.a.state,'completed');
  assert.equal((await reserve(1)).state,'cached');
  for(let n=2;n<=6;n++)assert.equal((await reserve(n)).state,'reserved');
  assert.equal((await reserve(7)).state,'budget');
  const row=await q('select status,phase,revision from public.cos_investigations where id=$1',[id]);assert.deepEqual(row,{status:'running',phase:'review',revision:1});
  for(let i=10;i<14;i++){
    const other='00000000-0000-4000-8000-'+String(i).padStart(12,'0');
    await q("insert into public.cos_investigations values($1,$2,1,'running','review',null,'{}') returning id",[other,owner]);
    for(let n=0;n<6;n++){
      const a=(await q('select public.cos_native_vision_reserve_v1($1,1,$2,$3,1) a',[other,String(n).padStart(64,'0'),'gpt-5.6-terra'])).a;
      assert.equal(a.state,i===13?'budget':'reserved');
    }
  }
  assert.equal((await q('select count(*)::int n from app_private.cos_native_vision_attempts')).n,24);
 }finally{await db.close();}
});
