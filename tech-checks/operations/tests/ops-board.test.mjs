// The Operations board (28 Dec 2026): every piece of work today in four columns. Synthetic facts only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const out = await build({entryPoints: [new URL('../src/opsBoard.ts', import.meta.url).pathname], bundle: true, format: 'esm', write: false, platform: 'neutral', logLevel: 'silent'});
const {opsBoard} = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
const NOW = Date.parse('2026-12-28T16:00:00Z'); // 10:00 AM Central
const H = 36e5;
const tech = (id, name, extra = {}) => ({id, name, test: false, ready: true, inspection: {done: true, at: '2026-12-28T13:30:00Z', truck: true, trailer: 'not_taking'}, stockCheck: {state: 'done', at: null}, units: [], sims: [], stock: [], ...extra});
const job = (id, extra) => ({id, start: NOW + H, end: NOW + 2 * H, allDay: false, tech: 'Riley Fixture', site: 'Yard ' + id, customer: null, job: 'Service', stage: 'scheduled', what: 'Swap camera', place: null, ticket: '100' + id, ...extra});
const board = units => ({at: NOW, official: true, down: units.length, issues: 0, unknown: 0, up: 9, downUnits: units});
const col = (b, id) => b.cards.find(c => c.id === id)?.col;

test('mHelp jobs: the clock places them only as unconfirmed, and a past appointment is never finished', () => {
  const b = opsBoard({board: board([]), schedule: {day: '2026-12-28', readAt: NOW, lastAttemptAt: NOW, lastReason: null, jobs: [
    job('1'), job('2', {start: NOW - H, end: NOW + H}), job('3', {stage: 'done'}), job('4', {stage: 'return'}), job('5', {start: NOW - 3 * H, end: NOW - H}),
    job('6', {tech: null}), job('7', {stage: 'withdrawn'})]}}, NOW);
  assert.equal(col(b, 'wo:1001'), 'ready');
  assert.equal(col(b, 'wo:1002'), 'doing');
  assert.equal(b.cards.find(c => c.id === 'wo:1002').unverified, true);
  assert.equal(col(b, 'wo:1003'), 'doing', 'a COMPLETE job type without a read status is not Complete');
  assert.equal(col(b, 'wo:1004'), 'waiting');
  assert.equal(b.cards.find(c => c.id === 'wo:1005').late, true);
  assert.equal(b.cards.find(c => c.id === 'wo:1006').owner, 'Dispatch');
  assert.equal(col(b, 'wo:1007'), undefined);
  assert.equal(b.cols.done.length, 0);
});
test('mHelp ticket status decides the column when the schedule carries it', () => {
  const b = opsBoard({board: board([]), schedule: {day: '2026-12-28', readAt: NOW, lastAttemptAt: NOW, lastReason: null, jobs: [
    job('1', {ticketStatus: 'ready_ops'}), job('2', {ticketStatus: 'ready_billing'}), job('3', {ticketStatus: 'closed'}), job('4', {ticketStatus: 'cancelled'}),
    job('5', {start: NOW - H, end: NOW + H, ticketStatus: 'open'})]}}, NOW);
  const c = id => b.cards.find(x => x.id === id);
  assert.equal(c('wo:1001').col, 'waiting'); assert.equal(c('wo:1001').you, true);
  assert.equal(c('wo:1002').owner, 'Billing'); assert.equal(c('wo:1002').you, false);
  assert.equal(c('wo:1003').col, 'done');
  assert.equal(c('wo:1004'), undefined);
  assert.equal(c('wo:1005').col, 'doing'); assert.equal(c('wo:1005').unverified, false);
});
test('one work order is one card, and a down unit with that service call joins it', () => {
  const b = opsBoard({board: board([{name: 'Sniper 9', site: 'Yard', seen: NOW - H}]), done: {'Sniper 9': [{k: 'ticket', tone: 'open', text: 'Service call #1001 open in mHelp'}]},
    schedule: {day: '2026-12-28', readAt: NOW, lastAttemptAt: NOW, lastReason: null, jobs: [job('1'), job('1b', {ticket: '1001', start: NOW + 2 * H, end: NOW + 3 * H})]}}, NOW);
  assert.equal(b.cards.length, 1);
  assert.match(b.cards[0].title, /^Sniper 9 · Yard 1 · WO #1001$/);
  assert.deepEqual(b.cards[0].go, {unit: 'Sniper 9'});
});
test('an old schedule is named and its cards are marked', () => {
  const b = opsBoard({board: board([]), schedule: {day: '2026-12-28', readAt: NOW - 2 * H, lastAttemptAt: NOW, lastReason: null, jobs: [job('1')]}}, NOW);
  assert.equal(b.stale.length, 1);
  assert.equal(b.cards[0].stale, true);
});
test('a down unit goes by what COS already did for it', () => {
  const b = opsBoard({board: board([{name: 'Sniper 9', site: 'Yard', seen: NOW - 5 * H, why: 'Router off too: power or SIM'}, {name: 'Spotter 8', site: '', seen: NOW - H, power: 'solar'}, {name: 'Ranger 7', site: '', seen: 0}]),
    done: {'Spotter 8': [{k: 'ticket', tone: 'open', text: 'Service call #23172 open in mHelp'}], 'Ranger 7': [{k: 'email', tone: 'done', text: 'Customer emailed 9:52 AM'}]}}, NOW);
  const sniper = b.cards.find(c => c.id === 'down:Sniper 9');
  assert.equal(sniper.col, 'ready'); assert.equal(sniper.owner, 'IT'); assert.equal(sniper.late, true); assert.match(sniper.next, /power or SIM/);
  assert.equal(col(b, 'down:Spotter 8'), 'doing');
  assert.equal(b.cards.find(c => c.id === 'down:Spotter 8').owner, 'Service');
  assert.equal(col(b, 'down:Ranger 7'), 'waiting');
});
test('only decisions are marked for the manager', () => {
  const b = opsBoard({board: board([]), desk: {jobs: [
    {id: 'j1', tech: 'Victor Fixture', title: 'Fix SS 3', unit: '', status: 'open', helpOpen: {need_text: 'Which router?'}, today: null, missed: false, do_today: 'Swap it'},
    {id: 'j2', tech: 'Victor Fixture', title: 'Fix SS 4', unit: '', status: 'open', helpOpen: null, today: null, missed: false, do_today: 'Swap it'}],
    pos: [{id: 'p1', who: 'Victor Fixture', vendor: 'Home Depot', what: 'Cable', amount_limit: 40, status: 'asked'}]},
    cases: [{id: 'c1', title: 'Theft', status: 'needs_input', question: 'Which gate?'}, {id: 'c2', title: 'Box', status: 'running', stage: 'Pulling clips', progress: 40}]}, NOW);
  assert.deepEqual(b.cards.filter(c => c.you).map(c => c.id).sort(), ['case:c1', 'desk:j1', 'po:p1']);
  assert.equal(b.you, 3);
  assert.equal(col(b, 'desk:j2'), 'ready');
  assert.equal(b.cards.find(c => c.id === 'case:c2').owner, 'COS');
});
test('trucks and handoffs; test accounts never appear', () => {
  const m = {techs: [tech('a', 'Avery Fixture'), tech('r', 'Riley Fixture', {ready: false, inspection: {done: false, at: null, truck: false, trailer: 'not_done'}}), tech('t', 'Test Service', {test: true, ready: false})],
    exchanges: [{id: 'x1', state: 'awaiting_service', from: 'IT', to: 'Riley Fixture', at: new Date(NOW - 3 * H).toISOString(), items: ['Sniper 332']}, {id: 'x2', state: 'awaiting_service', from: 'IT', to: 'Test Service', at: null, items: ['Sniper 1']}],
    gaps: {late: [], returns: [{unit: 'Spotter 250', from: 'Riley Fixture', hours: 30}], noHandoff: [], selftest: null}};
  const b = opsBoard({board: board([]), manager: m}, NOW);
  assert.equal(col(b, 'truck:a'), 'done');
  assert.equal(col(b, 'truck:r'), 'ready');
  assert.equal(col(b, 'truck:t'), undefined);
  assert.equal(col(b, 'hand:x1'), 'waiting');
  assert.equal(b.cards.find(c => c.id === 'hand:x1').late, true);
  assert.equal(col(b, 'hand:x2'), undefined);
  assert.equal(col(b, 'ret:Spotter 250'), 'ready');
});
test('a source that could not be read is named, never taken as no work', () => {
  const b = opsBoard({board: null, schedule: null, desk: null, manager: null, cases: null, replies: null}, NOW);
  assert.equal(b.cards.length, 0);
  assert.equal(b.unread.length, 6);
  assert.equal(b.stale.length, 0);
});
test('late cards come first in their column', () => {
  const b = opsBoard({board: board([{name: 'A 1', site: '', seen: NOW - H}, {name: 'B 2', site: '', seen: NOW - 6 * H}])}, NOW);
  assert.deepEqual(b.cols.ready.map(c => c.id), ['down:B 2', 'down:A 1']);
});

test('110 V units wait for the customer\u2019s authorization; solar units go once IT has checked them', () => {
  const mod = {email: [{k: 'email', tone: 'done', text: 'Customer emailed 9:10 AM'}]};
  const b = opsBoard({board: board([
    {name: 'Sniper 2-344', site: 'Yard A', seen: NOW - H, power: '110'},
    {name: 'SPOTTER 222', site: 'Yard B', seen: NOW - 6 * H, power: '110'},
    {name: 'SOLARSPOTTER 049', site: 'Yard C', seen: NOW - H, power: 'solar'},
    {name: 'CAMV 013', site: 'Yard D', seen: NOW - H, power: 'unsure'},
    {name: 'SPOTTER 250', site: 'Yard E', seen: NOW - H, power: '110'}]),
    done: {'SPOTTER 222': mod.email, 'SPOTTER 250': [{k: 'ticket', tone: 'warn', text: 'Service call open #12345'}]}}, NOW);
  const card = id => b.cards.find(c => c.id === 'down:' + id);
  assert.equal(card('Sniper 2-344').col, 'ready');
  assert.match(card('Sniper 2-344').next, /No tech until the customer authorizes/);
  assert.equal(card('SPOTTER 222').col, 'waiting');
  assert.equal(card('SPOTTER 222').owner, 'Customer');
  assert.equal(card('SPOTTER 222').tag, 'Waiting on customer authorization');
  assert.equal(card('SPOTTER 222').late, true, 'down over 4 hours');
  assert.match(card('SOLARSPOTTER 049').next, /no customer OK needed/);
  assert.equal(card('SOLARSPOTTER 049').tag, undefined);
  assert.match(card('CAMV 013').next, /110 V and solar stands/, 'not sure counts as 110 V');
  assert.equal(card('SPOTTER 250').col, 'waiting', 'an open ticket is not the customer\u2019s approval');
  assert.equal(card('SPOTTER 250').tag, 'Waiting on customer authorization');
  assert.match(card('SPOTTER 250').next, /not the customer\u2019s approval/);
  assert.match(card('SPOTTER 222').next, /follow up with the customer/, '4 hours asks for a follow-up');
  assert.doesNotMatch(card('SPOTTER 222').next, /dispatch|route now/i);
});

test('power comes from the unit and the stands at its site', async () => {
  const {powerOf} = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  assert.equal(powerOf('HELIOS 017'), 'solar');
  assert.equal(powerOf('SOLARSPOTTER 049', ['Stand']), 'solar');
  assert.equal(powerOf('RANGER 007'), 'solar');
  assert.equal(powerOf('Sniper 2-344'), '110');
  assert.equal(powerOf('SPOTTER 222', ['Solar Stand 72']), 'solar');
  assert.equal(powerOf('SPOTTER 222', ['Stand', 'Solar Pole 72']), 'unsure');
  assert.equal(powerOf('CAMV 013', ['Stand']), '110');
});

test('a 110 V unit joined to today\u2019s work order holds the job until the customer approves', () => {
  const b = opsBoard({board: board([{name: 'SPOTTER 222', site: 'Yard', seen: NOW - H, power: '110'}, {name: 'HELIOS 017', site: 'Field', seen: NOW - H, power: 'solar'}]),
    done: {'SPOTTER 222': [{k: 'ticket', tone: 'open', text: 'Service call #4001 open in mHelp'}], 'HELIOS 017': [{k: 'ticket', tone: 'open', text: 'Service call #4002 open in mHelp'}]},
    schedule: {day: '2026-12-28', readAt: NOW, lastAttemptAt: NOW, lastReason: null, jobs: [job('a', {ticket: '4001', ticketStatus: 'open'}), job('b', {ticket: '4002', ticketStatus: 'open'})]}}, NOW);
  const wo = b.cards.find(c => c.id === 'wo:4001');
  assert.equal(wo.col, 'waiting'); assert.equal(wo.tag, 'Waiting on customer authorization'); assert.match(wo.next, /Do not send the tech/);
  assert.equal(b.cards.find(c => c.id === 'wo:4002').col, 'ready', 'solar goes ahead');
  assert.equal(b.cards.filter(c => c.id.startsWith('down:')).length, 0);
});

test('a recorded customer approval on the exact work order releases the hold', () => {
  const ticket = {k: 'ticket', tone: 'open', text: 'Service call #4001 open in mHelp', wo: '4001'};
  const ok = {k: 'approved', tone: 'done', wo: '4001', text: 'Customer approved WO #4001 \u00b7 Sample Contact \u00b7 Dec 28 by email'};
  const other = {k: 'approved', tone: 'done', wo: '9999', text: 'Customer approved WO #9999'};
  const b = opsBoard({board: board([{name: 'SPOTTER 222', site: 'Yard', seen: NOW - H, power: '110'}, {name: 'SPOTTER 223', site: 'Yard', seen: NOW - H, power: '110'}]),
    done: {'SPOTTER 222': [ticket, ok], 'SPOTTER 223': [{...ticket, text: 'Service call #4002 open in mHelp', wo: '4002'}, other]}}, NOW);
  const yes = b.cards.find(c => c.id === 'down:SPOTTER 222'), no = b.cards.find(c => c.id === 'down:SPOTTER 223');
  assert.equal(yes.col, 'doing'); assert.equal(yes.tag, undefined); assert.match(yes.next, /Sample Contact.*Put it on a route/);
  assert.equal(no.col, 'waiting', 'an approval on another work order does not count'); assert.match(no.next, /Customer approval/);
  const wo = opsBoard({board: board([{name: 'SPOTTER 222', site: 'Yard', seen: NOW - H, power: '110'}]), done: {'SPOTTER 222': [ticket, ok]},
    schedule: {day: '2026-12-28', readAt: NOW, lastAttemptAt: NOW, lastReason: null, jobs: [job('a', {ticket: '4001', ticketStatus: 'open'})]}}, NOW);
  assert.equal(wo.cards.find(c => c.id === 'wo:4001').col, 'ready', 'the approved job goes ahead');
});
