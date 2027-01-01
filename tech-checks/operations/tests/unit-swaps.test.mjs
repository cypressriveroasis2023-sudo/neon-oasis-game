// Unit swaps on the Fix list (James, 1 Jan 2027: "My way every time").
import test from 'node:test';
import assert from 'node:assert/strict';
import {swapWords, swapOrder, swapsToFix, unitTyped} from '../src/cosBoard/boardUnitSwaps.ts';
import {parseUnitSwaps} from '../src/fixList.ts';

const at = '2027-01-01T13:00:00Z', when = () => 'Fri 7:00 AM';
const base = {id: 1, old: 'SPOTTER 292', new: 'SPOTTER 245', site: 'Blazer: Hartwood', source: 'cos', note: null, by: 'James (Owner, Fix list)', at,
  cancelledAt: null, cancelledBy: null, newAt: 'Blazer: Hartwood', oldAt: 'Blazer: Hartwood', mhelp: 'to_fix', newIn: false, oldOut: true};

test('each swap says exactly what to change in mHelp', () => {
  assert.deepEqual(swapWords(base, when).todo, ['Take SPOTTER 292 off Blazer: Hartwood (back to the shop, or wherever it went).']);
  const both = swapWords({...base, newIn: true, newAt: null}, when);
  assert.equal(both.state, 'Fix in mHelp');
  assert.equal(both.todo[0], 'Put SPOTTER 245 on Blazer: Hartwood (mHelp has it in the shop).');
  assert.equal(swapWords({...base, newIn: true, newAt: 'Other: Job'}, when).todo[0], 'Put SPOTTER 245 on Blazer: Hartwood (mHelp has it at Other: Job).');
  assert.deepEqual(swapWords({...base, mhelp: 'done', oldOut: false}, when).todo, []);
  assert.equal(swapWords({...base, mhelp: 'unknown', site: null}, when).tone, 'warn');
  assert.equal(swapWords({...base, cancelledAt: at, cancelledBy: 'James'}, when).state, 'Taken back by James');
  assert.match(swapWords({...base, source: 'techcheck', by: 'Alonzo Parker (Tech Check swap)'}, when).meta, /Tech Check swap by Alonzo/);
});

test('open swaps come first and only open ones count', () => {
  const list = [{...base, id: 1, mhelp: 'done'}, {...base, id: 2}, {...base, id: 3, cancelledAt: at}, {...base, id: 4, mhelp: 'unknown'}];
  assert.deepEqual(swapOrder(list).map(s => s.id), [2, 4, 1, 3]);
  assert.equal(swapsToFix(list), 2);
});

test('unit names are checked as typed', () => {
  assert.equal(unitTyped('Spotter 245'), true);
  assert.equal(unitTyped('SS023.1'), true);
  assert.equal(unitTyped('Spotter'), false);
  assert.equal(unitTyped('Spotter 245; drop'), false);
});

test('the server answer is read strictly', () => {
  assert.throws(() => parseUnitSwaps({contract: 'X', swaps: []}));
  const list = parseUnitSwaps({contract: 'COS_UNIT_SWAPS_V1', swaps: [base, {id: 'x'}, {...base, id: 2, mhelp: 'weird', source: 'other', at: 'nope'}, {...base, id: 3, mhelp: 'weird'}]});
  assert.deepEqual(list.map(s => [s.id, s.mhelp, s.source]), [[1, 'to_fix', 'cos'], [3, 'unknown', 'cos']]);
});
