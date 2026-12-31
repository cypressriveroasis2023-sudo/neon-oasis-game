import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const file=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const manual=file('../../database-maintenance/cos-tech-text-v1.sql');
const longer=file('../../docs/db-changes/20261230_tech_text_longer.sql');
const owners=file('../../docs/db-changes/20261230_tech_text_owners.sql');
const draft=file('../../docs/db-changes/20261231_scheduled_dispatch_claim_draft.sql');
// Fictitious local accounts, approved snapshots and reserved test numbers. No connections or real sends.
const owner='11111111-1111-4111-8111-111111111111', tech='22222222-2222-4222-8222-222222222222',shop='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444';
const day='2026-12-31',now=`${day}T13:04:00Z`,sourceRead=`${day}T13:00:00Z`;
const hash=n=>n.toString(16).padStart(64,'0');
const claimArgs=(p,v={})=>{const r={recipient:tech,kind:'summary',job:'',appointment:'',version:'summary1',body:hash(1),chars:80,segments:1,...v};return [day+'|'+r.recipient+'|'+r.kind+'|'+r.job+'|'+r.appointment+'|'+r.body,day,r.recipient,r.kind,r.job||null,r.appointment||null,r.version,r.body,p.version,p.manifest,'c1',p.source,owner,r.chars,r.segments,now];};

test('draft dedicated dispatch claim protects Owner review, exact manifest, atomic shared budget, immutable receipt ledger',async t=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;create schema app_private;create schema auth;
  create table public.profiles(user_id uuid primary key,full_name text,username text,active boolean,archived_at timestamptz,role text);
  create table auth.users(id uuid primary key,email_confirmed_at timestamptz,banned_until timestamptz,deleted_at timestamptz,is_anonymous boolean);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create table app_private.techcheck_tech_phones(user_id uuid primary key,phone text,set_by uuid,set_at timestamptz);
  create function app_private.techcheck_phone_clean_v1(p_phone text) returns text language sql as $$select case when p_phone ~ '^\\+1[2-9][0-9]{2}[2-9][0-9]{6}$' then p_phone else null end$$;`);
  for(const [id,name,role] of [[owner,'Fixture Owner','owner'],[tech,'Fixture Service','service'],[shop,'Fixture Shop','it'],[other,'Fixture Other','owner']]){
   await db.query('insert into public.profiles values($1,$2,$2,true,null,$3)',[id,name,role]);
   await db.query('insert into auth.users values($1,$2,null,null,false)',[id,'2026-01-01']);
  }
  await db.query('insert into app_private.techcheck_tech_phones values($1,$2,$3,now()),($4,$5,$3,now()),($6,$7,$3,now())',[tech,'+12025550101',owner,shop,'+12025550102',other,'+12025550103']);
  await db.exec(manual);await db.exec(longer);await db.exec(owners);await db.exec(draft);
  const one=async(q,p=[]) => (await db.query(q,p)).rows[0];
  const role=async(r)=>{await db.exec(`reset role;set role ${r}`);};
  const sign=async(id)=>{await role('authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
  const claim=async(p,v={},override={})=>{await db.exec('reset role');const args=claimArgs(p,v);for(const [idx,val] of Object.entries(override))args[Number(idx)]=val;return (await one('select app_private.cos_dispatch_claim_at_v1('+args.map((_,i)=>'$'+(i+1)).join(',')+') r',args)).r;};
  const finish=async(id,outcome='accepted',receipt='receipt-fixture',code=null)=>{await role('service_role');const r=(await one('select public.cos_scheduled_dispatch_finish_v1($1,$2,$3,$4) r',[id,outcome,receipt,code])).r;await db.exec('reset role');return r;};
  const review=async(p,manifest=p.manifest,actor=owner,reviewAt=now)=>{await db.exec('reset role');return (await one('select app_private.cos_dispatch_review_at_v1($1,$2,$3,$4,true,$5) r',[actor,'c1',p.id,manifest,reviewAt])).r;};
  const stage=async(n,opts={})=>{await db.exec('reset role');const p={id:`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,version:'p'+n,source:'s'+n,manifest:hash(100+n)};
   await db.query('update app_private.cos_dispatch_plans_v1 set is_current=false where is_current');
   await db.query(`insert into app_private.cos_dispatch_plans_v1(id,dispatch_day,version,config_revision,source_revision,source_read_at,source_complete,source_verified,holiday,manifest_hash,is_current) values($1,$2,$3,'c1',$4,$5,true,true,'working',$6,true)`,[p.id,day,p.version,p.source,sourceRead,p.manifest]);
   await db.query(`insert into app_private.cos_dispatch_people_v1 values($1,$2,'service','11','working'),($1,$3,'shop','','working')`,[p.id,tech,shop]);
   await db.query(`insert into app_private.cos_dispatch_appointments_v1 values($1,'21','22',$2,$3)`,[p.id,tech,`${day}T15:00:00Z`]);
   await db.query(`insert into app_private.cos_dispatch_messages_v1(plan_id,recipient_id,ordinal,kind,job_id,appointment_id,version,body_hash,chars,segments) values($1,$2,0,'summary','','','summary1',$4,80,1),($1,$2,1,'job','22','21',$5,$6,100,1),($1,$3,0,'shop_plan','','',$7,$8,90,1)`,[p.id,tech,shop,hash(1),opts.jobVersion??'job1',opts.jobHash??hash(2),opts.shopVersion??'shop1',opts.shopHash??hash(3)]);
   return p;
  };
  const job={kind:'job',job:'22',appointment:'21',version:'job1',body:hash(2),chars:100,segments:1};
  const shopMsg={recipient:shop,kind:'shop_plan',version:'shop1',body:hash(3),chars:90,segments:1};
  let p;
  await t.test('disabled default; service only claim/finish, Owner JWT review, private DML/time injection denied',async()=>{
   assert.deepEqual(await one('select enabled,release_ready from app_private.cos_dispatch_config_v1'),{enabled:false,release_ready:false});
   for(const sig of ['public.cos_scheduled_dispatch_claim_v1(text,date,uuid,text,text,text,text,text,text,text,text,text,uuid,integer,integer)','public.cos_scheduled_dispatch_finish_v1(uuid,text,text,integer)']){
    assert.deepEqual(await one(`select has_function_privilege('service_role',$1,'execute') s,has_function_privilege('authenticated',$1,'execute') a,has_function_privilege('anon',$1,'execute') n`,[sig]),{s:true,a:false,n:false});
   }
   assert.deepEqual(await one(`select has_function_privilege('service_role','public.cos_scheduled_dispatch_review_v1(text,uuid,text,boolean)','execute') s,has_function_privilege('authenticated','public.cos_scheduled_dispatch_review_v1(text,uuid,text,boolean)','execute') a,has_function_privilege('anon','public.cos_scheduled_dispatch_review_v1(text,uuid,text,boolean)','execute') n`),{s:false,a:true,n:false});
   assert.deepEqual(await one(`select has_table_privilege('service_role','app_private.cos_dispatch_messages_v1','select') s,has_table_privilege('authenticated','app_private.cos_dispatch_config_v1','update') a,has_table_privilege('anon','app_private.cos_dispatch_attempts_v1','select') n,has_function_privilege('service_role','app_private.cos_dispatch_claim_at_v1(text,date,uuid,text,text,text,text,text,text,text,text,text,uuid,integer,integer,timestamptz)','execute') h`),{s:false,a:false,n:false,h:false});
   const fake={version:'p1',source:'s1',manifest:hash(101)};await role('service_role');const args=claimArgs(fake).slice(0,15);assert.equal((await one('select public.cos_scheduled_dispatch_claim_v1('+args.map((_,i)=>'$'+(i+1)).join(',')+') r',args)).r.why,'disabled_or_sender_unverified');
   await db.exec('reset role');
  });
  await t.test('explicit source/manifest Owner review cannot enable latch or select fabricated binding',async()=>{
   await db.query("update app_private.cos_dispatch_config_v1 set revision='c1',sender_id=$1,sender_name='Fixture Owner' where singleton",[owner]);
   await db.query(`insert into app_private.cos_dispatch_staff_v1 values($1,'c1','service','11',$3),($2,'c1','shop','',$3)`,[tech,shop,sourceRead]);
   p=await stage(1);assert.equal((await review(p)).why,'release_not_ready');
   await sign(tech);await assert.rejects(one('select public.cos_scheduled_dispatch_review_v1($1,$2,$3,true)',['c1',p.id,p.manifest]),/configured active Owner/);
   await sign(other);await assert.rejects(one('select public.cos_scheduled_dispatch_review_v1($1,$2,$3,true)',['c1',p.id,p.manifest]),/configured active Owner/);
   await sign(owner);assert.equal((await one('select public.cos_scheduled_dispatch_review_v1($1,$2,$3,true) r',['wrong',p.id,p.manifest])).r.why,'config_changed');
   await db.exec('reset role');await db.exec('update app_private.cos_dispatch_config_v1 set release_ready=true where singleton'); // privileged fixture only, no actual release path
   assert.equal((await review(p,hash(999))).why,'source_or_manifest_unverified');
   await db.query("update app_private.cos_dispatch_people_v1 set team_id='99' where plan_id=$1 and recipient_id=$2",[p.id,tech]);assert.equal((await review(p)).why,'source_or_manifest_unverified');
   await db.query("update app_private.cos_dispatch_people_v1 set team_id='11' where plan_id=$1 and recipient_id=$2",[p.id,tech]);
   const earlier=`2026-12-30T22:00:00Z`;await db.query('update app_private.cos_dispatch_plans_v1 set source_read_at=$2 where id=$1',[p.id,earlier]);
   await db.query('update app_private.cos_dispatch_staff_v1 set verified_at=$1',[earlier]);assert.equal((await review(p,p.manifest,owner,'2026-12-30T22:02:00Z')).enabled,true);
   assert.equal((await claim(p)).why,'source_or_approval_changed');
   await db.query('update app_private.cos_dispatch_plans_v1 set source_read_at=$2 where id=$1',[p.id,sourceRead]);
  });
  await t.test('claim refuses wrong sender/hash, missing prior route, stale window, PTO/holiday, wrong role/duplicate phone',async()=>{
   assert.equal((await claim(p,job)).why,'prior_message_unconfirmed');
   assert.equal((await claim(p,{body:hash(900)})).why,'message_not_approved');
   assert.equal((await claim(p,{}, {12:other})).why,'disabled_or_sender_unverified');
   assert.equal((await claim(p,{}, {15:`${day}T13:17:00Z`})).why,'outside_weekday_slot');
   await db.query("update app_private.cos_dispatch_plans_v1 set source_read_at=$2 where id=$1",[p.id,`${day}T12:59:00Z`]);assert.equal((await claim(p)).why,'source_or_approval_changed');await db.query('update app_private.cos_dispatch_plans_v1 set source_read_at=$2 where id=$1',[p.id,sourceRead]);
   await db.query("update app_private.cos_dispatch_plans_v1 set holiday='unknown' where id=$1",[p.id]);assert.equal((await claim(p)).why,'source_or_approval_changed');await db.query("update app_private.cos_dispatch_plans_v1 set holiday='working' where id=$1",[p.id]);
   await db.query("update app_private.cos_dispatch_people_v1 set availability='off' where plan_id=$1 and recipient_id=$2",[p.id,tech]);assert.equal((await claim(p)).why,'source_or_approval_changed');await db.query("update app_private.cos_dispatch_people_v1 set availability='working' where plan_id=$1 and recipient_id=$2",[p.id,tech]);
   await db.query("update public.profiles set role='owner' where user_id=$1",[tech]);assert.equal((await claim(p)).why,'recipient_not_eligible');await db.query("update public.profiles set role='service' where user_id=$1",[tech]);
   await db.query('update app_private.techcheck_tech_phones set phone=$2 where user_id=$1',[other,'+12025550101']);assert.equal((await claim(p)).why,'recipient_not_eligible');await db.query('update app_private.techcheck_tech_phones set phone=$2 where user_id=$1',[other,'+12025550103']);
   assert.equal((await one('select count(*)::int n from app_private.tech_texts')).n,0);
  });
  await t.test('atomic exact claims return once, share audit, receipt immutable and unknown prevents subsequent/revised retry',async()=>{
   const c=await claim(p);assert.equal(c.status,'claimed');assert.equal(c.recipientId,tech);assert.equal(c.phone,'+12025550101');
   assert.deepEqual(await claim(p),{status:'duplicate',previous:'pending'});assert.equal((await claim(p,job)).why,'prior_message_unconfirmed');
   assert.deepEqual(await finish(c.claimId,'accepted','fixture-summary-receipt'),{ok:true,outcome:'accepted'});
   assert.deepEqual(await claim(p),{status:'duplicate',previous:'accepted'});assert.deepEqual(await finish(c.claimId,'unknown',null),{ok:false,outcome:'accepted'});
   assert.equal((await one('select count(*)::int n from app_private.tech_texts where sent_by=$1 and status=\'sent\'',[owner])).n,1);
   await assert.rejects(db.query("update app_private.cos_dispatch_attempts_v1 set body_hash=$2 where id=$1",[c.claimId,hash(99)]),/append-only/);
   await assert.rejects(db.query('delete from app_private.cos_dispatch_receipts_v1 where attempt_id=$1',[c.claimId]),/append-only/);
   const j=await claim(p,job);assert.equal(j.status,'claimed');assert.equal((await finish(j.claimId,'rejected',null,429)).why,'invalid_receipt');assert.deepEqual(await finish(j.claimId,'unknown',null),{ok:true,outcome:'unknown'});assert.deepEqual(await claim(p,job),{status:'duplicate',previous:'unknown'});
   p=await stage(2,{jobVersion:'job2',jobHash:hash(20)});assert.equal((await review(p)).enabled,true);
   assert.equal((await claim(p,{...job,version:'job2',body:hash(20)})).why,'prior_attempt_unconfirmed');
   assert.deepEqual(await claim(p),{status:'duplicate',previous:'accepted'}); // unchanged content despite new approved plan
  });
  await t.test('shop separate exact staff, ten attempts per person/day and forty shared manual sender audit rows/hour',async()=>{
   let c=await claim(p,shopMsg);assert.equal(c.status,'claimed');await finish(c.claimId,'accepted','fixture-shop1');
   for(let i=2;i<=10;i++){p=await stage(i+10,{shopVersion:'shop'+i,shopHash:hash(30+i)});assert.equal((await review(p)).enabled,true);c=await claim(p,{...shopMsg,version:'shop'+i,body:hash(30+i)});assert.equal(c.status,'claimed');await finish(c.claimId,'accepted','fixture-shop'+i);}
   p=await stage(30,{shopVersion:'shop11',shopHash:hash(41)});assert.equal((await review(p)).enabled,true);assert.equal((await claim(p,{...shopMsg,version:'shop11',body:hash(41)})).why,'daily_recipient_budget');
   assert.equal((await one('select count(*)::int n from app_private.cos_dispatch_attempts_v1 where recipient_id=$1',[shop])).n,10);
   // Simulate actual existing manual dispatch budget rows (not actual sends). Same sender identity and hour.
   await db.query(`insert into app_private.tech_texts(sent_by,sent_by_name,to_user,to_name,last4,chars,at) select $1,'Fixture Owner',$2,'Fixture Service','0101',60,$3 from generate_series(1,40)`,[owner,tech,now]);
   assert.equal((await claim(p,{...shopMsg,version:'shop11',body:hash(41)})).why,'shared_hourly_budget');
   await sign(owner);assert.equal((await one('select public.cos_scheduled_dispatch_review_v1($1,$2,$3,false) r',['c1',p.id,p.manifest])).r.enabled,false);await db.exec('reset role');assert.equal((await claim(p)).why,'disabled_or_sender_unverified');
  });
 }finally{await db.close();}
});
