// What COS has already done for a down unit (James, 28 Dec 2026): pure lines from the cos-down-alerts answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseActions, unitDone, ticketKind} from '../src/cosBoard/boardActions.ts';

const NOW = Date.parse('2026-12-28T23:00:00Z');
const fmt = t => new Date(t).toISOString().slice(5, 16);
const raw = {
  emails: [
    {kind: 'customer_email', product: '2303198', unit: 'Sniper 2-347', at: '2026-12-28T22:44:10Z', to: 1, by: 'jmartin'},
    {kind: 'customer_email', product: '2303198', unit: 'Sniper 2-347', at: '2026-12-28T15:52:29Z', to: 1, by: 'jmartin'},
    {kind: 'customer_email', product: '1808476', unit: 'Sniper 302', at: '2026-12-24T21:39:32Z', to: 1, by: 'jmartin'},
    {kind: 'customer_email', product: 'bad', unit: '', at: 'nope'},
  ],
  tickets: [
    {product: '1808476', number: '23172', status: 'Open', type: '*SERVICE CALL*', created: '2026-12-28T14:00:00Z', scheduled: null},
    {product: '1808476', number: '23001', status: 'Open', type: '*SERVICE CALL COMPLETE*', created: '2026-12-20T14:00:00Z'},
    {product: '2303198', number: '22900', status: 'Closed', type: '*SERVICE CALL*', created: '2026-12-20T14:00:00Z'},
  ],
  ticketsKnown: true,
  ticketChecked: {'2303198': '2026-12-28T20:10:00Z'},
};

test('parseActions keeps good rows and drops closed and COMPLETE tickets', () => {
  const a = parseActions(raw);
  assert.equal(a.emails.length, 3);
  assert.deepEqual(a.tickets.map(t => t.number), ['23172']);
  assert.ok(a.checked['2303198']);
  assert.equal(parseActions(null), null);
  assert.equal(parseActions([]), null);
});

test('a unit emailed twice today, with its tickets read and none open', () => {
  const lines = unitDone({actions: parseActions(raw), pid: '2303198', unit: 'Sniper 2 347', since: Date.parse('2026-12-28T10:30:00Z'), now: NOW, fmt});
  assert.deepEqual(lines.map(l => [l.k, l.tone]), [['email', 'done'], ['noticket', 'info']]);
  assert.match(lines[0].text, /^Customer emailed 12-28T22:44 · by jmartin · 2 emails in 14 days$/);
  assert.match(lines[1].text, /^No open mHelp ticket · checked/);
});

test('an open service call comes first; an email before this outage says so', () => {
  const lines = unitDone({actions: parseActions(raw), pid: '1808476', unit: 'Sniper 302', since: Date.parse('2026-12-27T10:00:00Z'), now: NOW, fmt});
  assert.equal(lines[0].k, 'ticket');
  assert.equal(lines[0].tone, 'open');
  assert.match(lines[0].text, /^Service call #23172 open in mHelp · opened /);
  const mail = lines.find(l => l.k === 'email');
  assert.equal(mail.tone, 'info');
  assert.match(mail.text, /before this outage/);
});

test('a restart from COS counts; nothing done says so plainly', () => {
  const a = parseActions({emails: [], tickets: [], ticketsKnown: true, ticketChecked: {}});
  const r = [{kind: 'router', unit: 'SNIPER 227', at: Date.parse('2026-12-28T20:00:00Z'), sent: true, by: 'jmartin@x'}];
  const one = unitDone({actions: a, restarts: r, pid: '1111', unit: 'Sniper 227', now: NOW, fmt});
  assert.deepEqual(one.map(l => l.k), ['restart']);
  assert.match(one[0].text, /^Router restarted from COS .* · by jmartin$/);
  const none = unitDone({actions: a, pid: '2222', unit: 'Sniper 999', now: NOW, fmt});
  assert.equal(none[0].tone, 'none');
  assert.equal(none[0].text, 'Nothing logged yet: no customer email, no service call, no restart from COS');
});

test('no actions answer means no lines (never claims nothing was done)', () => {
  assert.deepEqual(unitDone({actions: null, pid: '1', unit: 'X'}), []);
  assert.equal(ticketKind('*SERVICE CALL*'), 'Service call');
  assert.equal(ticketKind(''), 'Ticket');
});
