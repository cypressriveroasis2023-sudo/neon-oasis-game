// Unit swaps on the Fix list (James, 1 Jan 2027: "My way every time").
import test from 'node:test';
import assert from 'node:assert/strict';
import {swapWords, swapOrder, swapsToFix, unitTyped, swapMoves, stopWords} from '../src/cosBoard/boardUnitSwaps.ts';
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

const key = n => n.toUpperCase().replace(/[^A-Z0-9]/g, '');
test('the Board moves only what the server marks follow, newest swap wins', () => {
  assert.equal(swapMoves([{...base, follow: false}], key).size, 0);
  assert.equal(swapMoves([{...base, follow: true, cancelledAt: at}], key).size, 0);
  assert.equal(swapMoves([{...base, follow: true, mhelp: 'done'}], key).size, 0);
  assert.equal(swapMoves([{...base, follow: true, site: null}], key).size, 0);
  const one = swapMoves([{...base, follow: true, newIn: true}], key);
  assert.deepEqual([...one].map(([k, m]) => [k, m.role]), [['SPOTTER292', 'out'], ['SPOTTER245', 'in']]);
  assert.deepEqual([...swapMoves([{...base, follow: true}], key)].map(([k, m]) => [k, m.role]), [['SPOTTER292', 'out']]);
  // 245 went in on the first swap and came out on a later one: the later one wins.
  const chain = swapMoves([{...base, id: 1, follow: true, newIn: true, at: '2027-01-01T10:00:00Z'},
    {...base, id: 2, old: 'SPOTTER 245', new: 'SPOTTER 250', follow: true, newIn: true, at: '2027-01-02T10:00:00Z'}], key);
  assert.equal(chain.get('SPOTTER245').role, 'out');
  assert.equal(chain.get('SPOTTER250').role, 'in');
});

test('a swap COS will not follow says why and what to do', () => {
  assert.match(stopWords({...base, conflict: 'mhelp_new_elsewhere', newAt: 'Other: Job'}), /mHelp has SPOTTER 245 at Other: Job/);
  assert.match(stopWords({...base, conflict: 'new_twice'}), /also logged going in/);
  assert.match(stopWords({...base, proof: 'far', km: 12.4}), /about 12 km/);
  assert.equal(stopWords({...base}), '');
  const w = swapWords({...base, conflict: 'old_twice'}, when);
  assert.equal(w.state, 'COS is not following this swap');
  assert.equal(w.tone, 'warn');
  assert.equal(swapWords({...base, follow: true}, when).state, 'Fix in mHelp · the Board already shows it');
});

test('follow is read only when the server says so in so many words', () => {
  const list = parseUnitSwaps({contract: 'COS_UNIT_SWAPS_V1', swaps: [
    {...base, id: 1, follow: true, ok: true}, {...base, id: 2, follow: 'yes', ok: true}, {...base, id: 3, follow: true},
    {...base, id: 4, follow: true, ok: true, mhelp: 'done'}, {...base, id: 5, follow: true, ok: true, conflict: 'bogus'}]});
  assert.deepEqual(list.map(s => [s.id, s.follow]), [[1, true], [2, false], [3, false], [4, false], [5, true]]);
  assert.equal(list[4].conflict, null);
});
