// Idle SIMs (More > Idle SIMs), 23 Dec 2026, upgrade 7. The sorting, the wording, the money and the file are pure:
// made-up units and serials only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {IDLE_DAYS, buildIdlePdf, idleFileName, idleListText, idleReport, money, parseIdle, readPrice} from '../src/simIdle.ts';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {hiddenWorkspaces, readWorkspaceRoute, workspaceHash, workspaceLabel} from '../src/workspaceNavigation.ts';
import {NOW, S, WATCH, answer} from './fixtures/sim-idle-fixtures.mjs';

const group = (r, key) => r.groups.find(g => g.key === key);
const row = (r, serial) => r.groups.flatMap(g => g.rows).find(x => x.serial === serial);
const report = (over, price = null) => idleReport(parseIdle(answer(over)), NOW, price);

test('each dark router lands in the one list that says what to do with it', () => {
  const r = report();
  assert.deepEqual(r.groups.map(g => [g.key, g.rows.map(x => x.serial)]), [
    ['shop', [S(101), S(102), S(103)]],
    ['gone', [S(98)]],
    ['unlinked', [S(900), S(901)]],
    ['check', [S(107)]],
    ['field', [S(106)]],
    ['asked', [S(104)]],
    ['kept', [S(902), S(105)]],
  ]);
  assert.equal(r.toDecide, 6, 'shop + not on mHelp + on no unit; field, held, asked and kept are not counted');
  assert.equal(r.headline, '6 SIMs to decide on');
  assert.equal(r.summary, '3 on shop units, 1 on units mHelp no longer lists, 2 on routers tied to no unit. Each router has been dark 14 days or more.');
  assert.deepEqual(r.facts, [{label: 'To decide', value: '6', bad: true}, {label: 'Dark in the field', value: '1'}, {label: 'Kept or cancel sent', value: '3'}, {label: 'Spare in the drawer', value: '24'}]);
  assert.deepEqual(r.carriers, [['AT&T', 2], ['Carrier not read', 2], ['T-Mobile', 1], ['Verizon', 1]]);
  assert.equal(r.stale, '');
  // A unit in the field is never offered as a cancel.
  assert.equal(group(r, 'field').counts, false);
  assert.match(group(r, 'field').todo, /Send a tech/);
});

test('the dark line says how long and what that rests on, and never more than COS knows', () => {
  const r = report();
  assert.equal(row(r, S(101)).dark, 'Dark at least 27 days: not online once since COS began watching on Nov 26.');
  assert.equal(row(r, S(102)).dark, 'Dark 20 days, since Dec 3.');
  assert.equal(row(r, S(102)).sub, 'InHand\u2019s last connection before that: Nov 20.');
  assert.equal(row(r, S(103)).dark, 'Dark 18 days. InHand last saw it connect Dec 5.');
  assert.equal(row(r, S(106)).sub, 'Synthetic Yard, 12 Test St', 'the site is named only for a unit in the field');
  assert.equal(row(r, S(101)).sub, undefined, 'a shop unit names no site');
  assert.equal(row(r, S(900)).title, 'Router ' + S(900));
  assert.equal(row(r, S(900)).dark, 'Last on InHand Sep 24, 2024, 819 days ago.');
  assert.equal(row(r, S(901)).title, 'Spotter 016 (InHand\u2019s name)');
  assert.equal(row(r, S(104)).asked, 'Cancel emailed Dec 10.');
  assert.equal(row(r, S(105)).kept, 'Kept Dec 20 by Synthetic Owner. Back on the list Mar 20, 2027.');
  // A router linked after the watch began is counted from its link, and says so.
  const late = report({routers: [{...answer().routers[0], since: '2026-12-04T15:00:00Z'}], unlinked: []});
  assert.equal(row(late, S(101)).dark, 'Dark at least 19 days: not online once since it was linked on Dec 4.');
  // A keep that has run out puts the router back on the list.
  const lapsed = report({routers: [{...answer().routers[4], keptUntil: '2026-12-22T00:00:00Z'}], unlinked: []});
  assert.deepEqual(lapsed.groups.map(g => g.key), ['shop']);
  // Longest dark first inside a list; same length sorts by name the way a person reads numbers.
  const order = report({routers: [2, 10, 1].map(n => ({...answer().routers[0], unit: 'SPOTTER ' + n, mhelpName: 'Spotter ' + n, serial: S(n)})), unlinked: []});
  assert.deepEqual(group(order, 'shop').rows.map(x => x.title), ['Spotter 1', 'Spotter 2', 'Spotter 10']);
});

test('money is printed only from a price he typed', () => {
  assert.equal(report().monthly, null);
  assert.ok(!/\$/.test(JSON.stringify(report())), 'no dollar sign anywhere without a price');
  const r = report({}, 12.5);
  assert.equal(r.monthly, 75);
  assert.match(r.summary, /Up to \$75 a month if every line is still active\.$/);
  assert.equal(money(900), '$900');
  assert.equal(money(1234.4), '$1,234');
  assert.equal(readPrice('12.50'), 12.5);
  assert.equal(readPrice(' $8 '), 8);
  for (const bad of ['', '0', '-3', 'abc', '1e3', '12.555', '1000', null, undefined]) assert.equal(readPrice(bad), null, String(bad));
});

test('an empty list is only called clear when the router feed is current', () => {
  const clear = report({routers: [], unlinked: []});
  assert.equal(clear.headline, 'No idle SIMs to decide on');
  assert.equal(clear.summary, 'No router on a shop or retired unit has been dark 14 days or more.');
  const behind = report({routers: [], unlinked: [], pullAt: '2026-12-23T13:00:00Z'});
  assert.equal(behind.headline, 'The router feed is behind, so this list is not complete');
  assert.equal(behind.summary, '');
  assert.match(behind.stale, /^The InHand feed is behind \(last good reading Dec 23\)/);
  assert.match(report({routers: [], unlinked: [], pullAt: undefined}).stale, /^COS has no good InHand reading/);
  // An old mHelp list retires nobody: every router on a unit goes to "check", and the screen says why.
  for (const mhelpAt of ['2026-12-22T10:00:00Z', undefined]) {
    const old = report({mhelpAt});
    assert.deepEqual(old.groups.map(g => [g.key, g.rows.length]), [['unlinked', 2], ['check', 6], ['asked', 1], ['kept', 2]]);
    assert.match(old.stale, mhelpAt ? /^mHelp\u2019s list is behind \(last read Dec 22\), so COS will not say which units are in the shop\.$/ : /^COS has no mHelp list on record/);
  }
  assert.equal(report({mhelpAt: undefined, routers: []}).stale, '', 'with no router to place, an old mHelp list is not worth a warning');
  // With the feed behind, routers on no unit can still be listed, and the screen still says it is not complete.
  const part = report({routers: [], pullAt: '2026-12-23T13:00:00Z'});
  assert.equal(part.headline, '2 SIMs to decide on');
  assert.ok(part.stale);
});

test('the answer is read strictly: a row COS cannot identify is dropped, never guessed', () => {
  assert.equal(parseIdle(null), null);
  assert.equal(parseIdle({at: 'x', routers: [], unlinked: []}), null);
  assert.equal(parseIdle({at: '2026-12-23T16:00:00Z', routers: {}, unlinked: []}), null);
  const d = parseIdle(answer({routers: [
    {unit: 'SPOTTER 1', serial: 'rf30000000001', since: WATCH, placement: 'YARD', cameras: -4, askedAt: 'soon', atLeast: 'no'},
    {unit: 'SPOTTER 2', serial: 'bad serial!', since: WATCH}, {unit: '', serial: S(3), since: WATCH}, {unit: 'SPOTTER 4', serial: S(4), since: 'never'}, null, 7],
    unlinked: [{serial: 'x'}, {serial: S(9), lastSeen: 'bogus', name: '  Spare\n one  '}], drawer: {inDrawer: '24', carriers: {'': 3, A: 2}}, other: null, canKeep: 'yes'}));
  assert.deepEqual(d.routers, [{unit: 'SPOTTER 1', serial: 'RF30000000001', model: undefined, carrier: undefined, since: WATCH, atLeast: true, inhandLast: undefined, placement: undefined,
    held: false, onMhelp: false, mhelpName: undefined, site: undefined, cameras: 0, askedAt: undefined, keptAt: undefined, keptBy: undefined, keptUntil: undefined}]);
  assert.deepEqual(d.unlinked, [{serial: S(9), name: 'Spare one', model: undefined, lastSeen: undefined, keptAt: undefined, keptBy: undefined, keptUntil: undefined}]);
  assert.deepEqual(d.drawer, {inDrawer: 0, onTruck: 0, total: 0, oldest: undefined, carriers: {A: 2}});
  assert.deepEqual(d.other, {mofi: 0, noSerial: 0, watched: 0, online: 0});
  assert.equal(d.canKeep, false);
  assert.equal(idleReport(d, NOW).groups.find(g => g.key === 'unlinked').rows[0].dark, 'InHand has no connection on record for it.');
});

test('the notes say what COS cannot see, and the vendor list carries serials only', () => {
  const r = report();
  assert.match(r.notes[0], /^COS cannot see the carrier\u2019s bill\./);
  assert.match(r.notes[1], /COS began keeping those readings on Nov 26/);
  assert.equal(r.notes[2], '284 routers watched, 162 online now. 10 MoFi or Cradlepoint routers are not on InHand, so COS cannot watch them. 4 units have no router serial on record.');
  assert.equal(r.notes[3], 'SIM drawer: 24 in the drawer, 4 on trucks, listed since Nov 25. COS does not know whether a spare card is activated.');
  const text = idleListText(r);
  assert.match(text, /^Routers dark 14 days or more \(Cameras Onsite\)\. Please confirm which of these lines are still active\./);
  for (const serial of [S(101), S(102), S(103), S(98), S(900), S(901)]) assert.ok(text.includes(serial), serial);
  for (const serial of [S(104), S(105), S(106), S(107), S(902)]) assert.ok(!text.includes(serial), 'not to decide: ' + serial);
  assert.ok(!/Test St|Synthetic Yard/.test(text), 'no site or address goes to the vendor');
  assert.equal(IDLE_DAYS, 14);
});

test('the list prints on the COS sheet', () => {
  const r = report({}, 10);
  assert.equal(idleFileName(r), 'COS_Idle_SIMs_2026-12-23.pdf');
  const pdf = buildIdlePdf({report: r, by: 'Synthetic Owner'});
  const text = Buffer.from(pdf).toString('latin1');
  assert.equal(text.slice(0, 5), '%PDF-');
  assert.ok(text.includes('IDLE SIMS') && text.includes('6 SIMs to decide on') && text.includes(S(101)) && text.includes('Cameras Onsite idle SIMs 2026-12-23'));
  assert.ok(text.includes('Up to $60 a month, $720 a year'));
  assert.ok(pdf.length > 3000 && pdf.length < 200000);
});

test('Idle SIMs is a More tool with its own address, right after the Alarm report', () => {
  const items = approvedToolGroups[0].items;
  assert.equal(items.indexOf('Idle SIMs'), items.indexOf('Alarm Report') + 1);
  assert.ok(hiddenWorkspaces.includes('Idle SIMs'));
  assert.equal(workspaceLabel('Idle SIMs'), 'Idle SIMs');
  const hash = workspaceHash({workspace: 'Idle SIMs', jobId: '', detail: false});
  assert.equal(hash, '#idle-sims');
  assert.equal(readWorkspaceRoute(hash).workspace, 'Idle SIMs');
});
