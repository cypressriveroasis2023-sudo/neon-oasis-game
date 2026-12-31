// node --experimental-strip-types --test
import test from 'node:test';
import assert from 'node:assert/strict';
import {unitOf, classifyAll, addressOf, countPeople} from './rules.ts';

test('the unit comes from the subject, every way COS and people write it', () => {
  assert.equal(unitOf('Camera offline | Sniper 227 | 100 Test St, Town, TX 77000'), 'Sniper 227');
  assert.equal(unitOf('Re: Camera offline | Sniper 227 | 100 Test St'), 'Sniper 227');
  assert.equal(unitOf('Camera offline follow up | Sniper 227 | 100 Test St'), 'Sniper 227');
  assert.equal(unitOf('Automatic reply: Camera offline | Sniper 227 | 100 Test St'), 'Sniper 227');
  assert.equal(unitOf('Camera offline | SS 023.1 | Somewhere'), 'SS 023.1');
  assert.equal(unitOf('Cameras offline tonight'), '');
  assert.equal(unitOf('Camera offline | Customer name | 12 Main St'), '');
});

test('our emails are first then follow-ups; the customer answers are reply or automatic', () => {
  const head = (id, subject, from, date, extra = {}) => ({id, thread: 'aaaaaaaa11', subject, from, to: 'a@att.com, b@att.com', cc: 'it@camerasonsite.com', date: Date.parse(date), ...extra});
  const rows = classifyAll([
    head('1a2bde43ce305c15', 'Camera offline | Sniper 227 | 100 Test St', 'James Martin <jmartin@camerasonsite.com>', '2026-12-28T15:00:00Z'),
    head('1a2c21b45a96dfe4', 'Re: Camera offline | Sniper 227 | 100 Test St', 'James Martin <jmartin@camerasonsite.com>', '2026-12-29T14:01:00Z'),
    head('1a2c21c3333973d6', 'Automatic reply: Camera offline | Sniper 227 | 100 Test St', '"PERSON, TEST" <tp000@exo.att.com>', '2026-12-29T14:02:00Z'),
    head('1a2c7bf617b9fba2', 'Camera offline follow up | Sniper 227 | 100 Test St', 'Victor Garcia <vgarcia@camerasonsite.com>', '2026-12-30T16:18:00Z'),
    head('1a2c7bf617b9fba3', 'RE: Camera offline | Sniper 227 | 100 Test St', 'Pat <pt0000@att.com>', '2026-12-30T18:00:00Z'),
    head('1a2c7bf617b9fba4', 'Lunch?', 'x@camerasonsite.com', '2026-12-30T18:00:00Z'),
  ]);
  assert.deepEqual(rows.map(r => [r.kind, r.by]), [['first', 'jmartin'], ['follow', 'jmartin'], ['auto', 'exo.att.com'], ['follow', 'vgarcia'], ['reply', 'att.com']]);
  assert.equal(rows[0].to, 3);
  assert.equal(rows[2].to, null);
});

test('a unit already emailed earlier makes a new email of ours a follow-up', () => {
  const rows = classifyAll([{id: 'abcdef0123', thread: 'abcdef0124', subject: 'Camera offline | Sniper 227 | x', from: 'jmartin@camerasonsite.com', to: 'a@att.com', cc: '', date: Date.parse('2026-12-31T14:00:00Z')}], new Set(['SNIPER227']));
  assert.equal(rows[0].kind, 'follow');
});

test('a reply marked Auto-Submitted is automatic; header helpers', () => {
  const rows = classifyAll([{id: 'abcdef0125', thread: 'abcdef0124', subject: 'Re: Camera offline | Sniper 227 | x', from: 'noreply@att.com', to: '', cc: '', auto: 'auto-replied', date: Date.parse('2026-12-31T14:00:00Z')}]);
  assert.equal(rows[0].kind, 'auto');
  assert.equal(addressOf('"Smith, Dana" <DS160C@att.com>'), 'ds160c@att.com');
  assert.equal(countPeople('a@x.com, "B" <b@x.com>', ''), 2);
});
