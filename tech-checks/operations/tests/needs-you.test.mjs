// Needs you (More > Needs you), 23 Dec 2026. The list is pure: synthetic sources only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {needList, noteBoardCount, boardCount, forgetBoardCount, BOARD_FRESH_MS} from '../src/needsYou.ts';
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {workspaceLabel, readWorkspaceRoute, workspaceHash, hiddenWorkspaces, workspaceGroups} from '../src/workspaceNavigation.ts';

const now = Date.parse('2026-12-23T15:00:00Z');
const board = (o = {}) => ({at: now - 60000, official: true, down: 0, issues: 0, unknown: 0, up: 190, downUnits: [], ...o});
const holiday = (o = {}) => ({label: 'memorial_day_2027', name: 'Memorial Day', holiday_date: '2027-05-31', start_local: '2027-05-30T18:00:00', end_local: '2027-06-01T07:00:00',
  send_on: '2027-05-10', reminder_on: '2027-05-24', answer_by: '2027-05-26', status: 'planned', legacy: false, prepared_at: null, sent_at: null, reminded_at: null, counts: {sites: 84, answered: 0}, ...o});
const kase = (o = {}) => ({id: 'a', title: 'Synthetic case', revision: 1, status: 'running', stage: 'Collecting', progress: 10, created_at: '2026-12-23T00:00:00Z', updated_at: '2026-12-23T00:00:00Z', ...o});
const gaps = (o = {}) => ({enforced: true, noHandoff: [], loaded: [], late: [], returns: [], selftest: null, ...o});
const manager = (o = {}) => ({day: '2026-12-23', at: '2026-12-23T15:00:00Z', techs: [], it: [], exchanges: [], gaps: gaps(), sims: null, standard: null, ...o});
const all = (o = {}) => ({board: board(), holidays: {today: '2026-12-23', holidays: []}, cases: [], manager: manager(), fixHolds: 0, desk: {jobs: [], pos: []}, ...o});

test('nothing waiting is only said when every source answered', () => {
  const clear = needList(all(), now);
  assert.deepEqual([clear.items.length, clear.act, clear.unread.length, clear.headline], [0, 0, 0, 'Nothing needs you right now']);
  const blind = needList(all({cases: null, fixHolds: null}), now);
  assert.equal(blind.headline, 'Nothing found, but not everything could be read');
  assert.deepEqual(blind.unread, ['Investigations', 'Fix list']);
  // A source this sign-in is not offered (undefined) is not a failed read.
  assert.deepEqual(needList(all({manager: undefined}), now).unread, []);
});

test('down units are the board\'s own list and count, and an old board reading is not "now"', () => {
  const units = Array.from({length: 11}, (_, i) => ({name: 'UNIT ' + String(i + 1).padStart(3, '0'), site: 'Site ' + (i + 1)}));
  const list = needList(all({board: board({down: 11, downUnits: units})}), now);
  const down = list.items.filter(i => i.kind === 'down');
  assert.equal(down.length, 9);
  assert.equal(down[0].go.unitLabel, 'UNIT 001');
  assert.match(down[8].title, /^3 more units down$/);
  assert.equal(list.headline, '9 things need you');
  // The board counted more than it named: the number is kept.
  assert.ok(needList(all({board: board({down: 3, downUnits: units.slice(0, 2)})}), now).items.some(i => i.title === '1 more unit down on the board'));
  const old = needList(all({board: board({at: now - BOARD_FRESH_MS - 1, down: 2, downUnits: units.slice(0, 2)})}), now);
  assert.equal(old.items.length, 0);
  assert.match(old.unread[0], /^Fleet board/);
  assert.match(needList(all({board: null}), now).unread[0], /^Fleet board/);
});

test('cases, holiday OK, handoffs and the Fix list each make their own card, most urgent first', () => {
  const list = needList(all({
    cases: [kase({id: 'c1', status: 'needs_input', question: 'Which site?'}), kase({id: 'c2', status: 'ready'}), kase({id: 'c3', status: 'running'}), kase({id: 'c4', status: 'approved'})],
    holidays: {today: '2026-12-23', holidays: [holiday({prepared_at: '2026-12-22T00:00:00Z'}), holiday({label: 'x', status: 'approved'}), holiday({label: 'y', legacy: true})]},
    manager: manager({techs: [{id: 't', name: 'Synthetic Tech', test: false, ready: false, inspection: {done: false, at: null, truck: false, trailer: 'not_done'}, stockCheck: {state: 'missing', at: null}, units: [], sims: [], stock: [], restock: []},
        {id: 'u', name: 'Test Service', test: true, ready: false, inspection: {done: false, at: null, truck: false, trailer: 'not_done'}, stockCheck: {state: 'missing', at: null}, units: [], sims: [], stock: [], restock: []}],
      gaps: gaps({late: [{units: ['SPOTTER 900'], from: 'IT', to: 'Synthetic Tech', state: 'waiting_service', hours: 30}], returns: [{unit: 'RANGER 900', from: 'Synthetic Tech', state: 'waiting_it', hours: 60}],
        noHandoff: [{tech: 'Synthetic Tech', unit: 'SNIPER 900', by: 'x', at: null, listed: true}], selftest: {at: null, passed: 44, failed: 1, unit: 'X', fails: [{step: 'check in', got: 'refused'}]}})}),
    fixHolds: 4,
  }), now);
  assert.deepEqual(list.items.map(i => i.id), ['case:c1', 'selftest', 'case:c2', 'holiday:memorial_day_2027', 'late:SPOTTER 900Synthetic Tech', 'return:RANGER 900', 'nohandoff', 'truck:inspection', 'fix']);
  assert.deepEqual(list.items.map(i => i.tone), ['bad', 'bad', 'warn', 'warn', 'warn', 'warn', 'warn', 'info', 'info']);
  assert.equal(list.act, 7);
  assert.equal(list.items.find(i => i.id === 'return:RANGER 900').title, 'RANGER 900 came back and is not checked in (3 days)');
  assert.equal(list.items.find(i => i.id === 'truck:inspection').detail, 'Synthetic Tech');
  assert.equal(list.items.find(i => i.id === 'selftest').go.boardView, 'manager');
  assert.equal(list.items.find(i => i.kind === 'holiday').go.workspace, 'Holidays');
  for (const item of list.items) assert.ok(item.todo && item.go.label && item.go.workspace);
  // An unread handoff check is named.
  assert.deepEqual(needList(all({manager: manager({gaps: null})}), now).unread, ['Handoff check']);
});

test('the board count is cleaned on the way in and kept in memory only', () => {
  forgetBoardCount();
  noteBoardCount(null); assert.equal(boardCount(), null);
  noteBoardCount({official: true, down: 1, issues: 2, unknown: -4, up: 'x', downUnits: [{name: ' SPOTTER\n900 ', site: 5}, {name: ''}, null]}, now);
  assert.deepEqual(boardCount(), {at: now, official: true, down: 1, issues: 2, unknown: 0, up: 0, downUnits: [{name: 'SPOTTER 900', site: '', seen: 0, why: ''}]});
  forgetBoardCount(); assert.equal(boardCount(), null);
  const model = readFileSync(new URL('../src/needsYou.ts', import.meta.url), 'utf8'), screen = readFileSync(new URL('../src/NeedsYouDesk.tsx', import.meta.url), 'utf8');
  // The list reads nothing itself and stores nothing; the screen only uses the clients the other tools use.
  assert.doesNotMatch(model + screen, /\bfetch\(|localStorage|sessionStorage|supabase\.co|api\.(?:get|post)\(/);
  const app = readFileSync(new URL('../src/cosBoard/boardApp.ts', import.meta.url), 'utf8');
  assert.equal(app.split('hooks.onCount(').length - 1, 1);
  assert.match(app, /hooks\.onCount\(\{official:!!S\.mh, down:all\.down, issues:all\.issues, unknown:all\.unknown, up:all\.up, downUnits:vs\.filter\(v=>countable\(v\) && v\.status==="down"\)/);
});

test('Needs you is a More tool with its own address, and the tools before it keep their places', () => {
  assert.deepEqual(approvedToolGroups[0].items, ['Watchful setup check', 'Holidays', 'Unit Tracker', 'InHand Routers', 'Victron VRM', 'Needs You', 'Work Desk', 'Owner Report', 'Alarm Report', 'Idle SIMs', 'New install', 'Text customers']);
  assert.equal(workspaceLabel('Needs You'), 'Needs you');
  assert.ok(hiddenWorkspaces.includes('Needs You'));
  assert.equal(workspaceGroups.flatMap(g => g.items).includes('Needs You'), false);
  assert.equal(workspaceHash({workspace: 'Needs You', jobId: '', detail: false}), '#needs-you');
  assert.equal(readWorkspaceRoute('#needs-you').workspace, 'Needs You');
});

test('tech help requests, PO requests and unreported jobs come from Jobs and POs', () => {
  const job = (o = {}) => ({id: 'j1', tech_id: 't', tech: 'Synthetic IT', title: 'Spotter 900 recorder', problem: '', do_today: 'x', unit: '', status: 'open', created_at: '2026-12-22T15:00:00Z', closed_at: null, last: null, today: null, missed: false, carried: true, helpOpen: null, ...o});
  const po = (o = {}) => ({id: 'p1', who: 'Synthetic Service', vendor: 'Home Depot', what: '2x conduit', amount_limit: 150, unit: '', status: 'asked', po_number: null, decided_at: null, decision_note: null, created_at: '2026-12-23T15:00:00Z', line: '', ...o});
  const list = needList(all({desk: {
    jobs: [job({helpOpen: {id: 'r1', need_text: 'The recorder password'}}), job({id: 'j2', missed: true}), job({id: 'j3', missed: true}), job({id: 'j4', status: 'done', missed: true, helpOpen: {id: 'r9', need_text: 'old'}})],
    pos: [po(), po({id: 'p2', status: 'approved', po_number: 11400})]}}), now);
  assert.deepEqual(list.items.map(i => [i.id, i.tone]), [['help:r1', 'bad'], ['po:p1', 'warn'], ['report:Synthetic IT', 'warn']]);
  assert.equal(list.items[0].title, 'Synthetic IT needs your help');
  assert.equal(list.items[1].detail, 'Home Depot \u00b7 up to $150.00 \u00b7 2x conduit');
  assert.equal(list.items[2].title, 'Synthetic IT did not report on 2 jobs last workday');
  for (const item of list.items) assert.equal(item.go.workspace, 'Work Desk');
  // A finished job is COS's to close. Only one it cannot settle is a card.
  const mine = needList(all({desk: {jobs: [job({id: 'j5', ready: true}), job({id: 'j6', ready: true, needs_owner_at: '2026-12-23T15:00:00Z', needs_owner_why: 'This job names no unit.'})], pos: []}}), now);
  assert.deepEqual(mine.items.map(i => [i.id, i.detail]), [['close:j6', 'This job names no unit.']]);
  // Not read is named; not there yet (before the function is deployed) is neither a card nor a failed read.
  assert.deepEqual(needList(all({desk: null}), now).unread, ['Jobs and POs']);
  assert.deepEqual(needList(all({desk: undefined}), now).unread, []);
});

test('text replies COS could not handle wait on the list, four by name and the rest as one line', async () => {
  const {parseReplies} = await import('../src/textBlast.ts');
  const fx = await import('./fixtures/text-blast-fixtures.mjs');
  const open = parseReplies(fx.replies()).open;
  const list = needList(all({replies: {open}}), now);
  assert.deepEqual(list.items.map(i => [i.id, i.kind, i.tone]), [['reply:1', 'reply', 'warn'], ['reply:2', 'reply', 'warn']]);
  assert.equal(list.items[0].title, 'Text reply from Ana Synthetic \u00b7 ends 0101');
  assert.equal(list.items[0].detail, '\u201cWe close at noon Friday\u201d \u00b7 Memorial Day \u00b7 Sample Landing');
  assert.equal(list.items[0].todo, 'Could not be read. COS could not read this as 1 (closed) or 2 (no change). Read it in Text customers, Replies, then tap Done.');
  assert.equal(list.items[0].go.workspace, 'Text customers');
  assert.equal(list.act, 2);
  const many = parseReplies(fx.replies({open: [1, 2, 3, 4, 5, 6, 7].map(id => fx.reply({id}))})).open;
  const long = needList(all({replies: {open: many}}), now).items;
  assert.equal(long.length, 5); assert.equal(long[4].title, '3 more text replies to read');
  // Not read is named; off, or not built on the server yet, is neither a card nor a failed read.
  assert.deepEqual(needList(all({replies: null}), now).unread, ['Text replies']);
  assert.deepEqual(needList(all({replies: undefined}), now).unread, []);
  assert.deepEqual(needList(all({replies: {open: []}}), now).items, []);
});

test('a hand placement mHelp disagrees with is asked once, and an uncounted truck shows after a day', () => {
  const withHand = needList(all({board: board({handDiffers: [{name: 'SPOTTER 900', hand: 'Shop', mhelp: 'Field'}]})}), now);
  assert.equal(withHand.items[0].title, 'Is SPOTTER 900 in the Shop or the Field?'); assert.equal(withHand.items[0].go.unitLabel, 'SPOTTER 900');
  const truck = o => ({id: 'x', name: 'Sam Service', active: true, countedAt: null, ...o}), restart = (hours, o) => manager({restart: {openedAt: new Date(now - hours * 3600000).toISOString(), openedBy: 'x', trucks: [truck(o)]}});
  assert.equal(needList(all({manager: restart(30)}), now).items[0].title, 'Sam Service has not counted the truck');
  for (const m of [restart(5), restart(30, {countedAt: 'x'}), restart(30, {active: false})]) assert.equal(needList(all({manager: m}), now).items.length, 0);
});
