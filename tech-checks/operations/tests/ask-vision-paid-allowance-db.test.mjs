import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';

test('Ask Vision paid allowance enforces global rolling cap, turn cap, exact status/model and service-only reservation',async()=>{
 const db=new PGlite();
 const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',c='00000000-0000-4000-8000-000000000003',free='00000000-0000-4000-8000-000000000004',closed='00000000-0000-4000-8000-000000000005';
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
  create table public.cos_ask_vision_turns(id uuid primary key,status text,actor_role text,model text);
  create table public.cos_ask_vision_events(id bigint generated always as identity primary key,turn_id uuid references public.cos_ask_vision_turns(id),kind text,detail jsonb,created_at timestamptz default now());
  alter table public.cos_ask_vision_turns enable row level security;
  alter table public.cos_ask_vision_events enable row level security;
  grant select,update on public.cos_ask_vision_turns to service_role;
  grant select,insert on public.cos_ask_vision_events to service_role;
  grant usage,select on sequence public.cos_ask_vision_events_id_seq to service_role;
  insert into public.cos_ask_vision_turns values
  ('${a}','running','owner','gpt-5.6-terra'),('${b}','running','it','gpt-5.6-terra'),('${c}','running','it','gpt-5.6-terra'),('${free}','running','owner','openai/gpt-oss-120b'),('${closed}','completed','owner','gpt-5.6-terra');`);
  await db.exec(readFileSync(new URL('../../docs/db-changes/20261225_ask_vision_paid_allowance.sql',import.meta.url),'utf8'));
  const q=async(sql,params=[]) => (await db.query(sql,params)).rows[0];
  const reserve=async(id,num,limit=6)=>(await q('select public.cos_ask_vision_reserve_paid_call_v1($1,$2,$3) reserved',[id,num,limit])).reserved;
  assert.equal((await q("select has_function_privilege('anon','public.cos_ask_vision_reserve_paid_call_v1(uuid,int,int)','execute') x")).x,false);
  assert.equal((await q("select has_function_privilege('authenticated','public.cos_ask_vision_reserve_paid_call_v1(uuid,int,int)','execute') x")).x,false);
  await db.exec('set role service_role');
  assert.equal(await reserve(free,1),false);assert.equal(await reserve(closed,1),false);
  assert.equal(await reserve(a,2),false);assert.equal(await reserve(a,1,25),false);assert.equal(await reserve(a,1,0),false);
  assert.equal(await reserve(a,1),true);assert.equal(await reserve(a,1),false);
  for(let n=2;n<=4;n++)assert.equal(await reserve(a,n),true);
  assert.equal(await reserve(a,5),false);
  assert.equal(await reserve(b,1),true);assert.equal(await reserve(b,2),true);
  assert.equal(await reserve(c,1),false);
  assert.equal((await q("select count(*)::int n from public.cos_ask_vision_events where detail->>'outcome'='paid_reserved'")).n,6);
  await db.exec('reset role;update public.cos_ask_vision_events set created_at=now()-interval \'25 hours\'');
  await db.exec('set role service_role');
  assert.equal(await reserve(c,1),true);
  assert.equal(await reserve(a,1),false); // no replay even when global window expires
 }finally{await db.close()}
});
