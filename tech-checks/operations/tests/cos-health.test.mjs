// COS Health (More > COS Health), 31 Dec 2026. Reading a schedule, deciding what was due and the wording are pure:
// made-up job rows only. NOW is Thu 31 Dec 2026, 12:35 UTC (6:35 AM Central).
import test from 'node:test';
import assert from 'node:assert/strict';
import {GRACE_MS, ago, cadence, healthReport, jobTitle, judge, lastDue, nextDue, parseHealth, plainAnswer, readSchedule, when} from '../src/cosHealth.ts';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {hiddenWorkspaces, readWorkspaceRoute, workspaceHash, workspaceLabel, workspaces} from '../src/workspaceNavigation.ts';

const NOW = Date.UTC(2026, 11, 31, 12, 35, 0);
const at = (d, h, m) => Date.UTC(2026, 11, d, h, m, 0);
const iso = ms => ms === null ? null : new Date(ms).toISOString();
const job = (over = {}) => ({id: 1, name: 'cos-camera-pulse-60s', schedule: '* * * * *', active: true, target: 'cos-camera-pulse',
  lastStart: NOW - 20_000, lastStatus: 'succeeded', lastMessage: '', runs24: 1440, failed24: 0, runsWindow: 2880, ...over});
const wire = j => ({...j, lastStart: iso(j.lastStart)});
const answer = (jobs, replies = {since: iso(NOW - 6 * 3_600_000), total: 100, ok: 100, bad: 0, groups: []}) =>
  ({generatedAt: iso(NOW), windowHours: 48, jobs: jobs.map(wire), replies});

test('the answer is read only when it is the shape this screen knows', () => {
  const d = parseHealth(answer([job()]));
  assert.equal(d.at, NOW);
  assert.equal(d.jobs.length, 1);
  assert.equal(d.jobs[0].lastStart, NOW - 20_000);
  assert.equal(parseHealth(null), null);
  assert.equal(parseHealth({generatedAt: 'x', jobs: []}), null);
  assert.equal(parseHealth({generatedAt: iso(NOW)}), null);
  assert.equal(parseHealth({generatedAt: iso(NOW), jobs: [{id: 1, name: '', schedule: '* * * * *', active: true}]}), null);
  assert.equal(parseHealth({generatedAt: iso(NOW), jobs: [{id: 1, name: 'a', schedule: '* * * * *', active: 'yes'}]}), null);
  // A missing replies block is an empty one, not a refusal.
  assert.deepEqual(parseHealth({generatedAt: iso(NOW), jobs: []}).replies, {since: null, total: 0, ok: 0, bad: 0, groups: []});
});

test('both schedule shapes the server uses are read, and anything else is refused', () => {
  assert.deepEqual(readSchedule('5 seconds'), {kind: 'seconds', every: 5});
  const c = readSchedule('5-59/15 0-6,11-23 * * 1-5');
  assert.deepEqual(c.minute, [5, 20, 35, 50]);
  assert.deepEqual(c.hour, [0, 1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]);
  assert.equal(c.dom, null);
  assert.equal(c.month, null);
  assert.deepEqual(c.dow, [1, 2, 3, 4, 5]);
  assert.deepEqual(readSchedule('*/20 * * * *').minute, [0, 20, 40]);
  assert.deepEqual(readSchedule('0 0 * * 7').dow, [0]);            // 7 is Sunday too
  assert.deepEqual(readSchedule('7,37 * 22-31 12 *').dom, [22, 23, 24, 25, 26, 27, 28, 29, 30, 31]);
  for (const bad of ['', 'hourly', '61 * * * *', '* 24 * * *', '* * * *', '0 seconds', '5 4 * * mon', '10-5 * * * *']) assert.equal(readSchedule(bad), null, bad);
});

test('when a job was last due and is next due comes from its own schedule, in UTC', () => {
  const twice = readSchedule('45 12,13 * * *');
  assert.equal(lastDue(twice, NOW), at(30, 13, 45));
  assert.equal(nextDue(twice, NOW), at(31, 12, 45));
  const newYear = readSchedule('31,35,38,40,50,56 23 31 12 *');
  assert.equal(lastDue(newYear, NOW), null);                        // a year ago: outside the look-back
  assert.equal(nextDue(newYear, NOW), at(31, 23, 31));
  const weekdays = readSchedule('2,12,22,32,42,52 13-23 * * 1-5');
  assert.equal(lastDue(weekdays, NOW), at(30, 23, 52));
  assert.equal(lastDue(weekdays, Date.UTC(2027, 0, 3, 12, 0, 0)), Date.UTC(2027, 0, 1, 23, 52, 0));   // Sunday looks back to Friday
  assert.equal(lastDue(readSchedule('5-59/15 * * * *'), NOW), NOW); // due this very minute
  assert.equal(nextDue(readSchedule('5 seconds'), NOW), NOW + 5000);
});

test('times read in Central, and a job name reads in plain words', () => {
  assert.equal(when(at(31, 23, 31), NOW), 'today 5:31 PM');
  assert.equal(when(at(30, 13, 45), NOW), 'Wed, Dec 30, 7:45 AM');
  assert.equal(when(Date.UTC(2027, 11, 24, 23, 31, 0), NOW), 'Fri, Dec 24 2027, 5:31 PM');
  assert.equal(ago(NOW - 30_000, NOW), 'just now');
  assert.equal(ago(NOW - 12 * 60_000, NOW), '12 minutes ago');
  assert.equal(ago(NOW - 5 * 3_600_000, NOW), '5 hours ago');
  assert.equal(jobTitle('cos-camera-pulse-60s'), 'Camera pulse (60 sec)');
  assert.equal(jobTitle('techcheck-transfer-delivery-v1'), 'Tech Check transfer delivery');
  assert.equal(jobTitle('cos-mhelp-inventory-sync'), 'mHelp inventory sync');
  assert.equal(jobTitle('holiday-apply-newyear'), 'Holiday apply New Year');
  assert.equal(cadence(readSchedule('5 seconds'), NOW), 'Every 5 seconds');
  assert.equal(cadence(readSchedule('* * * * *'), NOW), 'Every minute');
  assert.equal(cadence(readSchedule('*/5 * * * *'), NOW), '288 times a day');
  assert.equal(cadence(readSchedule('27 9 * * *'), NOW), 'Once a day, 3:27 AM');
  assert.equal(cadence(readSchedule('26,31,56,59 7-10 * * *'), NOW), '16 times a day, set hours');
  assert.equal(cadence(readSchedule('2,12,22,32,42,52 13-23 * * 1-5'), NOW), 'Weekdays, 66 times a day, set hours');
  assert.equal(cadence(readSchedule('31 23 31 12 *'), NOW), 'Set dates only');
  assert.equal(cadence(null, NOW), 'Schedule not read');
});

test('a job that ran at its minute is on time, and says how busy it is', () => {
  const r = judge(job({failed24: 1}), NOW, 48);
  assert.deepEqual(r, {id: 1, raw: 'cos-camera-pulse-60s', title: 'Camera pulse (60 sec)', state: 'ok', cadence: 'Every minute',
    line: 'Ran just now.', sub: '1,440 runs in 24 hours, 1 did not start'});
});

test('a job that was due and did not run is late, after 3 minutes of grace', () => {
  const late = judge(job({name: 'cos-morning-summary', schedule: '45 12,13 * * *', lastStart: at(29, 13, 45), runs24: 0}), NOW, 48);
  assert.equal(late.state, 'late');
  assert.equal(late.line, 'Was due Wed, Dec 30, 7:45 AM and has not run.');
  assert.equal(late.sub, 'Last ran Tue, Dec 29, 7:45 AM. A changed schedule clears at its next run.');
  // Due this very minute and not started yet: not late.
  const due = judge(job({schedule: '35 12 * * *', lastStart: at(30, 12, 35), runs24: 1}), NOW, 48);
  assert.equal(due.state, 'ok');
  assert.equal(due.line, 'Due now.');
  assert.equal(judge(job({schedule: '35 12 * * *', lastStart: at(30, 12, 35)}), NOW + GRACE_MS + 1000, 48).state, 'late');
  // The same job once it has run.
  assert.equal(judge(job({schedule: '35 12 * * *', lastStart: NOW + 400}), NOW + 60_000, 48).line, 'Ran just now.');
  // A job nobody has ever seen run: late, and the screen says why a new job lands here.
  const fresh = judge(job({name: 'cos-job-log-cleanup-7d', schedule: '27 9 * * *', lastStart: null, lastStatus: '', runs24: 0, runsWindow: 0}), NOW, 48);
  assert.equal(fresh.state, 'late');
  assert.equal(fresh.line, 'Was due today 3:27 AM and has no run on record.');
  assert.equal(fresh.sub, 'A job added after that time shows here until its first run.');
  // A seconds job gets three of its own turns, never less than the grace.
  const quiet = judge(job({name: 'cos-investigations', schedule: '5 seconds', lastStart: NOW - 600_000}), NOW, 48);
  assert.equal(quiet.state, 'late');
  assert.equal(quiet.line, 'Has not run since today 6:25 AM.');
  assert.equal(judge(job({schedule: '5 seconds', lastStart: NOW - 120_000}), NOW, 48).state, 'ok');
});

test('a run that did not start says so; holiday jobs wait; a job switched off is not late', () => {
  const failed = judge(job({lastStatus: 'failed', lastMessage: 'connection failed'}), NOW, 48);
  assert.equal(failed.state, 'failed');
  assert.equal(failed.line, 'The last run did not start: connection failed');
  const holiday = judge(job({name: 'holiday-apply-newyear', schedule: '31,35,38,40,50,56 23 31 12 *', lastStart: null, lastStatus: '', runs24: 0, runsWindow: 0}), NOW, 48);
  assert.equal(holiday.state, 'waiting');
  assert.equal(holiday.line, 'Next run today 5:31 PM.');
  assert.equal(holiday.sub, 'Not due in the last 2 days.');
  assert.equal(holiday.cadence, 'Set dates only');
  const off = judge(job({name: 'cos-down-unit-email', active: false, lastStart: null, runs24: 0}), NOW, 48);
  assert.equal(off.state, 'off');
  assert.equal(off.line, 'Switched off.');
  const odd = judge(job({schedule: '@daily', lastStart: null}), NOW, 48);
  assert.equal(odd.state, 'waiting');
  assert.equal(odd.line, 'COS could not read this schedule (@daily).');
});

test('the screen leads with what needs a look and counts each job once', () => {
  const jobs = [
    job({id: 1}),
    job({id: 2, name: 'cos-investigations', schedule: '5 seconds', runs24: 17199}),
    job({id: 3, name: 'cos-morning-summary', schedule: '45 12,13 * * *', lastStart: at(29, 13, 45), runs24: 0}),
    job({id: 4, name: 'holiday-apply-newyear', schedule: '31,35,38,40,50,56 23 31 12 *', lastStart: null, lastStatus: '', runs24: 0, runsWindow: 0}),
    job({id: 5, name: 'cos-down-unit-email', active: false, lastStart: null, runs24: 0}),
  ];
  const r = healthReport(parseHealth(answer(jobs, {since: iso(NOW - 6 * 3_600_000), total: 3584, ok: 3487, bad: 97,
    groups: [{code: '429', say: '{"error":"A check just started. Try again in a few seconds."}', count: 54, last: iso(NOW - 60_000)},
      {code: 'none', say: '', count: 2, last: iso(NOW - 3_600_000)}, {code: '502', say: 'ignored', count: 0, last: null}]})));
  assert.equal(r.headline, '1 automatic job needs a look');
  assert.equal(r.summary, '4 jobs are switched on. Together they ran 18,639 times in the last 24 hours.');
  assert.deepEqual(r.groups.map(g => [g.key, g.tone, g.rows.map(x => x.id)]), [['look', 'bad', [3]], ['ok', 'good', [1, 2]], ['waiting', 'info', [4]], ['off', 'info', [5]]]);
  assert.deepEqual(r.facts, [{label: 'Jobs switched on', value: '4'}, {label: 'Need a look', value: '1', bad: true},
    {label: 'Runs in 24 hours', value: '18,639'}, {label: 'Error answers, about 6 hours', value: '97', bad: true}]);
  assert.equal(r.answersSay, '3,487 of 3,584 calls answered OK since today 12:35 AM. 97 came back with an error:');
  assert.deepEqual(r.answers.map(a => [a.title, a.sub]), [
    ['A check just started. Try again in a few seconds.', '54 times, code 429, last today 6:34 AM'],
    ['No message came back', '2 times, no answer in time, last today 5:35 AM']]);
  assert.equal(r.notes.length, 4);
  // Nothing wrong: the headline says so, and the empty groups are not drawn.
  const calm = healthReport(parseHealth(answer([job({id: 1}), job({id: 2, name: 'cos-investigations', schedule: '5 seconds'})])));
  assert.equal(calm.headline, 'All 2 jobs that were due ran on time');
  assert.deepEqual(calm.groups.map(g => g.key), ['ok']);
  assert.equal(calm.facts[1].bad, false);
  assert.equal(calm.answersSay, '100 of 100 calls answered OK since today 12:35 AM. None came back with an error.');
});

test('an error answer is shown in plain words, not as raw text', () => {
  assert.equal(plainAnswer('{"ok":false,"error":"Synthetic provider code 2082"}'), 'Synthetic provider code 2082');
  assert.equal(plainAnswer('{"code":"WORKER_RESOURCE_LIMIT","message":"Function failed due to not having enough compute resources (please check logs'), 'Function failed due to not having enough compute resources (please check logs');
  assert.equal(plainAnswer('<html> <head><title>502 Bad Gateway</title></head> <body> <center><h1>502 Bad Gateway</h1>'), '502 Bad Gateway');
  assert.equal(plainAnswer('{"error":"She said \\"no\\" twice"}'), 'She said "no" twice');
  assert.equal(plainAnswer('upstream timed out'), 'upstream timed out');
  assert.equal(plainAnswer(''), '');
});

test('COS Health is a More tool with its own address, right after Text customers', () => {
  const items = approvedToolGroups[0].items;
  assert.equal(items.indexOf('COS Health'), items.indexOf('Text customers') + 1);
  assert.ok(workspaces.includes('COS Health'));
  assert.ok(hiddenWorkspaces.includes('COS Health'));
  assert.equal(workspaceLabel('COS Health'), 'COS Health');
  const hash = workspaceHash({workspace: 'COS Health', jobId: '', detail: false});
  assert.equal(readWorkspaceRoute(hash).workspace, 'COS Health');
});
