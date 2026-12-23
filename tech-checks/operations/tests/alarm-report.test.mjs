// Alarm report (More > Alarm report), 23 Dec 2026, upgrade 5. The Becklar reader, the note groups, the armed-hours
// timing, the report, Mike's email and the PDF are pure: synthetic sites, people and numbers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {alarmFileName, alarmMailBody, alarmReport, alarmSubject, buildAlarmPdf, centralMs, classify, cleanMail, lastWindow, readBecklar, timing, windowText, MAIL_MAX} from '../src/alarmReport.ts';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {hiddenWorkspaces, readWorkspaceRoute, workspaceHash, workspaceLabel} from '../src/workspaceNavigation.ts';
import {BEGIN, END, S1, S2, alerts, becklarPages, schedules} from './fixtures/alarm-report-fixtures.mjs';

const NOW = Date.parse('2026-12-23T16:00:00Z');
const section = (r, key) => r.sections.find(s => s.key === key);
const fact = (s, label) => s.facts.find(f => f.label === label)?.value;
const all = r => JSON.stringify(r);

test('Central times are right on both sides of daylight saving, and the window is 7 AM to 7 AM', () => {
  assert.equal(new Date(centralMs(2026, 12, 23, 7)).toISOString(), '2026-12-23T13:00:00.000Z');
  assert.equal(new Date(centralMs(2026, 7, 4, 7)).toISOString(), '2026-07-04T12:00:00.000Z');
  assert.deepEqual(lastWindow(NOW), {begin: BEGIN, end: END});
  assert.deepEqual(lastWindow(Date.parse('2026-12-23T12:30:00Z')), {begin: BEGIN - 86400000, end: END - 86400000}, 'before 7 AM the newest finished day ended yesterday');
  // The day the clocks change is 23 or 25 hours long, and the window still runs 7 AM to 7 AM.
  const spring = lastWindow(Date.parse('2027-03-14T15:00:00Z'));
  assert.equal((spring.end - spring.begin) / 3600000, 23);
  assert.equal(windowText({begin: BEGIN, end: END}), 'Tue, Dec 22 7:00 AM to Wed, Dec 23 7:00 AM Central');
});

test('the Becklar file is read into sites and rows, across a page break and wrapped comments', () => {
  const f = readBecklar(becklarPages());
  assert.deepEqual([f.begin, f.end], [BEGIN, END]);
  assert.deepEqual(f.sites.map(s => [s.name, s.rows.length]), [['Synthetic Yard', 10], ['Synthetic Depot', 10]]);
  assert.equal(f.rows, 20);
  const first = f.sites[0].rows[0];
  assert.deepEqual(first, {at: Date.parse('2026-12-23T00:30:00Z'), xmit: 'EYE90001', action: '04322 - Video Event', initials: '', signal: 'Alarm', comment: "New alert A-100 from site 'Synthetic Yard' [Cameras On Site]"});
  assert.deepEqual(f.sites[0].rows[2], {at: Date.parse('2026-12-23T00:35:00Z'), xmit: 'EYE90001', action: 'Disregard Per Instructions', initials: 'OP1', signal: '', comment: 'personnel in ppe onsite seen. disregard per note.'});
  assert.equal(f.sites[1].rows[9].comment, 'white van arriving. okay per gate access', 'the second page continues the same site');
  // Pieces pdf.js splits off the end of a line are one cell again, with their space.
  const split = becklarPages();
  const i = split[0].findIndex(x => x.s === 'security seen on site');
  split[0].splice(i, 1, {...split[0][i], s: 'security', w: 23.1}, {x: split[0][i].x + 23.9, y: split[0][i].y, s: 'seen on site', w: 30});
  assert.equal(readBecklar(split).sites[0].rows[4].comment, 'security seen on site');
  assert.throws(() => readBecklar([[{x: 10, y: 10, s: 'Some other PDF', w: 50}]]), /not a Becklar Detailed Activity report/);
  assert.throws(() => readBecklar([]), /not a Becklar/);
});

test('closing notes fall in the group their words say', () => {
  const g = Object.fromEntries(['personnel in ppe onsite', 'Vender activity seen per notes.', 'staff on site', 'personnel operating forklift', 'securityseen onsite', 'guard/roadway', 'Officer Keller called in',
    'resident parks white truck', 'car leaving site disregard due to gate access', 'lights/shadows', 'light triggered', 'Wind triggered', 'thunder storm', 'weather and lights/shadows',
    'roadwaytraffic', 'white suv leaving', 'pedestrian passed through', 'insect activity', 'spiderweb on lens', 'false alarm', '', '   '].map(n => [n, classify(n)]));
  assert.deepEqual(g, {'personnel in ppe onsite': 'employees', 'Vender activity seen per notes.': 'employees', 'staff on site': 'employees', 'personnel operating forklift': 'employees',
    'securityseen onsite': 'guards', 'guard/roadway': 'guards', 'Officer Keller called in': 'guards', 'resident parks white truck': 'customer', 'car leaving site disregard due to gate access': 'customer',
    'lights/shadows': 'lights', 'light triggered': 'lights', 'Wind triggered': 'weather', 'thunder storm': 'weather', 'weather and lights/shadows': 'weather',
    'roadwaytraffic': 'traffic', 'white suv leaving': 'traffic', 'pedestrian passed through': 'traffic', 'insect activity': 'animal', 'spiderweb on lens': 'animal', 'false alarm': 'other', '': 'none', '   ': 'none'});
});

test('an alarm is placed against the armed hours, across midnight and the end of the week', () => {
  const night = schedules[0], at = (iso) => Date.parse(iso);
  assert.equal(timing(at('2026-12-23T00:30:00Z'), night), 'after', '6:30 PM, armed at 6');
  assert.equal(timing(at('2026-12-23T03:10:00Z'), night), 'middle', '9:10 PM');
  assert.equal(timing(at('2026-12-23T06:30:00Z'), night), 'middle', '12:30 AM is the same armed night, not a new one');
  assert.equal(timing(at('2026-12-23T10:30:00Z'), night), 'before', '4:30 AM, disarm at 6');
  assert.equal(timing(at('2026-12-23T18:00:00Z'), night), 'outside', 'noon');
  assert.equal(timing(at('2026-12-27T05:30:00Z'), night), 'middle', 'Saturday 11:30 PM runs into Sunday');
  assert.equal(timing(at('2026-12-27T11:00:00Z'), night), 'before', 'Sunday 5 AM, armed since Saturday');
  assert.equal(timing(at('2026-12-23T03:00:00Z'), schedules[1]), 'none');
  assert.equal(timing(at('2026-12-23T03:00:00Z'), {id: 'x', name: 'Always', armed: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [String(d), ['00:00:00-23:59:59']]))}), 'always');
  assert.equal(timing(at('2026-12-23T03:00:00Z'), undefined), 'unknown');
  assert.equal(timing(at('2026-12-23T03:00:00Z'), {id: 'x', name: 'Odd', armed: {2: ['not a time']}}), 'none');
});

test('both sources together: the numbers, who caused the false alarms, when, where and who to call', () => {
  const src = {window: {begin: BEGIN, end: END}, watchful: {alerts, complete: true}, schedules, becklar: readBecklar(becklarPages()),
    contacts: {[S1]: [{name: 'Ana Synthetic', phone: '555-0100'}, {name: 'Gate Desk', phone: '555-0101'}], [S2]: []}};
  const r = alarmReport(src, NOW);
  assert.equal(r.headline, '10 Watchful alerts, 7 reached a Becklar operator, 2 never closed.');
  assert.equal(r.summary, '4 of 7 closings with a reason (57%) were people the operator said belong on site. 1 police dispatch.');
  assert.deepEqual(r.missing, []);
  const n = section(r, 'numbers');
  assert.deepEqual(n.facts, [{label: 'Watchful alerts', value: '10'}, {label: 'Reached Becklar operator', value: '7'}, {label: 'Never closed in Watchful', value: '2', bad: true}, {label: 'Police dispatch', value: '1', bad: true}]);
  assert.match(n.note, /7 alarm signals reached Becklar; operators closed 7 handlings, 7 with a written reason\. 2 of the 2 never closed are on test or burn-in sites\./);
  const p = section(r, 'people');
  assert.equal(fact(p, 'People alarms'), '4'); assert.equal(fact(p, 'Of closings with a reason'), '57%'); assert.equal(fact(p, 'At arming or disarm time'), '50%'); assert.equal(fact(p, 'Sites'), '2');
  assert.deepEqual(p.lines.map(l => l.text), ['Employees / workers: 2 (50%)', 'Guards / security: 1 (25%)', 'Customer / authorised vehicle: 1 (25%)',
    'First 3 hrs after arming: 1 (25%)', 'Middle of armed period: 1 (25%)', 'Last 2 hrs before disarm: 1 (25%)', 'Site has no schedule set: 1 (25%)']);
  assert.match(p.note, /^Read: 50% of these came at shift change/);
  assert.deepEqual(section(r, 'rest').lines.map(l => l.text), ['Lights / shadows: 1 (33%)', 'Other: 1 (33%)', 'Weather: 1 (33%)']);
  const s = section(r, 'sites');
  assert.equal(s.lines[0].text, '3 \u00b7 Synthetic Yard');
  assert.equal(s.lines[0].sub, 'employees 2, guard 1 | after arming 1, mid 1, before disarm 1 | 6:30 PM to 5:30 AM \u00b7 CALL: Ana Synthetic 555-0100 / Gate Desk 555-0101');
  assert.equal(s.lines[1].sub, 'customer / authorised 1 | no schedule set 1 | 3:00 AM \u00b7 CALL: not listed in Watchful, see the Stages call list');
  assert.deepEqual(r.callSites, [S1, S2]);
  const d = section(r, 'police');
  assert.equal(d.lines.length, 1);
  assert.equal(d.lines[0].text, 'Synthetic Depot \u00b7 police dispatched Tue, Dec 22 11:04 PM');
  assert.equal(d.lines[0].sub, 'Alarm 11:00 PM. person seen loitering, called rp and dispatched police / police on site, all clear');
  assert.equal(d.note, 'Talk-down used 1 time.');
  const o = section(r, 'open');
  assert.equal(o.title, 'Never closed in Watchful: 2');
  assert.deepEqual(o.lines, [{text: 'Synthetic Test Site: 2', bad: false, sub: 'intruder 2 \u00b7 test or burn-in site'}]);
  assert.deepEqual(section(r, 'loss').lines, [{text: 'Synthetic Yard: 1'}]);
  assert.match(section(r, 'how').note, /No PINs, code words or gate codes are in this report\.$/);
  // The PIN line and the name given with it are in the file and nowhere in the report.
  assert.ok(!/4471|Keyholder|Valid PIN/i.test(all(r)));
  assert.deepEqual(r.bullets, ['10 Watchful alerts, 7 reached a Becklar operator, 2 were never closed in Watchful.',
    '57% of what the operators cleared with a reason was people who belong on site (4 of 7), mostly at shift change.', 'One police dispatch, at Synthetic Depot.']);
});

test('one source alone still makes an honest report, and nothing read says so', () => {
  const w = alarmReport({window: {begin: BEGIN, end: END}, watchful: {alerts, complete: true}, schedules, becklar: null}, NOW);
  assert.equal(w.headline, '10 Watchful alerts, 7 handled by a person, 2 never closed.');
  assert.deepEqual(w.missing, ['the Becklar activity file']);
  assert.equal(section(w, 'numbers').facts[1].label, 'Handled by a person');
  assert.equal(fact(section(w, 'people'), 'People alarms'), '4');
  assert.equal(section(w, 'police').lines[0].text, 'Synthetic Depot \u00b7 police called, alert Tue, Dec 22 10:56 PM');
  assert.equal(section(w, 'loss'), undefined);
  assert.ok(!/CALL/.test(section(w, 'sites').lines[0].sub)); assert.equal(section(w, 'sites').note, 'Who to call was not read from Watchful for this report.');
  assert.match(section(w, 'how').note, /Without the Becklar file/);
  assert.equal(w.bullets.at(-1), 'Not in this report: the Becklar activity file.');

  const b = alarmReport({window: {begin: BEGIN, end: END}, watchful: null, schedules: null, becklar: readBecklar(becklarPages())}, NOW);
  assert.equal(b.headline, '7 alarm signals reached Becklar, 7 operator closings.');
  assert.deepEqual(b.missing, ['Watchful alerts', 'armed hours', 'the Becklar activity file'].slice(0, 2));
  assert.equal(fact(section(b, 'people'), 'At arming or disarm time'), 'Not read');
  assert.ok(!section(b, 'people').lines.some(l => /arming|armed|schedule/i.test(l.text)));
  assert.equal(section(b, 'open'), undefined);
  assert.deepEqual(section(b, 'numbers').facts.map(f => f.label), ['Reached Becklar operator', 'Police dispatch']);

  const part = alarmReport({window: {begin: BEGIN, end: END}, watchful: {alerts, complete: false, note: 'short'}, schedules, becklar: null}, NOW);
  assert.deepEqual(part.missing, ['part of the Watchful alert list', 'the Becklar activity file']);

  const none = alarmReport({window: {begin: BEGIN, end: END}, watchful: null, schedules: null, becklar: null}, NOW);
  assert.equal(none.headline, 'The alarm numbers could not be read.');
  assert.equal(none.hasBecklar || none.hasWatchful, false);
  assert.deepEqual(none.sections.map(s => s.key), ['numbers', 'how']);
  assert.deepEqual(none.sections[0].facts, []);

  // Alerts and rows outside the window are not counted, whatever the sources hand over.
  const late = alarmReport({window: {begin: BEGIN, end: END}, watchful: {alerts: [...alerts, {...alerts[0], ref: 'A-999', at: '2026-12-23T15:00:00Z'}], complete: true}, schedules, becklar: null}, NOW);
  assert.equal(section(late, 'numbers').facts[0].value, '10');
});

test('units down come from the Fleet board only while its count is fresh', () => {
  const board = {at: NOW - 60000, official: true, down: 1, issues: 0, unknown: 0, up: 9, downUnits: [{name: 'SYNTHETIC 901', site: 'Synthetic Yard', seen: NOW - 7200000, why: ''}]};
  const r = alarmReport({window: {begin: BEGIN, end: END}, watchful: {alerts, complete: true}, schedules, becklar: null, board}, NOW);
  assert.equal(section(r, 'down').lines[0].text, 'SYNTHETIC 901 \u00b7 Synthetic Yard');
  assert.equal(section(alarmReport({window: {begin: BEGIN, end: END}, watchful: {alerts, complete: true}, schedules, becklar: null, board: {...board, at: NOW - 30 * 60000}}, NOW), 'down'), undefined);
});

test("Mike's email is the 11 November shape, and the PDF is the red and black sheet", () => {
  const r = alarmReport({window: {begin: BEGIN, end: END}, watchful: {alerts, complete: true}, schedules, becklar: readBecklar(becklarPages())}, NOW);
  assert.equal(alarmSubject(r), 'Alarm report - last 24 hours - Wednesday 23 December');
  assert.equal(alarmFileName(r), 'COS_Manager_Report_24hr_2026-12-23.pdf');
  const body = alarmMailBody(r);
  assert.ok(body.startsWith('Mike,\n\nAttached is the alarm report for the last 24 hours (Tuesday 7:00 AM to Wednesday 7:00 AM).\n\n* 10 Watchful alerts, 7 reached a Becklar operator'));
  assert.ok(!/thank you|james martin/i.test(body), 'no sign-off: the signature is added once, by the sender');
  assert.equal(cleanMail('a\r\nb\u0007c'), 'a\nbc'); assert.equal(cleanMail('x'.repeat(MAIL_MAX + 50)).length, MAIL_MAX); assert.equal(cleanMail(null), '');
  const pdf = buildAlarmPdf({report: r, by: 'Synthetic Owner'});
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  for (const want of ['(MANAGER REPORT)', '(FALSE ALARMS CAUSED BY PEOPLE WHO BELONG ON SITE)', '(NEVER CLOSED IN WATCHFUL: 2)', '(3 \\267 Synthetic Yard)', '(POLICE DISPATCH AND OUTCOME)'])
    assert.ok(text.includes(want), want);
  assert.ok(!/4471|Keyholder/.test(text));
});

test('Alarm report is an Owner tool under More, with its own address', () => {
  const inUse = approvedToolGroups.find(g => g.label === 'In use').items;
  assert.equal(inUse.indexOf('Alarm Report'), inUse.indexOf('Owner Report') + 1);
  assert.ok(hiddenWorkspaces.includes('Alarm Report'));
  assert.equal(workspaceLabel('Alarm Report'), 'Alarm report');
  assert.equal(workspaceHash({workspace: 'Alarm Report', jobId: '', detail: false}), '#alarm-report');
  assert.equal(readWorkspaceRoute('#alarm-report').workspace, 'Alarm Report');
});
