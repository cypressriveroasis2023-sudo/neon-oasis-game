import test from 'node:test';
import assert from 'node:assert/strict';
import {deskCoverage} from '../src/cosBoard/deskCoverage.ts';

const interval = (begin, end) => ({begin, end});
const segment = (begin, end, motion = false) => ({begin, end, motion});

test('the timeline clips to the window and counts overlapping, repeated and touching recordings once', () => {
  const data = [
    segment(180, 210), segment(105, 115), segment(120, 150), segment(70, 120),
    segment(120, 150), segment(142, 155), segment(30, 100), segment(200, 230, true),
  ];
  const original = structuredClone(data);
  assert.deepEqual(deskCoverage(data, 100, 200), {
    recorded: [interval(100, 155), interval(180, 200)],
    motion: [], gaps: [interval(155, 180)], recordedSeconds: 75, gapSeconds: 25,
  });
  assert.deepEqual(data, original);
});

test('motion-only footage is playable and distinct overlapping motion markers survive repeated pages', () => {
  const data = [
    segment(170, 180, true), segment(110, 125, true), segment(165, 185),
    segment(120, 140, true), segment(110, 125, true), segment(110, 125),
  ];
  assert.deepEqual(deskCoverage(data, 100, 200), {
    recorded: [interval(110, 140), interval(165, 185)],
    motion: [interval(110, 125), interval(120, 140), interval(170, 180)],
    gaps: [interval(100, 110), interval(140, 165), interval(185, 200)],
    recordedSeconds: 50, gapSeconds: 50,
  });
});

test('a full minute covers exactly 60 seconds, including motion at each boundary', () => {
  const data = [segment(80, 110, true), segment(150, 220, true), segment(70, 180)];
  assert.deepEqual(deskCoverage(data, 100, 160), {
    recorded: [interval(100, 160)], motion: [interval(100, 110), interval(150, 160)],
    gaps: [], recordedSeconds: 60, gapSeconds: 0,
  });
});

test('empty or unusable rows leave the entire window unaccounted for', () => {
  const invalid = [segment(NaN, 140), segment(110, Infinity), segment(130, 120), segment(115, 115, true)];
  for (const data of [[], invalid]) {
    assert.deepEqual(deskCoverage(data, 100, 160), {
      recorded: [], motion: [], gaps: [interval(100, 160)], recordedSeconds: 0, gapSeconds: 60,
    });
  }
});

test('an invalid window cannot produce a misleading coverage reading', () => {
  for (const [begin, end] of [[100, 100], [120, 100], [NaN, 100], [100, Infinity]]) {
    assert.throws(() => deskCoverage([], begin, end), RangeError);
  }
});
