// My day for IT (1 Jan 2027): the list itself (src/itDay.ts) and its read (src/fieldJobs.ts readItShop).
// Every name and number here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {IT_GROUPS, itDay} from '../src/itDay.ts';
import {readItShop} from '../src/fieldJobs.ts';

const now = Date.parse('2026-10-06T18:00:00Z'); // Tue 1:00 PM Central
const ago = h => new Date(now - h * 3600e3).toISOString();
const shop = (over = {}) => ({
  takeIn: [
    {id: 'r1', what: 'Solar Spotter 059', from: 'Alonzo Parker', when: 'Mon 4:16 PM', days: 1, swap: 'Swapped in Solar Spotter 052', note: 'Cameras did not upgrade in the field', review: false},
    {id: 'r2', what: 'Sniper 322', from: 'Josh Mireles', when: 'Fri 2:51 PM', days: 4, swap: '', note: '', review: true},
  ],
  unsigned: [{what: 'Spotter 250', to: 'Alonzo Parker', when: '9:05 AM', days: 0, why: 'for the truck'}],
  differences: [{what: 'Sniper 329', to: 'Josh Mireles', when: 'Mon 10:12 AM'}],
  trucks: [{tech: 'Josh Mireles', type: 'Solar Spotter', why: 'the last one was used on a job', ready: 0}, {tech: 'Alonzo Parker', type: 'Sniper', why: 'that spot on the truck is empty', ready: 2}],
  shelf: [{family: 'Sniper', ready: 2}, {family: 'Spotter', ready: 1}, {family: 'Solar Spotter', ready: 0}, {family: 'Ranger', ready: 3}],
  shelfLow: [{family: 'Spotter', ready: 1, want: 2}, {family: 'Solar Spotter', ready: 0, want: 2}],
  notReady: [{what: 'Spotter 253', needs: 'SD cards', note: 'Cams 1, 3 need SD cards', when: 'Mon 10:40 AM'}],
  repairs: [{what: 'Ranger 014', problem: 'No power at the PoE switch', from: 'Josh Mireles', when: 'Sep 25, 3:10 PM', days: 11}],
  asks: [{id: 'a1', job: 'j1', text: 'Need a 72 inch pole and two clamps', tech: 'Alonzo Parker', site: 'Duke Rock Creek', ticket: '23102', when: '11:20 AM'}],
  ...over,
});
const job = (id, over = {}) => ({id, tech_id: 't1', tech: 'Victor Garcia', title: 'Job ' + id, problem: 'Problem ' + id, do_today: 'Do ' + id, unit: '', status: 'open', created_at: ago(30), closed_at: null,
  last: null, today: null, missed: false, carried: false, helpOpen: null, ...over});
const cam = (unit, n, verdict, over = {}) => ({id: n, unit, camera: unit + ' / Cam ' + n, placement: 'FIELD', customer: 'Fixture Site', verdict, reason: '', todo: null, checkedAt: ago(8), attempts: 1, totalMb: null, freeMb: null,
  coverSeconds: 0, eventCount: 0, motionCount: 0, firstAt: null, lastAt: null, sevenDay: null, daysHeld: null, oldestAt: null, nights: 1, ...over});
const sd = () => ({day: '2026-10-05', checkedAt: ago(8), mailed: true, counts: {}, followups: true, scheduled: [], schedule: null, cards: null, cameras: [
  cam('SPOTTER 021', 1, 'red', {nights: 3, todo: 'Send a tech to the recorder.', fix: {state: 'physical', note: null, why: 'COS restarted the recorder. It is still not recording.', restartedAt: ago(6), at: ago(6)}}),
  cam('SPOTTER 023', 1, 'red', {nights: 2, fix: {state: 'fixed', note: 'COS restarted it and it records again.', why: null, restartedAt: ago(6), at: ago(6)}}),
  cam('SPOTTER 010', 1, 'green'),
]});

test('what the shop has waiting is sorted into Not closed out, Take in and Send out, each with one thing to do', () => {
  const day = itDay({shop: shop(), jobs: [], sd: undefined}, now);
  assert.deepEqual(day.unread, []);
  assert.deepEqual(day.counts, {late: 1, in: 3, out: 6, cams: 0, james: 0, all: 10});
  const by = id => day.cards.find(c => c.id === id);
  // A handoff signed with a difference is left over until IT settles it.
  assert.equal(by('diff:0').group, 'late');
  assert.match(by('diff:0').title, /^Josh signed for Sniper 329 with a difference$/);
  // A return: who sent it, what it swapped for, what the tech wrote, and the one thing to do.
  assert.equal(by('in:r1').title, 'Solar Spotter 059 from Alonzo');
  assert.equal(by('in:r1').detail, 'Swapped in Solar Spotter 052 \u00b7 Alonzo wrote: "Cameras did not upgrade in the field"');
  assert.equal(by('in:r1').primary.label, 'Check it in');
  assert.equal(by('in:r1').late, false);
  // Four days waiting is marked, and a number that did not match says to read the plate first.
  assert.equal(by('in:r2').late, true);
  assert.equal(by('in:r2').tag, 'Waiting 4 days');
  assert.match(by('in:r2').todo, /Read the plate/);
  assert.equal(by('repair:0').late, true);
  // Send out: the ask, a truck with nothing ready on the shelf, a truck with one ready, the shelf, a unit waiting on a part.
  assert.equal(by('ask:a1').detail, '"Need a 72 inch pole and two clamps"');
  assert.equal(by('truck:0').title, 'Josh needs a Solar Spotter');
  assert.equal(by('truck:0').primary.act.kind, 'shelf');
  assert.equal(by('truck:1').primary.label, 'Check one out');
  assert.equal(by('shelf:Solar Spotter').todo, 'Test 2 more onto the shelf.');
  assert.equal(by('wait:0').detail, 'Needs: SD cards \u00b7 "Cams 1, 3 need SD cards"');
  // A handoff not signed yet is the tech's to do, so it is only "good to know" here.
  assert.deepEqual(day.good, [{id: 'unsigned:0', title: 'Alonzo has not signed for Spotter 250', detail: 'sent 9:05 AM \u00b7 for the truck'}]);
  assert.equal(day.line, '10 things need you today. 3 are left over.');
  assert.deepEqual(day.shelf.map(s => s.family), ['Sniper', 'Spotter', 'Solar Spotter', 'Ranger']);
  // Green = as many ready as the shelf wants: never fewer than 2, and the server's own count when it sends one.
  assert.deepEqual(day.shelf.map(s => s.ok), [true, false, false, true]);
  assert.deepEqual(itDay({shop: shop({shelfWant: 3})}, now).shelf.map(s => s.ok), [false, false, false, true]);
  assert.deepEqual(itDay({shop: shop({shelfWant: 0})}, now).shelf.map(s => s.ok), [true, false, false, true]);
  // Every card names a tool that already does the work; none writes anything.
  for (const c of day.cards) assert.ok(c.primary && ['unit', 'techcheck', 'shelf', 'work'].includes(c.primary.act.kind), c.id);
});

test('jobs from James: no report for the last workday is left over, a report today is good to know', () => {
  const day = itDay({shop: undefined, sd: undefined, jobs: [
    job('a', {unit: 'SNIPER 227', carried: true}),
    job('b', {missed: true, last: {help_answer: 'Swap the cable first.'}}),
    job('c', {today: {result: 'not_done', left_text: 'waiting on the part'}}),
    job('d', {status: 'done', closed_at: ago(2)}),
    job('e', {status: 'done', closed_at: ago(40)}),
    job('f', {status: 'cancelled'}),
  ]}, now);
  assert.deepEqual(day.counts, {late: 1, in: 0, out: 0, cams: 0, james: 1, all: 2});
  const late = day.cards.find(c => c.id === 'job:b'), open = day.cards.find(c => c.id === 'job:a');
  assert.equal(late.group, 'late'); assert.equal(late.pill, 'No report sent');
  assert.match(late.detail, /James answered: "Swap the cable first\."/);
  assert.equal(open.group, 'james'); assert.equal(open.pill, 'Carried over'); assert.equal(open.todo, 'Do a');
  assert.deepEqual(open.second, {label: 'Open unit', act: {kind: 'unit', unit: 'SNIPER 227'}});
  assert.deepEqual(day.good.map(g => g.title), ['Reported today: Job c', 'Finished today: Job d']);
  assert.equal(day.line, '2 things need you today. 1 is left over.');
});

test('cameras: only the units COS tried and could not fix, the same ones as the Owner\u2019s Could not fix', () => {
  const day = itDay({shop: undefined, jobs: undefined, sd: sd()}, now);
  assert.deepEqual(day.cards.map(c => [c.id, c.group, c.pill]), [['cam:SPOTTER 021', 'cams', 'Not recording']]);
  assert.equal(day.cards[0].todo, 'Send a tech to the recorder.');
  assert.equal(day.cards[0].detail, 'COS restarted the recorder. It is still not recording.');
  assert.deepEqual(day.cards[0].primary, {label: 'Open unit', act: {kind: 'unit', unit: 'SPOTTER 021'}});
  assert.equal(day.sdDay, '2026-10-05');
});

test('a list that could not be read is named; one that is not there is simply left out', () => {
  const broken = itDay({shop: null, jobs: null, sd: null}, now);
  assert.deepEqual(broken.unread, ['What the shop has waiting (returns, handoffs, the shelf)', 'Your jobs from James', 'SD card check']);
  assert.equal(broken.line, 'Nothing found so far.');
  assert.equal(broken.shelf, null);
  const absent = itDay({shop: undefined, jobs: undefined, sd: undefined}, now);
  assert.deepEqual(absent.unread, []);
  assert.equal(absent.line, 'Nothing is waiting on you right now.');
  assert.deepEqual(IT_GROUPS.map(g => g.key), ['late', 'in', 'out', 'cams', 'james']);
});

test('the read: an answer is the list, a failed read is null, an older server or another sign-in is "not there"', async () => {
  const answer = (status, body) => async (url, init) => {
    assert.equal(url, 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-field-jobs');
    assert.deepEqual(JSON.parse(init.body), {action: 'it_day'});
    assert.equal(init.headers.Authorization, 'Bearer made-up');
    return {ok: status === 200, status, json: async () => body};
  };
  assert.deepEqual(await readItShop(answer(200, {ok: true, it: shop()}), 'made-up'), shop());
  assert.equal(await readItShop(answer(200, {ok: true, it: {}}), 'made-up'), null);
  for (const status of [400, 401, 403, 404]) assert.equal(await readItShop(answer(status, {ok: false, error: 'no'}), 'made-up'), undefined, String(status));
  for (const status of [500, 503]) assert.equal(await readItShop(answer(status, {ok: false, error: 'down'}), 'made-up'), null, String(status));
  assert.equal(await readItShop(async () => { throw new Error('offline'); }, 'made-up'), null);
});

test('the screen only reads: no write call, nothing kept in the browser, and it is an IT screen', () => {
  const read = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
  const screen = read('ItDay.tsx'), list = read('itDay.ts');
  assert.doesNotMatch(screen + list, /localStorage|sessionStorage|indexedDB|document\.cookie/);
  assert.doesNotMatch(screen + list, /api\.(?:post|put|patch|delete)\(|method:\s*'(?:POST|PUT|PATCH|DELETE)'/);
  // The three reads it makes, each through the client its own tool uses.
  assert.match(screen, /readItShop\(\)/); assert.match(screen, /readDeskJobs\(\)/); assert.match(screen, /readSdCards\(\)/);
  const app = read('App.tsx');
  // Home is an IT screen only for an IT sign-in, where it is My day; the Owner's Home is the manager view as before.
  assert.equal(app.split("active==='Home'?(dailyOnly?<ItDay name={session?.name} navigate={navigate}/>:<ManagerHome owner={session?.role==='Owner'} name={session?.name} navigate={navigate}/>)").length - 1, 1);
  assert.equal(app.split("(dailyOnly?['Home',...IT_DAILY_WORKSPACES]:baseFleetWorkspaces)").length - 1, 1);
});
