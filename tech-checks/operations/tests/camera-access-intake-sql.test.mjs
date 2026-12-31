import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const migration=readFileSync(new URL('../../docs/db-changes/20261230_camera_access_intake.sql',import.meta.url),'utf8');
const owner='11111111-1111-4111-8111-111111111111',it='22222222-2222-4222-8222-222222222222',service='33333333-3333-4333-8333-333333333333',banned='44444444-4444-4444-8444-444444444444';
const hash=n=>n.repeat(64);
test('service-only one-time intake, exact current site, test separation, PII private and review not access grant',async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon; create role authenticated; create role service_role; create schema auth; create schema app_private; create table public.profiles(user_id uuid,role text,active boolean,archived_at timestamptz,must_change_password boolean); create table auth.users(id uuid,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean,banned_until timestamptz); create table app_private.cos_mhelp_field_list(mhelp_product_id text,unit_number text,customer text,source_address text,placement text,lifecycle text,hold_reason text,refreshed_at timestamptz)");
  for(const [id,role,until] of [[owner,'owner',null],[it,'it',null],[service,'service',null],[banned,'owner','2099-01-01']]){
   await db.query("insert into public.profiles values($1,$2,true,null,false)",[id,role]);
   await db.query("insert into auth.users values($1,now(),null,false,$2)",[id,until]);
  }
  await db.exec("insert into app_private.cos_mhelp_field_list values ('123456','Ranger fixture','Sample Customer','123 Sample St','FIELD','UNFLAGGED',null,now()),('654321','Held','Sample Customer','123 Sample St','FIELD','UNFLAGGED','hold',now()),('987654','Shop','Sample Customer','123 Sample St','SHOP','UNFLAGGED',null,now()),('111222','Stale','Sample Customer','123 Sample St','FIELD','UNFLAGGED',null,now()-interval '2 days')");
  await db.exec(migration);
  const one=async(q,p=[])=>(await db.query(q,p)).rows[0].r;
  const fn=async(name,p)=>one('select public.cos_camera_access_'+name+'_v1('+p.map((_,i)=>'$'+(i+1)).join(',')+') r',p);
  await db.exec('set role anon');
  await assert.rejects(fn('check',[hash('a')]),/permission denied/);
  await assert.rejects(fn('list',[owner]),/permission denied/);
  await assert.rejects(db.query('select * from app_private.cos_camera_access_requests'),/permission denied/);
  await db.exec('reset role; set role authenticated');
  await assert.rejects(fn('create',[owner,hash('a'),'test',null,null,null]),/permission denied/);
  await db.exec('reset role; set role service_role');
  assert.deepEqual(await fn('prepare',[owner,'123456']),{productId:'123456',unit:'Ranger fixture',customer:'Sample Customer',address:'123 Sample St'});
  for(const id of ['654321','987654','111222','999999'])assert.equal(await fn('prepare',[owner,id]),null);
  for(const actor of [it,service,banned])assert.equal(await fn('create',[actor,hash('a'),'test',null,null,null]),null);
  assert.equal(await fn('create',[owner,hash('a'),'field','123456','Wrong Customer','123 Sample St']),null);
  assert.equal(await fn('create',[owner,hash('a'),'test','123456','Sample Customer','123 Sample St']),null);
  const field=await fn('create',[owner,hash('a'),'field','123456','Sample Customer','123 Sample St']);
  const sample=await fn('create',[owner,hash('b'),'test',null,null,null]);
  assert.equal(field.kind,'field');assert.equal(sample.kind,'test');
  const submit=async(h,over=[])=>fn('submit',[h,'Alex Fixture','Sample Customer','Sample Project','alex@example.invalid','+12125550123','yes','alibi@example.invalid'].map((v,i)=>over[i]===undefined?v:over[i]));
  assert.equal(await fn('check',[hash('a')]),true);
  assert.equal(await fn('list',[service]),null);
  assert.equal(await submit(hash('a'),[,,'','']),false);
  assert.equal(await submit(hash('a'),[,,,,,,'no','alibi@example.invalid']),false);
  assert.equal(await submit(hash('a'),[,,,,,,'yes',null]),false);
  assert.equal(await submit(hash('a')),true);
  assert.equal(await submit(hash('a')),false);
  assert.equal(await fn('check',[hash('a')]),false);
  assert.equal(await fn('revoke',[owner,field.id]),false);
  assert.equal(await fn('revoke',[it,sample.id]),false);
  assert.equal(await fn('revoke',[owner,sample.id]),true);
  assert.equal(await fn('check',[hash('b')]),false);
  assert.equal(await submit(hash('b')),false);
  const rows=await fn('list',[it]);const row=rows.find(r=>r.id===field.id);
  assert.equal(row.fullName,'Alex Fixture');assert.equal(row.email,'alex@example.invalid');assert.equal(row.scopeCurrent,true);
  assert.ok(!JSON.stringify(rows).includes(hash('a')));assert.ok(!JSON.stringify(rows).includes('token_hash'));
  assert.equal(await fn('review',[service,field.id,'reviewed']),false);
  assert.equal(await fn('review',[it,field.id,'follow_up']),true);
  assert.equal(await fn('review',[it,field.id,'reviewed']),false);
  assert.equal((await fn('list',[owner])).find(r=>r.id===field.id).outcome,'follow_up');
  const expires=await fn('create',[owner,hash('d'),'test',null,null,null]);assert.equal(expires.kind,'test');
  await db.exec('reset role');
  await db.query("update app_private.cos_camera_access_requests set expires_at=now()-interval '1 second' where id=$1",[expires.id]);
  await db.exec("update app_private.cos_mhelp_field_list set customer='changed' where mhelp_product_id='123456'");
  await db.exec('set role service_role');
  assert.equal(await fn('check',[hash('d')]),false);assert.equal(await submit(hash('d')),false);
  assert.equal((await fn('list',[owner])).find(r=>r.id===field.id).scopeCurrent,false);
  assert.equal(await fn('create',[owner,hash('e'),'field','123456','Sample Customer','123 Sample St']),null);
 }finally{await db.close();}
});