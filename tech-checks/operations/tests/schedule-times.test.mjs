import test from 'node:test';
import assert from 'node:assert/strict';
import {groupScheduleTimes, scheduleDuration} from '../src/cosBoard/scheduleTimes.ts';

const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const daytime = day => day + ' 5:00 AM to 6:00 PM';

test('seven identical intervals become one daily window without rounding the weekly total', () => {
  assert.deepEqual(groupScheduleTimes(days.map(daytime)), ['Every day · 5:00 AM – 6:00 PM']);
  assert.equal(scheduleDuration(7 * 13 * 60), '91 hr');
  assert.equal(scheduleDuration(135), '2 hr 15 min');
  assert.equal(scheduleDuration(60), '1 hr');
  assert.equal(scheduleDuration(30), '30 min');
  assert.equal(scheduleDuration(0), '0 min');
});

test('different time windows keep their own days, including split shifts and days off', () => {
  const weekdays = days.slice(1, 6).map(daytime);
  assert.deepEqual(groupScheduleTimes([
    ...weekdays, 'Mon 8:00 PM to 8:15 PM', 'Wed 8:00 PM to 8:15 PM', 'Thu 8:00 PM to 8:15 PM',
    'Sat 5:00 AM to 6:01 PM', 'Sun 5:00 AM to 6:01 PM'
  ]), ['Mon–Fri · 5:00 AM – 6:00 PM', 'Mon, Wed–Thu · 8:00 PM – 8:15 PM', 'Sat–Sun · 5:00 AM – 6:01 PM']);
  assert.deepEqual(groupScheduleTimes([...weekdays, ...weekdays]), ['Mon–Fri · 5:00 AM – 6:00 PM']);
});

test('whole days and end-of-day boundaries do not add time to the following day', () => {
  assert.deepEqual(groupScheduleTimes(['Sun 12:00 AM to Sun 12:00 AM']), ['Every day · All day']);
  assert.deepEqual(groupScheduleTimes([
    'Sun 12:00 AM to Mon 12:00 AM', 'Wed 5:30 PM to Thu 12:00 AM', 'Sat 12:00 AM to Sun 12:00 AM'
  ]), ['Sat–Sun · All day', 'Wed · 5:30 PM – midnight']);
});

test('overnight, multi-day and unrecognized intervals keep both endpoints and their order', () => {
  const spans = ['Sun 10:00 PM to Mon 1:30 AM', 'Tue 12:00 PM to Thu 12:00 AM', 'Unrecognized', 'Wed 13:00 AM to 4:30 PM'];
  assert.deepEqual(groupScheduleTimes(spans), spans);
  assert.deepEqual(groupScheduleTimes([]), []);
});
