// node --experimental-strip-types --test desk_test.mjs
// Rules and the handler over a small in-memory database. Synthetic people and jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOX_MAX, centralDay, checkJob, checkPo, checkReport, poLine, techList, viewJob, workdayBefore } from './rules.ts';
import { handle } from './desk.ts';

const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = { id: U(1), role: 'owner', name: 'Synthetic Owner' }, IT = { id: U(2), role: 'it', name: 'Synthetic IT' }, IT2 = { id: U(3), role: 'it', name: 'Other IT' }, SVC = { id: U(4), role: 'service', name: 'Synthetic Service' };
const at = iso => Date.parse(iso);
const WED = at('2026-12-23T15:00:00Z'), THU = at('2026-12-24T15:00:00Z'), MON = at('2026-12-28T15:00:00Z');

/** The few query shapes desk.ts uses, over arrays. */
function fakeDb() {
  const t = { profiles: [OWNER, IT, IT2, SVC].map(p => ({ user_id: p.id, full_name: p.name, role: p.role, active: true, archived_at: null })),
    cos_it_jobs: [], cos_it_job_reports: [], cos_po_requests: [] };
  let seq = 100, next = 11400;
  const from = name => {
    const st = { rows: t[name], filters: [], op: 'select', payload: null, one: null };
    const run = () => {
      let rows = st.rows.filter(r => st.filters.every(f => f(r)));
      if (st.op === 'update') rows.forEach(r => Object.assign(r, st.payload));
      if (st.op === 'insert') { const row = { id: U(++seq), status: name === 'cos_po_requests' ? 'asked' : 'open', po_number: null, closed_at: null, created_at: new Date(WED - 1).toISOString(), ...st.payload }; t[name].push(row); rows = [row]; }
      if (st.op === 'upsert') { const old = t[name].find(r => r.job_id === st.payload.job_id && r.day === st.payload.day); if (old) Object.assign(old, st.payload); else t[name].push({ id: U(++seq), help_answered_at: null, help_answer: null, ...st.payload }); rows = []; }
      if (st.one === 'single') return { data: rows[0] ?? null, error: rows[0] ? null : { message: 'none' } };
      if (st.one === 'maybe') return { data: rows[0] ?? null, error: null };
      return { data: rows, error: null };
    };
    const q = {
      select: () => q, order: () => q, limit: () => q,
      eq: (k, v) => (st.filters.push(r => r[k] === v), q), in: (k, vs) => (st.filters.push(r => vs.includes(r[k])), q), is: (k, v) => (st.filters.push(r => (r[k] ?? null) === v), q),
      or: expr => { const since = /gte\.(.+)$/.exec(expr)[1], field = /,(\w+)\.gte/.exec(expr)[1], status = /status\.eq\.(\w+)/.exec(expr)[1]; st.filters.push(r => r.status === status || (r[field] && r[field] >= since)); return q; },
      insert: p => (st.op = 'insert', st.payload = p, q), update: p => (st.op = 'update', st.payload = p, q), upsert: p => (st.op = 'upsert', st.payload = p, q),
      single: () => (st.one = 'single', Promise.resolve(run())), maybeSingle: () => (st.one = 'maybe', Promise.resolve(run())),
      then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  const rpc = async (fn, a) => {
    assert.equal(fn, 'cos_po_decide_v1');
    const row = t.cos_po_requests.find(r => r.id === a.p_id);
    if (!row) return { data: { ok: false, error: 'not_found' }, error: null };
    if (row.status !== 'asked') return { data: { ok: false, error: 'not_waiting' }, error: null };
    Object.assign(row, { status: a.p_approve ? 'approved' : 'declined', po_number: a.p_approve ? next++ : null, decision_note: a.p_note });
    return { data: { ok: true, status: row.status, po_number: row.po_number }, error: null };
  };
  return { from, rpc, t };
}

test('Central days and the workday before', () => {
  assert.equal(centralDay(at('2026-12-24T05:30:00Z')), '2026-12-23');
  assert.equal(workdayBefore('2026-12-28'), '2026-12-25');   // Monday looks back to Friday
  assert.equal(workdayBefore('2026-12-24'), '2026-12-23');
});

test('a job needs a tech, a title and what to do; boxes stop at 1000 characters', () => {
  const ok = { tech_id: IT.id, title: 'Solar Spotter 900 cam 2', problem: 'Offline since Monday', do_today: 'Check the cable', unit: 'SOLARSPOTTER 900' };
  assert.equal(checkJob(ok).ok, true);
  assert.match(checkJob({ ...ok, tech_id: 'x' }).error, /Pick the tech/);
  assert.match(checkJob({ ...ok, do_today: '' }).error, /what to do today/);
  assert.equal(checkJob({ ...ok, do_today: 'x'.repeat(BOX_MAX) }).ok, true);
  assert.match(checkJob({ ...ok, do_today: 'x'.repeat(BOX_MAX + 1) }).error, /1000 characters/);
});

test('a report: Done or Not done, what happened, what is left, and manager help with its reason', () => {
  assert.match(checkReport({}).error, /Done or Not done/);
  assert.match(checkReport({ result: 'done', found_text: 'Fixed it, all good', did: 'Replaced the cable' }).error, /what was wrong/);
  assert.match(checkReport({ result: 'done', found_text: 'Cut cable', did: 'Done' }).error, /what you did/);
  assert.match(checkReport({ result: 'not_done', did: 'Went on site' }).error, /what is left/);
  assert.match(checkReport({ result: 'not_done', did: 'Went on site', left_text: 'Needs a new cable', need_manager: true }).error, /need from James/);
  assert.deepEqual(checkReport({ result: 'done', found_text: 'Cut cable', did: 'Replaced the cable', left_text: 'ignored', need_text: 'ignored' }).report, { result: 'done', found_text: 'Cut cable', did: 'Replaced the cable', left_text: '', need_manager: false, need_text: '' });
  assert.equal(checkReport({ result: 'done', found_text: 'Cut cable', did: 'new cable ' + 'y'.repeat(BOX_MAX - 10) }).ok, true);
  assert.match(checkReport({ result: 'done', found_text: 'Cut cable', did: 'y'.repeat(BOX_MAX + 1) }).error, /1000 characters/);
});

test('carryover: an unfinished job stays, a missed workday shows, a done job leaves the to-do list', () => {
  const job = { id: U(50), tech_id: IT.id, title: 'A', problem: '', do_today: 'x', unit: '', status: 'open', created_at: '2026-12-22T15:00:00Z', closed_at: null };
  const r = (day, o = {}) => ({ id: U(60), job_id: job.id, day, by_id: IT.id, result: 'not_done', did: 'd', left_text: 'l', need_manager: false, need_text: '', help_answered_at: null, help_answer: null, created_at: day + 'T22:00:00Z', ...o });
  const none = viewJob(job, [], '2026-12-23');
  assert.deepEqual([none.carried, none.missed, none.last, none.today], [true, true, null, null]);
  const told = viewJob(job, [r('2026-12-22')], '2026-12-23');
  assert.deepEqual([told.missed, told.last.day, told.today], [false, '2026-12-22', null]);
  // Friday's report covers Monday morning; a job made today is neither carried nor missed.
  assert.equal(viewJob(job, [r('2026-12-25')], '2026-12-28').missed, false);
  assert.deepEqual((v => [v.carried, v.missed])(viewJob({ ...job, created_at: '2026-12-23T14:00:00Z' }, [], '2026-12-23')), [false, false]);
  const help = viewJob(job, [r('2026-12-23', { need_manager: true, need_text: 'A lift' })], '2026-12-23');
  assert.equal(help.helpOpen.need_text, 'A lift');
  assert.equal(viewJob(job, [r('2026-12-23', { need_manager: true, need_text: 'A lift', help_answered_at: '2026-12-23T23:00:00Z' })], '2026-12-23').helpOpen, null);
  const lists = techList([none, { ...told, id: U(51), today: r('2026-12-23') }, { ...none, id: U(52), status: 'done' }]);
  assert.deepEqual([lists.todo.map(v => v.id), lists.reported.map(v => v.id)], [[U(50)], [U(51)]]);
});

test('PO request: store, list and the most it will cost', () => {
  const ok = { vendor: 'Home Depot', what: '2x conduit\n1x box', amount_limit: '150', unit: '' };
  assert.deepEqual(checkPo(ok).po, { vendor: 'Home Depot', what: '2x conduit\n1x box', amount_limit: 150, unit: '' });
  assert.match(checkPo({ ...ok, vendor: '' }).error, /where you are buying/);
  assert.match(checkPo({ ...ok, amount_limit: '0' }).error, /most it will cost/);
  assert.match(checkPo({ ...ok, amount_limit: '12abc' }).error, /most it will cost/);
  assert.match(checkPo({ ...ok, amount_limit: 30000 }).error, /call to James/);
  assert.equal(poLine({ po_number: 11400, who: 'Synthetic IT', vendor: 'Home Depot', amount_limit: 150, what: '2x conduit\n1x box' }), 'PO #11400 \u2013 Synthetic IT \u2013 Home Depot \u2013 up to $150.00 \u2013 2x conduit');
});

test('handler: the Owner assigns, the tech reports, the job carries over and then closes', async () => {
  const db = fakeDb();
  const job = { action: 'job_save', tech_id: IT.id, title: 'Spotter 900 recorder', problem: 'No playback', do_today: 'Check the drive', unit: 'SPOTTER 900' };
  assert.equal((await handle(db, IT, job, WED)).status, 403);
  assert.match((await handle(db, OWNER, { ...job, tech_id: SVC.id }, WED)).body.error, /active IT tech/);
  const made = await handle(db, OWNER, job, WED);
  assert.equal(made.status, 200);
  const id = made.body.id;
  // Only its own tech (or the Owner) reports on it; Service has no jobs at all.
  assert.equal((await handle(db, IT2, { action: 'job_report', job_id: id, result: 'done', found_text: 'Failed drive', did: 'Swapped the drive' }, WED)).status, 403);
  assert.equal((await handle(db, SVC, { action: 'jobs' }, WED)).status, 403);
  assert.deepEqual((await handle(db, IT2, { action: 'jobs' }, WED)).body.jobs, []);
  const first = await handle(db, IT, { action: 'job_report', job_id: id, result: 'not_done', did: 'Drive is failing', left_text: 'Swap the drive', need_manager: true, need_text: 'A PO for a drive' }, WED);
  assert.deepEqual([first.status, first.body.closed, first.body.day], [200, false, '2026-12-23']);
  // Next morning it is still on the tech's list, carried over, with yesterday's report and the open help request.
  let mine = (await handle(db, IT, { action: 'jobs' }, THU)).body.jobs;
  assert.deepEqual([mine.length, mine[0].carried, mine[0].missed, mine[0].today, mine[0].last.left_text, mine[0].helpOpen.need_text], [1, true, false, null, 'Swap the drive', 'A PO for a drive']);
  // The Owner sees every tech's jobs and the IT techs to pick from, and answers the help request once.
  const all = (await handle(db, OWNER, { action: 'jobs' }, THU)).body;
  assert.deepEqual([all.jobs.length, all.jobs[0].tech, all.techs.map(x => x.name)], [1, 'Synthetic IT', ['Other IT', 'Synthetic IT']]);
  assert.equal((await handle(db, IT, { action: 'help_answer', report_id: mine[0].helpOpen.id, answer: 'PO is on its way' }, THU)).status, 403);
  assert.equal((await handle(db, OWNER, { action: 'help_answer', report_id: mine[0].helpOpen.id, answer: 'PO is on its way' }, THU)).status, 200);
  assert.equal((await handle(db, OWNER, { action: 'help_answer', report_id: mine[0].helpOpen.id, answer: 'again' }, THU)).status, 409);
  // Nothing reported Thursday: Monday morning the job is marked as missed. Done closes it and it leaves the to-do list.
  mine = (await handle(db, IT, { action: 'jobs' }, MON)).body.jobs;
  assert.deepEqual([mine[0].missed, mine[0].helpOpen], [true, null]);
  assert.deepEqual((await handle(db, IT, { action: 'job_report', job_id: id, result: 'done', found_text: 'Failed drive in the recorder', did: 'Drive swapped, playback works' }, MON)).body, { ok: true, day: '2026-12-28', closed: false, review: true });
  // Done waits for the check: a tech cannot close it, and James can still send it back or close it himself.
  const view = async t => (await handle(db, OWNER, { action: 'jobs' }, t)).body.jobs.find(j => j.id === id);
  assert.deepEqual([(await view(MON)).status, (await view(MON)).ready, (await view(MON)).missed], ['open', true, false]);
  assert.equal((await handle(db, IT, { action: 'job_close', id }, MON)).status, 403);
  assert.equal((await handle(db, OWNER, { action: 'job_send_back', id, note: '' }, MON)).status, 400);
  assert.equal((await handle(db, OWNER, { action: 'job_send_back', id, note: 'Check camera 2 as well' }, MON + 60000)).status, 200);
  assert.deepEqual([(await view(MON + 60000)).ready, (await view(MON + 60000)).sent_back_note], [false, 'Check camera 2 as well']);
  await handle(db, IT, { action: 'job_report', job_id: id, result: 'done', found_text: 'Loose cable', did: 'Reseated the cable on 2' }, MON + 120000);
  assert.equal((await view(MON + 120000)).ready, true);
  assert.equal((await handle(db, OWNER, { action: 'job_close', id }, MON + 180000)).status, 200);
  assert.equal((await handle(db, IT, { action: 'job_report', job_id: id, result: 'done', found_text: 'Failed drive', did: 'Swapped the drive' }, MON + 180000)).status, 409);
  assert.equal(db.t.cos_it_jobs[0].status, 'done');
  assert.equal((await handle(db, OWNER, { action: 'job_cancel', id }, MON)).status, 409);
  // Opened again: it waits for a new report, not the old one.
  assert.equal((await handle(db, IT, { action: 'job_reopen', id, note: 'Still off' }, MON + 240000)).status, 403);
  assert.equal((await handle(db, OWNER, { action: 'job_reopen', id, note: '' }, MON + 240000)).status, 400);
  assert.equal((await handle(db, OWNER, { action: 'job_reopen', id, note: 'Camera 2 dropped again' }, MON + 240000)).status, 200);
  assert.deepEqual([(await view(MON + 240000)).status, (await view(MON + 240000)).ready, (await view(MON + 240000)).closed_at], ['open', false, null]);
  assert.equal((await handle(db, OWNER, { action: 'job_reopen', id, note: 'again' }, MON + 240000)).status, 409);
});

test('handler: a second report the same day replaces the first and keeps an answer unless the ask changed', async () => {
  const db = fakeDb();
  const id = (await handle(db, OWNER, { action: 'job_save', tech_id: IT.id, title: 'Job', problem: '', do_today: 'Do it', unit: '' }, WED)).body.id;
  const rep = { action: 'job_report', job_id: id, result: 'not_done', did: 'Tried', left_text: 'More', need_manager: true, need_text: 'A ladder' };
  await handle(db, IT, rep, WED);
  await handle(db, OWNER, { action: 'help_answer', report_id: db.t.cos_it_job_reports[0].id, answer: 'In the shop' }, WED);
  await handle(db, IT, { ...rep, did: 'Tried twice' }, WED);
  assert.deepEqual([db.t.cos_it_job_reports.length, db.t.cos_it_job_reports[0].did, db.t.cos_it_job_reports[0].help_answer], [1, 'Tried twice', 'In the shop']);
  await handle(db, IT, { ...rep, need_text: 'A lift instead' }, WED);
  assert.deepEqual([db.t.cos_it_job_reports[0].need_text, db.t.cos_it_job_reports[0].help_answered_at], ['A lift instead', null]);
});

test('handler: a tech asks for a PO, only the Owner approves, and a number is issued once', async () => {
  const db = fakeDb();
  const ask = { action: 'po_ask', vendor: 'Home Depot', what: '2x conduit', amount_limit: '150', unit: 'SPOTTER 900' };
  const a = await handle(db, SVC, ask, WED);
  assert.equal(a.status, 200);
  // A double tap is one request.
  assert.deepEqual((await handle(db, SVC, ask, WED)).body, { ok: true, id: a.body.id, already: true });
  assert.equal(db.t.cos_po_requests.length, 1);
  assert.equal((await handle(db, SVC, { action: 'po_decide', id: a.body.id, approve: true }, WED)).status, 403);
  assert.match((await handle(db, OWNER, { action: 'po_decide', id: a.body.id, approve: false, note: '' }, WED)).body.error, /Say why/);
  assert.deepEqual((await handle(db, OWNER, { action: 'po_decide', id: a.body.id, approve: true }, WED)).body, { ok: true, status: 'approved', po_number: 11400 });
  assert.equal((await handle(db, OWNER, { action: 'po_decide', id: a.body.id, approve: true }, WED)).status, 409);
  // The tech sees only their own; the Owner sees everyone's, with the same line James uses in his PO emails.
  await handle(db, IT, { ...ask, vendor: 'AutoZone' }, WED);
  const mine = (await handle(db, SVC, { action: 'pos' }, WED)).body.pos, all = (await handle(db, OWNER, { action: 'pos' }, WED)).body.pos;
  assert.deepEqual([mine.length, all.length], [1, 2]);
  assert.equal(mine[0].line, 'PO #11400 \u2013 Synthetic Service \u2013 Home Depot \u2013 up to $150.00 \u2013 2x conduit');
  // A waiting request can be cancelled by its own tech; an answered one cannot.
  const other = all.find(p => p.vendor === 'AutoZone');
  assert.equal((await handle(db, SVC, { action: 'po_cancel', id: other.id }, WED)).status, 409);
  assert.equal((await handle(db, IT, { action: 'po_cancel', id: other.id }, WED)).status, 200);
  assert.equal((await handle(db, SVC, { action: 'po_cancel', id: a.body.id }, WED)).status, 409);
});
