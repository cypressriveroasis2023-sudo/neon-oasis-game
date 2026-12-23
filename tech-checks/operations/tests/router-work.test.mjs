// Run: node --import tsx --test tech-checks/operations/tests/router-work.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {routerWork} from '../src/routerWork.ts';

const rows = [
  {unit: 'RANGER 007', state: 'offline'}, {unit: 'RANGER 008', state: 'offline'}, {unit: 'SPOTTER 101', state: 'online'},
  {unit: 'SPOTTER 102', state: 'online'}, {unit: 'HELIOS 014', state: 'in_shop'}, {unit: 'SPOTTER 300', state: 'unknown'},
];
const details = {
  units: [],
  routers: [
    {unit: 'Ranger 007', serial: 'A', port: 8080, status: 'offline', nightDrops: 3},
    {unit: 'Spotter 101', serial: 'B', port: 8080, status: 'online', sig: {rsrp: -112}},
    {unit: 'Spotter 102', serial: 'C', port: 8080, status: 'online', sig: {rsrp: -80}, cosDiffers: true},
    {unit: 'Helios 014', serial: 'D', port: 8080, status: 'online', sig: {rsrp: -115}, cosDiffers: true, nightDrops: 4},
  ],
  unmatched: [{serial: 'RF1', name: 'BAD MODEM', model: 'IR300', online: false, lastSeen: null, at: ''}, {serial: 'RF2', name: 'Spotter 215', model: 'IR300', online: true, lastSeen: null, at: ''}],
};

test('the Routers screen is a short list of jobs, worst first, each with what to do', () => {
  const jobs = routerWork(rows, details);
  assert.deepEqual(jobs.map(j => [j.key, j.units]), [
    ['offline', ['RANGER 007', 'RANGER 008']],
    ['night', ['Ranger 007']],
    ['signal', ['Spotter 101']],
    ['ip', ['Spotter 102']],
    ['shop', ['Helios 014']],
    ['unlinked', ['Spotter 215']],
  ]);
  assert.equal(jobs[0].tone, 'bad');
  for (const job of jobs) assert.ok(job.todo.length > 20 && job.title.length > 5);
});

test('a shop unit is never a signal, address or night-drop job, and an offline spare is not a job at all', () => {
  const jobs = routerWork(rows, details);
  for (const key of ['night', 'signal', 'ip']) assert.ok(!jobs.find(j => j.key === key).units.includes('Helios 014'));
  assert.ok(!jobs.find(j => j.key === 'unlinked').units.includes('BAD MODEM'));
});

test('with nothing wrong, or with details the person may not read, the list is what the rows alone can say', () => {
  assert.deepEqual(routerWork([{unit: 'SPOTTER 1', state: 'online'}], {units: [], routers: [], unmatched: []}), []);
  assert.deepEqual(routerWork(rows, null).map(j => j.key), ['offline']);
});

test('a router whose address belongs to another unit\'s cameras is its own job, with the other unit named', () => {
  const jobs = routerWork(rows, {...details, routers: [...details.routers,
    {unit: 'Spotter 222', serial: 'E', port: 8080, status: 'online', linkDoubt: 'SPOTTER 224'},
    {unit: 'Spotter 224', serial: 'F', port: 8080, status: 'online', linkDoubt: 'SPOTTER 222'}]});
  const link = jobs.find(j => j.key === 'link');
  assert.deepEqual(link.units, ['Spotter 222 (address of SPOTTER 224)', 'Spotter 224 (address of SPOTTER 222)']);
  assert.equal(link.tone, 'warn');
  assert.match(link.todo, /Read the label on the router/);
  assert.deepEqual(jobs.map(j => j.key), ['offline', 'link', 'night', 'signal', 'ip', 'shop', 'unlinked']);
  assert.equal(routerWork(rows, details).some(j => j.key === 'link'), false, 'no job when no link is in doubt');
});
