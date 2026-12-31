import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const first=readFileSync(new URL('../../database-maintenance/cos-tech-text-v1.sql',import.meta.url),'utf8');
const patch=readFileSync(new URL('../../docs/db-changes/20261230_tech_text_longer.sql',import.meta.url),'utf8');
test('guarded claim limit increases without changing authorization, recipient policy, audit history or hourly limit',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private;
      create table public.profiles (user_id uuid, full_name text, username text, active boolean, archived_at timestamptz, role text);
      create table app_private.techcheck_tech_phones(user_id uuid, phone text);
      insert into public.profiles values
      ('11111111-1111-4111-8111-111111111111','Synthetic Owner','owner',true,null,'owner'),
      ('22222222-2222-4222-8222-222222222222','Synthetic Tech','tech',true,null,'service'),
      ('33333333-3333-4333-8333-333333333333','Synthetic inactive','inactive',false,null,'service');
      insert into app_private.techcheck_tech_phones values
      ('22222222-2222-4222-8222-222222222222','+12125550101'),
      ('33333333-3333-4333-8333-333333333333','+12125550102');`);
    await db.exec(first);
    const query=(q,params=[])=>db.query(q,params);
    const one=async(q,params=[]) => (await query(q,params)).rows[0];
    const signature='public.cos_tech_text_claim_v1(uuid,uuid,integer)';
    const before=(await one('select pg_get_functiondef($1::regprocedure) as def',[signature])).def;
    const owner='11111111-1111-4111-8111-111111111111', tech='22222222-2222-4222-8222-222222222222';
    const claim=async(n,actor=owner,to=tech)=>(await one('select public.cos_tech_text_claim_v1($1,$2,$3) as result',[actor,to,n])).result;
    assert.equal((await claim(601)).why,'length');
    await db.exec(patch);
    assert.equal((await one('select pg_get_functiondef($1::regprocedure) as def',[signature])).def,before.replace('p_chars > 600','p_chars > 1500'));
    for (const role of ['anon','authenticated']) {
      await db.exec('set role '+role);
      await assert.rejects(claim(1000),/permission denied/);
      await db.exec('reset role');
    }
    await db.exec('set role service_role');
    assert.equal((await claim(1501)).why,'length');
    assert.equal((await claim(1000,tech,owner)).why,'not_allowed');
    assert.equal((await claim(1000,owner,'33333333-3333-4333-8333-333333333333')).why,'no_phone');
    for(let i=0;i<40;i++) assert.equal((await claim(1490)).ok,true);
    assert.equal((await claim(1000)).why,'too_many');
    await db.exec('reset role');
    assert.deepEqual(await one('select count(*)::int as n, min(chars) as chars from app_private.tech_texts'),{n:40,chars:1490});
    await assert.rejects(db.exec(patch),/Unexpected tech text length guard/);
  } finally {await db.close();}
});
