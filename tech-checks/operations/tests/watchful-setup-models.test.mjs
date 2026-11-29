import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

// The 4 models added on 2026-11-28: each is on its unit type's list with its own checklist, borrowed from the
// closest model, marked unconfirmed; the v1 catalog is untouched; the rollback takes them off every list.
const file = name => readFileSync(new URL('../../database-maintenance/' + name, import.meta.url), 'utf8');
const josh = '00000000-0000-4000-8000-0000000000a1';
const ADDED = {'ALI-PB50-UAI-D': ['Solar Spotter (SS)', 'ALI-PB50-LUAIS'], 'ALI-FB81-LUA-D': ['Solar Spotter (SS)', 'ALI-FB41-LUA-D'],
  'ALI-NR080F-1': ['Spotter (NVR trailer)', 'ALI-NR040F-1'], 'ALI-HR040F-1': ['Spotter (NVR trailer)', 'ALI-NR040F-1']};

test('the 4 models apply, build a checklist, and roll back', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create schema storage; create schema app_private;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
    create type public.app_role as enum ('pending','it','service','owner');
    create table public.profiles(user_id uuid primary key, role public.app_role, active boolean default true, archived_at timestamptz, full_name text, username text);
    create table public.camera_devices(id bigserial primary key, unit_key text, device_name text, device_type text, device_model text,
      tech_check_unit_type text, do_not_use boolean default false, activation_state text);
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
    alter table storage.objects enable row level security;
    insert into public.profiles(user_id, role, full_name) values ('${josh}','service','Josh');
    insert into public.camera_devices(unit_key, device_name, device_type, device_model, tech_check_unit_type) values
      ('SPOTTER 197','Spotter 197','NVR','ALI-NR080F-1','NVR');`);
  await db.exec(file('watchful-setup-check-v1.sql'));
  const count = async t => Number((await db.query(`select count(*) n from app_private.${t}`)).rows[0].n);
  const before = {m: await count('ws_device_models'), t: await count('ws_checklist_templates'), i: await count('ws_checklist_template_items')};
  const v1Items = (await db.query(`select md5(string_agg(to_jsonb(i)::text, '|' order by i.id)) h from app_private.ws_checklist_template_items i`)).rows[0].h;

  await db.exec(file('watchful-setup-models-20261128.sql'));
  assert.equal(await count('ws_device_models'), before.m + 4);
  assert.equal(await count('ws_checklist_templates'), before.t + 4);
  assert.equal((await db.query(`select md5(string_agg(to_jsonb(i)::text, '|' order by i.id)) h from app_private.ws_checklist_template_items i
    where template_id in (select id from app_private.ws_checklist_templates where name not similar to '%(${Object.keys(ADDED).join('|')})')`)).rows[0].h,
    v1Items, 'no v1 template item changed');

  const as = who => db.query("select set_config('test.actor', $1, false)", [who]);
  await as(josh);
  for (const [model, [unitType, src]] of Object.entries(ADDED)) {
    const opts = (await db.query('select public.ws_options_v1($1) v', [unitType])).rows[0].v;
    assert.ok(Object.values(opts.choices).flat().some(c => c.model === model), model + ' on the ' + unitType + ' list');
    const r = (await db.query(`select (select count(*) from app_private.ws_checklist_template_items where template_id = t.id) n,
        (select count(*) from app_private.ws_checklist_template_items i join app_private.ws_checklist_templates s on s.id = i.template_id
           join app_private.ws_device_models sm on sm.id = s.device_model_id where sm.model = $2 and s.status = 'published') src_n,
        (select count(*) from app_private.ws_checklist_template_items where template_id = t.id and standard_status = 'CONFIRMED') confirmed,
        (select bool_and(help_text like '%borrowed from the ' || $2 || '%') from app_private.ws_checklist_template_items where template_id = t.id) says_where
      from app_private.ws_checklist_templates t join app_private.ws_device_models m on m.id = t.device_model_id
      where m.model = $1 and t.status = 'published'`, [model, src])).rows[0];
    assert.equal(Number(r.n), Number(r.src_n), model + ' has every step of ' + src);
    assert.equal(Number(r.confirmed), 0, model + ' steps are all unconfirmed');
    assert.equal(r.says_where, true, model + ' help says where its steps come from');
  }
  assert.ok((await db.query("select 1 from app_private.ws_placeholders where key like '%ALI-NR080F-1%'")).rows.length, 'own event-path placeholder');

  // a tech starts SPOTTER 197 and picks the NR080F-1: the recorder steps come from its own checklist
  let c = (await db.query("select public.ws_start_v1('SPOTTER 197','Spotter 197',null,'Spotter (NVR trailer)','new') v")).rows[0].v;
  const nr080 = (await db.query("select id from app_private.ws_device_models where model = 'ALI-NR080F-1'")).rows[0].id;
  const fb21 = (await db.query("select id from app_private.ws_device_models where model = 'ALI-FB21-A' and device_role = 'camera_on_nvr_channel'")).rows[0].id;
  c = (await db.query('select public.ws_save_selection_v1($1,false,$2,null,null,null,$3) v', [c.id, nr080,
    JSON.stringify([1, 2].map(p => ({position: p, role: 'camera_on_nvr_channel', model_id: fb21, name: 'Spotter 197 ch' + p})))])).rows[0].v;
  const its = c.sections.flatMap(s => s.items);
  assert.equal(its.filter(i => /^N[1-4]$/.test(i.code)).length, 8, 'N1-N4 on each of 2 channels');
  assert.ok(JSON.stringify(its).includes('borrowed from the ALI-NR040F-1'));

  await db.exec(file('watchful-setup-models-20261128-rollback.sql'));
  for (const [model, [unitType]] of Object.entries(ADDED)) {
    const opts = (await db.query('select public.ws_options_v1($1) v', [unitType])).rows[0].v;
    assert.ok(!Object.values(opts.choices).flat().some(x => x.model === model), model + ' off the list after rollback');
  }
  const kept = (await db.query('select public.ws_check_v1($1) v', [c.id])).rows[0].v;
  assert.equal(kept.sections.flatMap(s => s.items).length, its.length, 'a started check keeps its steps');
  await db.close();
});
