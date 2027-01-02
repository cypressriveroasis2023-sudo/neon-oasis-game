// Home (the manager view) and the COS tray, 31 Dec 2026. Pure rules only: no reads, no screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DEFAULT_PINS, HOME, MAX_PINS, TRAY_TOOLS, cleanPins, readPins, savePins, togglePin, trayGroups, trayTabs, PINS_KEY, noteHomeCount, lastHomeCount, onHomeCount} from '../src/cosTray.ts';
import {managerHome, downFor, greeting, homeDay} from '../src/managerHome.ts';
import {workspaces, hiddenWorkspaces, readWorkspaceRoute, workspaceHash} from '../src/workspaceNavigation.ts';
import {canOpenWorkspace} from '../src/cosCapabilities.ts';

const NOW = Date.parse('2026-12-31T17:30:00Z');   // 11:30 AM Central
const may = {tracker: true, power: true};

test('the tray keeps Home first, drops what it does not know, and never holds more than twelve', () => {
  assert.deepEqual(cleanPins(null), [...DEFAULT_PINS]);
  assert.deepEqual(cleanPins(['Team', 'Nope', 'Team', 7, 'Load timing']), [HOME, 'Team']);
  assert.equal(cleanPins(TRAY_TOOLS.map(t => t.key)).length, MAX_PINS);
  assert.equal(cleanPins(TRAY_TOOLS.map(t => t.key))[0], HOME);
  // Every pinned tool is a real COS screen or one of the three actions.
  for (const tool of TRAY_TOOLS) assert.ok(tool.action || workspaces.includes(tool.key), tool.key);
  assert.equal(new Set(TRAY_TOOLS.map(t => t.key)).size, TRAY_TOOLS.length);
});

test('pins are kept on the device, and a device that cannot keep them still works', () => {
  const box = new Map(), store = {getItem: k => box.get(k) ?? null, setItem: (k, v) => { box.set(k, v); }};
  assert.deepEqual(savePins(['Team', HOME], store), [HOME, 'Team']);
  assert.equal(box.get(PINS_KEY), JSON.stringify([HOME, 'Team']));
  assert.deepEqual(readPins(store), [HOME, 'Team']);
  box.set(PINS_KEY, '{not json');
  assert.deepEqual(readPins(store), [...DEFAULT_PINS]);
  assert.deepEqual(readPins({getItem() { throw new Error('private mode'); }}), [...DEFAULT_PINS]);
  assert.deepEqual(savePins([HOME, 'Team'], {setItem() { throw new Error('full'); }}), [HOME, 'Team']);
});

test('Pin adds a tool, In tray takes it out, Home stays, and a full tray says so', () => {
  assert.deepEqual(togglePin([HOME, 'Team'], 'COS Health'), {pins: [HOME, 'Team', 'COS Health'], note: ''});
  assert.deepEqual(togglePin([HOME, 'Team'], 'Team'), {pins: [HOME], note: ''});
  const same = [HOME, 'Team'];
  assert.equal(togglePin(same, HOME).pins, same);
  assert.equal(togglePin(same, 'Not a tool').pins, same);
  const full = cleanPins(TRAY_TOOLS.map(t => t.key));
  const left = TRAY_TOOLS.find(t => !full.includes(t.key) && t.action !== 'timing');
  const tried = togglePin(full, left.key);
  assert.equal(tried.pins, full);
  assert.match(tried.note, /holds 12 tabs/);
});

test('the tabs follow the pins, leave out what this sign-in may not open, and always show where you are', () => {
  const tabs = trayTabs([HOME, 'Fleet Dashboard', 'Victron VRM', 'Unit Tracker'], may, 'Fleet Dashboard');
  assert.deepEqual(tabs.map(t => t.short), ['Home', 'Fleet', 'Power', 'Tracker']);
  assert.deepEqual(tabs.filter(t => t.here).map(t => t.key), ['Fleet Dashboard']);
  // No power or tracker for this sign-in: those tabs are not offered.
  assert.deepEqual(trayTabs([HOME, 'Victron VRM', 'Unit Tracker'], {...may, tracker: false, power: false}, HOME).map(t => t.key), [HOME]);
  // As More did, All tools still lists Victron Power for that sign-in; the Unit Tracker stays out.
  assert.deepEqual(trayGroups({...may, tracker: false, power: false}, 'victron').flatMap(g => g.items.map(x => x.key)), ['Victron VRM']);
  assert.deepEqual(trayGroups({...may, tracker: false, power: false}, 'tracker').flatMap(g => g.items.map(x => x.key)), []);
  // A tool opened from All tools that is not pinned shows as a tab while you are on it.
  const visiting = trayTabs([HOME], may, 'COS Health');
  assert.deepEqual(visiting.map(t => [t.key, t.here, t.pinned]), [[HOME, false, true], ['COS Health', true, false]]);
  // The More page itself is not a tool, so it adds no tab.
  assert.deepEqual(trayTabs([HOME], may, 'Operations').map(t => t.key), [HOME]);
});

test('All tools lists every tool in groups and narrows by what is typed', () => {
  const all = trayGroups(may);
  assert.deepEqual(all.map(g => g.label), ['Every day', 'Office', 'Equipment', 'Reports', 'Older screens', 'This device']);
  // Everything the old More menu offered is still reachable.
  const keys = all.flatMap(g => g.items.map(i => i.key));
  for (const old of ['Watchful setup check', 'Holidays', 'Unit Tracker', 'InHand Routers', 'Victron VRM', 'Needs You', 'Work Desk', 'Owner Report', 'Alarm Report', 'Idle SIMs', 'New install', 'Text customers', 'COS Health',
    'Camera Health', 'Units On Hand', 'Equipment', 'Today', 'Handoffs', 'Owner Review', 'Fleet Dashboard', 'Daily Board', 'Tech Check', 'Team']) assert.ok(keys.includes(old), old);
  assert.deepEqual(trayGroups(may, 'jobs').flatMap(g => g.items.map(i => i.label)), ['Jobs and POs']);
  assert.deepEqual(trayGroups(may, '  power ').flatMap(g => g.items.map(i => i.key)), ['Victron VRM']);
  assert.deepEqual(trayGroups(may, 'zzz'), []);
  assert.ok(!trayGroups({...may, tracker: false}).flatMap(g => g.items.map(i => i.key)).includes('Unit Tracker'));
});

test('the number on the Home tab is the last one Home read, and listeners hear a change once', () => {
  let heard = 0; const off = onHomeCount(() => heard++);
  noteHomeCount(5); noteHomeCount(5); noteHomeCount(null);
  assert.equal(heard, 2); assert.equal(lastHomeCount(), null);
  off(); noteHomeCount(3); assert.equal(heard, 2);
  noteHomeCount(null);
});

test('Home is a screen of its own, for the owner, and the address keeps it', () => {
  assert.ok(workspaces.includes('Home'));
  assert.ok(hiddenWorkspaces.includes('Home'));
  assert.equal(workspaceHash({workspace: 'Home', jobId: '', detail: false}), '#home');
  assert.equal(readWorkspaceRoute('#home').workspace, 'Home');
  // An address that names no screen still opens the Fleet board, as before.
  assert.equal(readWorkspaceRoute('').workspace, 'Fleet Dashboard');
  assert.equal(canOpenWorkspace({authorized: true, role: 'Owner', legacyOwner: true, features: {}}, 'Home'), true);
  assert.equal(canOpenWorkspace({authorized: true, role: 'IT', legacyOwner: false, features: {fleetAccess: true}}, 'Home'), false);
  // The Owner's page opens the app on Home unless a link asked for something else.
  const host = readFileSync(new URL('../../operations-host.js', import.meta.url), 'utf8');
  assert.match(host, /encodeURIComponent\(fieldUnit\) : '#home';/);
  assert.match(host, /mapParams\.get\('fleetDashboard'\)==='1'&&!fieldUnit\?'#fleet-dashboard'/);
});

const cam = (unit, n, verdict, extra = {}) => ({id: n, unit, camera: unit + ' / Cam ' + n, placement: 'FIELD', customer: 'Made-up customer', verdict, reason: '', todo: null, recordedS: verdict === 'green' ? 86400 : 0,
  motion: 0, weekOld: true, totalMb: 1, freeMb: 1, recorder: false, at: null, daysHeld: null, cause: null, found: null, nights: null, storageUnread: false, fix: null, loweredAt: null, ...extra});
const sd = () => ({day: '2026-12-30', checkedAt: null, mailed: true, counts: {}, schedule: null, cards: null, followups: true, scheduled: [], cameras: [
  cam('SPOTTER 900', 1, 'green'),
  cam('SPOTTER 901', 2, 'red', {nights: 3, todo: 'Send a tech to the recorder.', fix: {state: 'physical', note: null, why: 'COS restarted it. It is still not recording.', restartedAt: '2026-12-31T13:01:00Z', at: null}}),
  cam('RANGER 902', 3, 'login', {nights: 21, fix: {state: 'physical', note: null, why: 'COS could not get in for 21 nights.', restartedAt: null, at: null}}),
  cam('SPOTTER 903', 4, 'red', {nights: 2, fix: {state: 'fixed', note: 'Records again.', why: null, restartedAt: null, at: null}}),
  cam('SPOTTER 903', 5, 'red', {nights: 2, fix: {state: 'fixed', note: 'Records again.', why: null, restartedAt: null, at: null}}),
  cam('SPOTTER 904', 6, 'red', {nights: 1, fix: {state: 'restarting', note: null, why: null, restartedAt: null, at: null}}),
  cam('SPOTTER 905', 7, 'red', {placement: 'SHOP', fix: {state: 'physical', note: null, why: 'x', restartedAt: null, at: null}}),
]});
const board = (over = {}) => ({at: NOW - 60000, official: true, down: 3, issues: 1, unknown: 0, up: 180, downUnits: [
  {name: 'Sniper 800', site: 'Made-up yard', seen: NOW - 31 * 60000, why: 'New this morning.', done: [{k: 'none', text: 'Nothing logged yet'}]},
  {name: 'Sniper 801', site: 'Made-up depot', seen: NOW - 6 * 86400000, why: 'Router is off too.', done: [{k: 'ticket', text: 'Service call #7 open in mHelp'}, {k: 'email', text: 'Customer emailed Tue'}]},
  {name: 'Spotter 802', site: '', seen: NOW - 5 * 3600000, why: '', done: [{k: 'restart', text: 'Recorder restarted from COS 9:01 AM'}]},
], ...over});
const CASE = {id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title: 'Made-up gate case', revision: 1, status: 'needs_input', stage: 'Waiting', progress: 5, created_at: '', updated_at: '', question: 'Which gate?'};

test('Home sorts what needs a person into your answer, could not fix, and down now; fixed work is off the list', () => {
  const home = managerHome({src: {board: board(), cases: [CASE], holidays: undefined, manager: undefined, fixHolds: undefined, desk: undefined, replies: undefined}, sd: sd()}, NOW);
  assert.deepEqual(home.counts, {you: 1, stuck: 2, down: 3, team: 0, all: 6, fixed: 2});
  assert.deepEqual(home.unread, []);
  assert.equal(home.downKnown, true);
  assert.equal(home.line, '6 things need a person today. COS fixed 2 cameras by itself overnight.');
  // Your answer: the investigation, with the same four steps its own screen shows, stopped at the request.
  const you = home.cards.find(c => c.group === 'you');
  assert.equal(you.title, 'Investigation needs your answer');
  assert.deepEqual(you.steps.map(s => [s.label, s.state]), [['Request', 'now'], ['Footage', 'todo'], ['Vision review', 'todo'], ['Your decision', 'todo']]);
  assert.deepEqual(you.primary.act, {kind: 'go', go: {view: 'investigations'}});
  // Could not fix: only field units COS says need a person. The one it is still working on and the shop unit are not here.
  const stuck = home.cards.filter(c => c.group === 'stuck');
  assert.deepEqual(stuck.map(c => c.title).sort(), ['RANGER 902', 'SPOTTER 901']);
  const s901 = stuck.find(c => c.title === 'SPOTTER 901');
  assert.deepEqual(s901.steps.map(s => [s.label, s.state]), [['Found', 'done'], ['COS restarted it', 'done'], ['Send a tech', 'now'], ['Recording', 'todo']]);
  assert.equal(s901.detail, 'COS restarted it. It is still not recording.');
  assert.equal(s901.todo, 'Send a tech to the recorder.');
  assert.equal(s901.tag, '3 nights in a row');
  assert.equal(s901.primary.label, 'Send a tech');
  assert.equal(s901.primary.act.kind, 'text');
  assert.match(s901.primary.act.text, /^SPOTTER 901 \(Made-up customer\): COS restarted it\. It is still not recording\. Send a tech to the recorder\.$/);
  assert.deepEqual(s901.second.act, {kind: 'unit', unit: 'SPOTTER 901'});
  const r902 = stuck.find(c => c.title === 'RANGER 902');
  assert.deepEqual(r902.steps.map(s => s.label), ['Found', 'COS checked again', 'Send to IT', 'Recording']);
  assert.equal(r902.primary.label, 'Send to IT');
  assert.deepEqual(home.working, ['SPOTTER 904']);
  assert.deepEqual(home.fixed, [{unit: 'SPOTTER 903', note: '2 cameras, after 2 nights'}]);
  // Down right now: the board's own units, longest first, each with what COS has logged.
  const down = home.cards.filter(c => c.group === 'down');
  assert.deepEqual(down.map(c => [c.title, c.pill]), [['Sniper 801', 'Down 6 days'], ['Spotter 802', 'Down 5 h'], ['Sniper 800', 'Down 31 min']]);
  assert.deepEqual(down[0].steps.map(s => [s.label, s.state]), [['Down', 'stop'], ['COS checked', 'done'], ['Service call open', 'done'], ['Back up', 'todo']]);
  assert.match(down[0].detail, /Router is off too\. \u2022 Service call #7 open in mHelp \u2022 Customer emailed Tue/);
  assert.equal(down[0].todo, 'A service call is open. Check it is on a route.');
  assert.deepEqual(down[1].steps.map(s => [s.label, s.state]), [['Down', 'stop'], ['COS restarted it', 'done'], ['Send a person', 'now'], ['Back up', 'todo']]);
  // "Nothing logged yet" is not printed as something COS did.
  assert.equal(down[2].detail, 'New this morning.');
  assert.deepEqual(down[2].primary.act, {kind: 'unit', unit: 'Sniper 800'});
});

test('a source that could not be read is named, and a missing or old board count is never "no unit down"', () => {
  const noBoard = managerHome({src: {board: null, cases: null}, sd: null}, NOW);
  assert.equal(noBoard.downKnown, false);
  assert.deepEqual(noBoard.unread.sort(), ['Investigations', 'SD card check']);
  assert.equal(noBoard.line, 'Nothing found so far.');
  assert.equal(noBoard.cards.filter(c => c.group === 'down').length, 0);
  const old = managerHome({src: {board: board({at: NOW - 21 * 60000}), cases: []}, sd: undefined}, NOW);
  assert.equal(old.downKnown, false);
  assert.equal(old.counts.down, 0);
  // A sign-in the SD check does not answer is "not offered", not "unread".
  assert.deepEqual(old.unread, []);
  // The board counted a unit it did not name: the number is still said.
  const more = managerHome({src: {board: board({down: 5}), cases: []}, sd: undefined}, NOW);
  assert.equal(more.counts.down, 5);
  assert.equal(more.cards.at(-1).title, '2 more units down on the board');
  const clear = managerHome({src: {board: board({down: 0, downUnits: []}), cases: []}, sd: {...sd(), cameras: [cam('SPOTTER 900', 1, 'green')]}}, NOW);
  assert.equal(clear.line, 'Nothing needs a person right now.');
  assert.equal(clear.counts.all, 0);
});

test('the words on the banner', () => {
  assert.equal(downFor(0, NOW), '');
  assert.equal(downFor(NOW - 59 * 60000, NOW), '59 MIN');
  assert.equal(downFor(NOW - 47 * 3600000, NOW), '47 H');
  assert.equal(downFor(NOW - 49 * 3600000, NOW), '2 DAYS');
  assert.equal(greeting('James Martin', NOW), 'Good morning, James.');
  assert.equal(greeting('', Date.parse('2026-12-31T20:00:00Z')), 'Good afternoon.');
  assert.equal(greeting('James', Date.parse('2027-01-01T01:00:00Z')), 'Good evening, James.');
  assert.equal(homeDay(NOW), 'Thursday, Dec 31');
});

test('the daily schedules: quiet through the day, a card at 4 PM for what is not crossed off, test accounts left out', () => {
  const src = {board: null, holidays: undefined, cases: undefined, manager: undefined, fixHolds: undefined, desk: undefined};
  const line = (id, done) => ({id, title: 'Line ' + id, detail: '', at: '', once: false, late: false, done, doneAt: ''});
  const day = [{id: 'v', name: 'Alex IT', test: false, kind: 'it', tasks: [], lines: [line('1', true), line('2', false)]}, {id: 's', name: 'Sam Shop', test: false, kind: 'shop', tasks: [], lines: [line('3', true)]},
    {id: 't', name: 'Test IT', test: true, kind: 'it', tasks: [], lines: [line('4', false)]}, {id: 'n', name: 'No Lines', test: false, kind: 'it', tasks: [], lines: []}];
  const mine = at => { const h = managerHome({src, sd: undefined, jobs: undefined, day}, Date.parse(at)); return {cards: h.cards.filter(c => c.id.startsWith('day:')), good: h.good.filter(c => c.id.startsWith('day:')).map(c => c.title)}; };
  const noon = mine('2027-01-04T18:00:00Z');
  assert.equal(noon.cards.length, 0);
  assert.deepEqual(noon.good, ['Alex: 1 of 2 crossed off today', 'Sam: 1 of 1 crossed off today']);
  const four = mine('2027-01-04T22:05:00Z');
  assert.deepEqual(four.cards.map(c => [c.title, c.primary.act.go]), [['Alex has 1 left on today\u2019s schedule', {workspace: 'Work Desk', section: 'day'}]]);
  assert.ok(managerHome({src, sd: undefined, jobs: undefined, day: null}).unread.includes('Daily schedules'));
  assert.ok(!managerHome({src, sd: undefined, jobs: undefined}).unread.includes('Daily schedules'));
});
