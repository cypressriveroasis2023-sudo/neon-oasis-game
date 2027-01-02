// node --experimental-strip-types --test day_test.mjs   (synthetic people only)
import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './desk.ts';
import { checkTask, linesFor, weekday } from './day.ts';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = { id: U(1), role: 'owner', name: 'Owner' }, IT = { id: U(2), role: 'it', name: 'Alex IT' }, SHOP = { id: U(3), role: 'it', name: 'Sam Shop' }, SVC = { id: U(4), role: 'service', name: 'Svc' };
const MON = Date.parse('2027-01-04T15:00:00Z'), TUE = MON + 86400000, SAT = MON + 5 * 86400000;
function db() {
  const t = { profiles: [OWNER, IT, SHOP, SVC].map(p => ({ user_id: p.id, full_name: p.name, role: p.role, active: true, archived_at: null })), cos_day_tasks: [], cos_day_checks: [], cos_day_people: [{ tech_id: SHOP.id, kind: 'shop' }] };
  let seq = 50;
  return { t, from: n => {
    const f = []; let op = 'select', pay, one;
    const run = () => { let rows = t[n].filter(r => f.every(x => x(r)));
      if (op === 'insert') { const r = { id: U(++seq), created_at: '2027-01-01T12:00:00Z', removed_at: null, ...pay }; t[n].push(r); rows = [r]; }
      if (op === 'update') rows.forEach(r => Object.assign(r, pay));
      if (op === 'delete') t[n] = t[n].filter(r => !rows.includes(r));
      if (op === 'upsert' && !t[n].some(r => r.task_id === pay.task_id && r.day === pay.day)) t[n].push(pay);
      return { data: one ? rows[0] ?? null : rows, error: null }; };
    const q = { select: () => q, order: () => q, limit: () => q, eq: (k, v) => (f.push(r => r[k] === v), q), in: (k, v) => (f.push(r => v.includes(r[k])), q), is: (k, v) => (f.push(r => (r[k] ?? null) === v), q),
      insert: p => (op = 'insert', pay = p, q), update: p => (op = 'update', pay = p, q), upsert: p => (op = 'upsert', pay = p, q), delete: () => (op = 'delete', q),
      single: async () => (one = 1, run()), maybeSingle: async () => (one = 1, run()), then: (a, b) => Promise.resolve(run()).then(a, b) };
    return q; } };
}
const ok = async p => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };

test('repeating lines show on their days, in clock order; a one-time line stays until it is crossed off', async () => {
  const d = db();
  await ok(handle(d, OWNER, { action: 'day_save', tech_id: IT.id, title: 'Check both monitoring sites', at_time: '09:00', days: [1, 2, 3, 4, 5] }, MON));
  await ok(handle(d, OWNER, { action: 'day_save', tech_id: IT.id, title: 'Check in returns', at_time: '08:15', days: [5, 1, 1] }, MON));
  const once = (await ok(handle(d, OWNER, { action: 'day_save', tech_id: IT.id, title: 'Label the drawer', on_day: '2027-01-04' }, MON))).id;
  const mon = await ok(handle(d, IT, { action: 'day' }, MON));
  assert.deepEqual(mon.lines.map(l => [l.at, l.title, l.done]), [['8:15 AM', 'Check in returns', false], ['9:00 AM', 'Check both monitoring sites', false], ['', 'Label the drawer', false]]);
  assert.equal(mon.kind, 'it');
  // Tuesday: the unfinished one-time line is first and late; yesterday's cross does not carry to a repeating line.
  await ok(handle(d, IT, { action: 'day_tick', id: mon.lines[1].id, done: true }, MON));
  assert.equal((await ok(handle(d, IT, { action: 'day' }, MON))).lines[1].doneAt, '9:00 AM');
  const tue = (await ok(handle(d, IT, { action: 'day' }, TUE))).lines;
  assert.deepEqual(tue.map(l => [l.title, l.late, l.done]), [['Label the drawer', true, false], ['Check both monitoring sites', false, false]]);
  await ok(handle(d, IT, { action: 'day_tick', id: once, done: true }, TUE));
  assert.equal((await ok(handle(d, IT, { action: 'day' }, TUE))).lines.find(l => l.id === once).done, true);
  await ok(handle(d, IT, { action: 'day_tick', id: once, done: false }, TUE));
  await ok(handle(d, IT, { action: 'day_tick', id: once, done: true }, TUE));
  assert.deepEqual((await ok(handle(d, IT, { action: 'day' }, SAT))).lines, []);
});

test('each person sees and crosses off only his own; only the Owner sets it; Service has none', async () => {
  const d = db();
  const id = (await ok(handle(d, OWNER, { action: 'day_save', tech_id: SHOP.id, title: 'Sweep the shop', days: [1] }, MON))).id;
  assert.equal((await ok(handle(d, SHOP, { action: 'day' }, MON))).kind, 'shop');
  assert.equal((await handle(d, IT, { action: 'day_tick', id, done: true }, MON)).status, 409);
  assert.equal(d.t.cos_day_checks.length, 0);
  for (const a of ['day_all', 'day_save', 'day_remove']) assert.equal((await handle(d, IT, { action: a, id }, MON)).status, 403);
  assert.equal((await handle(d, SVC, { action: 'day' }, MON)).status, 403);
  await ok(handle(d, SHOP, { action: 'day_tick', id, done: true }, MON));
  const all = (await ok(handle(d, OWNER, { action: 'day_all' }, MON))).people;
  assert.deepEqual(all.map(p => [p.name, p.kind, p.lines.filter(l => l.done).length, p.tasks.length]), [['Alex IT', 'it', 0, 0], ['Sam Shop', 'shop', 1, 1]]);
  await ok(handle(d, OWNER, { action: 'day_remove', id }, MON));
  assert.equal((await handle(d, OWNER, { action: 'day_remove', id }, MON)).status, 409);
  assert.deepEqual((await ok(handle(d, SHOP, { action: 'day' }, MON))).lines, []);
  assert.equal((await handle(d, OWNER, { action: 'day_save', tech_id: SVC.id, title: 'Not for Service', days: [1] }, MON)).status, 400);
});

test('what a line needs', () => {
  const b = { tech_id: IT.id, title: 'Do it', days: [1] }, e = x => checkTask({ ...b, ...x }, '2027-01-04').error;
  assert.match(e({ title: '' }), /what to do/); assert.match(e({ days: [] }), /days/); assert.match(e({ days: [9] }), /days/); assert.match(e({ at_time: '25:00' }), /time/);
  assert.match(e({ on_day: '2027-01-03' }), /later day/); assert.match(e({ detail: 'x'.repeat(501) }), /500/);
  assert.equal(weekday('2027-01-03'), 7);
  assert.deepEqual(linesFor([{ id: 'a', tech_id: 'b', title: 't', detail: '', at_time: '', days: [1], on_day: null, created_at: '2027-01-05T12:00:00Z' }], [], '2027-01-04'), []);
});
