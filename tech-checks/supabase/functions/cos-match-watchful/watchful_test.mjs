// Offline tests of the actual Watchful reader. Never sign in or connect to a site.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Reader from './watchful.ts';

const {armedByDay, readSite} = Reader.armedByDay ? Reader : Reader.default;
const site = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const allDay = ['00:00:00-23:59:59'];
const off = (dayOfWeek, blockIdx) => ({dayOfWeek, blockIdx, active: false});
const schedule = {blockSize: 60, blocks: [
  off(0, 0), off(6, 23), ...Array.from({length: 9}, (_, i) => off(1, i + 8)),
  ...Array.from({length: 24}, (_, i) => off(2, i)), {dayOfWeek: 3, blockIdx: 0, active: true},
]};

test('regular Watchful blocks preserve split shifts, off days and Sunday boundaries', () => {
  assert.deepEqual(armedByDay(schedule), {
    0: ['01:00:00-23:59:59'], 1: ['00:00:00-08:00:00', '17:00:00-23:59:59'],
    2: [], 3: allDay, 4: allDay, 5: allDay, 6: ['00:00:00-23:00:00'],
  });
  assert.deepEqual(armedByDay({blockSize: '15', blocks: [off('4', '55')]})[4],
    ['00:00:00-13:45:00', '14:00:00-23:59:59']);
  assert.deepEqual(Object.values(armedByDay({blockSize: 30, blocks: []})), Array(7).fill(allDay));
});

test('unreadable or contradictory regular blocks never become an armed week', () => {
  for (const blockSize of [0, 0.5, 17, true, '', null]) assert.equal(armedByDay({blockSize, blocks: []}), null);
  for (const bad of [null, off(null, 0), off(0, ''), off(-1, 1), off(7, 0), off(1.5, 0),
    off(0, -1), off(0, 24), off(0, 1.5), {...off(0, 1), active: 'false'}, {dayOfWeek: 1, blockIdx: 0},
    {...off(0, 0), active: true}]) {
    assert.equal(armedByDay({blockSize: 60, blocks: [off(0, 0), bad]}), null);
  }
});

test('the linked project supplies one regular schedule and no fallback schedule', async t => {
  const project = {id: site.toUpperCase(), name: 'Example', timeZone: 'America/Chicago', schedule,
    lightSchedule: {blockSize: 60, blocks: []}, soundSchedule: {blockSize: 60, blocks: []}};
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({project}));
  const result = await readSite('test', site);
  assert.deepEqual(result.armed, armedByDay(schedule));
  assert.equal(result.id, site);
  assert.equal(request.mock.callCount(), 1);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url.endsWith('/project/' + site), true);
  assert.equal(options.method ?? 'GET', 'GET');
  assert.equal(options.redirect, 'manual');
  request.mock.mockImplementation(async () => Response.json({project: {schedule}}));
  const noEcho = await readSite('test', site);
  assert.equal(noEcho.id, site);
  assert.deepEqual(noEcho.armed, result.armed);
  request.mock.mockImplementation(async () => Response.json({project: {...project, schedule: null}}));
  await assert.rejects(readSite('test', site), /no readable schedule/);
});

test('malformed or conflicting project identity and partial/error responses block a plausible schedule', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await assert.rejects(readSite('test', '-'.repeat(36)), /bad site id/);
  assert.equal(request.mock.callCount(), 0);
  for (const id of [null, '', 12, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']) {
    request.mock.mockImplementation(async () => Response.json({project: {id, schedule}}));
    await assert.rejects(readSite('test', site), /verify the linked site/);
  }
  for (const status of [206, 302, 503]) {
    request.mock.mockImplementation(async () => Response.json({project: {id: site, schedule}}, {status}));
    await assert.rejects(readSite('test', site), new RegExp('HTTP ' + status));
  }
});
