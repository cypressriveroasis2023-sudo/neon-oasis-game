import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const first=readFileSync(new URL('../../database-maintenance/cos-tech-text-v1.sql',import.meta.url),'utf8');
const longer=readFileSync(new URL('../../docs/db-changes/20261230_tech_text_longer.sql',import.meta.url),'utf8');
const rollback=readFileSync(new URL('../../docs/db-changes/20261230_tech_text_owners_rollback.sql',import.meta.url),'utf8');
const ownerPatch=readFileSync(new URL('../../docs/db-changes/20261230_tech_text_owners.sql',import.meta.url),'utf8');
const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const it='33333333-3333-4333-8333-333333333333',tech='44444444-4444-4444-8444-444444444444';
const banned='55555555-5555-4555-8555-555555555555',inactive='66666666-6666-4666-8666-666666666666',unconfirmed='77777777-7777-4777-8777-777777777777',empty='88888888-8888-4888-8888-888888888888';

test('Owner-only roster, enrollment, exact claim and audit filtering: no third-party sends or role changes',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private; create schema auth;
  create table public.profiles(user_id uuid,full_name text,username text,active boolean,archived_at timestamptz,role text);
  create table auth.users(id uuid,email_confirmed_at timestamptz,banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create table app_private.techcheck_tech_phones(user_id uuid primary key,phone text,set_by uuid,set_at timestamptz);
  create function app_private.techcheck_phone_clean_v1(p_phone text) returns text language sql as $$select case when p_phone ~ '^\\+1[2-9][0-9]{2}[2-9][0-9]{6}$' then p_phone else null end$$;`);
  const rows=[[owner,'Owner A','owner',true,true,null],[other,'Owner B','owner',true,true,null],
    [it,'IT Fixture','it',true,true,null],[tech,'Service Fixture','service',true,true,null],
    [banned,'Banned Owner','owner',true,true,'2099-01-01'],[inactive,'Inactive Owner','owner',false,true,null],
    [unconfirmed,'Unconfirmed Owner','owner',true,false,null],[empty,'Owner C','owner',true,true,null]];
  for(const [id,name,role,active,confirmed,ban] of rows){
   await db.query('insert into public.profiles values($1,$2,$2,$3,null,$4)',[id,name,active,role]);
   await db.query('insert into auth.users values($1,$2,$3,null,false)',[id,confirmed?'2026-01-01':null,ban]);
  }
  await db.query('insert into app_private.techcheck_tech_phones values($1,$2,$3,now()),($4,$5,$3,now())',[it,'+12125550111',owner,tech,'+12125550112']);
  await db.exec(first);
  await db.exec(longer);
  await db.exec(ownerPatch);
  const one=async(q,p=[]) => (await db.query(q,p)).rows[0];
  const lookup=async(id)=>(await one('select public.cos_tech_text_people_v1($1) r',[id])).r;
  const claim=async(actor,to,n=1000)=>(await one('select public.cos_tech_text_claim_v1($1,$2,$3) r',[actor,to,n])).r;
  const enroll=async(id,num)=>(await one('select public.cos_tech_text_enroll_owner_v1($1,$2) r',[id,num])).r;
  const signin=async(id)=>{await db.exec('reset role; set role authenticated;');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
  await db.exec('set role service_role');
  const before=await lookup(owner);
  assert.equal(before.ownerText,true);
  assert.deepEqual(before.ownersNeedingPhone.map(x=>x.id).sort(),[other,empty].sort());
  assert.ok(!JSON.stringify(before).includes('+1212'));
  assert.equal((await claim(owner,other)).why,'no_phone');
  assert.deepEqual((await lookup(it)).ownersNeedingPhone,[]);
  assert.equal((await lookup(tech)),null);
  await signin(it);
  await assert.rejects(enroll(other,'+12125550119'),/Only an active Owner/);
  await assert.rejects(lookup(owner),/permission denied/);
  await signin(owner);
  await assert.rejects(enroll(owner,'+12125550119'),/different active Owner account/);
  for(const id of [banned,inactive,unconfirmed,tech]) await assert.rejects(enroll(id,'+12125550119'),/different active Owner account/);
  await assert.rejects(enroll(other,'+12125550111'),/already has a phone or the number belongs/);
  assert.deepEqual(await enroll(other,'+12125550119'),{saved:true,last4:'0119'});
  await assert.rejects(enroll(other,'+12125550120'),/already has a phone/);
  await db.exec('reset role; set role service_role');
  const roster=await lookup(owner);
  assert.deepEqual(roster.people.find(x=>x.id===other),{id:other,name:'Owner B',role:'owner',last4:'0119'});
  assert.equal(roster.ownersNeedingPhone.some(x=>x.id===other),false);
  assert.equal((await lookup(it)).people.some(x=>x.id===other),false);
  assert.equal((await claim(it,other)).why,'no_phone'); // forged exact ID denied at claim
  assert.equal((await claim(owner,other)).ok,true);
  assert.equal((await claim(owner,tech)).ok,true);
  assert.equal((await lookup(owner)).recent.some(x=>x.to==='Owner B'),true);
  assert.equal((await lookup(it)).recent.some(x=>x.to==='Owner B'),false);
  assert.equal((await lookup(it)).recent.some(x=>x.to==='Service Fixture'),true);
  await db.exec('reset role');
  const row=await one('select user_id,set_by,right(phone,4) last4 from app_private.techcheck_tech_phones where user_id=$1',[other]);
  assert.deepEqual(row,{user_id:other,set_by:owner,last4:'0119'});
  assert.equal((await one('select count(*)::int n from app_private.tech_texts where owner_recipient')).n,1);
  assert.equal((await one('select role from public.profiles where user_id=$1',[other])).role,'owner');
  await db.query('update auth.users set banned_until=now()+interval \'1 hour\' where id=$1',[other]);
  await db.exec('set role service_role');
  assert.equal((await claim(owner,other)).why,'no_phone');
  assert.equal((await lookup(owner)).people.some(x=>x.id===other),false);
  await db.exec('reset role');
  await db.exec('set role anon');
  await assert.rejects(enroll(empty,'+12125550121'),/permission denied/);
  await db.exec('reset role');
  await db.exec(rollback);
  await db.exec('set role service_role');
  assert.equal((await lookup(owner)).people.some(x=>x.id===other),false);
  assert.equal((await lookup(it)).recent.some(x=>x.to==='Owner B'),false);
  assert.equal((await claim(owner,tech,1200)).ok,true); // longer texts remain
  await db.exec('reset role');
  assert.equal((await one('select count(*)::int n from app_private.tech_texts where owner_recipient')).n,1);
  assert.equal((await one('select right(phone,4) n from app_private.techcheck_tech_phones where user_id=$1',[other])).n,'0119');
 }finally{await db.close();}
});
