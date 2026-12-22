import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {classify, customerDownMail, forMode, inCustomerWindow, rawEmail, readConfig, routeFor, splitEmails, unitKeyOf, assertClean, IT, JAMES, DRY_RUN_TO}
  from '../../supabase/functions/cos-down-unit-email/rules.ts';
import {runOnce, probeUnit} from '../../supabase/functions/cos-down-unit-email/run.ts';
import {createDownEmailHandler} from '../../supabase/functions/cos-down-unit-email/index.ts';
import {createRosterHandler} from '../../supabase/functions/cos-down-unit-roster/index.ts';

// Down-unit emails (James, 3 Dec 2026). Fixtures only: TEST-NET addresses (192.0.2.x), example.com mail, made-up sites.
const item = (productId, label, category, customerId, street, extra = {}) => ({productId, label, category, placement: 'FIELD', lifecycle: 'UNFLAGGED',
  customerId, customer: extra.customer || 'Customer ' + customerId, street, city: 'Houston', zip: '77000', ...extra});

test('unit keys match between mHelp and Tech Check names', () => {
  for (const [a, b] of [['Sniper 2-344', 'SNIPER 2 344'], ['Sniper 4-100', 'SNIPER 4 100'], ['Sniper 302', 'SNIPER 302'], ['SNIPER 317 ES', 'SNIPER 317'],
    ['Spotter 230HDC2', 'SPOTTER 230'], ['Spotter 235HDC4S', 'SPOTTER235'], ['Spotter 302  -  HDC4', 'SPOTTER 302'], ['CAMV 008', 'CAMV 008'],
    ['Solar Spotter 002', 'SOLARSPOTTER 002'], ['SOLAR SPOTTER 017', 'SOLAR SPOTTER 017'], ['Spotter 028 (Solar Compatible)', 'SPOTTER 028']])
    assert.equal(unitKeyOf(a), unitKeyOf(b), a + ' vs ' + b);
  assert.notEqual(unitKeyOf('Sniper 2-344'), unitKeyOf('Sniper 344'));
  assert.notEqual(unitKeyOf('Solar Spotter 023'), unitKeyOf('Spotter 023 (Solar Compatible)'));
  assert.equal(unitKeyOf('Stand 12'), null);
});

test('110 or solar from the equipment at the same customer site (design 1.3)', () => {
  const items = [
    item('1', 'Sniper 302', 'Sniper ES', 'A', '1 Main'), item('2', 'ST 012', 'Stand', 'A', '1 Main'),                       // 110 V stand
    item('3', 'Spotter 201', 'Spotter HDC2', 'B', '2 Oak'), item('4', 'SS72 1', 'Solar Stand 72', 'B', '2 Oak'),              // solar stand, enough
    ...['180', '184', '285', '286', '293'].map((n, k) => item('5' + k, 'Spotter ' + n, 'Spotter HDC2', 'C', '3 Elm')), item('6', 'SS72 2', 'Solar Stand 72', 'C', '3 Elm'),
    item('7', 'Sniper 168', 'Sniper 2', 'D', '4 Pine'),                                                                         // nothing listed
    item('8', 'Solar Spotter 002', 'Solar Spotter', 'D', '4 Pine'),
    item('9', 'Spotter 260HD', 'Spotter HD', 'E', '5 Ash'), item('10', 'ST 1', 'Stand', 'E', '5 Ash'), item('11', 'SP72', 'Solar Pole 72', 'E', '5 Ash'),
    item('12', 'Spotter 264', 'Spotter HDC2', 'A', '9 Other'),                                                                  // same customer, other site
    item('13', 'SS72 9', 'Solar Stand 72', 'A', '9 Other', {placement: 'SHOP'}),                                                // shop gear doesn't count
  ];
  const c = classify(items, []);
  assert.equal(c.get('1').cls, '110');
  assert.equal(c.get('3').cls, 'solar');
  for (let k = 0; k < 5; k++) assert.equal(c.get('5' + k).cls, 'ambiguous');
  assert.equal(c.get('7').cls, '110_presumed');
  assert.equal(c.get('8').cls, 'solar');
  assert.equal(c.get('9').cls, 'ambiguous');
  assert.equal(c.get('12').cls, '110_presumed');
  assert.equal(c.has('2'), false);
  // An open ticket naming a solar stand (even one still in the shop) for the customer makes a 110 unit ambiguous.
  const solarInShop = item('15', 'SS72 4', 'Solar Stand 72', 'D', '4 Pine', {placement: 'SHOP'});
  assert.equal(classify([item('7', 'Sniper 168', 'Sniper 2', 'D', '4 Pine'), solarInShop], []).get('7').cls, '110_presumed');
  const withTicket = classify([item('7', 'Sniper 168', 'Sniper 2', 'D', '4 Pine'), solarInShop],
    [{equipmentId: '15', number: '1', status: 'Open', type: 'Delivery', created: '2026-12-01', scheduled: null}]);
  assert.equal(withTicket.get('7').cls, 'ambiguous');
  assert.match(withTicket.get('7').why, /open ticket/);
  assert.equal(classify([item('7', 'Sniper 168', 'Sniper 2', 'D', '4 Pine'), solarInShop],
    [{equipmentId: '15', number: '1', status: 'Closed', type: 'Delivery', created: '2026-12-01', scheduled: null}]).get('7').cls, '110_presumed');
  // James's overrides win.
  assert.equal(classify(items, [], {'SNIPER:168': 'solar'}).get('7').cls, 'solar');
});

test('who gets the email', () => {
  const cfg = readConfig({mode: 'live'});
  assert.deepEqual(routeFor('solar', 'X', ['a@example.com'], cfg), {group: 'internal', to: [IT], cc: [], bcc: [JAMES], label: 'SOLAR DOWN'});
  assert.equal(routeFor('ambiguous', 'X', ['a@example.com'], cfg).group, 'internal');
  const r = routeFor('110_presumed', 'Bastrop Builder', ['a@example.com, b@example.com'], cfg);
  assert.deepEqual([r.group, r.to, r.cc, r.bcc], ['customer', ['a@example.com', 'b@example.com'], [IT], []]);
  assert.equal(routeFor('110', 'X', [null, 'not an address'], cfg).label, 'NO CUSTOMER EMAIL on file');
  // AT&T: never the shared card addresses; only the one person James named, set in config at apply time.
  const att = routeFor('110_presumed', 'AT&T', ['shared1@example.com, shared2@example.com'], cfg);
  assert.deepEqual([att.group, att.to, att.bcc], ['internal', [IT], [JAMES]]);
  const att2 = routeFor('110_presumed', 'AT&T Field Ops', ['shared1@example.com'], readConfig({mode: 'live', att_contact: 'clerk@example.com'}));
  assert.deepEqual([att2.group, att2.to, att2.cc], ['customer', ['clerk@example.com'], [IT]]);
  assert.deepEqual(splitEmails(['x@example.com;  y@example.com', 'x@example.com']), ['x@example.com', 'y@example.com']);
});

test('customer send hours: 7 AM to 7 PM Central, weekends included', () => {
  const cfg = readConfig({});
  assert.equal(inCustomerWindow(new Date('2026-12-05T13:00:00Z'), cfg), true);   // Sat 7:00 AM CST
  assert.equal(inCustomerWindow(new Date('2026-12-05T12:59:00Z'), cfg), false);  // 6:59 AM
  assert.equal(inCustomerWindow(new Date('2026-12-06T00:59:00Z'), cfg), true);   // Sat 6:59 PM
  assert.equal(inCustomerWindow(new Date('2026-12-06T01:00:00Z'), cfg), false);  // 7:00 PM
});

test('config: unknown mode is off; bad values fall back', () => {
  assert.equal(readConfig({mode: 'LIVE'}).mode, 'off');
  assert.equal(readConfig(null).mode, 'off');
  const c = readConfig({mode: 'dry_run', recheck_minutes: 0, ports: ['x'], att_contact: 'nope', office_phone: '<script>'});
  assert.deepEqual([c.mode, c.recheck_minutes, c.ports, c.att_contact, c.office_phone], ['dry_run', 5, [443, 80], null, null]);
});

const facts = (over = {}) => ({unit: 'Sniper 302', category: 'Sniper ES', productId: '1', customer: 'Golf Test', site: '1 Main St', city: 'Houston', cls: '110',
  why: '110 V stand', since: new Date('2026-12-03T19:00:00Z'), confirmedAt: new Date('2026-12-03T19:06:00Z'), checks: [], contactName: 'Pat', recorder: false,
  tickets: {known: true, hold: null, open: []}, ...over});

test('emails: no IP or long numbers, one signature, dry run goes to James only', () => {
  const cfg = readConfig({mode: 'dry_run'});
  const m = customerDownMail(facts(), {group: 'customer', to: ['pat@example.com'], cc: [IT], bcc: [], label: 'CUSTOMER'}, cfg);
  assert.match(m.subject, /please check power \(Sniper 302\)/);
  assert.match(m.body, /110 V power/);
  assert.match(m.body, /approve service/);
  assert.equal(m.body.split('James Martin').length - 1, 1);
  assert.match(m.body, /call our office at the number below/);
  assert.match(customerDownMail(facts(), {to: ['a@example.com'], cc: [], bcc: []}, readConfig({office_phone: '(555) 010-0000'})).body, /\(555\) 010-0000/);
  assert.match(customerDownMail(facts({recorder: true}), {to: ['a@example.com'], cc: [], bcc: []}, cfg).body, /recorder isn't answering/);
  assert.throws(() => assertClean({to: [], cc: [], bcc: [], subject: 'x', body: 'host 192.0.2.10'}), /blocked/);
  assert.throws(() => assertClean({to: [], cc: [], bcc: [], subject: 'x', body: 'SIM 89852350800000000000'}), /blocked/);
  const d = forMode(m, 'dry_run');
  assert.deepEqual([d.to, d.cc, d.bcc], [[DRY_RUN_TO], [], []]);
  assert.equal(DRY_RUN_TO, 'valarm@camerasonsite.com'); // James, 6 Dec: dry-run copies go to valarm@, not his inbox
  assert.match(d.subject, /^\[DRY RUN would send to: To pat@example.com; Cc IT@camerasonsite.com\] /);
  assert.equal(forMode(m, 'live'), m);
  const raw = (x) => Buffer.from(x.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
  assert.match(raw(rawEmail({to: [IT], cc: [], bcc: [JAMES], subject: 's', body: 'b'}, 'id1')), /\r\nBcc: jmartin@camerasonsite.com\r\n/);
  assert.doesNotMatch(raw(rawEmail(m, 'id2')), /\r\nBcc:/);
});

// ---------- whole runs with fake inputs ----------
function world(over = {}) {
  const w = {
    now: new Date('2026-12-03T19:00:00Z'), // 1:00 PM CST
    config: {mode: 'dry_run'}, units: [], outages: [], log: [], sends: [], claims: new Map(),
    roster: {fresh: true, items: [item('100', 'Sniper 302', 'Sniper ES', 'A', '1 Main'), item('101', 'ST 012', 'Stand', 'A', '1 Main'),
      item('200', 'Solar Spotter 002', 'Solar Spotter', 'B', '2 Oak')],
      contacts: [{customerId: 'A', name: 'Pat', email: 'pat@example.com, lee@example.com'}, {customerId: 'B', name: 'Sam', email: 'sam@example.com'}],
      tickets: [], ticketsKnown: true},
    tc: {'SNIPER:302': {ips: ['192.0.2.10'], cams: 1, off: 0}, 'SOLAR SPOTTER:2': {ips: ['192.0.2.20'], cams: 4, off: 0}},
    answers: {'192.0.2.10': 'answer', '192.0.2.20': 'answer'}, probes: [], wants: [], ...over,
  };
  w.deps = {
    now: () => w.now,
    load: async () => ({config: w.config, units: structuredClone(w.units), outages: structuredClone(w.outages)}),
    roster: async (want) => { w.wants.push(want); return w.roster; },
    techcheck: async () => Object.entries(w.tc).map(([key, t]) => ({key, name: key, ips: t.ips, cams: t.cams, offlineFresh: t.off, routerOnline: t.router ?? null})),
    probe: async (ip, port) => { w.probes.push(ip + ':' + port); const a = w.answers[ip]; if (a === 'throw') throw new Error('x');
      return a === 'answer' ? {ok: true} : a === 'refused' ? {ok: false, error: 'refused'} : a === 'error' ? {ok: false, error: 'error'} : {ok: false, error: 'timeout'}; },
    claim: async (id, kind, mode, mail, intended) => { const k = id + '|' + kind; const c = w.claims.get(k); if (c && c !== 'failed') return false; w.claims.set(k, 'claimed'); return true; },
    finish: async (id, kind, state) => { w.claims.set(id + '|' + kind, state); },
    send: async (mail, id) => { if (w.failSend) throw new Error('gmail_refused_500'); w.sends.push(mail); return 'g' + w.sends.length; },
    save: async p => {
      for (const u of p.units) { const i = w.units.findIndex(x => x.unit_key === u.unit_key); if (i >= 0) w.units[i] = u; else w.units.push(u); }
      for (const o of p.outages) { const i = w.outages.findIndex(x => x.id === o.id); if (i >= 0) w.outages[i] = o; else w.outages.push(o); }
      w.log.push(...p.log);
    },
  };
  w.at = (iso) => { w.now = new Date(iso); return runOnce(w.deps); };
  w.unit = (k) => w.units.find(u => u.unit_key === k);
  w.decisions = (k) => w.log.filter(l => l.unit_key === k && l.kind === 'decision').map(l => l.decision);
  return w;
}
// One run with the unit showing up (seen, cloud answered), then it shows offline.
async function settled(w, key = 'SNIPER:302', ip = '192.0.2.10') {
  await w.at('2026-12-03T18:00:00Z');
  assert.equal(w.unit(key).state, 'up');
  assert.ok(w.unit(key).last_answer_at, 'background check reached it');
  w.tc[key].off = w.tc[key].cams; w.answers[ip] = 'none';
}

test('mode off: nothing is read, checked or sent', async () => {
  const w = world({config: {mode: 'off'}});
  assert.deepEqual(await w.at('2026-12-03T19:00:00Z'), {mode: 'off', sent: 0});
  assert.equal(w.probes.length + w.sends.length + w.log.length, 0);
});

test('inputs not current: the run stops and logs why', async () => {
  const w = world(); w.roster = {fresh: false, reason: 'inventory_source_stale'};
  const r = await w.at('2026-12-03T19:00:00Z');
  assert.equal(r.stopped, 'inputs_not_current');
  assert.equal(w.probes.length, 0);
  assert.equal(w.log[0].decision, 'inputs_not_current');
});

test('110 unit: both checks fail 5 minutes apart -> one customer email (dry run: James only), back-online email, no repeat', async () => {
  const w = world(); await settled(w);
  await w.at('2026-12-03T19:00:00Z');
  assert.equal(w.unit('SNIPER:302').state, 'pending');
  assert.deepEqual(w.probes.slice(-2), ['192.0.2.10:443', '192.0.2.10:80']);
  await w.at('2026-12-03T19:03:00Z'); // too soon for the second check
  assert.equal(w.sends.length, 0);
  await w.at('2026-12-03T19:05:00Z');
  assert.equal(w.unit('SNIPER:302').state, 'down');
  assert.equal(w.sends.length, 1);
  const m = w.sends[0];
  assert.deepEqual(m.to, [DRY_RUN_TO]);
  assert.match(m.subject, /^\[DRY RUN would send to: To pat@example.com, lee@example.com; Cc IT@camerasonsite.com\] Camera unit offline/);
  assert.doesNotMatch(m.body, /192\.0\.2/);
  await w.at('2026-12-03T19:20:00Z'); await w.at('2026-12-03T20:20:00Z');
  assert.equal(w.sends.length, 1, 'one email per outage');
  w.answers['192.0.2.10'] = 'answer'; w.tc['SNIPER:302'].off = 0;
  await w.at('2026-12-03T20:30:00Z');
  assert.equal(w.unit('SNIPER:302').state, 'up');
  assert.equal(w.sends.length, 2);
  assert.match(w.sends[1].subject, /would send to: To pat@example.com, lee@example.com; Cc IT@camerasonsite.com\] Back online: Sniper 302/);
  assert.ok(w.log.some(l => l.kind === 'check' && l.unit_key === 'SNIPER:302'));
  // A new outage only after it was back online.
  w.answers['192.0.2.10'] = 'none'; w.tc['SNIPER:302'].off = 1;
  await w.at('2026-12-03T21:00:00Z'); await w.at('2026-12-03T21:05:00Z');
  assert.equal(w.sends.length, 3);
  assert.equal(new Set(w.outages.map(o => o.id)).size, 2);
});

test('live mode sends to the contact card with IT in Cc', async () => {
  const w = world({config: {mode: 'live'}}); await settled(w);
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z');
  assert.deepEqual([w.sends[0].to, w.sends[0].cc, w.sends[0].bcc], [['pat@example.com', 'lee@example.com'], [IT], []]);
});

test('any answer on the second check means no email', async () => {
  const w = world(); await settled(w);
  await w.at('2026-12-03T19:00:00Z');
  w.answers['192.0.2.10'] = 'refused'; // the host answered; port closed
  await w.at('2026-12-03T19:05:00Z');
  assert.equal(w.unit('SNIPER:302').state, 'up');
  assert.equal(w.sends.length, 0);
  assert.ok(w.decisions('SNIPER:302').includes('check2_answered_no_email'));
});

test('Unknown is never down: errors, no IP, two IPs, never reached by the cloud', async () => {
  for (const [label, setup] of [['error', w => { w.answers['192.0.2.10'] = 'error'; }], ['throw', w => { w.answers['192.0.2.10'] = 'throw'; }],
    ['no ip', w => { w.tc['SNIPER:302'].ips = []; }], ['two ips', w => { w.tc['SNIPER:302'].ips = ['192.0.2.10', '192.0.2.11']; }]]) {
    const w = world(); await settled(w); setup(w);
    for (const t of ['19:00', '19:05', '19:10', '19:30']) await w.at('2026-12-03T' + t + ':00Z');
    assert.equal(w.unit('SNIPER:302').state, 'unknown', label);
    assert.equal(w.sends.length, 0, label);
  }
  const w = world(); w.answers['192.0.2.10'] = 'none'; // the cloud never reaches it (firewall)
  await w.at('2026-12-03T18:00:00Z'); w.tc['SNIPER:302'].off = 1;
  for (const t of ['19:00', '19:05', '19:10']) await w.at('2026-12-03T' + t + ':00Z');
  assert.equal(w.unit('SNIPER:302').state, 'unknown');
  assert.match(w.unit('SNIPER:302').reason, /has not reached this unit/);
  assert.equal(w.sends.length, 0);
});

test('a unit already offline when first seen is not emailed', async () => {
  const w = world(); w.tc['SNIPER:302'].off = 1; w.answers['192.0.2.10'] = 'none';
  for (const t of ['19:00', '19:05', '19:10']) await w.at('2026-12-03T' + t + ':00Z');
  assert.equal(w.unit('SNIPER:302').state, 'baseline_down');
  assert.equal(w.sends.length, 0);
});

test('solar goes to IT with James on Bcc, any hour, never the customer', async () => {
  const w = world({config: {mode: 'live'}}); await settled(w, 'SOLAR SPOTTER:2', '192.0.2.20');
  await w.at('2026-12-04T08:00:00Z'); await w.at('2026-12-04T08:06:00Z'); // 2 AM CST
  assert.equal(w.sends.length, 1);
  assert.deepEqual([w.sends[0].to, w.sends[0].cc, w.sends[0].bcc], [[IT], [], [JAMES]]);
  assert.match(w.sends[0].subject, /^\[SOLAR DOWN\] Solar Spotter 002/);
  assert.match(w.sends[0].body, /Customer was not emailed \(solar\)/);
  assert.doesNotMatch(JSON.stringify(w.sends), /sam@example.com/);
});

test('110 down at night is held to 7 AM, re-checked, then sent; if it came back, nothing goes', async () => {
  const w = world({config: {mode: 'live'}}); await settled(w);
  await w.at('2026-12-04T03:00:00Z'); await w.at('2026-12-04T03:05:00Z'); // 9 PM CST
  assert.equal(w.outages[0].customer_state, 'held_hours');
  await w.at('2026-12-04T12:59:00Z');
  assert.equal(w.sends.length, 0);
  await w.at('2026-12-04T13:00:00Z'); // 7:00 AM CST, still no answer
  assert.equal(w.sends.length, 1);
  assert.match(w.sends[0].subject, /please check power/);

  const v = world({config: {mode: 'live'}}); await settled(v);
  await v.at('2026-12-04T03:00:00Z'); await v.at('2026-12-04T03:05:00Z');
  v.answers['192.0.2.10'] = 'answer';
  await v.at('2026-12-04T13:00:00Z');
  assert.equal(v.sends.length, 0);
  assert.equal(v.unit('SNIPER:302').state, 'up');
});

test('open service ticket under 7 days: customer email held, IT and James told instead', async () => {
  const w = world({config: {mode: 'live'}}); await settled(w);
  w.roster.tickets = [{equipmentId: '100', number: '23092', status: 'Open', type: 'Service', created: '2026-12-02T15:00:00Z', scheduled: null}];
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z'); await w.at('2026-12-03T19:20:00Z');
  assert.equal(w.sends.length, 1);
  assert.deepEqual([w.sends[0].to, w.sends[0].bcc], [[IT], [JAMES]]);
  assert.match(w.sends[0].subject, /HELD: open ticket #23092/);
  assert.match(w.sends[0].body, /#23092 Open/);
  // An old ticket does not hold it.
  const v = world({config: {mode: 'live'}}); await settled(v);
  v.roster.tickets = [{equipmentId: '100', number: '1', status: 'Open', type: 'Service', created: '2026-11-12T15:00:00Z', scheduled: null}];
  await v.at('2026-12-03T19:00:00Z'); await v.at('2026-12-03T19:05:00Z');
  assert.deepEqual(v.sends[0].to, ['pat@example.com', 'lee@example.com']);
});

test('no ticket data: customer email held (fail safe), IT told; an open pickup ticket takes the unit out of scope', async () => {
  const w = world({config: {mode: 'live'}}); await settled(w); w.roster.ticketsKnown = false;
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z'); await w.at('2026-12-03T19:30:00Z');
  assert.equal(w.sends.length, 0, 'waits quietly up to an hour for the ticket read');
  assert.equal(w.outages[0].customer_state, 'waiting_ticket');
  await w.at('2026-12-03T20:06:00Z');
  assert.match(w.sends[0].subject, /HELD: ticket check unavailable/);
  assert.deepEqual(w.sends[0].to, [IT]);
  // The note carries the exact customer email that is held, so the dry-run week shows it.
  assert.match(w.sends[0].body, /The customer email that is held \(would go to pat@example.com, lee@example.com; Cc IT@camerasonsite.com\)/);
  assert.match(w.sends[0].body, /please check power \(Sniper 302\)[\s\S]*110 V power/);
  const v = world(); await settled(v);
  v.roster.tickets = [{equipmentId: '100', number: '22290', status: 'Scheduled', type: 'Pick Up', created: '2026-11-01T00:00:00Z', scheduled: null}];
  await v.at('2026-12-03T19:00:00Z');
  assert.equal(v.unit('SNIPER:302').state, 'out_of_scope');
  assert.equal(v.probes.filter(p => p.startsWith('192.0.2.10')).length, 1, 'only the settling check');
});

test('more than 10 customer emails in one run: none go, James is alerted', async () => {
  const items = [], tc = {}, answers = {};
  for (let n = 0; n < 11; n++) { items.push(item('9' + n, 'Sniper ' + (310 + n), 'Sniper ES', 'C' + n, n + ' Way')); tc['SNIPER:' + (310 + n)] = {ips: ['192.0.2.' + (100 + n)], cams: 1, off: 0}; answers['192.0.2.' + (100 + n)] = 'answer'; }
  const w = world({config: {mode: 'live', baseline_per_run: 20}, tc, answers});
  w.roster = {fresh: true, items, contacts: items.map(i => ({customerId: i.customerId, name: 'X', email: 'c' + i.customerId + '@example.com'})), tickets: [], ticketsKnown: true};
  await w.at('2026-12-03T18:00:00Z');
  for (const k of Object.keys(tc)) tc[k].off = 1; for (const k of Object.keys(answers)) answers[k] = 'none';
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z');
  assert.equal(w.sends.length, 1);
  assert.deepEqual(w.sends[0].to, [JAMES]);
  assert.match(w.sends[0].subject, /DOWN EMAILS HELD\] 11 down emails/);
  assert.ok(w.outages.every(o => o.customer_state === 'held_cap'));
});

test('a failed send is tried again next run, a sent one never twice', async () => {
  const w = world({config: {mode: 'live'}}); await settled(w); w.failSend = true;
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z');
  assert.equal(w.sends.length, 0);
  w.failSend = false;
  await w.at('2026-12-03T19:06:00Z');
  assert.equal(w.sends.length, 1);
  await w.at('2026-12-03T19:07:00Z');
  assert.equal(w.sends.length, 1);
});

test('probeUnit: 443 then 80; refused counts as an answer unless turned off', async () => {
  const seen = [];
  const p = async (ip, port) => { seen.push(port); return port === 80 ? {ok: true} : {ok: false, error: 'timeout'}; };
  assert.equal((await probeUnit(['192.0.2.1'], readConfig({}), p, new Date())).outcome, 'answered');
  assert.deepEqual(seen, [443, 80]);
  const refused = async () => ({ok: false, error: 'refused'});
  assert.equal((await probeUnit(['192.0.2.1'], readConfig({}), refused, new Date())).outcome, 'answered');
  assert.equal((await probeUnit(['192.0.2.1'], readConfig({refused_counts_as_answer: false}), refused, new Date())).outcome, 'no_answer');
});

test('handlers: cron secret required, no browser origin', async () => {
  const h = createDownEmailHandler({verify: async s => s === 'good', run: async () => ({mode: 'off'}), summary: async () => ({})});
  const req = (headers, body = '{}') => new Request('https://x/functions/v1/cos-down-unit-email', {method: 'POST', headers, body});
  assert.equal((await h(req({}))).status, 403);
  assert.equal((await h(req({'x-camera-cron-secret': 'bad'}))).status, 403);
  assert.equal((await h(req({'x-camera-cron-secret': 'good', origin: 'https://evil.example'}))).status, 405);
  assert.equal((await h(req({'x-camera-cron-secret': 'good'}))).status, 200);
  const r = createRosterHandler({verify: async s => s === 'good', read: async () => ({fresh: true, items: [1], contacts: [], tickets: [], tickets_known: false})});
  assert.equal((await r(req({'x-camera-cron-secret': 'bad'}, '{"action":"roster"}'))).status, 403);
  const ok = await (await r(req({'x-camera-cron-secret': 'good'}, '{"action":"roster"}'))).json();
  assert.deepEqual([ok.fresh, ok.items, ok.ticketsKnown], [true, [1], false]);
});

test('no real IPs, gate codes or passwords in the new code', () => {
  for (const f of ['cos-down-unit-email/rules.ts', 'cos-down-unit-email/run.ts', 'cos-down-unit-email/index.ts', 'cos-down-unit-email/serve.ts', 'cos-down-unit-roster/index.ts', 'cos-down-unit-roster/serve.ts']) {
    const s = readFileSync(new URL('../../supabase/functions/' + f, import.meta.url), 'utf8');
    for (const ip of s.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || []) assert.match(ip, /^192\.0\.2\./, f + ' ' + ip);
    assert.doesNotMatch(s, /@att\.com/i, f);
  }
});

// ---------- the Tech Check SQL record, run twice in a throwaway Postgres ----------
test('Tech Check SQL: idempotent; claim once; save and load round trip; Unknown and stale readings never count as offline', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private; create schema auth;
    create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
    create function app_private.cos_verified_fleet_actor(p uuid) returns boolean language sql as $$ select false $$;
    create table public.camera_devices(id bigserial primary key, unit_key text, public_ip inet, monitoring_enabled boolean, do_not_use boolean,
      activation_state text, organization text, monitoring_profile text);
    create table public.camera_health_current(camera_device_id bigint, overall_status text, checked_at timestamptz);
    create table public.camera_unit_routers(unit_key text, current_status text);`);
  const sql = readFileSync(new URL('../../docs/db-changes/20261203_down_unit_email_techcheck.sql', import.meta.url), 'utf8');
  await db.exec(sql); await db.exec(sql);
  const one = async (q, p = []) => Object.values((await db.query(q, p)).rows[0])[0];
  assert.equal((await one('select public.cos_down_email_load_v1()')).config.mode, 'off');
  await db.exec(`insert into public.camera_devices(unit_key, public_ip, monitoring_enabled, activation_state, monitoring_profile) values
    ('SNIPER 302','192.0.2.10',true,'active','sniper'), ('SPOTTER 230','192.0.2.30',true,'active','nvr'), ('SPOTTER 230','192.0.2.30',true,'active','nvr'),
    ('SPOTTER 231','192.0.2.31',true,'active','nvr'), ('HELIOS 001','192.0.2.40',true,'active','helios');
    insert into public.camera_health_current values (1,'offline',now()), (2,'offline',now()), (3,'unknown',now()), (4,'offline',now() - interval '2 hours');
    insert into public.camera_unit_routers values ('SNIPER 302','online');`);
  const tc = Object.fromEntries((await one('select public.cos_down_email_techcheck_v1()')).map(t => [t.name, t]));
  assert.deepEqual([tc['SNIPER 302'].cams, tc['SNIPER 302'].offlineFresh, tc['SNIPER 302'].routerOnline, tc['SNIPER 302'].ips], [1, 1, true, ['192.0.2.10']]);
  assert.deepEqual([tc['SPOTTER 230'].cams, tc['SPOTTER 230'].offlineFresh], [2, 1]);
  assert.equal(tc['SPOTTER 231'].offlineFresh, 0);
  assert.equal(tc['HELIOS 001'], undefined);
  assert.equal(await one(`select public.cos_down_email_claim_v1('o1','down','live','{}')`), true);
  assert.equal(await one(`select public.cos_down_email_claim_v1('o1','down','live','{}')`), false);
  await db.exec(`select public.cos_down_email_finish_v1('o1','down','failed',null,'x')`);
  assert.equal(await one(`select public.cos_down_email_claim_v1('o1','down','live','{}')`), true);
  await db.exec(`select public.cos_down_email_finish_v1('o1','down','sent','g1',null)`);
  assert.equal(await one(`select public.cos_down_email_claim_v1('o1','down','live','{}')`), false);
  // A real run's save, then load.
  const w = world(); const keep = w.deps.save; w.deps.save = async p => { await keep(p); await db.query('select public.cos_down_email_save_v1($1)', [p]); };
  w.deps.load = async () => { const l = await one('select public.cos_down_email_load_v1()'); return {...l, config: {...l.config, mode: 'dry_run'}}; };
  await settled(w); await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z');
  const loaded = await one('select public.cos_down_email_load_v1()');
  const u = loaded.units.find(x => x.unit_key === 'SNIPER:302');
  assert.equal(u.state, 'down');
  assert.equal(loaded.outages.length, 1);
  assert.deepEqual(loaded.outages[0].route.to, ['pat@example.com', 'lee@example.com']);
  assert.ok(await one(`select count(*)::int from app_private.down_email_log where kind = 'check'`) >= 3);
  // The run above is replayed on fixed December dates; the summary counts the last N days from now().
  // Move those log rows to now so this check does not depend on the date the test runs.
  await db.exec(`update app_private.down_email_log set at = now()`);
  const s = await one('select public.cos_down_email_summary_v1(7)');
  assert.equal(s.mode, 'off');
  assert.ok(s.decisions['decision:confirmed_down'] >= 1);
});

test('more than 10 solar units down at once: IT is not flooded, James is alerted; checks run in parallel', async () => {
  const items = [], tc = {}, answers = {};
  for (let n = 0; n < 12; n++) { items.push(item('8' + n, 'Solar Spotter 0' + (10 + n), 'Solar Spotter', 'S' + n, n + ' Road')); tc['SOLAR SPOTTER:' + (10 + n)] = {ips: ['192.0.2.' + (150 + n)], cams: 4, off: 0}; answers['192.0.2.' + (150 + n)] = 'answer'; }
  const w = world({config: {mode: 'live'}, tc, answers});
  w.roster = {fresh: true, items, contacts: [], tickets: [], ticketsKnown: true};
  await w.at('2026-12-03T18:00:00Z');
  for (const k of Object.keys(tc)) tc[k].off = 4; for (const k of Object.keys(answers)) answers[k] = 'none';
  let inFlight = 0, most = 0; const plain = w.deps.probe;
  w.deps.probe = async (ip, port) => { inFlight++; most = Math.max(most, inFlight); await new Promise(r => setTimeout(r, 5)); try { return await plain(ip, port); } finally { inFlight--; } };
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z');
  assert.ok(most > 1 && most <= 8, 'parallel, at most 8 at once: ' + most);
  assert.equal(w.sends.length, 1);
  assert.match(w.sends[0].subject, /DOWN EMAILS HELD\] 12 down emails/);
  assert.deepEqual(w.sends[0].to, [JAMES]);
});

test('mHelp ticket wording: Withdrawn and COMPLETE types are not open; a completed swap does not take a unit out of scope', async () => {
  const {isOpen, isPickupOrSwap} = await import('../../supabase/functions/cos-down-unit-email/rules.ts');
  const t = (status, type) => ({equipmentId: '100', number: '1', status, type, created: '2026-12-03T12:00:00Z', scheduled: null});
  assert.equal(isOpen(t('Open', '*EMAILED/CALLED CUSTOMER/SERVICE CALL PENDING*')), true);
  assert.equal(isOpen(t('New', '*SERVICE CALL*')), true);
  assert.equal(isOpen(t('Withdrawn', '*SERVICE CALL*')), false);
  assert.equal(isOpen(t('Closed', '*SERVICE CALL COMPLETE*')), false);
  assert.equal(isOpen(t('New', '*UNIT SWAP COMPLETE*')), false);
  assert.equal(isPickupOrSwap(t('New', '*UNIT SWAP COMPLETE*')), false);
  assert.equal(isPickupOrSwap(t('Open', 'Unit Swap')), true);
});

test('tickets count as known for a unit only once the census has read that unit', async () => {
  const w = world({config: {mode: 'live'}}); await settled(w);
  w.roster.tickets = [{equipmentId: '100', number: '23092', status: 'Open', type: '*SERVICE CALL RETURN TRIP REQUIRED*', created: '2026-12-02T15:00:00Z', scheduled: null}];
  w.roster.ticketCovered = [];                      // census running, but has not reached this unit yet
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z'); await w.at('2026-12-03T20:06:00Z');
  assert.match(w.sends[0].subject, /HELD: ticket check unavailable/);
  const v = world({config: {mode: 'live'}}); await settled(v);
  v.roster.tickets = w.roster.tickets; v.roster.ticketCovered = ['100'];
  await v.at('2026-12-03T19:00:00Z'); await v.at('2026-12-03T19:05:00Z');
  assert.match(v.sends[0].subject, /HELD: open ticket #23092/);
});

test('always check mHelp tickets first: a down unit is put first in line, and its email waits for a read made after it went down', async () => {
  const w = world({config: {mode: 'live'}}); await settled(w);
  w.roster.ticketChecked = {'100': '2026-12-03T10:00:00Z'};   // read this morning, before it went down
  await w.at('2026-12-03T19:00:00Z');
  await w.at('2026-12-03T19:05:00Z');
  assert.deepEqual(w.wants.at(-1), ['100'], 'the pending unit is asked for first');
  assert.equal(w.sends.length, 0, 'no email from a read made before the drop');
  assert.equal(w.outages[0].customer_state, 'waiting_ticket');
  await w.at('2026-12-03T19:20:00Z');
  assert.deepEqual(w.wants.at(-1), ['100'], 'still asked for while waiting');
  w.roster.ticketChecked = {'100': '2026-12-03T19:25:00Z'};   // the census read it at :25, no open ticket
  await w.at('2026-12-03T19:26:00Z');
  assert.equal(w.sends.length, 1);
  assert.deepEqual(w.sends[0].to, ['pat@example.com', 'lee@example.com']);
  await w.at('2026-12-03T19:27:00Z');
  assert.deepEqual(w.wants.at(-1), [], 'not asked for again once read and emailed');
  // Read after the drop and an open ticket shows: held, IT and James told.
  const v = world({config: {mode: 'live'}}); await settled(v); v.roster.ticketChecked = {};
  await v.at('2026-12-03T19:00:00Z'); await v.at('2026-12-03T19:05:00Z');
  assert.equal(v.sends.length, 0);
  v.roster.ticketChecked = {'100': '2026-12-03T19:25:00Z'};
  v.roster.tickets = [{equipmentId: '100', number: '23104', status: 'Open', type: '*EMAILED/CALLED CUSTOMER/SERVICE CALL PENDING*', created: '2026-12-03T19:10:00Z', scheduled: null}];
  await v.at('2026-12-03T19:26:00Z');
  assert.match(v.sends[0].subject, /HELD: open ticket #23104/);
});

test('Operations SQL v3: census queue puts wanted units first, then least recently read; each census step marks one unit read', async () => {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema cos_mhelp_placement_private;
    create function auth.role() returns text language sql as $$ select 'service_role' $$;
    create table cos_mhelp_placement_private.live_inventory_control(singleton boolean primary key, enabled boolean, last_success_at timestamptz, active_source_sha256 text);
    create table cos_mhelp_placement_private.upload_batches(source_sha256 text primary key, records jsonb);
    create table cos_mhelp_placement_private.links(equipment_id text);
    create table cos_mhelp_placement_private.census_mhelp_ticket(ticket_id text, ticket_number text, status_label text, type_label text, created_at timestamptz, scheduled_at timestamptz, equipment_id text, fetched_at timestamptz);
    create table cos_mhelp_placement_private.census_mhelp_ticket_cursor(singleton boolean primary key, cursor jsonb, updated_at timestamptz default now());
    create table public.customers(id uuid primary key, customer_number text); create table public.customer_contacts(id uuid, customer_id uuid, name text, email text, is_primary boolean);
    insert into cos_mhelp_placement_private.live_inventory_control values (true, true, now(), 'a');
    insert into cos_mhelp_placement_private.census_mhelp_ticket_cursor values (true, '{"equipmentOrdinal":0,"equipmentSweepCount":0}', now());`);
  const unit = (id, cat, placement = 'FIELD') => ({productId: id, unitNumber: 'U' + id, category: cat, placement, lifecycle: 'UNFLAGGED', customerId: 'C', customer: 'X', sourceAddress: {street: 's', zip: 'z'}});
  await db.query('insert into cos_mhelp_placement_private.upload_batches values ($1, $2)', ['a', JSON.stringify([unit('11', 'Sniper ES'), unit('12', 'Spotter'), unit('13', 'Solar Spotter'), unit('14', 'Stand'), unit('15', 'Sniper ES', 'SHOP')])]);
  const sql = readFileSync(new URL('../../docs/db-changes/20261203_down_unit_email_ticket_first_v3.sql', import.meta.url), 'utf8');
  await db.exec(sql); await db.exec(sql);
  const one = async (q, p = []) => Object.values((await db.query(q, p)).rows[0])[0];
  const hand = async () => (await one('select public.cos_mhelp_census_ticket_equipment(0)')).equipmentIds;
  const step = async (n) => db.query(`update cos_mhelp_placement_private.census_mhelp_ticket_cursor set cursor = jsonb_set(cursor, '{equipmentOrdinal}', to_jsonb((cursor->>'equipmentOrdinal')::int + $1)), updated_at = now()`, [n]);
  assert.deepEqual(await hand(), ['11', '12'], 'field units of the down-email kinds only (no stand, no shop unit)');
  await step(1);
  let r = await one('select public.cos_down_email_roster_v1()');
  assert.deepEqual(Object.keys(r.ticket_checked), ['11'], 'one census step = the first unit handed out');
  await step(1);
  r = await one('select public.cos_down_email_roster_v1()');
  assert.deepEqual(Object.keys(r.ticket_checked).sort(), ['11', '12']);
  assert.deepEqual(await hand(), ['13', '11'], 'never read first, then least recently read');
  assert.equal(await one(`select public.cos_down_email_want_v1(array['12'])`), 1);
  assert.deepEqual((await hand())[0], '12', 'a wanted unit goes first');
  await step(1);
  // PGlite's clock can give the read and the next request the same now(); a request at the very moment of a read
  // counts as already answered (wanted_at <= checked_at), so let the clock move on before asking again.
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(await one(`select public.cos_down_email_want_v1(array['12'])`), 1, 'asked again after its read: a new request');
  assert.equal(await one(`select public.cos_down_email_want_v1(array['12'])`), 0, 'but not twice before the next read');
  assert.equal(r.tickets_known, true);
});

test('4 Dec repeat: a bookkeeping failure after a send, or a run that dies before saving, never sends the same email twice', async () => {
  // finish() fails every time (as the empty 204 answer did): one email only.
  const w = world({config: {mode: 'dry_run'}}); await settled(w, 'SOLAR SPOTTER:2', '192.0.2.20');
  w.deps.finish = async () => { throw new Error('Unexpected end of JSON input'); };
  for (const t of ['19:00', '19:05', '19:06', '19:07', '19:08']) await w.at('2026-12-03T' + t + ':00Z');
  assert.equal(w.sends.length, 1);
  // save() dies after the send, so the next run starts from the old state: same outage id, claim refuses, no resend.
  const v = world({config: {mode: 'dry_run'}}); await settled(v, 'SOLAR SPOTTER:2', '192.0.2.20');
  await v.at('2026-12-03T19:00:00Z');
  const keep = v.deps.save; v.deps.save = async () => { throw new Error('store_unavailable'); };
  for (const t of ['19:05', '19:06', '19:07']) await v.at('2026-12-03T' + t + ':00Z').catch(() => undefined);
  v.deps.save = keep;
  await v.at('2026-12-03T19:08:00Z');
  assert.equal(v.sends.length, 1, 'one email, whatever happened to the saves');
});

const itConfig = {mode: 'it_first', it_first_since: '2026-12-03T18:30:00Z'};
test('IT-first requires a valid nonfuture cutover; off never probes', async () => {
  for (const cfg of [{mode:'it_first'}, {mode:'it_first', it_first_since:'n/a'}, {...itConfig, it_first_since:'2026-12-03T19:10:00Z'}]) {
    const w = world({config: cfg});
    assert.deepEqual(await w.at('2026-12-03T19:00:00Z'), {mode: 'off', sent: 0});
    assert.equal(w.probes.length, 0);
  }
});

test('IT-first sends one internal email only after two misses; no recovery email', async () => {
  const w = world(); await settled(w); w.config = itConfig;
  await w.at('2026-12-03T19:00:00Z');
  assert.equal(w.sends.length, 0);
  await w.at('2026-12-03T19:05:00Z'); await w.at('2026-12-03T19:10:00Z');
  assert.equal(w.sends.length, 1);
  const [mail] = w.sends;
  assert.deepEqual([mail.to, mail.cc, mail.bcc], [[IT], [], [JAMES]]);
  assert.equal(mail.subject, '[COS OFFLINE] Sniper 302 | 1 Main');
  assert.match(mail.body, /customer contact name and email/);
  assert.match(mail.body, /No open mHelp ticket was found/);
  assert.doesNotMatch(mail.body, /pat@example.com|lee@example.com|192\.0\.2/);
  w.answers['192.0.2.10'] = 'answer'; w.tc['SNIPER:302'].off = 0;
  await w.at('2026-12-03T19:15:00Z');
  assert.equal(w.unit('SNIPER:302').state, 'up');
  assert.equal(w.sends.length, 1);
});

test('IT-first never replays legacy down rows or pending checks', async () => {
  const w = world(); await settled(w);
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z');
  assert.equal(w.sends.length, 1);
  w.config = {...itConfig, it_first_since:'2026-12-03T19:15:00Z'};
  await w.at('2026-12-03T19:20:00Z');
  w.answers['192.0.2.10'] = 'answer'; w.tc['SNIPER:302'].off = 0;
  await w.at('2026-12-03T19:30:00Z');
  assert.equal(w.sends.length, 1);
  const p = world(); await settled(p);
  await p.at('2026-12-03T19:00:00Z'); p.config = {...itConfig, it_first_since:'2026-12-03T19:01:00Z'};
  await p.at('2026-12-03T19:05:00Z');
  assert.equal(p.sends.length, 0);
});

test('IT-first identifies solar as internal-only with no contact requested', async () => {
  const w = world(); await settled(w, 'SOLAR SPOTTER:2', '192.0.2.20'); w.config = itConfig;
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z');
  assert.equal(w.sends.length, 1);
  assert.match(w.sends[0].body, /Internal investigation only/);
  assert.doesNotMatch(w.sends[0].body, /verified customer contact name and email/);
});
test('IT-first waits for the fresh exact mHelp ticket read and reuses an open call', async () => {
  const w = world(); await settled(w); w.config = itConfig; w.roster.ticketChecked = {};
  await w.at('2026-12-03T19:00:00Z'); await w.at('2026-12-03T19:05:00Z');
  assert.equal(w.sends.length, 0);
  w.roster.ticketChecked = {'100':'2026-12-03T19:25:00Z'};
  w.roster.tickets = [{equipmentId:'100', number:'23104', status:'Open', type:'Service Call', created:'2026-12-03T19:10:00Z', scheduled:null}];
  await w.at('2026-12-03T19:26:00Z');
  assert.equal(w.sends.length, 1);
  assert.match(w.sends[0].body, /Use the existing mHelp ticket\(s\) #23104/);
  assert.doesNotMatch(w.sends[0].body, /Please create a service ticket/);
});
