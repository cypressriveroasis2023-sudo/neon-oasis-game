// node --experimental-strip-types --test rules_test.mjs
// The alarm report's rules: the window, Watchful paging, contacts, the email check and the raw message. Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkMail, contactRows, mapAlert, MIKE, rawMail, windowAlerts, windowOf } from './rules.ts';

const NOW = Date.parse('2026-12-23T17:00:00Z') / 1000, END = Date.parse('2026-12-23T13:00:00Z') / 1000, BEGIN = END - 86400;
const SITE = '11111111-2222-4333-8444-555555555555', ID = '00000000-0000-4000-8000-000000000001';
const inc = (ref, at, more = {}) => ({ alert: { reference: ref, occurred: at, siteId: SITE, siteName: 'Synthetic Yard', status: 'no threat', closedAt: more.open ? null : at, closedBy: 'Op One' },
  progression: { classifiedBy: { kind: more.ai ? 'INCIDENT_AUTHOR_KIND_AI' : 'INCIDENT_AUTHOR_KIND_PERSON' }, outcome: { resolvedAs: 'Confirmed as no threat', account: more.note ?? 'Personnel' }, response: more.response ?? [] },
  snapshot: { frameId: 'never-copied' } });

test('the window is one day from the last four, never the future', () => {
  assert.deepEqual(windowOf({ begin: BEGIN, end: END }, NOW), { begin: BEGIN, end: END });
  assert.equal(windowOf({ begin: BEGIN - 3 * 3600, end: END }, NOW), null, 'over 26 hours');
  assert.equal(windowOf({ begin: END - 600, end: END }, NOW), null, 'under an hour');
  assert.equal(windowOf({ begin: NOW, end: NOW + 86400 }, NOW), null, 'future');
  assert.equal(windowOf({ begin: BEGIN - 5 * 86400, end: END - 5 * 86400 }, NOW), null, 'too old');
  assert.equal(windowOf({ begin: 'x', end: END }, NOW), null);
  assert.equal(windowOf({}, NOW), null);
});

test('a Watchful incident keeps only what the report needs', () => {
  const a = mapAlert(inc('A-1', '2026-12-23T08:00:00Z', { response: [{ kind: 'police-called', at: '2026-12-23T08:05:00Z' }, { kind: 'police-called' }, { kind: 'something-new' }] }));
  assert.deepEqual(a, { ref: 'A-1', site: 'Synthetic Yard', siteId: SITE, at: '2026-12-23T08:00:00Z', status: 'no threat', closed: true, closedBy: 'Op One', person: true,
    outcome: 'Confirmed as no threat', note: 'Personnel', done: ['police'] });
  assert.equal(mapAlert(inc('A-2', '2026-12-23T08:00:00Z', { open: true, ai: true })).closed, false);
  assert.equal(mapAlert(inc('A-2', '2026-12-23T08:00:00Z', { ai: true })).person, false);
  assert.equal(mapAlert({ alert: { occurred: 'never', siteId: SITE } }), null);
  assert.equal(mapAlert({ alert: { occurred: '2026-12-23T08:00:00Z', siteId: 'not-an-id' } }), null);
  assert.equal(mapAlert(null), null);
});

test('alerts are read page by page until a page is wholly older than the window', async () => {
  const pages = [
    { incidents: [inc('A-9', '2026-12-23T16:00:00Z'), inc('A-8', '2026-12-23T12:59:00Z'), inc('A-7', '2026-12-23T02:00:00Z')], nextCursor: 'c1' },
    { incidents: [inc('A-6', '2026-12-22T14:00:00Z'), inc('A-5', '2026-12-22T12:00:00Z')], nextCursor: 'c2' },
    { incidents: [inc('A-4', '2026-12-22T11:00:00Z'), inc('A-3', '2026-12-22T10:00:00Z')], nextCursor: 'c3' },
    { incidents: [inc('A-2', '2026-12-21T10:00:00Z')], nextCursor: '' },
  ];
  const asked = [];
  const r = await windowAlerts({ begin: BEGIN, end: END }, async path => { asked.push(path); return pages[asked.length - 1]; });
  assert.deepEqual(r.alerts.map(a => a.ref), ['A-8', 'A-7', 'A-6']);
  assert.equal(r.complete, true);
  assert.equal(asked.length, 3, 'the fourth page is never asked for');
  assert.match(asked[0], /^monitoring\/incidents\/search\?order=occurred_desc&pageSize=100&allStatuses=true&includeTestMode=true$/);
  assert.match(asked[1], /cursor=c1$/);
  assert.ok(asked.every(p => !/siteId|snapshot/i.test(p)));
});

test('a short or broken read is never called complete', async () => {
  const one = { incidents: [inc('A-8', '2026-12-23T12:00:00Z')], nextCursor: 'same' };
  const loop = await windowAlerts({ begin: BEGIN, end: END }, async () => one);
  assert.equal(loop.complete, false); assert.match(loop.note, /repeated/);
  let n = 0;
  const cut = await windowAlerts({ begin: BEGIN, end: END }, async () => { if (n++) throw new Error('down'); return { incidents: [inc('A-8', '2026-12-23T12:00:00Z')], nextCursor: 'c1' }; });
  assert.equal(cut.complete, false); assert.equal(cut.alerts.length, 1); assert.match(cut.note, /stopped answering/);
  await assert.rejects(windowAlerts({ begin: BEGIN, end: END }, async () => { throw new Error('Watchful answered 500'); }), /500/);
  await assert.rejects(windowAlerts({ begin: BEGIN, end: END }, async () => ({ rows: [] })), /unreadable/);
  let t = 0;
  const slow = await windowAlerts({ begin: BEGIN, end: END }, async () => ({ incidents: [inc('A-' + t, '2026-12-23T12:00:00Z')], nextCursor: 'c' + t }), 1000, () => (t += 600));
  assert.equal(slow.complete, false); assert.match(slow.note, /too long/);
  const end = await windowAlerts({ begin: BEGIN, end: END }, async () => ({ incidents: [inc('A-8', '2026-12-23T12:00:00Z'), { alert: {} }] }));
  assert.equal(end.complete, true); assert.match(end.note, /1 Watchful alerts had no usable time/);
});

test('contacts are two at most, whatever the fields are called', () => {
  assert.deepEqual(contactRows({ rows: [{ firstName: 'Ana', lastName: 'Synthetic', phoneNumber: '555-0100' }, { name: 'Gate Desk', phone: '(555) 0101 <b>' }, { name: 'Third' }] }),
    [{ name: 'Ana Synthetic', phone: '555-0100' }, { name: 'Gate Desk', phone: '(555) 0101' }]);
  assert.deepEqual(contactRows({ rows: [{}] }), []);
  assert.deepEqual(contactRows(null), []);
});

test('the email is checked and the recipients are never taken from the request', () => {
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(300, 65)]).toString('base64');
  const good = { subject: 'Alarm report - last 24 hours - Wednesday 23 December', body: 'Mike,\n\nAttached is the alarm report.', pdf_name: 'COS_Manager_Report_24hr_2026-12-23.pdf', pdf_b64: pdf, to: 'someone@else.example' };
  const c = checkMail(good);
  assert.equal(c.ok, true); assert.equal(c.mail.pdf.length, 309); assert.equal('to' in c.mail, false);
  assert.equal(checkMail({ ...good, subject: '' }).ok, false);
  assert.equal(checkMail({ ...good, body: 'short' }).ok, false);
  assert.equal(checkMail({ ...good, body: 'x'.repeat(3001) }).ok, false);
  assert.equal(checkMail({ ...good, pdf_name: '../../etc/passwd' }).ok, false);
  assert.equal(checkMail({ ...good, pdf_b64: Buffer.from('<html>not a pdf, padded out to pass the length check' + 'x'.repeat(300)).toString('base64') }).ok, false);
  assert.equal(checkMail({ ...good, pdf_b64: '***' }).ok, false);

  const raw = rawMail({ fromName: 'James "J" Martin', fromEmail: 'owner@camerasonsite.com', to: MIKE, bcc: 'owner@camerasonsite.com', subject: c.mail.subject, text: c.mail.body + '\n\nThank you,\n\nSig', name: c.mail.name, pdf: c.mail.pdf, id: ID });
  const text = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  assert.match(text, /^From: "James J Martin" <owner@camerasonsite\.com>\r\nTo: mike@camerasonsite\.com\r\nBcc: owner@camerasonsite\.com\r\n/);
  assert.match(text, /Content-Disposition: attachment; filename="COS_Manager_Report_24hr_2026-12-23\.pdf"/);
  assert.equal((text.match(/Thank you/g) || []).length, 0, 'the body is base64 inside the message');
  const part = /charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([\s\S]*?)--cos-alarm-/.exec(text)[1].replace(/\s/g, '');
  assert.equal(Buffer.from(part, 'base64').toString('utf8'), 'Mike,\r\n\r\nAttached is the alarm report.\r\n\r\nThank you,\r\n\r\nSig');
  assert.throws(() => rawMail({ fromName: 'x', fromEmail: 'owner@camerasonsite.com', to: 'someone@else.example', bcc: 'owner@camerasonsite.com', subject: 's', text: 't', name: 'n.pdf', pdf: c.mail.pdf, id: ID }), /company addresses/);
});
