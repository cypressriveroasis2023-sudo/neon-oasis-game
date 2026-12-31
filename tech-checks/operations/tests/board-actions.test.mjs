// What COS has already done for a down unit (James, 28 Dec 2026): pure lines from the cos-down-alerts answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {parseActions, unitDone, ticketKind, approvalFor} from '../src/cosBoard/boardActions.ts';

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
  assert.deepEqual(lines.map(l => [l.k, l.tone]), [['email', 'done'], ['email-more', 'done'], ['noticket', 'info']]);
  assert.match(lines[0].text, /^Customer emailed \S+ · by jmartin$/);
  assert.match(lines[1].text, /^Follow-up sent 12-28T22:44 · by jmartin$/);
  assert.match(lines[2].text, /^No open mHelp ticket · checked/);
});

// James, 31 Dec 2026: Sniper 227 was emailed from Gmail on 28 Dec, followed up on 29 and 30 Dec, and AT&T sent only an
// automatic reply. The card lists every one of them, and says nobody has answered yet.
test('emails seen in the connected mailbox show, with the follow-ups and the automatic reply', () => {
  const mail = parseActions({emails: [
    {kind: 'gmail_first', unit: 'Sniper 227', at: '2026-12-28T15:00:00Z', to: 2, by: 'jmartin'},
    {kind: 'gmail_follow', unit: 'Sniper 227', at: '2026-12-29T14:01:00Z', to: 3, by: 'jmartin'},
    {kind: 'gmail_auto', unit: 'Sniper 227', at: '2026-12-29T14:02:00Z', by: 'exo.att.com'},
    {kind: 'gmail_follow', unit: 'SNIPER 227', at: '2026-12-30T16:18:00Z', to: 3, by: 'vgarcia'},
  ], tickets: [], ticketsKnown: false});
  const lines = unitDone({actions: mail, unit: 'Sniper 227', since: Date.parse('2026-12-25T02:45:00Z'), now: NOW, fmt});
  assert.deepEqual(lines.map(l => l.k), ['email', 'email-more', 'email-more', 'auto-reply']);
  assert.match(lines[0].text, /^Customer emailed 12-28T15:00 · by jmartin · from Gmail$/);
  assert.match(lines[2].text, /^Follow-up sent 12-30T16:18 · by vgarcia · from Gmail$/);
  assert.match(lines[3].text, /automatic reply .* nobody has answered/);
  const answered = parseActions({emails: [...mail.emails.map(e => ({...e, at: new Date(e.at).toISOString()})),
    {kind: 'gmail_reply', unit: 'Sniper 227', at: '2026-12-30T18:00:00Z', by: 'att.com'}], tickets: []});
  const withReply = unitDone({actions: answered, unit: 'Sniper 227', since: Date.parse('2026-12-25T02:45:00Z'), now: NOW, fmt});
  assert.equal(withReply.at(-1).k, 'reply');
  assert.equal(withReply.at(-1).tone, 'warn');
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

test('a customer approval shows only under the work order it was recorded for', async () => {
  const parse = parseActions, done = unitDone;
  const acts = parse({emails: [], tickets: [{product: '1001', number: '4001', status: 'Open', type: '*SERVICE CALL*'}], ticketChecked: {},
    approvals: [{id: 7, workOrder: '4001', unit: 'SPOTTER 222', contact: 'Sample Contact', on: '2026-12-28', how: 'call', note: 'Called 9:10, approved.', by: 'Synthetic Manager', at: '2026-12-28T15:10:00Z'},
      {id: 8, workOrder: 'bad', contact: 'x', on: '2026-12-28'}]});
  assert.equal(acts.approvals.length, 1, 'a malformed approval is dropped');
  const lines = done({actions: acts, pid: '1001', unit: 'SPOTTER 222', fmt: () => 'then'});
  const a = lines.find(l => l.k === 'approved');
  assert.match(a.text, /Customer approved WO #4001 · Sample Contact · Dec 28 by phone call · recorded by Synthetic Manager/);
  assert.equal(a.wo, '4001'); assert.equal(a.id, 7);
  assert.equal(approvalFor(acts, '#4001').id, 7); assert.equal(approvalFor(acts, '4002'), null);
});

test('an approval counts only for the outage it was given for, never a prior one', () => {
  const at = Date.parse('2026-12-20T15:10:00Z');
  const acts = parseActions({emails: [], tickets: [{product: '1001', number: '4001', status: 'Open', type: '*SERVICE CALL*'}], ticketChecked: {},
    approvals: [{id: 9, workOrder: '4001', contact: 'Sample Contact', on: '2026-12-20', how: 'email', note: 'Yes, send a tech.', at: new Date(at).toISOString(), since: '2026-12-20T13:00:00Z'}]});
  // Same outage (down since 20 Dec 7 AM CT): it counts.
  assert.equal(approvalFor(acts, '4001', Date.parse('2026-12-20T13:00:00Z')).id, 9);
  // The unit came back and went down again on 28 Dec: the 20 Dec approval does not cover it, and the card says so.
  const now = Date.parse('2026-12-28T14:00:00Z');
  assert.equal(approvalFor(acts, '4001', now), null);
  const lines = unitDone({actions: acts, pid: '1001', unit: 'SPOTTER 222', since: now, fmt: () => 'then'});
  assert.equal(lines.some(l => l.k === 'approved'), false);
  assert.match(lines.find(l => l.k === 'approval-old').text, /from Dec 20 was for an earlier outage\. It does not cover this one/);
  // Recorded after the outage began but given for a different outage start: not counted either.
  const other = parseActions({emails: [], tickets: [], ticketChecked: {}, approvals: [{id: 10, workOrder: '4001', contact: 'Sample Contact', on: '2026-12-28',
    how: 'call', note: 'Called, approved.', at: '2026-12-28T16:00:00Z', since: '2026-12-27T13:00:00Z'}]});
  assert.equal(approvalFor(other, '4001', now), null);
});
