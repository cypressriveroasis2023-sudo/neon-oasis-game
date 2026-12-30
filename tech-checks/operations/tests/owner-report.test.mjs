// Owner report (More > Owner report), 23 Dec 2026. The report and its PDF are pure: synthetic sources only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerReport, buildOwnerPdf, weekOf, cleanNotes, ownerReportFileName, NOTES_MAX} from '../src/ownerReport.ts';
import {BOARD_FRESH_MS, noteBoardCount, boardCount, forgetBoardCount} from '../src/needsYou.ts';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {workspaceLabel, readWorkspaceRoute, workspaceHash, hiddenWorkspaces} from '../src/workspaceNavigation.ts';

const now = Date.parse('2026-12-23T15:00:00Z');
const board = (o = {}) => ({at: now - 60000, official: true, down: 2, issues: 1, unknown: 3, up: 184,
  downUnits: [{name: 'SYNTHETIC 901', site: 'Synthetic Yard', seen: now - 50 * 3600000, why: 'Likely power, SIM or signal: the router is off too.'}, {name: 'SYNTHETIC 902', site: '', seen: 0, why: ''}], ...o});
const job = (o = {}) => ({id: 'j', tech_id: 't', tech: 'Synthetic IT', title: 'Synthetic recorder login', problem: '', do_today: 'Fix it', unit: '', status: 'open', created_at: '2026-12-21T15:00:00Z', closed_at: null,
  last: null, today: null, missed: false, carried: false, helpOpen: null, ...o});
const po = (o = {}) => ({id: 'p', who: 'Synthetic Service', vendor: 'Synthetic Depot', what: 'Sand', amount_limit: 40, unit: '', status: 'approved', po_number: 90001, decided_at: '2026-12-22T15:00:00Z', decision_note: null,
  created_at: '2026-12-22T14:00:00Z', line: '', ...o});
const kase = (o = {}) => ({id: 'a', title: 'Synthetic case', revision: 1, status: 'ready', stage: 'Done', progress: 100, created_at: '2026-12-22T00:00:00Z', updated_at: '2026-12-22T10:00:00Z', ...o});
const gaps = (o = {}) => ({enforced: true, noHandoff: [], loaded: [], late: [], returns: [], selftest: null, ...o});
const manager = (o = {}) => ({day: '2026-12-23', at: '2026-12-23T14:55:00Z', techs: [{name: 'Synthetic Service', test: false, inspection: {done: false}}], it: [], exchanges: [{id: 'x', items: [], purpose: '', from: 'a', to: 'b', state: 'accepted', at: '2026-12-22T15:00:00Z', events: []}],
  gaps: gaps(), sims: null, standard: null, restart: null, ...o});
const cam = (o = {}) => ({id: 1, unit: 'SYNTHETIC 903', camera: 'SYNTHETIC 903 Cam 1', placement: 'FIELD', customer: 'Synthetic Homes', verdict: 'green', reason: 'Recorded all day.', todo: null, recordedS: 86400, totalMb: 500000, freeMb: 1000,
  recorder: false, daysHeld: 9, ...o});
const sd = (o = {}) => ({day: '2026-12-22', checkedAt: '2026-12-23T13:00:00Z', counts: {}, mailed: true, cameras: [cam(), cam({id: 2, unit: 'SYNTHETIC 904', camera: 'SYNTHETIC 904 Cam 2', verdict: 'red', reason: 'Nothing was recorded.', recordedS: 0})], schedule: null, cards: null, ...o});
const routers = (o = {}) => ({routers: [{unit: 'SYNTHETIC 901', serial: 's1', port: 8080, nightDrops: 4}, {unit: 'SYNTHETIC 905', serial: 's2', port: 8080, nightDrops: 2}, {unit: 'SYNTHETIC 906', serial: 's3', port: 8080, nightDrops: 1},
  {unit: 'SYNTHETIC 907', serial: 's4', port: 8080, nightDrops: 5}], unmatched: [], units: [], restartShopOnly: false, inventory: [{productId: '7', label: 'SYNTHETIC 907', unit: 'SYNTHETIC 907', placement: 'SHOP'}], ...o});
const all = (o = {}) => ({board: board(), desk: {jobs: [job({id: 'j1', status: 'done', closed_at: '2026-12-22T20:00:00Z', last: {did: 'Reset the recorder password.', left_text: ''}}), job({id: 'j2', helpOpen: {id: 'r', need_text: 'Need the gate code.'}}),
  job({id: 'j0', status: 'done', closed_at: '2026-12-10T20:00:00Z'})], pos: [po(), po({id: 'p2', po_number: 90002, amount_limit: 110.5}), po({id: 'p3', status: 'asked', po_number: null, decided_at: null}), po({id: 'p0', po_number: 89000, decided_at: '2026-12-01T15:00:00Z'})]},
  cases: [kase(), kase({id: 'b', status: 'failed'}), kase({id: 'c', status: 'cancelled'}), kase({id: 'd', created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-02T00:00:00Z'})], manager: manager(), sd: sd(), routers: routers(), ...o});
const section = (r, key) => r.sections.find(s => s.key === key);
const fact = (s, label) => s.facts.find(f => f.label === label)?.value;

test('the week is today and the six Central days before it', () => {
  assert.deepEqual(weekOf(now), {from: '2026-12-17', to: '2026-12-23', week: 'Dec 17 to Dec 23, 2026'});
  // 03:00 UTC on the 24th is still the 23rd in Houston.
  assert.equal(weekOf(Date.parse('2026-12-24T03:00:00Z')).to, '2026-12-23');
});

test('the fleet numbers are the board\u2019s own, with each down unit, when it was last seen and why', () => {
  const r = ownerReport(all(), now), fleet = section(r, 'fleet');
  assert.equal(r.headline, '184 of 190 field camera units up, 2 down.');
  assert.deepEqual([fact(fleet, 'Up'), fact(fleet, 'Down'), fact(fleet, 'Camera issues'), fact(fleet, 'Unknown'), fact(fleet, 'In the field')], ['184', '2', '1', '3', '190']);
  assert.equal(fleet.lines[0].text, 'SYNTHETIC 901 \u00b7 Synthetic Yard');
  assert.match(fleet.lines[0].sub, /^Last seen Mon, Dec 21, 7:00 AM \(2 days ago\)\. Likely power, SIM or signal/);
  assert.equal(fleet.lines[1].sub, 'No last-seen time on record.');
  assert.deepEqual(r.missing, []);
});

test('a board that was not read, or is old, is left out and named, never printed as zero', () => {
  for (const b of [null, board({at: now - BOARD_FRESH_MS - 1000})]) {
    const r = ownerReport(all({board: b}), now);
    assert.equal(section(r, 'fleet'), undefined);
    assert.match(r.missing[0], /^Fleet board count/);
    assert.equal(r.headline, 'This week at Cameras Onsite.');
  }
  // The board counted more down units than it named: the number is said.
  assert.match(section(ownerReport(all({board: board({down: 5})}), now), 'fleet').more, /3 more units down/);
});

test('repeat problem units are field routers that dropped overnight on two or more nights, worst first', () => {
  const rep = section(ownerReport(all(), now), 'repeat');
  assert.deepEqual(rep.lines.map(l => l.text), ['SYNTHETIC 901 \u00b7 dropped overnight 4 of the last 7 nights', 'SYNTHETIC 905 \u00b7 dropped overnight 2 of the last 7 nights']);
  assert.match(rep.lines[0].sub, /Down right now\.$/);
  assert.equal(rep.lines[0].bad, true);
  assert.equal(rep.lines[1].bad, false);
  assert.equal(fact(rep, 'Dropping at night'), '2');
});

test('IT work and POs count only this week; a PO total is the approved limits', () => {
  const r = ownerReport(all(), now), jobs = section(r, 'jobs'), pos = section(r, 'pos');
  assert.deepEqual([fact(jobs, 'Jobs finished'), fact(jobs, 'Still open'), fact(jobs, 'Waiting on manager'), fact(jobs, 'No report')], ['1', '1', '1', '0']);
  assert.equal(jobs.lines[0].text, 'Finished \u00b7 Synthetic IT \u00b7 Synthetic recorder login');
  assert.equal(jobs.lines[1].sub, 'Waiting on the manager: Need the gate code.');
  assert.deepEqual([fact(pos, 'Approved'), fact(pos, 'Approved up to'), fact(pos, 'Waiting'), fact(pos, 'Declined')], ['2', '$150.50', '1', '0']);
  assert.deepEqual(pos.lines.map(l => l.text.slice(0, 9)), ['PO #90001', 'PO #90002']);
  assert.match(pos.note, /not card charges/);
  assert.equal(r.summary, 'This week: 2 units keep dropping at night, 1 IT job finished, 2 POs approved (up to $150.50).');
});

test('recording, investigations and handoffs come from their own tools', () => {
  const r = ownerReport(all({manager: manager({gaps: gaps({late: [{units: ['SYNTHETIC 908'], from: 'Synthetic IT', to: 'Synthetic Service', state: 'sent', hours: 50}]})})}), now);
  const rec = section(r, 'sd'), cases = section(r, 'cases'), trucks = section(r, 'trucks');
  assert.deepEqual([fact(rec, 'Units passed'), fact(rec, 'Card or recording problems')], ['1', '1']);
  assert.match(rec.lines[0].text, /^SYNTHETIC 904/); assert.match(rec.lines[0].sub, /^Cam 2: Nothing was recorded\./);
  assert.deepEqual([fact(cases, 'Opened'), fact(cases, 'Ready for approval'), fact(cases, 'Stopped')], ['3', '1', '1']);
  assert.equal(cases.lines.length, 2);
  assert.deepEqual([fact(trucks, 'Handoffs this week'), fact(trucks, 'Handoffs waiting'), fact(trucks, 'Morning checks done')], ['1', '1', '0 of 1']);
  assert.match(trucks.lines[0].sub, /Waiting 2 days\./);
});

test('a source that could not be read is named and its section left out; one not offered is just absent', () => {
  const r = ownerReport(all({desk: null, cases: null, manager: null, sd: null, routers: null}), now);
  assert.deepEqual(r.sections.map(s => s.key), ['fleet']);
  assert.deepEqual(r.missing, ['InHand routers', 'SD card check', 'Jobs and POs', 'Investigations', 'Trucks and handoffs']);
  const quiet = ownerReport(all({desk: undefined, cases: undefined, manager: undefined, sd: undefined, routers: undefined}), now);
  assert.deepEqual([quiet.sections.map(s => s.key), quiet.missing], [['fleet'], []]);
});

test('long lists are cut at twelve with the rest counted', () => {
  const many = Array.from({length: 15}, (_, i) => ({name: 'SYNTHETIC ' + (910 + i), site: '', seen: 0, why: ''}));
  const fleet = section(ownerReport(all({board: board({down: 15, downUnits: many})}), now), 'fleet');
  assert.equal(fleet.lines.length, 12);
  assert.equal(fleet.more, 'and 3 more units down.');
});

test('the file is a PDF that carries the headline, the notes and every section, with a clean cross-reference table', () => {
  const r = ownerReport(all(), now);
  const bytes = buildOwnerPdf({report: r, notes: 'Synthetic note (first line)\nSecond line', by: 'Synthetic Owner'});
  const raw = Buffer.from(bytes).toString('latin1');
  assert.ok(raw.startsWith('%PDF-1.4'));
  assert.ok(raw.trimEnd().endsWith('%%EOF'));
  for (const want of ['WEEKLY OPERATIONS REPORT', 'Week of Dec 17 to Dec 23, 2026', '184 of 190 field camera units up, 2 down.', 'FROM THE MANAGER', 'Synthetic note \\(first line\\)', 'Second line', 'FLEET RIGHT NOW',
    'REPEAT PROBLEM UNITS', 'RECORDING', 'IT WORK THIS WEEK', 'PURCHASE ORDERS THIS WEEK', 'INVESTIGATIONS', 'TRUCKS AND HANDOFFS', 'Prepared by Synthetic Owner', 'Page 1 of'])
    assert.ok(raw.includes(want), 'file says: ' + want);
  // Every object the table points at really starts there.
  const xref = Number(raw.slice(raw.lastIndexOf('startxref') + 9).trim().split('\n')[0]);
  const table = raw.slice(xref).split('\n');
  assert.equal(table[0], 'xref');
  const count = Number(table[1].split(' ')[1]);
  for (let n = 1; n < count; n += 1) assert.ok(raw.slice(Number(table[2 + n].slice(0, 10))).startsWith(n + ' 0 obj'), 'object ' + n);
  // No notes: no manager section. Nothing readable: the file says so.
  assert.ok(!Buffer.from(buildOwnerPdf({report: r})).toString('latin1').includes('FROM THE MANAGER'));
  assert.ok(Buffer.from(buildOwnerPdf({report: ownerReport({board: null}, now)})).toString('latin1').includes('No section of this report could be read.'));
  assert.equal(ownerReportFileName(r), 'COS weekly report - 2026-12-17 to 2026-12-23.pdf');
});

test('notes are plain text, capped at 1000 characters', () => {
  assert.equal(cleanNotes('a\r\nb\u0007c'), 'a\nbc');
  assert.equal(cleanNotes('x'.repeat(1500)).length, NOTES_MAX);
  assert.equal(cleanNotes(7), '');
});

test('Owner report is an Owner tool under More, with its own address', () => {
  assert.ok(approvedToolGroups.find(g => g.label === 'In use').items.includes('Owner Report'));
  assert.ok(hiddenWorkspaces.includes('Owner Report'));
  assert.equal(workspaceLabel('Owner Report'), 'Owner report');
  assert.equal(workspaceHash({workspace: 'Owner Report', jobId: '', detail: false}), '#owner-report');
  assert.equal(readWorkspaceRoute('#owner-report').workspace, 'Owner Report');
});

test('the board hands over when each down unit was last seen and its likely cause; a time that cannot be right is dropped', () => {
  forgetBoardCount();
  noteBoardCount({official: true, down: 3, issues: 0, unknown: 0, up: 10, downUnits: [{name: 'SYNTHETIC 901', site: 'Yard', seen: now - 3600000, why: 'Likely power.'},
    {name: 'SYNTHETIC 902', site: '', seen: now + 86400000, why: 7}, {name: 'SYNTHETIC 903', site: '', seen: 'yesterday'}]}, now);
  assert.deepEqual(boardCount().downUnits, [{name: 'SYNTHETIC 901', site: 'Yard', seen: now - 3600000, why: 'Likely power.'}, {name: 'SYNTHETIC 902', site: '', seen: 0, why: ''}, {name: 'SYNTHETIC 903', site: '', seen: 0, why: ''}]);
  forgetBoardCount();
});
