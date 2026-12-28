// The manager's first screen (28 Dec 2026): one list for the desk and the phone. Synthetic facts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out = await build({entryPoints: [new URL('../src/managerToday.ts', import.meta.url).pathname], bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent'});
const {managerToday} = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const NOW = Date.parse('2026-12-28T20:00:00Z');
const units = tags => ['Sniper', 'Ranger', 'Spotter', 'Solar Spotter'].map((type, i) => ({type, tag: tags[i] || '', status: tags[i] ? 'assigned' : 'missing'}));
const tech = (id, name, extra = {}) => ({id, name, test: false, ready: true, inspection: {done: true, at: '2026-12-28T14:00:00Z', truck: true, trailer: 'not_taking'}, stockCheck: {state: 'done', at: '2026-12-28T14:10:00Z'}, units: units(['1', '2', '3', '4']), sims: [], stock: [], ...extra});
const manager = extra => ({techs: [tech('a', 'Avery Fixture')], exchanges: [], shelf: null, gaps: null, sims: null, vendor: null, ...extra});
const base = extra => ({board: {at: NOW, official: true, down: 0, issues: 0, unknown: 0, up: 9, downUnits: []}, manager: manager(), cases: [], ...extra});

test('all the down units are one row that carries every unit', () => {
  const t = managerToday(base({board: {at: NOW, official: true, down: 2, issues: 0, unknown: 0, up: 9, downUnits: [{name: 'Sniper 9', site: 'Yard', why: 'Power'}, {name: 'Spotter 8', site: '', why: ''}]}}), NOW);
  const row = t.rows.find(r => r.id === 'down');
  assert.equal(row.title, '2 units are down');
  assert.deepEqual(row.units.map(u => u.name), ['Sniper 9', 'Spotter 8']);
  assert.equal(t.rows.filter(r => /down/.test(r.title)).length, 1);
});
test('a unit already sent and only waiting for a signature is not called missing', () => {
  const sent = {id: 'x', state: 'awaiting_service', from: 'IT Fixture', to: 'Riley Fixture', at: '2026-12-28T17:00:00Z', items: ['Sniper 332']};
  const t = managerToday(base({manager: manager({techs: [tech('r', 'Riley Fixture', {ready: false, units: units(['', '2', '', '4'])})], exchanges: [sent]})}), NOW);
  const facts = t.trucks[0].facts;
  assert.equal(facts.find(f => f.label === 'Needs from IT').text, 'Spotter');
  assert.equal(facts.find(f => f.label === 'To sign for').text, 'Sniper 332');
  assert.equal(t.rows.find(r => r.id === 'sign:Riley Fixture').detail, 'Sniper 332, waiting 3 h');
});
test('test accounts are never counted', () => {
  const t = managerToday(base({manager: manager({techs: [tech('a', 'Avery Fixture'), tech('t', 'Test Service', {test: true, ready: false})], exchanges: [{id: 'x', state: 'awaiting_service', from: 'Test IT', to: 'Test Service', at: null, items: ['Sniper 1']}]})}), NOW);
  assert.equal(t.tiles.find(x => x.key === 'trucks').value, '1 of 1');
  assert.equal(t.tiles.find(x => x.key === 'sign').value, '0');
  assert.ok(!t.rows.some(r => /Test/.test(r.title + r.detail)));
});
test('a source that was not read is named, and the screen never says all clear over it', () => {
  const t = managerToday({board: null}, NOW);
  assert.ok(t.unread.length > 0); assert.equal(t.trucks.length, 0); assert.ok(!t.tiles.some(x => x.key === 'down'));
  assert.notEqual(t.headline, 'Nothing needs you right now');
});
test('SD checks show only where the number is known', () => {
  assert.ok(!managerToday(base(), NOW).tiles.some(x => x.key === 'sd'));
  const t = managerToday(base(), NOW, 35);
  assert.equal(t.tiles.find(x => x.key === 'sd').value, '35'); assert.ok(t.rows.some(r => r.id === 'sd'));
});
