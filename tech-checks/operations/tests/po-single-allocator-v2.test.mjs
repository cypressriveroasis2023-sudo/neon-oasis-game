// Isolated DB rehearsal: synthetic fixture only. No production connection.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const oldSql=readFileSync(new URL('../../docs/db-changes/20261223_work_desk.sql',import.meta.url),'utf8');
const sql=readFileSync(new URL('../db/draft-po-single-allocator-v2.sql',import.meta.url),'utf8');
const U=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('single allocator: manual/auto reservation, tracker confirmation, receipt outbox and guards',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table public.profiles(user_id uuid primary key,role text not null,active boolean not null default true,archived_at timestamptz,full_name text);
 insert into public.profiles(user_id,role) values('${U(1)}','owner'),('${U(2)}','service'),('${U(3)}','service'),('${U(4)}','pending'),('${U(5)}','service');`);
 await db.exec(oldSql);
 await db.exec(sql);
 const one=async(q,params=[]) => (await db.query(q,params)).rows[0];
 const reserve=async(r,mode,actor=null)=>(await one('select public.cos_po_reserve_v2($1,$2,$3) r',[r,mode,actor])).r;
 const ask=async(n,staff,material,amount)=>{
   const r=U(n);
   await db.query('insert into public.cos_po_requests(id,asked_by,vendor,what,amount_limit,unit) values($1,$2,$3,$4,$5,$6)',[r,staff,'Fake shop','One '+material,amount,'Fake job']);
   await db.query("insert into app_private.po_admission_v2(request_id,staff_id,request_vendor,request_what,request_unit,job_key,site_key,vendor_key,material_keys,fingerprint,total_cents,auto_eligible,routine_category,evidence_receipt,issuance_fields) values($1,$2,'Fake shop',$3,'Fake job','job-1','site-1','vendor-1',$4,$5,$6,true,true,'fixture-admission','{\"staff_initials\":\"XX\",\"vendor\":\"Fake shop\",\"quantity\":1,\"description\":\"Sample\",\"payment_type\":\"fixture\",\"issuance_state\":\"estimated\"}'::jsonb)",[r,staff,'One '+material,[material],staff+':'+material,amount*100]);
   return r;
 };
 assert.deepEqual(await one("select has_function_privilege('authenticated','public.cos_po_reserve_v2(uuid,text,uuid)','execute') a,has_function_privilege('anon','public.cos_po_confirm_tracker_v2(uuid,uuid,integer,integer,integer,jsonb,text)','execute') b,has_function_privilege('service_role','public.cos_po_reserve_v2(uuid,text,uuid)','execute') c"),{a:false,b:false,c:true});
 const a=await ask(11,U(2),'sand',250), b=await ask(12,U(2),'rebar',250), c=await ask(13,U(2),'wire',50), duplicate=await ask(14,U(2),'sand',250), testReq=await ask(15,U(5),'bracket',20);
 assert.equal((await reserve(a,'manual',U(1))).error,'disabled');
 assert.equal((await one('select public.cos_po_decide_v1($1,$2,true,$3) r',[a,U(1),''])).r.error,'use_shared_allocator');
 const base=(await one('select next_number n from public.cos_po_counter where one')).n;
 const {day,year,weekday}=await one("select (now() at time zone 'America/Chicago')::date::text AS \"day\",extract(year from now() at time zone 'America/Chicago')::int AS \"year\",extract(isodow from now() at time zone 'America/Chicago')::int AS weekday");
 await db.query("update app_private.po_allocator_control_v2 set enabled=true,auto_enabled=true,auto_first_day=$1,auto_last_day=$1,tracker_year=$2,cutover_receipt='fixture',mail_reconciliation_receipt='fixture',budget_reconciliation_receipt='fixture' where one",[day,year]);
 await db.query("insert into app_private.po_issuer_acl_v2 values($1,'owner',true,$1,now()),($2,'accounting',true,$1,now())",[U(1),U(4)]);
 await db.query("insert into app_private.po_staff_v2 values($1,true,false,true,'sms-tech'),($2,true,true,false,null)",[U(2),U(5)]);
 for(let i=0;i<6;i++)await db.query("insert into app_private.po_tracker_rows_v2 values($1,$2,7,$3,'{}','fixture')",[base+i,year,10+i]);
 assert.equal((await reserve(a,'manual',U(3))).error,'issuer_unverified');
 assert.equal((await reserve(testReq,'manual',U(1))).error,'staff_unverified');
 // Owner and Accounting use identical counter/lock; no number disclosed until confirmed.
 assert.deepEqual(await reserve(a,'manual',U(1)),{ok:true,state:'reserved',po_number:null});
 assert.equal((await reserve(a,'manual',U(1))).idempotent,true);
 assert.equal((await one('select po_number from public.cos_po_requests where id=$1',[a])).po_number,null);
 assert.equal((await reserve(duplicate,'manual',U(4))).error,'duplicate_review');
 if(weekday<=5){
   assert.equal((await reserve(b,'auto')).state,'reserved');
   assert.equal((await reserve(c,'auto')).error,'daily_limit');
 }else{
   assert.equal((await reserve(b,'auto')).error,'auto_disabled');
   assert.equal((await reserve(b,'manual',U(4))).state,'reserved');
 }
 assert.equal((await one('select next_number n from public.cos_po_counter where one')).n,base+2);
 await assert.rejects(db.query("update public.cos_po_requests set status='cancelled' where id=$1",[a]));
 assert.equal((await one('select public.cos_po_claim_tracker_v2($1) r',[b])).r.error,'prior_intent_unresolved');
 const claim=(await one('select public.cos_po_claim_tracker_v2($1) r',[a])).r;
 assert.equal(claim.state,'publishing');
 assert.equal((await one('select public.cos_po_claim_tracker_v2($1) r',[a])).r.error,'not_claimable');
 assert.equal((await one('select count(*)::int n from app_private.po_sms_outbox_v2')).n,0);
 const confirm=async(row,receipt='fixture-receipt')=>(await one("select public.cos_po_confirm_tracker_v2($1,$2,$3,$4,$5,$6,$7) r",[a,claim.claim,claim.year,claim.sheet_id,claim.row_index,JSON.stringify(row),receipt])).r;
 assert.equal((await confirm({wrong:true})).error,'readback_mismatch');
 assert.equal((await one('select public.cos_po_tracker_unknown_v2($1,$2) r',[a,claim.claim])).r,true);
 assert.equal((await one('select public.cos_po_claim_tracker_v2($1) r',[b])).r.error,'prior_intent_unresolved');
 assert.equal((await confirm(claim.expected_row)).state,'issued');
 assert.equal((await confirm(claim.expected_row)).idempotent,true);
 assert.equal((await one('select po_number from public.cos_po_requests where id=$1',[a])).po_number,base);
 assert.equal((await one('select count(*)::int n from app_private.po_sms_outbox_v2')).n,1);
 assert.equal((await one('select public.cos_po_claim_tracker_v2($1) r',[b])).r.number,base+1);
 assert.equal((await one('select state from app_private.po_sms_outbox_v2')).state,'awaiting_sender');
 }finally{await db.close();}
});
