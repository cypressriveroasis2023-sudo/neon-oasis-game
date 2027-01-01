// node --experimental-strip-types --test jobs_test.mjs
// The rules and the whole flow over a small in-memory store. Synthetic people, tickets and units only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gearFor, isPickup, jobFromRoute, jobView, mhelpNote, numberMatch, planFor, checkDone } from './rules.ts';
import { handle } from './jobs.ts';

const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OWNER = { id: U(1), role: 'owner', name: 'Synthetic Owner' }, IT = { id: U(2), role: 'it', name: 'Synthetic IT' };
const TECH = { id: U(3), role: 'service', name: 'Alex Tech' }, OTHER = { id: U(4), role: 'service', name: 'Other Tech' };
const MON = Date.parse('2027-01-04T18:30:00Z');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, 7)]).toString('base64');
const ROUTE = [
  { start: '2027-01-04T14:30:00Z', tech: 'Alex Tech', site: 'Synthetic Water Plant', customer: 'Synthetic Utility', job: 'Pick-Up', stage: 'open', place: null, ticket: '90001', ticketStatus: 'open', hold: false, address: '100 Example Rd, Houston, TX 77000', title: 'Pick up Spotter 901', notes: ['Pick up equipment. They are done.'] },
  { start: '2027-01-04T18:30:00Z', tech: 'Alex Tech', site: 'Synthetic Yard', customer: 'Synthetic Builder', job: 'Service Call', stage: 'open', place: null, ticket: '90002', ticketStatus: 'open', hold: false, address: '5 Other St, Houston, TX', title: 'Camera 2 down', notes: [] },
  { start: '2027-01-04T20:00:00Z', tech: 'Alex Tech', site: 'Held Site', customer: 'Held Co', job: 'Pick-Up', stage: 'open', place: null, ticket: '90003', ticketStatus: 'open', hold: true, address: '9 Hold Ln, Houston, TX', title: 'ON HOLD pick up', notes: [] },
  { start: '2027-01-04T15:00:00Z', tech: 'Other Tech', site: 'Elsewhere', customer: 'Elsewhere Co', job: 'Pick-Up', stage: 'open', place: null, ticket: '90004', ticketStatus: 'open', hold: false, address: '1 Far Rd, Houston, TX', title: 'Pick up Ranger 902', notes: [] },
];
const UNITS = [
  { unit: 'SPOTTER 901', customer: 'Synthetic Utility', address: '100 Example Rd, Houston, TX 77000', a: '9000001' },
  { unit: 'SOLAR STAND 902', customer: 'Synthetic Utility', address: '100 Example Rd, Houston, TX 77000', a: '9000002' },
  { unit: 'SPOTTER 903', customer: 'Someone Else', address: '77 Nowhere Blvd, Houston, TX', a: '9000003' },
];

function world({ on = [TECH.id], routeFails = false } = {}) {
  const t = { jobs: [], steps: [], sync: new Map(), saved: [], routeCalls: 0 };
  let seq = 100;
  const store = {
    techOn: async id => on.includes(id),
    sync: async (tech, day) => t.sync.get(tech + day) ?? null,
    saveSync: async (tech, day, s) => { t.sync.set(tech + day, s); },
    putJobs: async rows => { for (const r of rows) { const had = t.jobs.find(j => j.day === r.day && j.ticket === r.ticket && j.tech_id === r.tech_id); if (!had) t.jobs.push({ id: U(++seq), status: 'assigned', arrived_at: null, finished_at: null, tech_note: '', back_note: '', decided_at: null, decided_by: null, drive_folder: null, ...r }); else if (had.status === 'assigned') Object.assign(had, r); } },
    techJobs: async (tech, day) => t.jobs.filter(j => j.tech_id === tech && (j.day === day || ['on_site', 'sent_back'].includes(j.status))),
    ownerJobs: async () => [...t.jobs],
    job: async id => t.jobs.find(j => j.id === id) ?? null,
    setJob: async (id, patch, from) => { const j = t.jobs.find(x => x.id === id); if (!j || !from.includes(j.status)) return false; Object.assign(j, patch); return true; },
    steps: async ids => t.steps.filter(s => ids.includes(s.job_id)).map(s => ({ ...s, photos: [...s.photos] })),
    putStep: async row => { const i = t.steps.findIndex(s => s.job_id === row.job_id && s.key === row.key); if (i >= 0) t.steps[i] = row; else t.steps.push(row); },
    units: async () => UNITS,
  };
  const out = {
    route: async () => { t.routeCalls++; if (routeFails) throw new Error('mhelp'); return ROUTE; },
    save: async (folder, folderName, fileName, jpeg) => { const id = 'drivefile' + String(t.saved.length + 1).padStart(6, '0'); t.saved.push({ id, folderName, fileName, bytes: jpeg.length }); return { folder: folder ?? 'drivefolder000001', id }; },
    read: async id => { if (!t.saved.some(s => s.id === id)) throw new Error('none'); return Uint8Array.from([0xff, 0xd8, 0xff, 1, 2, 3]); },
  };
  const call = (who, body, now = MON) => handle(store, out, who, body, now);
  return { t, call };
}
const ok = async p => { const r = await p; assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const no = async (p, status, words) => { const r = await p; assert.equal(r.status, status, JSON.stringify(r.body)); if (words) assert.match(String(r.body.error), words); };

test('the plan gives every numbered piece its own step and counts the loose parts', () => {
  const plan = planFor(['Spotter 901 (A#9000001)', 'SOLAR STAND 902 (A#9000002)']);
  assert.deepEqual(plan.map(s => [s.key, s.kind]), [['before', 'photo'], ['item1', 'item'], ['item2', 'item'], ['parts', 'parts'], ['loaded', 'photo'], ['cleared', 'photo'], ['victor', 'tick']]);
  assert.equal(plan[1].title, 'Spotter 901');
  assert.equal(plan[2].item, 'SOLAR STAND 902');
  // With nothing on the ticket and nothing listed at the address there is still one piece to document.
  assert.deepEqual(planFor([]).filter(s => s.kind === 'item').map(s => s.title), ['The unit']);
  assert.equal(numberMatch('0901', 'Spotter 901'), true);
  assert.equal(numberMatch('910', 'Spotter 901'), false);
  assert.equal(numberMatch('12', ''), null);
});

test('the equipment list is the ticket\u2019s unit plus what mHelp lists at that address, and nothing from another site', () => {
  const g = gearFor(ROUTE[0], UNITS);
  assert.deepEqual(g.gear, ['Spotter 901 (A#9000001)', 'SOLAR STAND 902 (A#9000002)']);
  assert.ok(isPickup(ROUTE[0]) && !isPickup(ROUTE[1]) && !isPickup(ROUTE[2]), 'a held pick-up is not a job to go to');
  const row = jobFromRoute(ROUTE[0], 1, 3, UNITS, TECH, '2027-01-04');
  assert.equal(row.site, 'Synthetic Water Plant');
  assert.equal(row.plan.length, 7);
});

test('the loose parts need a number for each one, zero included, and a photo when anything is taken', () => {
  const def = planFor(['Spotter 901']).find(s => s.kind === 'parts');
  assert.match(checkDone(def, { counts: { panels: 2, batteries: 2, poles: 0 } }, 1).error, /power cords/);
  assert.match(checkDone(def, { counts: { panels: 2, batteries: 2, poles: 0, cords: 1 } }, 0).error, /photo/);
  assert.equal(checkDone(def, { counts: { panels: 0, batteries: 0, poles: 0, cords: 0 } }, 0).ok, true);
  const c = checkDone(def, { counts: { panels: 2, batteries: 2, poles: 0, cords: 1 }, other: 'One junction box' }, 1);
  assert.deepEqual(c.row.value, { counts: { panels: 2, batteries: 2, poles: 0, cords: 1 }, other: 'One junction box' });
});

test('a tech who is not switched on, IT and the Owner get no jobs, and mHelp is not read for them', async () => {
  const w = world({ on: [] });
  assert.deepEqual((await ok(w.call(TECH, { action: 'mine' }))).on, false);
  assert.deepEqual((await ok(w.call(IT, { action: 'mine' }))).on, false);
  assert.deepEqual((await ok(w.call(OWNER, { action: 'mine' }))).on, false);
  assert.equal(w.t.routeCalls, 0);
  await no(w.call(TECH, { action: 'arrive', id: U(101) }), 403, /mHelp/);
});

test('a whole pick-up: every piece documented, one step skipped with a reason, sent back once, then approved', async () => {
  const w = world();
  const first = await ok(w.call(TECH, { action: 'mine' }));
  assert.equal(first.on, true);
  assert.equal(first.jobs.length, 1, 'only the pick-up that is not on hold');
  assert.deepEqual(first.other, ['Stop 2: 12:30 PM \u00b7 Service Call \u00b7 Synthetic Yard \u00b7 #90002', 'Stop 3: 2:00 PM \u00b7 Pick-Up \u00b7 Held Site \u00b7 #90003 \u00b7 ON HOLD, do not go']);
  const job = first.jobs[0], id = job.id;
  assert.equal(job.position + ' of ' + job.of, '1 of 3');
  assert.deepEqual(job.gear, ['Spotter 901', 'SOLAR STAND 902']);
  // A second open inside half an hour does not read mHelp again.
  await ok(w.call(TECH, { action: 'mine' }, MON + 60000));
  assert.equal(w.t.routeCalls, 1);

  // Nothing is saved before he is there, and nobody else can work his job.
  await no(w.call(TECH, { action: 'step_done', id, step: 'victor' }), 409, /I\u2019m here/);
  await no(w.call(OTHER, { action: 'arrive', id }), 403);
  await ok(w.call(TECH, { action: 'arrive', id }));
  const photo = (step, now) => ok(w.call(TECH, { action: 'photo_add', id, step, jpeg: JPEG }, now));

  await no(w.call(TECH, { action: 'step_done', id, step: 'before' }), 400, /3 photos/);
  for (let i = 0; i < 3; i++) await photo('before', MON + i);
  await ok(w.call(TECH, { action: 'step_done', id, step: 'before' }, MON + 60000));
  await no(w.call(TECH, { action: 'photo_add', id, step: 'before', jpeg: 'not a jpeg' }), 400, /could not be read/);

  // The unit: plate photo, the number, what he did with it. A wrong number is saved and flagged, never refused.
  await no(w.call(TECH, { action: 'step_done', id, step: 'item1', answer: 'took', number: '901', condition: 'good' }), 400, /plate photo/);
  await photo('item1');
  await no(w.call(TECH, { action: 'step_done', id, step: 'item1', answer: 'took', number: '901', condition: 'damaged' }), 400, /damaged/);
  await ok(w.call(TECH, { action: 'step_done', id, step: 'item1', answer: 'took', number: '910', condition: 'good' }, MON + 120000));
  // The stand stays: that needs his words.
  await no(w.call(TECH, { action: 'step_done', id, step: 'item2', answer: 'left' }), 400, /why/);
  await ok(w.call(TECH, { action: 'step_done', id, step: 'item2', answer: 'left', note: 'Customer keeps the stand for the new unit' }, MON + 180000));
  await photo('parts');
  await ok(w.call(TECH, { action: 'step_done', id, step: 'parts', counts: { panels: 2, batteries: 2, poles: 0, cords: 1 }, other: '' }, MON + 240000));
  await photo('loaded'); await photo('loaded', MON + 5);
  await ok(w.call(TECH, { action: 'step_done', id, step: 'loaded' }, MON + 300000));
  // He cannot finish with a step untouched.
  await no(w.call(TECH, { action: 'finish', id }), 409, /2 steps are not finished/);
  await no(w.call(TECH, { action: 'step_skip', id, step: 'cleared', reason: 'customer', note: 'no' }), 400, /what happened/);
  await no(w.call(TECH, { action: 'step_skip', id, step: 'cleared', reason: 'bored', note: 'long enough words' }), 400, /reason/);
  await ok(w.call(TECH, { action: 'step_skip', id, step: 'cleared', reason: 'customer', note: 'Customer locked the gate before I could take it.' }, MON + 360000));
  await ok(w.call(TECH, { action: 'step_done', id, step: 'victor' }, MON + 420000));
  // Only the Owner decides, and not before the tech is finished.
  await no(w.call(OWNER, { action: 'approve', id }), 409, /not finished/);
  const sent = (await ok(w.call(TECH, { action: 'finish', id, note: 'Unit was unplugged by the fence.' }, MON + 480000))).job;
  assert.equal(sent.status, 'review');
  assert.equal(sent.verdict, '6 of 7 are in. 1 was skipped.');
  assert.deepEqual(sent.equipment, { took: ['Spotter 901', '2 solar panels', '2 batteries', '1 power cord'], left: ['SOLAR STAND 902'], missing: [], unknown: [] });
  assert.deepEqual(sent.flags, ['He typed 910. COS expected Spotter 901.', 'SOLAR STAND 902 was left on site. "Customer keeps the stand for the new unit"', 'Skipped: Customer won\u2019t allow it. "Customer locked the gate before I could take it."']);
  await no(w.call(TECH, { action: 'step_done', id, step: 'victor' }), 409, /with James/);
  await no(w.call(TECH, { action: 'approve', id }), 403);
  await no(w.call(IT, { action: 'list' }), 403);

  // The Owner sees it, can open a photo of this job only, and sends it back with what to fix.
  const list = await ok(w.call(OWNER, { action: 'list' }));
  assert.equal(list.jobs[0].statusWord, 'Ready for review');
  assert.ok((await ok(w.call(OWNER, { action: 'photo', id, photo: w.t.saved[0].id }))).jpeg.startsWith('/9j/'));
  await no(w.call(OWNER, { action: 'photo', id, photo: 'someoneelsesfile01' }), 404);
  await no(w.call(OTHER, { action: 'photo', id, photo: w.t.saved[0].id }), 404);
  await no(w.call(OWNER, { action: 'send_back', id, note: 'no' }), 400, /fix/);
  await ok(w.call(OWNER, { action: 'send_back', id, note: 'Retake the plate photo and type the right number.' }));
  const back = (await ok(w.call(TECH, { action: 'mine' }, MON + 86400000))).jobs.find(j => j.id === id);
  assert.equal(back.status + ': ' + back.backNote, 'sent_back: Retake the plate photo and type the right number.');
  await ok(w.call(TECH, { action: 'step_done', id, step: 'item1', answer: 'took', number: '901', condition: 'good' }, MON + 86400000));
  await ok(w.call(TECH, { action: 'finish', id }, MON + 86400000));
  const done = await ok(w.call(OWNER, { action: 'approve', id }, MON + 86400000 + 60000));
  assert.equal(done.job.status, 'approved');
  assert.match(done.copy, /EQUIPMENT TAKEN: Spotter 901, 2 solar panels, 2 batteries, 1 power cord\./);
  assert.match(done.copy, /LEFT ON SITE: SOLAR STAND 902\./);
  assert.match(done.copy, /Cleared site photo: Skipped \(Customer won\u2019t allow it: Customer locked the gate/);
  assert.match(done.copy, /Photos: https:\/\/drive\.google\.com\/drive\/folders\/drivefolder000001/);
  assert.match(done.copy, /approved in COS by Synthetic Owner/);
  await no(w.call(OWNER, { action: 'approve', id }), 409, /already approved/);
  // Every photo went to one folder named for the day, ticket and site.
  assert.equal(new Set(w.t.saved.map(s => s.folderName)).size, 1);
  assert.equal(w.t.saved[0].folderName, '2027-01-04 #90001 Synthetic Water Plant');
});

test('when mHelp cannot be read the tech still sees what COS has, and is told', async () => {
  const w = world({ routeFails: true });
  const r = await ok(w.call(TECH, { action: 'mine' }));
  assert.deepEqual([r.on, r.read, r.jobs.length], [true, false, 0]);
});

test('the note for mHelp says what is not documented when a job is approved with holes', () => {
  const row = { id: U(9), status: 'review', arrived_at: null, finished_at: null, tech_note: '', back_note: '', decided_at: null, decided_by: null, drive_folder: null, ...jobFromRoute(ROUTE[0], 1, 1, UNITS, TECH, '2027-01-04') };
  const v = jobView(row, []);
  assert.deepEqual(v.equipment.unknown, ['Spotter 901', 'SOLAR STAND 902', 'panels, batteries, poles and cords']);
  assert.match(mhelpNote(v, 'Synthetic Owner', MON), /NOT DOCUMENTED: Spotter 901, SOLAR STAND 902, panels, batteries, poles and cords\./);
});
