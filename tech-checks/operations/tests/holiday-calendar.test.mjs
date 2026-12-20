// Holiday calendar helpers (20 Dec 2026, James: "an area with a calendar where we can set holidays through out the year").
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {usHolidays, nextHoliday, defaultsFor, monthGrid, moveMonth, windowDays, phaseOf, choiceWords, timeWords} from '../src/holidayCalModel.ts';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {readWorkspaceRoute, workspaceHash, workspaceLabel} from '../src/workspaceNavigation.ts';

test('US holiday dates', () => {
  const y = Object.fromEntries(usHolidays(2027).map(h => [h.name, h.date]));
  assert.equal(y['Martin Luther King Jr. Day'], '2027-01-18');
  assert.equal(y["Presidents' Day"], '2027-02-15');
  assert.equal(y['Good Friday'], '2027-03-26');
  assert.equal(y['Memorial Day'], '2027-05-31');
  assert.equal(y['Labor Day'], '2027-09-06');
  assert.equal(y.Thanksgiving, '2027-11-25');
  assert.equal(nextHoliday('Christmas', '2026-12-26'), '2027-12-25');
});

test('standard times and email dates match the server rules', () => {
  assert.deepEqual(defaultsFor('2027-05-31', '2027-01-01'), {start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00', send_on: '2027-05-10', reminder_on: '2027-05-24', answer_by: '2027-05-26'});
  const late = defaultsFor('2027-01-18', '2026-12-30');
  assert.equal(late.send_on, '2026-12-30');
  const server = readFileSync(new URL('../../supabase/functions/holiday-cal/rules.ts', import.meta.url), 'utf8');
  for (const bit of ['addDays(day, -21)', 'addDays(day, -7)', 'addDays(day, -5)', 'T18:00:00', 'T07:00:00']) assert.ok(server.includes(bit), bit);
});

test('month grid, window days and words', () => {
  const g = monthGrid('2027-05');
  assert.equal(g[0], '2027-04-25'); assert.equal(g.length % 7, 0); assert.ok(g.includes('2027-05-31'));
  assert.equal(moveMonth('2027-01', -1), '2026-12');
  assert.deepEqual(windowDays({start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00'}), ['2027-05-30', '2027-05-31', '2027-06-01']);
  assert.equal(timeWords('2027-05-30T18:00:00'), 'Sun May 30, 6:00 PM');
});

const h = {label: 'memorial_day_2027', name: 'Memorial Day', holiday_date: '2027-05-31', start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00',
  send_on: '2027-05-10', reminder_on: '2027-05-24', answer_by: '2027-05-26', status: 'planned', legacy: false, cameras_on: true, prepared_at: null, notified_ready_at: null,
  approved_by: null, approved_at: null, sent_at: null, reminded_at: null, apply_report_at: null, restore_report_at: null, window_text: '', notes: null,
  counts: {sites: 80, sent: 0, left_out: 3, answered: 0, waiting: 80, closed: 0, normal: 0, own_times: 0}};

test('what James sees at each stage', () => {
  assert.equal(phaseOf(h, '2027-04-01').word, 'Planned');
  assert.equal(phaseOf({...h, prepared_at: 'x'}, '2027-05-09').word, 'Needs your OK');
  assert.match(phaseOf({...h, prepared_at: 'x'}, '2027-05-09').next, /nothing goes to customers/);
  assert.equal(phaseOf({...h, status: 'approved'}, '2027-05-01').word, 'Approved');
  assert.equal(phaseOf({...h, status: 'approved', sent_at: 'x'}, '2027-05-20').word, 'Emails sent');
  assert.equal(phaseOf({...h, status: 'approved', sent_at: 'x'}, '2027-05-31').word, 'Under way');
  assert.equal(phaseOf({...h, legacy: true}, '2026-12-20').word, 'Running');
  assert.equal(choiceWords({site: 's', status: 'sent', contacts: [], sent_at: 'x', note: null, units: [], answer: null, own: null, watchful: null, cameras: null}), 'Waiting');
  assert.equal(choiceWords({site: 's', status: 'sent', contacts: [], sent_at: 'x', note: null, units: [], answer: {choice: 'closed', text: '', by: null, email: null, at: ''}, own: {start: 'a', end: 'b'}, watchful: null, cameras: null}), 'Own times');
});

test('Holiday calendar is in More > In use, after the Watchful setup check, and routable', () => {
  assert.equal(approvedToolGroups[0].items[0], 'Watchful setup check');
  assert.equal(approvedToolGroups[0].items[1], 'Holidays');
  assert.equal(workspaceLabel('Holidays'), 'Holiday calendar');
  assert.equal(readWorkspaceRoute(workspaceHash({workspace: 'Holidays', jobId: '', detail: false})).workspace, 'Holidays');
});
