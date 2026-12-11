// node --import tsx --test tech-checks/supabase/functions/cos-sd-check/rules_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {centralDay, dayWindow, unionSeconds, judge, mailFor} from './rules.ts';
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
  assert.equal(judge({reached: false, error: 'timeout'}).verdict, 'grey');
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
