import test from 'node:test';
import assert from 'node:assert/strict';
import {sitesOf, siteCountLine, sitesTally, siteMatches, NO_SITE} from '../src/cosBoard/boardSites.ts';

const u = (id, site, status, lo = 0, extra = {}) => ({id, name: id, site, status, lo, ...extra});

test('one card per site, down sites first, the one down longest first', () => {
  const sites = sitesOf([
    u('SPOTTER 1', 'Atlas Yard', 'up'), u('SPOTTER 2', 'atlas  yard', 'down', 2000),
    u('SNIPER 3', 'Blazer Hartwood', 'down', 1000), u('SNIPER 4', 'Blazer Hartwood', 'up', 0, {pin: true}),
    u('HELIOS 5', 'Quiet Site', 'up'), u('RANGER 6', 'Issue Site', 'issues'), u('STAND 7', 'Quiet Site', 'stand'),
    u('SPOTTER 8', '', 'unknown'),
  ]);
  assert.deepEqual(sites.map(s => s.name), ['Blazer Hartwood', 'Atlas Yard', 'Issue Site', NO_SITE, 'Quiet Site']);
  const blazer = sites[0];
  assert.equal(blazer.worst, 'down'); assert.equal(blazer.downSince, 1000); assert.equal(blazer.pinId, 'SNIPER 4');
  assert.deepEqual(blazer.units.map(x => x.name), ['SNIPER 3', 'SNIPER 4'], 'down units first on the card');
  assert.equal(sites[1].units.length, 2, 'spellings of one site are one card');
  assert.equal(sites[4].stands, 1, 'a stand is counted, not listed as a camera unit');
  assert.equal(siteCountLine(sites[4]), '1 up · 1 stand');
  assert.equal(siteCountLine(blazer), '1 down · 1 up');
});

test('a site with only stands is not a card; an unknown state is No reading, never Down', () => {
  const sites = sitesOf([u('ST 1', 'Stands Only', 'stand'), u('X 2', 'Odd', 'weird')]);
  assert.deepEqual(sites.map(s => s.name), ['Odd']);
  assert.equal(sites[0].worst, 'unknown');
});

test('totals and search come from the same cards', () => {
  const sites = sitesOf([u('A', 'S1', 'down', 5), u('B', 'S2', 'up'), u('C', 'S3', 'unknown'), u('D', 'S4', 'issues')]);
  assert.deepEqual(sitesTally(sites), {sites: 4, down: 1, issues: 1, unknown: 1, allUp: 1});
  assert.equal(siteMatches(sites.find(s => s.name === 'S2'), 'b'), true, 'a unit name finds its site');
  assert.equal(siteMatches(sites.find(s => s.name === 'S2'), 'zzz'), false);
});
