// node --import tsx --test tech-checks/supabase/functions/cos-sd-check/rules_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from './rules.ts';
// Node loads rules.ts as CommonJS here (no package.json says module), so its exports arrive on default.
const {centralDay, dayWindow, unionSeconds, judge, judgeRecorder, mailFor, scheduleLines} = R.judge ? R : R.default;
test('Central day and its window', () => {
  assert.equal(centralDay(Date.UTC(2026, 11, 11, 3, 0), 0), '2026-12-10'); // 9 PM CST on the 10th
  assert.equal(centralDay(Date.UTC(2026, 11, 11, 20, 0), -1), '2026-12-10');
  const [b, e] = dayWindow('2026-12-10');
  assert.equal(b, Date.UTC(2026, 11, 10, 6) / 1000); assert.equal(e - b, 86400);
  const [b2, e2] = dayWindow('2026-11-01'); assert.equal(e2 - b2, 90000); // clocks fall back
});
test('overlaps count once and are clipped to the day', () => {
  assert.equal(unionSeconds([{b: 0, e: 100}, {b: 50, e: 150}, {b: 300, e: 400}], 20, 350), 130 + 50);
});
test('verdicts', () => {
  // James, 11 Dec 2026: unreached and not in the shop is Offline, not could-not-check; in the shop stays grey
  assert.equal(judge({reached: false, error: 'timeout'}).verdict, 'offline');
  assert.equal(judge({reached: false, error: 'timeout', placement: 'FIELD'}).reason, 'Offline in the field: COS could not reach the camera (camera or router down)');
  assert.equal(judge({reached: false, error: 'timeout', placement: 'SHOP'}).verdict, 'grey');
  assert.equal(judge({reached: true, sd_num: 0, recorded_s: 0}).verdict, 'red');
  assert.equal(judge({reached: true, sd_num: 0, recorded_s: 86400, week_old: true}).verdict, 'green');
  assert.equal(judge({reached: true, sd_num: 1, sd_status: 3, recorded_s: 0}).reason, 'No video recorded all day');
  assert.equal(judge({reached: true, sd_num: 1, sd_status: 3, recorded_s: 36000, week_old: true}).verdict, 'amber');
  assert.equal(judge({reached: true, sd_num: 1, sd_status: 3, recorded_s: 86400, week_old: false}).verdict, 'amber');
  assert.equal(judge({reached: true, sd_num: 1, sd_status: 3, recorded_s: 86400, week_old: true, total_mb: 243712}).reason, '24 h recorded · 238 GB card');
  assert.equal(judge({reached: true, sd_num: 0, placement: 'SHOP'}).verdict, 'grey');
});
test('the email groups a unit into one stop', () => {
  const m = mailFor({day: '2026-12-10', counts: {red: 1, amber: 0, green: 3, grey: 0, notChecked: 0}, cameras: [
    {unit: 'SOLARSPOTTER 030', camera: 'SS030_1', placement: 'FIELD', customer: 'Clark', verdict: 'red', reason: 'No video recorded all day'},
    {unit: 'SOLARSPOTTER 030', camera: 'SS030_2', placement: 'FIELD', customer: 'Clark', verdict: 'red', reason: 'No SD card found in the camera'}]}, ['a@b.co']);
  assert.match(m.subject, /^SD cards Thu, Dec 10: 1 service call, 0 to look at$/);
  assert.equal((m.body.match(/SOLARSPOTTER 030/g) || []).length, 1);
});

test('the email lists Watchful schedule gaps', () => {
  const lines = scheduleLines({counts: {gap: 1, extra: 2, match: 3, unlinked: 4}, cameras: [{unit: 'HELIOS 002', camera: 'Helios 002 / Cam 002', site: 'Mesa Village MHP', verdict: 'gap', gapMin: 4350, gaps: ['Mon 5:00 AM to 7:30 PM']}]});
  assert.match(lines.join('\n'), /Helios 002 \/ Cam 002 — Mesa Village MHP: 73 h a week missing, e.g. Mon 5:00 AM to 7:30 PM/);
  assert.match(lines.join('\n'), /3 cameras match Watchful · 2 detect more than Watchful/);
  assert.deepEqual(scheduleLines(null), []);
});

test('recorder verdicts: the worst camera channel decides', () => {
  const full = {hdd_num: 1, hdd_status: 3, total_mb: 953869, week_old: true};
  assert.equal(judgeRecorder({...full, chans: [{n: 1, rec: 86400}, {n: 2, rec: 86400}]}).reason, '2 cameras on the recorder · 24 h each · 932 GB drive');
  assert.equal(judgeRecorder({...full, chans: [{n: 1, rec: 86400}, {n: 2, rec: 0}]}).verdict, 'red');
  assert.match(judgeRecorder({...full, chans: [{n: 1, rec: 86400}, {n: 2, rec: 0}]}).reason, /^Cam 2 recorded nothing all day/);
  assert.equal(judgeRecorder({...full, chans: [{n: 1, rec: 0}]}).reason, 'Recorder recorded nothing all day on any camera');
  assert.equal(judgeRecorder({...full, hdd_num: 0, chans: [{n: 1, rec: 0}]}).reason, 'Recorder has no working hard drive');
  assert.equal(judgeRecorder({...full, chans: [{n: 1, rec: 36000}]}).reason, 'Cam 1 only 10 h of 24 h (recorder)');
  assert.equal(judgeRecorder({...full, hdd_status: 5, chans: [{n: 1, rec: 86400}]}).verdict, 'amber');
  assert.equal(judgeRecorder({...full, chans: []}).verdict, 'amber');
  assert.equal(judgeRecorder({...full, placement: 'SHOP', chans: [{n: 1, rec: 0}]}).verdict, 'grey');
});

test('the email puts "under a week of video" in one quiet line', () => {
  const m = mailFor({day: '2026-12-11', counts: {red: 0, amber: 0, green: 3, grey: 0, underWeek: 2}, cameras: []}, ['a@b.co']);
  assert.match(m.body, /HOLD UNDER A WEEK OF VIDEO: 2 record all day/);
  assert.doesNotMatch(mailFor({day: '2026-12-11', counts: {green: 1}, cameras: []}, ['a@b.co']).body, /UNDER A WEEK/);
});
