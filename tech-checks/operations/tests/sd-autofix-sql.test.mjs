// The SD automatic-fix record (docs/db-changes/20261230_sd_autofix.sql) on a blank PostgreSQL: a camera is listed once a
// day, only a device just marked restart_due may be restarted, the read gives what COS did, and browsers cannot call it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql = readFileSync(new URL('../../docs/db-changes/20261230_sd_autofix.sql', import.meta.url), 'utf8');

test('the automatic fix record', async () => {
  const db = new PGlite();
  await db.exec('create role anon; create role authenticated; create role service_role; create schema app_private;');
  await db.exec(sql);
  const one = async (q, p = []) => (await db.query(q, p)).rows[0];
  const rows = JSON.stringify([{ id: 2, unit: 'SPOTTER 292', kind: 'recorder', problem: 'none', nights: 3 }, { id: 3, unit: 'SPOTTER 260', kind: 'camera', problem: 'partial', nights: 19 }]);
  assert.equal((await one(`select public.cos_sd_autofix_seed_v1('2026-12-29', $1::jsonb) n`, [rows])).n, 2);
  assert.equal((await one(`select public.cos_sd_autofix_seed_v1('2026-12-29', $1::jsonb) n`, [rows])).n, 0);           // once a day
  const open = (await db.query(`select * from public.cos_sd_autofix_open_v1('2026-12-29', 10)`)).rows;
  assert.deepEqual(open.map(r => [Number(r.camera_device_id), r.state]), [[2, 'new'], [3, 'new']]);
  assert.equal((await one(`select public.cos_sd_autofix_may_restart_v1(2) ok`)).ok, false);                         // not marked
  await db.query(`select public.cos_sd_autofix_set_v1($1, 'restart_due', null, null, false, null)`, [open[0].id]);
  assert.equal((await one(`select public.cos_sd_autofix_may_restart_v1(2) ok`)).ok, true);
  await db.query(`select public.cos_sd_autofix_set_v1($1, 'restarting', null, null, true, 'sent')`, [open[0].id]);
  assert.equal((await one(`select public.cos_sd_autofix_may_restart_v1(2) ok`)).ok, false);                         // never twice
  await db.query(`select public.cos_sd_autofix_set_v1($1, 'fixed', 'COS restarted it and it is recording again.', null, false, null)`, [open[0].id]);
  await db.query(`select public.cos_sd_autofix_set_v1($1, 'physical', null, 'It keeps losing recording.', false, null)`, [open[1].id]);
  const read = (await one(`select public.cos_sd_autofix_read_v1('2026-12-29') r`)).r;
  assert.equal(read['2'].state, 'fixed'); assert.ok(read['2'].restartedAt); assert.equal(read['3'].why, 'It keeps losing recording.');
  assert.equal((await db.query(`select * from public.cos_sd_autofix_open_v1('2026-12-29', 10)`)).rows.length, 0);
  await assert.rejects(db.query(`select public.cos_sd_autofix_set_v1(1, 'gone', null, null, false, null)`));
  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    await assert.rejects(db.query(`select public.cos_sd_autofix_read_v1('2026-12-29')`), /permission denied/);
    await db.exec('reset role');
  }
});
