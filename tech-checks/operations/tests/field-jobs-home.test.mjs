// Field jobs on Home (1 Jan 2027): a job waiting for review is the Owner's to answer, one still out is the team's,
// one approved today is good to know, and a list that could not be read is named. Synthetic jobs only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {managerHome, jobCard} from '../src/managerHome.ts';

const NOW = Date.parse('2027-01-04T20:00:00Z');
const job = (over = {}) => ({id: 'j1', day: '2027-01-04', ticket: '90001', kindWord: 'Pick-up', site: 'Synthetic Water Plant', customer: '', address: '100 Example Rd', start: '8:30 AM', position: 1, of: 2, gear: ['Spotter 901'],
  status: 'review', statusWord: 'Ready for review', tech: 'Alex Tech', arrived: '12:37 PM', finished: '2:22 PM', techNote: '', backNote: '', decided: '', folder: '', steps: [],
  tally: {total: 7, done: 6, skipped: 1, left: 0, flags: 1, photos: 7}, verdict: '6 of 7 are in. 1 was skipped.', flags: ['Skipped: Customer won\u2019t allow it. "Gate locked"'], equipment: {took: [], left: [], missing: [], unknown: []}, ...over});
const src = {board: null, holidays: null, cases: null, manager: null, fixHolds: null, desk: undefined};

test('a job waiting for review is his; one on site is the team\u2019s; approved today is good to know', () => {
  const home = managerHome({src, sd: undefined, jobs: [
    job({id: 'a', status: 'on_site', statusWord: 'On site', tally: {total: 7, done: 3, skipped: 0, left: 4, flags: 0, photos: 4}, flags: []}),
    job({id: 'b'}),
    job({id: 'c', status: 'approved', decided: '3:05 PM'}),
    job({id: 'd', status: 'assigned', day: '2027-01-03'}),
  ]}, NOW);
  const cards = home.cards.filter(c => c.id.startsWith('job:'));
  assert.deepEqual(cards.map(c => [c.id, c.group, c.pill]), [['job:b', 'you', 'Ready for your review'], ['job:a', 'team', 'On site']]);
  assert.equal(cards[0].tag, '1 skipped');
  assert.deepEqual(cards[0].primary, {label: 'Review', act: {kind: 'job', id: 'b'}});
  assert.match(cards[0].detail, /^6 of 7 are in\. 1 was skipped\. Skipped:/);
  assert.equal(cards[1].detail, 'There since 12:37 PM. 3 of 7 steps.');
  assert.deepEqual(cards[1].steps.map(s => s.state), ['done', 'now', 'todo', 'todo']);
  assert.equal(home.counts.you, 1);
  assert.deepEqual(home.good.map(g => g.title), ['Pick-up closed: Synthetic Water Plant']);
  assert.equal(jobCard(job({status: 'approved'})), null);
});

test('field jobs that could not be read are named; a sign-in without them says nothing', () => {
  assert.ok(managerHome({src, sd: undefined, jobs: null}, NOW).unread.includes('Field jobs'));
  assert.ok(!managerHome({src, sd: undefined, jobs: undefined}, NOW).unread.includes('Field jobs'));
});

test('what a tech asked for on a job: help waits on him, equipment is for Victor, an answered one is gone', () => {
  const asks = [{id: 'x1', kind: 'help', kindWord: 'Help from James', text: 'Gate is locked.', time: '9:05 AM', answer: '', answered: ''},
    {id: 'x2', kind: 'equipment', kindWord: 'Equipment from the shop', text: 'Two ratchet straps', time: '9:06 AM', answer: '', answered: ''},
    {id: 'x3', kind: 'help', kindWord: 'Help from James', text: 'Old one', time: '8:00 AM', answer: 'Done', answered: '8:10 AM'}];
  const home = managerHome({src, sd: undefined, jobs: [job({id: 'a', status: 'on_site', statusWord: 'On site', flags: [], asks})]}, NOW);
  const cards = home.cards.filter(c => c.id.startsWith('ask:'));
  assert.deepEqual(cards.map(c => [c.id, c.group, c.title, c.pill]), [['ask:x1', 'you', 'Alex Tech asks for help', 'Waiting on you'], ['ask:x2', 'team', 'Alex Tech needs equipment from the shop', 'For Victor']]);
  assert.deepEqual(cards[0].primary, {label: 'Answer', act: {kind: 'job', id: 'a'}});
  assert.equal(home.counts.you, 1);
});
