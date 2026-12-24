// node --experimental-strip-types --test rules_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, chicagoToUtcMs, chicagoDay, defaultsFor, labelFor, whenText, windowText, checkHoliday, stepsFor } from './rules.ts';
import { applyHeld, chicagoLocal, practiceName, practiceSteps, practiceTimes } from './rules.ts';

test('Central time: winter is UTC-6, summer is UTC-5', () => {
  assert.equal(new Date(chicagoToUtcMs('2026-12-24T18:00:00')).toISOString(), '2026-12-25T00:00:00.000Z');
  assert.equal(new Date(chicagoToUtcMs('2027-05-30T18:00:00')).toISOString(), '2027-05-30T23:00:00.000Z');
  assert.equal(new Date(chicagoToUtcMs('2027-07-05T07:00:00')).toISOString(), '2027-07-05T12:00:00.000Z');
  assert.equal(chicagoDay(Date.parse('2026-12-21T05:30:00Z')), '2026-12-20');
});

test('standard plan: 6 PM the night before to 7 AM the morning after, form 21 days before', () => {
  const d = defaultsFor('2027-05-31', '2027-01-01');
  assert.deepEqual(d, { start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00', send_on: '2027-05-10', reminder_on: '2027-05-24', answer_by: '2027-05-26' });
  assert.equal(addDays('2027-03-01', -1), '2027-02-28');
});

test('a holiday added late sends as soon as approved, dates stay in order', () => {
  const d = defaultsFor('2027-01-18', '2026-12-30');
  assert.equal(d.send_on, '2026-12-30');
  assert.equal(d.reminder_on, '2027-01-11');
  const late = defaultsFor('2027-01-05', '2027-01-01');
  assert.ok(late.send_on <= late.reminder_on && late.reminder_on <= late.answer_by);
});

test('labels and words', () => {
  assert.equal(labelFor('Memorial Day', '2027-05-31'), 'memorial_day_2027');
  assert.equal(labelFor('4th of July!', '2027-07-04'), '4th_of_july_2027');
  assert.equal(whenText('2027-05-30T18:00:00'), 'Sun May 30, 6:00 PM');
  assert.equal(windowText('2027-05-30T18:00:00', '2027-06-01T07:00:00'), 'Sun May 30, 6:00 PM through Tue Jun 1, 7:00 AM');
});

test('checkHoliday refuses what would break the process', () => {
  const today = '2027-01-01';
  assert.equal(checkHoliday({ name: 'Memorial Day', holiday_date: '2027-05-31' }, today).ok, true);
  assert.match(checkHoliday({ name: '', holiday_date: '2027-05-31' }, today).error, /name/);
  assert.match(checkHoliday({ name: 'X Day', holiday_date: '2026-12-01' }, today).error, /passed/);
  assert.match(checkHoliday({ name: 'X Day', holiday_date: '2027-05-31', end_local: '2027-05-29T07:00:00' }, today).error, /after it starts/);
  assert.match(checkHoliday({ name: 'X Day', holiday_date: '2027-05-31', answer_by: '2027-05-31' }, today).error, /before monitoring/);
});

const base = { label: 'memorial_day_2027', name: 'Memorial Day', holiday_date: '2027-05-31', start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00',
  send_on: '2027-05-10', reminder_on: '2027-05-24', answer_by: '2027-05-26', status: 'planned', legacy: false, cameras_on: true,
  prepared_at: null, notified_ready_at: null, approved_at: null, sent_at: null, reminded_at: null, snapshot_at: null, apply_report_at: null, restore_report_at: null };
const at = (s) => Date.parse(s);
const first = chicagoToUtcMs(base.start_local), last = chicagoToUtcMs(base.end_local);

test('the year in order: prepare, ask James, nothing to customers until approved', () => {
  assert.deepEqual(stepsFor(base, at('2027-05-01T15:00:00Z'), first, last, 0), []);
  assert.deepEqual(stepsFor(base, at('2027-05-08T15:00:00Z'), first, last, 0), ['prepare']);
  const prepared = { ...base, prepared_at: '2027-05-08T15:00:00Z' };
  assert.deepEqual(stepsFor(prepared, at('2027-05-10T15:00:00Z'), first, last, 0), ['notify_ready']);
  const ready = { ...prepared, status: 'ready', notified_ready_at: '2027-05-10T15:00:00Z' };
  assert.deepEqual(stepsFor(ready, at('2027-05-12T15:00:00Z'), first, last, 0), []);
  assert.deepEqual(stepsFor(ready, at('2027-06-03T15:00:00Z'), first, last, 0), ['done'], 'never approved: closed after it passes, nothing sent');
});

test('approved: send, remind, Watchful, save schedules, cameras, reports, done', () => {
  const ok = { ...base, status: 'approved', prepared_at: 'x', notified_ready_at: 'x', approved_at: 'x' };
  assert.deepEqual(stepsFor(ok, at('2027-05-10T15:00:00Z'), first, last, 0), ['send']);
  const sent = { ...ok, sent_at: '2027-05-10T15:00:00Z' };
  assert.deepEqual(stepsFor(sent, at('2027-05-20T15:00:00Z'), first, last, 3), ['digest', 'watchful']);
  assert.deepEqual(stepsFor(sent, at('2027-05-24T15:00:00Z'), first, last, 3), ['remind', 'digest', 'watchful']);
  const rem = { ...sent, reminded_at: 'x' };
  assert.ok(stepsFor(rem, at('2027-05-29T15:00:00Z'), first, last, 3).includes('snapshot'));
  assert.ok(!stepsFor(rem, at('2027-05-30T22:30:00Z'), first, last, 3).includes('snapshot'), 'no new snapshot in the last hour before the start');
  assert.ok(stepsFor(rem, at('2027-05-30T22:30:00Z'), first, last, 3).includes('cameras'));
  assert.ok(!stepsFor(rem, at('2027-05-29T15:00:00Z'), first, last, 3).includes('cameras'));
  assert.ok(stepsFor(rem, at('2027-05-31T02:00:00Z'), first, last, 3).includes('report_apply'));
  const after = stepsFor({ ...rem, apply_report_at: 'x' }, at('2027-06-01T16:00:00Z'), first, last, 3);
  assert.ok(after.includes('cameras') && after.includes('report_restore'));
  assert.deepEqual(stepsFor({ ...rem, apply_report_at: 'x', restore_report_at: 'x' }, at('2027-06-02T13:00:00Z'), first, last, 3), ['digest', 'done']);
  assert.deepEqual(stepsFor({ ...ok, legacy: true }, at('2027-05-10T15:00:00Z'), first, last, 0), []);
});

test('no answers: no Watchful, no cameras', () => {
  const sent = { ...base, status: 'approved', prepared_at: 'x', sent_at: 'x', reminded_at: 'x' };
  const s = stepsFor(sent, at('2027-05-30T23:30:00Z'), first, last, 0);
  assert.ok(!s.includes('cameras') && !s.includes('watchful'));
});

test("a window that overlaps another holiday is caught, back-to-back is not", async () => {
  const { overlaps } = await import("./rules.ts");
  const xmas = { start_local: "2026-12-24T18:00:00", end_local: "2027-01-02T07:00:00" };
  assert.equal(overlaps({ start_local: "2026-12-23T18:00:00", end_local: "2026-12-25T07:00:00" }, xmas), true);
  assert.equal(overlaps({ start_local: "2027-01-02T07:00:00", end_local: "2027-01-03T07:00:00" }, xmas), false);
  assert.equal(overlaps({ start_local: "2027-01-17T18:00:00", end_local: "2027-01-19T07:00:00" }, xmas), false);
});

test("monitoring has to start at least four days out", async () => {
  const { checkHoliday } = await import("./rules.ts");
  assert.equal(checkHoliday({ name: "Christmas Eve", holiday_date: "2026-12-24" }, "2026-12-20").ok, false);
  assert.equal(checkHoliday({ name: "Day off", holiday_date: "2026-12-26" }, "2026-12-20").ok, true);
});

test("IT gets the Snipers / CAM Vs at closed sites, with the site's own times", async () => {
  const { handSites, handLines, isHandUnit, stepsFor, chicagoToUtcMs } = await import("./rules.ts");
  assert.equal(isHandUnit("SNIPER 2 348"), true); assert.equal(isHandUnit("CAMV 008"), true); assert.equal(isHandUnit("SNIPPER 500"), true);
  assert.equal(isHandUnit("SPOTTER 180"), false); assert.equal(isHandUnit("SOLARSPOTTER 018"), false);
  const h = { start_local: "2027-01-17T18:00:00", end_local: "2027-01-19T07:00:00" };
  const list = handSites([
    { site_label: "AT&T - Mansard", unit_key: "SNIPER 317", choice: "closed" },
    { site_label: "AT&T - Mansard", unit_key: "SPOTTER 101", choice: "closed" },
    { site_label: "Open Site", unit_key: "SNIPER 318", choice: "normal" },
    { site_label: "Own Times", unit_key: "CAMV 008", choice: "closed" },
  ], [{ site_label: "Own Times", christmas_start_local: "2027-01-16T14:00:00", christmas_end_local: "2027-01-19T05:00:00" }], h);
  assert.deepEqual(list.map((x) => [x.site, x.units, x.start]), [["AT&T - Mansard", ["SNIPER 317"], "2027-01-17T18:00:00"], ["Own Times", ["CAMV 008"], "2027-01-16T14:00:00"]]);
  assert.match(handLines(list, "set").join("\n"), /Sat Jan 16, 2:00 PM through Tue Jan 19, 5:00 AM \(the customer's own times\)/);
  const base = { label: "x", name: "MLK", holiday_date: "2027-01-18", ...h, send_on: "2026-12-28", reminder_on: "2027-01-11", answer_by: "2027-01-13", status: "approved", legacy: false, cameras_on: true,
    prepared_at: "a", notified_ready_at: "a", approved_at: "a", sent_at: "a", reminded_at: "a", snapshot_at: null, apply_report_at: null, restore_report_at: null, it_list_at: null };
  const first = chicagoToUtcMs(h.start_local), last = chicagoToUtcMs(h.end_local);
  assert.equal(stepsFor(base, chicagoToUtcMs("2027-01-13T12:00:00"), first, last, 3).includes("it_list"), false);
  assert.equal(stepsFor(base, chicagoToUtcMs("2027-01-14T08:00:00"), first, last, 3).includes("it_list"), true);
  assert.equal(stepsFor({ ...base, it_list_at: "b" }, chicagoToUtcMs("2027-01-14T08:00:00"), first, last, 3).includes("it_list"), false);
});

test('Check now: which camera checks run for Christmas and for a calendar holiday', async () => {
  const { checkCalls } = await import('./rules.ts');
  const leg = { label: 'christmas_newyear_2026', legacy: true, start_local: '2026-12-24T18:00:00', end_local: '2027-01-02T07:00:00' };
  const at = (s) => Date.parse(s);
  assert.deepEqual(checkCalls(leg, at('2026-12-21T04:00:00Z')).map((c) => c.fn + ':' + c.phase), ['holiday-schedule-window:apply_christmas', 'holiday-nvr-window:apply_christmas']);
  assert.deepEqual(checkCalls(leg, at('2026-12-27T18:00:00Z')).map((c) => c.phase), ['restore_christmas', 'restore_christmas', 'apply_newyear', 'apply_newyear']);
  assert.deepEqual(checkCalls(leg, at('2027-01-03T18:00:00Z')).map((c) => c.phase), ['restore_newyear', 'restore_newyear']);
  assert.deepEqual(checkCalls(leg, at('2026-12-21T04:00:00Z'))[1].body, { mode: 'apply_christmas' });
  const cal = { label: 'memorial_day_2027', legacy: false, start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00' };
  assert.deepEqual(checkCalls(cal, at('2027-05-20T12:00:00Z')).map((c) => c.body), [{ holiday_label: 'memorial_day_2027', phase: 'apply' }, { label: 'memorial_day_2027', mode: 'apply' }]);
  assert.equal(checkCalls(cal, at('2027-06-02T12:00:00Z'))[0].body.phase, 'restore');
});

test('Check now: plain words and a badge per site', async () => {
  const { camLine, watchLine, worst } = await import('./rules.ts');
  const e = (outcome, due = false, kind = 'apply', detail = null) => camLine({ unit_key: 'SPOTTER 1', action: 'apply_check', outcome, detail, kind, due });
  assert.deepEqual(e('already_in_place'), { mark: 'ok', text: 'SPOTTER 1: on 24/7' });
  assert.equal(e('would_write').mark, 'ok');
  assert.deepEqual(e('would_write', true), { mark: 'bad', text: 'SPOTTER 1: not on 24/7 yet' });
  assert.equal(e('would_write', true, 'restore').text, 'SPOTTER 1: not back to normal yet');
  assert.equal(e('held', false, 'apply', 'no saved original').mark, 'warn');
  assert.equal(e('login_skipped').mark, 'warn');
  assert.equal(e('failed', false, 'apply', 'Signal timed out.').mark, 'bad');
  assert.equal(e('later').mark, 'later');
  assert.equal(e('skipped', false, 'apply', 'provider status is offline, not online').mark, 'warn');
  assert.equal(watchLine('kept', null, 'closed').mark, 'ok');
  assert.equal(watchLine('would_add', null, 'closed').mark, 'warn');
  assert.equal(watchLine('no_watchful_site', null, 'normal').mark, 'info');
  assert.equal(watchLine('failed', 'events read failed', 'closed').mark, 'bad');
  assert.equal(worst(['ok', 'info', 'warn']), 'warn');
  assert.equal(worst([]), 'info');
  assert.equal(worst(['ok', 'later']), 'later');
  assert.equal(worst(['later', 'warn']), 'warn');
});

test('Check now: a closed unit with no reading is never good', async () => {
  const { missingLine } = await import('./rules.ts');
  assert.deepEqual(missingLine('SPOTTER 226'), { mark: 'warn', text: 'SPOTTER 226: no camera reading in this check' });
  assert.equal(missingLine('SNIPER 311').mark, 'later');
  assert.equal(missingLine('CAMV 008').mark, 'later');
  assert.match(missingLine('RII010').text, /Watchful schedule; IT sets the camera by hand/);
  assert.equal(missingLine('RII010').mark, 'later');
});

test("putback lines: what the writers answered, in plain words", async () => {
  const { putbackLine, putbackQuietLine, putbackWatchLine } = await import("./rules.ts");
  assert.equal(putbackLine("SPOTTER 222", "written_verified", null).mark, "ok");
  assert.equal(putbackLine("SPOTTER 222", "already_in_place", null).text, "SPOTTER 222: already on its normal schedule");
  assert.equal(putbackLine("SPOTTER 222", "written_NOT_verified", null).mark, "bad");
  assert.equal(putbackLine("SPOTTER 222", "held", "channel 2: schedule is no longer the holiday plan").text, "SPOTTER 222: held, schedule is no longer the holiday plan");
  assert.equal(putbackLine("SPOTTER 222", "unreachable", null).mark, "warn");
  assert.equal(putbackLine("SPOTTER 222", "failed", "boom").mark, "bad");
  assert.equal(putbackQuietLine("SNIPER 311").mark, "later");
  assert.equal(putbackQuietLine("RII010").text, "RII010: IT puts the camera back by hand");
  assert.equal(putbackQuietLine("SPOTTER 222").text, "SPOTTER 222: was not on 24/7, nothing to put back");
  assert.equal(putbackWatchLine({ result: "changed_verified", removed: ["COS Holiday - Christmas"] }).mark, "ok");
  assert.equal(putbackWatchLine({ result: "already_correct", removed: [] }).mark, "ok");
  assert.equal(putbackWatchLine({ result: "held", removed: [] }).mark, "bad");
  assert.equal(putbackWatchLine(null).mark, "warn");
});

test('a holiday asks by email unless it is told to ask by text', async () => {
  const { checkHoliday } = await import('./rules.ts');
  assert.equal(checkHoliday({ name: 'Memorial Day', holiday_date: '2027-05-31' }, '2027-01-01').h.channel, 'email');
  assert.equal(checkHoliday({ name: 'Memorial Day', holiday_date: '2027-05-31', channel: 'text' }, '2027-01-01').h.channel, 'text');
  assert.equal(checkHoliday({ name: 'Memorial Day', holiday_date: '2027-05-31', channel: 'pigeon' }, '2027-01-01').h.channel, 'email');
});

test('texting is asked only about sites with their own Watchful site; the others get their email', async () => {
  const { textTargets } = await import('./rules.ts');
  const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
  const t = textTargets([{ site: 'One', id: A.toUpperCase(), token: 'a' }, { site: 'No link', id: null, token: 'b' }, { site: 'Same site again', id: A, token: 'c' }, { site: 'Two', id: B, token: 'd' }, { site: 'Bad', id: 'nope', token: 'e' }]);
  assert.deepEqual(t.map((x) => x.id), [A, null, null, B, null]);
});

test('after a text run: texted sites are done, sites with nobody to text get the email, the rest wait', async () => {
  const { textOutcome } = await import('./rules.ts');
  const id = (n) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`;
  const targets = ['Done', 'Nobody', 'All off', 'Half', 'Unread', 'Missing'].map((site, i) => ({ site, id: id(i + 1), token: 't' })).concat([{ site: 'No link', id: null, token: 't' }]);
  const o = textOutcome(targets, [{ id: id(1), people: 2, texted: 2, waiting: 0 }, { id: id(2), people: 0, texted: 0, waiting: 0 }, { id: id(3), people: 2, texted: 0, off: 2, waiting: 0 },
    { id: id(4), people: 3, texted: 1, waiting: 2 }, { id: id(5), unread: true, people: 0, texted: 0, waiting: 0 }]);
  assert.deepEqual(o.done, [{ site: 'Done', texted: 2 }]);
  assert.deepEqual(o.email, ['Nobody', 'All off', 'No link']);
  assert.deepEqual(o.wait, ['Half', 'Unread', 'Missing']);
  // No run at all (before 8 AM, or texting did not answer): nothing is called done and nothing falls to email by mistake.
  const none = textOutcome(targets, null);
  assert.deepEqual(none.done, []);
  assert.deepEqual(none.email, ['No link']);
  assert.equal(none.wait.length, 6);
});

test('a practice run: its dates are minutes from now, in Central time, and its name is its own', () => {
  const now = Date.parse('2026-12-24T06:05:20Z');           // Thu Dec 24, 12:05 AM Central
  assert.equal(chicagoLocal(now), '2026-12-24T00:05:00');
  assert.deepEqual(practiceTimes(now), { holiday_date: '2026-12-24', send_on: '2026-12-24', reminder_on: '2026-12-24', answer_by: '2026-12-24',
    start_local: '2026-12-24T00:35:00', end_local: '2026-12-24T01:20:00' });
  assert.equal(practiceName(now), 'Practice Dec 24, 12:05 AM');
  assert.equal(labelFor(practiceName(now), '2026-12-24'), 'practice_dec_24_12_05_am_2026');
  // Late evening: the window runs past midnight and summer time is handled.
  const late = Date.parse('2027-07-05T04:50:00Z');           // Sun Jul 4, 11:50 PM Central (CDT)
  assert.equal(practiceTimes(late).start_local, '2027-07-05T00:20:00');
  assert.equal(practiceTimes(late).answer_by, '2027-07-04');
  assert.equal(chicagoToUtcMs(practiceTimes(late).start_local), late + 30 * 60_000);
  assert.equal(practiceName(Date.parse('2026-12-24T19:00:00Z')), 'Practice Dec 24, 1:00 PM');
});

test('a practice run: text, answer, Watchful, cameras on, cameras back, reports, closed, in about an hour and a half', () => {
  const t0 = Date.parse('2026-12-24T06:05:00Z'), M = 60_000;
  const tm = practiceTimes(t0), first = chicagoToUtcMs(tm.start_local), last = chicagoToUtcMs(tm.end_local);
  const base = { label: 'practice_x', name: 'Practice', ...tm, status: 'planned', legacy: false, cameras_on: true, practice: true, channel: 'text',
    prepared_at: 'x', notified_ready_at: null, approved_at: null, sent_at: null, reminded_at: null, snapshot_at: null, apply_report_at: null, restore_report_at: null };
  // Made but never started: no ready notice, no text; closed a day later.
  assert.deepEqual(stepsFor(base, t0 + 5 * M, first, last, 0), []);
  assert.deepEqual(stepsFor(base, last + 25 * 3600_000, first, last, 0), ['done']);
  const ok = { ...base, status: 'approved', approved_at: 'x' };
  assert.deepEqual(stepsFor(ok, t0 + 1 * M, first, last, 0), ['send'], 'a text that failed at the tap is tried again');
  const sent = { ...ok, sent_at: new Date(t0).toISOString() };
  assert.deepEqual(stepsFor(sent, t0 + 4 * M, first, last, 0), ['digest', 'snapshot'], 'the normal Watchful schedule is saved at once');
  assert.deepEqual(stepsFor(sent, t0 + 14 * M, first, last, 0), ['remind', 'digest', 'snapshot'], 'no answer in 10 minutes: the reminder text');
  const snap = { ...sent, snapshot_at: 'x' };
  // Answered Closed: Watchful and the cameras from the next step on (the writer itself waits for start minus 30 min).
  assert.deepEqual(stepsFor(snap, t0 + 6 * M, first, last, 1), ['digest', 'watchful', 'cameras']);
  assert.deepEqual(stepsFor(snap, first + 2 * M, first, last, 1), ['digest', 'watchful', 'cameras', 'report_apply']);
  const on = { ...snap, apply_report_at: 'x' };
  assert.deepEqual(stepsFor(on, last + 5 * M, first, last, 1), ['digest', 'cameras'], 'after the end only the cameras, to put them back');
  assert.deepEqual(stepsFor(on, last + 20 * M, first, last, 1, false), ['digest', 'cameras'], 'not back yet: no final report yet');
  assert.deepEqual(stepsFor(on, last + 20 * M, first, last, 1, true), ['digest', 'cameras', 'report_restore']);
  assert.deepEqual(stepsFor(on, last + 50 * M, first, last, 1, false), ['digest', 'cameras', 'report_restore'], 'after 45 minutes the report goes and says what is not back');
  const rep = { ...on, restore_report_at: 'x' };
  assert.deepEqual(stepsFor(rep, last + 50 * M, first, last, 1, false), ['digest', 'cameras'], 'a camera still on 24/7 keeps the practice open so it is put back');
  assert.deepEqual(stepsFor(rep, last + 50 * M, first, last, 1, true), ['digest', 'cameras', 'done']);
  assert.ok(stepsFor(rep, last + 13 * 3600_000, first, last, 1, false).includes('done'), 'closed after 12 hours whatever happened');
  // Never answered: nothing to switch, closed soon after the end.
  assert.deepEqual(stepsFor(snap, last + 20 * M, first, last, 0, true), ['digest', 'done']);
  // An ordinary holiday is untouched by any of this.
  assert.deepEqual(practiceSteps({ ...base, prepared_at: null }, t0, first, last, 0), ['prepare']);
  assert.deepEqual(stepsFor({ ...sent, practice: false }, t0 + 4 * M, first, last, 0), ['remind', 'digest'], 'the same dates without the practice mark follow the ordinary rules');
});

test('the apply phase is left out while a closed site is in its last half hour', () => {
  const end = Date.parse('2027-05-31T12:00:00Z'), M = 60_000;
  assert.equal(applyHeld([end], end - 31 * M), false);
  assert.equal(applyHeld([end], end - 30 * M), true);
  assert.equal(applyHeld([end], end - 1 * M), true);
  assert.equal(applyHeld([end], end), false, 'after the end the writer no longer applies anyway');
  assert.equal(applyHeld([end + 3 * 3600_000, end], end - 10 * M), true, 'any one site is enough');
  assert.equal(applyHeld([], end), false);
});

test("camRow: one camera for the screen, with no address and a short error", async () => {
  const { camRow } = await import("./rules.ts");
  const r = camRow({ unit_key: "SPOTTER 001", port: 1400, channel: 0, applied_at: "2026-12-24T18:31:00Z", applied_verified: true, restored_at: "not a time", restored_verified: null, last_error: "  timed\n out " + "x".repeat(300), host: "203.0.113.9" }, "  Spotter 001 Cam 1 ");
  assert.deepEqual({ ...r, error: r.error.length }, { unit: "SPOTTER 001", name: "Spotter 001 Cam 1", port: 1400, channel: 0, on_at: "2026-12-24T18:31:00Z", on_ok: true, back_at: null, back_ok: false, error: 160 });
  assert.ok(!JSON.stringify(r).includes("203.0.113.9"));
  assert.equal(camRow({}, null).name, null);
});
