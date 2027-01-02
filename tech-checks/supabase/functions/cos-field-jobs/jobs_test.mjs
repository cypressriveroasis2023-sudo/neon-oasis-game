// node --experimental-strip-types --test jobs_test.mjs
// The rules and the whole flow over a small in-memory store. Synthetic people, tickets and units only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gearFor, isPickup, jobFromRoute, jobView, mhelpNote, numberMatch, planFor, checkDone } from './rules.ts';

import { U, OWNER, IT, TECH, OTHER, MON, JPEG, ROUTE, UNITS, world, walk } from './fake_world.mjs';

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

test('my day: the shop checks, what to sign for, and what is still to bring back', async () => {
  const w = world({ day: { inspection: '2027-01-04T12:52:00Z', stock: null, take_in: [{ what: 'Spotter 950', from: 'Synthetic IT', at: '2027-01-04T12:40:00Z', why: 'truck_replenishment' }],
    returned: [{ family: 'Ranger', tag: '015', at: '2027-01-03T20:00:00Z', state: 'waiting_it' }, { family: 'Spotter', tag: '777', at: '2027-01-02T20:00:00Z', state: 'checked_in' }] } });
  const { now } = await walk(w, { clean: true });
  const r = await ok(w.call(TECH, { action: 'mine' }, now));
  assert.deepEqual(r.today.checks.map(c => [c.key, c.done, c.time]), [['inspection', true, '6:52 AM'], ['stock', false, '']]);
  assert.deepEqual(r.today.takeIn, [{ what: 'Spotter 950', from: 'Synthetic IT', time: '6:40 AM', why: 'for your truck' }]);
  // The Ranger he sent back is waiting on IT; the two pieces he just picked up have no return in Tech Check yet; a checked-in unit is not listed.
  assert.deepEqual(r.today.bringBack.map(b => [b.what, b.waiting]), [['Ranger 015', true], ['Spotter 901', false], ['SOLAR STAND 902', false]]);
  // Once Tech Check has a return for that number, it leaves the list.
  w.t.day.returned.push({ family: 'Spotter', tag: '901', at: new Date(now).toISOString(), state: 'waiting_it' });
  const again = await ok(w.call(TECH, { action: 'mine' }, now + 60000));
  assert.deepEqual(again.today.bringBack.map(b => b.what), ['Ranger 015', 'Spotter 901', 'SOLAR STAND 902']);
  assert.equal(again.today.bringBack[1].waiting, true);
  // A day that could not be read is said, and the jobs still come.
  w.t.day = null;
  const blind = await ok(w.call(TECH, { action: 'mine' }, now + 120000));
  assert.deepEqual([blind.today, blind.todayRead, blind.jobs.length], [null, false, 1]);
});

test('asking on a job: the tech asks, only the Owner answers, and the answer shows on the job', async () => {
  const w = world();
  const id = (await ok(w.call(TECH, { action: 'mine' }))).jobs[0].id;
  await no(w.call(TECH, { action: 'ask', id, kind: 'money', text: 'Please send cash' }), 400, /Pick what/);
  await no(w.call(TECH, { action: 'ask', id, kind: 'help', text: 'hi' }), 400, /from James/);
  await no(w.call(OTHER, { action: 'ask', id, kind: 'help', text: 'Not my job at all' }), 403);
  await ok(w.call(TECH, { action: 'ask', id, kind: 'help', text: 'Gate is locked and nobody answers. What do I do?' }));
  await ok(w.call(TECH, { action: 'ask', id, kind: 'help', text: 'Gate is locked and nobody answers. What do I do?' }));
  const job = (await ok(w.call(TECH, { action: 'ask', id, kind: 'equipment', text: 'I need two ratchet straps' }))).job;
  assert.deepEqual(job.asks.map(a => [a.kindWord, a.answer]), [['Help from James', ''], ['Equipment from the shop', '']]);
  const ask = job.asks[0].id;
  await no(w.call(TECH, { action: 'ask_answer', id, ask, answer: 'Do it anyway' }), 403);
  await no(w.call(OWNER, { action: 'ask_answer', id, ask, answer: '' }), 400, /answer/);
  const after = (await ok(w.call(OWNER, { action: 'ask_answer', id, ask, answer: 'Call the site super. I texted you his name.' }, MON + 600000))).job;
  assert.equal(after.asks[0].answer, 'Call the site super. I texted you his name.');
  await no(w.call(OWNER, { action: 'ask_answer', id, ask, answer: 'Again' }), 409, /already answered/);
  assert.equal((await ok(w.call(OWNER, { action: 'list' }))).jobs[0].asks.length, 2);
});

test('My day for IT: what the shop has waiting, in plain words, for IT and the Owner only', async () => {
  const it = {
    take_in: [{ id: U(50), family: 'Spotter', tag: '901', from: 'Alex Tech', at: '2027-01-02T20:51:00Z', used: null, note: 'All good', review: false },
      { id: U(51), family: 'Solar Spotter', tag: '905', from: 'Other Tech', at: '2027-01-04T15:02:00Z', used: 'Spotter 903', note: null, review: true }],
    unsigned: [{ what: 'Spotter 250', to: 'Alex Tech', at: '2027-01-04T12:40:00Z', why: 'truck_replenishment' }],
    differences: [{ what: 'Ranger 902', to: 'Other Tech', at: '2027-01-04T13:00:00Z' }],
    trucks: [{ tech: 'Other Tech', type: 'Solar Spotter', used: true, ready: 1 }, { tech: 'Other Tech', type: 'Sniper', used: false, ready: 0 }],
    shelf: [{ family: 'Sniper', ready: 0 }, { family: 'Ranger', ready: 5 }, { family: 'Spotter', ready: 2 }, { family: 'Solar Spotter', ready: 1 }],
    not_ready: [{ family: 'Spotter', tag: '253', needs: ['SD card', 'SIM card', 7], note: 'Cams 1, 3', at: '2027-01-03T16:00:00Z' }],
    repairs: [{ family: 'Spotter', tag: '260', since: '2026-12-30T16:00:00Z', problem: 'Camera 2 has no picture', from: 'Alex Tech' }],
    asks: [{ id: U(60), job: U(61), text: 'I need two ratchet straps', at: '2027-01-04T17:00:00Z', tech: 'Alex Tech', site: 'Synthetic Water Plant', ticket: '90001' }],
  };
  const w = world({ it });
  await no(w.call(TECH, { action: 'it_day' }), 403, /for IT/);
  for (const who of [IT, OWNER]) {
    const b = await ok(w.call(who, { action: 'it_day' }));
    assert.equal(b.day, '2027-01-04');
    assert.deepEqual(b.it.takeIn.map(r => [r.what, r.from, r.when, r.days, r.swap, r.review]), [['Spotter 901', 'Alex Tech', 'Sat 2:51 PM', 2, '', false], ['Solar Spotter 905', 'Other Tech', '9:02 AM', 0, 'Swapped in Spotter 903', true]]);
    assert.deepEqual(b.it.unsigned, [{ what: 'Spotter 250', to: 'Alex Tech', when: '6:40 AM', days: 0, why: 'for the truck' }]);
    assert.deepEqual(b.it.differences, [{ what: 'Ranger 902', to: 'Other Tech', when: '7:00 AM' }]);
    assert.deepEqual(b.it.trucks.map(t => [t.tech, t.type, t.why, t.ready]), [['Other Tech', 'Solar Spotter', 'the last one was used on a job', 1], ['Other Tech', 'Sniper', 'that spot on the truck is empty', 0]]);
    assert.deepEqual(b.it.shelfLow.map(s => [s.family, s.ready, s.want]), [['Sniper', 0, 2], ['Solar Spotter', 1, 2]]);
    assert.equal(b.it.shelfWant, 2);
    assert.deepEqual(b.it.notReady, [{ what: 'Spotter 253', needs: 'SD card, SIM card', note: 'Cams 1, 3', when: 'Sun 10:00 AM' }]);
    assert.deepEqual(b.it.repairs, [{ what: 'Spotter 260', problem: 'Camera 2 has no picture', from: 'Alex Tech', when: 'Wed 10:00 AM', days: 5 }]);
    assert.deepEqual(b.it.asks.map(a => [a.tech, a.site, a.ticket, a.text, a.when]), [['Alex Tech', 'Synthetic Water Plant', '90001', 'I need two ratchet straps', '11:00 AM']]);
  }
  // With three Service techs the shelf wants three of each kind, so two ready Spotters is low too. A count that is
  // missing or makes no sense is read as the least the shelf ever wants.
  const three = (await ok(world({ it: { ...it, want: 3 } }).call(IT, { action: 'it_day' }))).it;
  assert.deepEqual([three.shelfWant, three.shelfLow.map(s => [s.family, s.ready, s.want])], [3, [['Sniper', 0, 3], ['Spotter', 2, 3], ['Solar Spotter', 1, 3]]]);
  for (const want of [undefined, null, 0, 1, -4, 'x']) assert.equal((await ok(world({ it: { ...it, want } }).call(IT, { action: 'it_day' }))).it.shelfWant, 2);
  // A shop list that cannot be read is said so, never shown as "nothing waiting".
  await no(world().call(IT, { action: 'it_day' }), 503, /could not be read/);
});
