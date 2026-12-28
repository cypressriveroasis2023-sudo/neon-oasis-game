// cos-text-blast rules. Run: node --experimental-strip-types --test tech-checks/supabase/functions/cos-text-blast/rules_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed, e164, finalText, mergeContacts, pretty, quiet, readRequest, sendingNumbers, siteContacts, stagesContacts, TEMPLATES, textProblem } from './rules.ts';

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, H = (c) => c.repeat(64);

test('only an active Owner texts customers', () => {
  assert.equal(allowed({ id: U(1), name: 'O', role: 'owner', active: true }), true);
  for (const p of [null, { id: U(1), name: 'O', role: 'owner', active: false }, { id: U(2), name: 'I', role: 'it', active: true }, { id: U(3), name: 'S', role: 'tech', active: true }]) assert.equal(allowed(p), false);
});

test('numbers: ten digits in, +1 out; extensions, short and impossible numbers are refused', () => {
  for (const [raw, want] of [['713-231-4928', '+17132314928'], ['1 (281) 914-3080', '+12819143080'], ['+1 832 555 0142', '+18325550142'], ['28-914-3080', null], ['713-231-4928 x12', null],
    ['713-231-4928 ext. 4', null], ['013-231-4928', null], ['713-131-4928', null], ['', null], ['call the office', null]]) assert.equal(e164(raw), want, raw);
  assert.equal(pretty('+17132314928'), '(713) 231-4928');
});

test('the text gets the site name and always ends with the way off the list', () => {
  assert.equal(finalText('Cameras Onsite: a technician is on the way to {site} today.', ' Sample  Landing '), 'Cameras Onsite: a technician is on the way to Sample Landing today. Reply STOP to opt out.');
  assert.equal(finalText('Hello.\nReply STOP to opt out.', 'X'), 'Hello. Reply STOP to opt out.', 'not added twice');
  assert.equal(finalText('Tech at {site}, gate {site}.', ''), 'Tech at your site, gate your site. Reply STOP to opt out.');
});

test('a message with a blank left in it, or too long, cannot go', () => {
  assert.equal(textProblem(TEMPLATES.find((t) => t.key === 'holiday').text), 'Replace the words in [BRACKETS] first.');
  assert.equal(textProblem(TEMPLATES.find((t) => t.key === 'unit_down').text), '');
  assert.equal(textProblem(TEMPLATES.find((t) => t.key === 'tech_on_way').text), '');
  assert.equal(textProblem(''), 'Write the message first.');
  assert.equal(textProblem('Hello {name}, a tech is coming.'), 'Only {site} can be used as a fill-in.');
  assert.match(textProblem('x'.repeat(300)), /Keep it under 320 characters/);
  assert.deepEqual(TEMPLATES.map((t) => t.key), ['holiday', 'unit_down', 'tech_on_way', 'custom']);
});

test('texts go out 8 AM to 9 PM Central only', () => {
  for (const [iso, isQuiet] of [['2026-12-23T13:59:00Z', true], ['2026-12-23T14:00:00Z', false], ['2026-12-24T02:59:00Z', false], ['2026-12-24T03:00:00Z', true], ['2026-07-01T12:59:00Z', true], ['2026-07-01T13:00:00Z', false]])
    assert.equal(quiet(new Date(iso)), isQuiet, iso);
});

test('Watchful contact rows are read whatever the field names, at most twelve a site', () => {
  assert.deepEqual(siteContacts({ rows: [{ firstName: 'Ana', lastName: 'Synthetic', phoneNumber: '555-555-0101' }, { name: 'Ray', mobile: '(832) 555-0102', phone: '000' }, { email: 'x@y.test' }] }),
    [{ name: 'Ana Synthetic', phone: '555-555-0101' }, { name: 'Ray', phone: '(832) 555-0102' }]);
  assert.equal(siteContacts({ contacts: Array.from({ length: 30 }, (_, i) => ({ name: 'P' + i, phone: '1' })) }).length, 12);
  assert.deepEqual(siteContacts(null), []);
});

test('requests are read strictly', () => {
  assert.deepEqual(readRequest({ action: 'setup' }), { action: 'setup' });
  assert.deepEqual(readRequest({ action: 'contacts', sites: [U(1), U(1), 'nope', U(2)] }), { action: 'contacts', sites: [U(1), U(2)] });
  assert.equal(readRequest({ action: 'contacts', sites: [] }), null);
  assert.equal(readRequest({ action: 'contacts', sites: Array.from({ length: 26 }, (_, i) => U(i + 1)) }), null);
  const send = { action: 'send', request: U(9), from: '(713) 555-0100', template: 'tech_on_way', text: ' Tech  on the way to {site}. ', picks: [{ site: U(1), hashes: [H('a'), H('a'), 'bad'] }, { site: U(1), hashes: [H('b')] }, { site: U(2), hashes: [] }] };
  assert.deepEqual(readRequest(send), { action: 'send', request: U(9), from: '+17135550100', template: 'tech_on_way', text: 'Tech on the way to {site}.', picks: [{ site: U(1), hashes: [H('a')] }] });
  for (const bad of [{ ...send, from: '555' }, { ...send, template: 'promo' }, { ...send, request: 'x' }, { ...send, picks: [] }, { ...send, picks: [{ site: 'x', hashes: [H('a')] }] }, { ...send, text: 5 }]) assert.equal(readRequest(bad), null);
  // A phone number in the request is never a recipient: only a site and a person's hash are.
  assert.equal(JSON.stringify(readRequest({ ...send, to: '+17135559999', picks: [{ site: U(1), hashes: [H('a')], phone: '+17135559999' }] })).includes('9999'), false);
  assert.deepEqual(readRequest({ action: 'optout', on: true, phone: '713-555-0142', label: ' Ana ', reason: 'asked by text' }), { action: 'optout', on: true, hash: '', last4: '0142', phone: '+17135550142', label: 'Ana', reason: 'asked by text' });
  assert.deepEqual(readRequest({ action: 'optout', on: false, hash: H('c'), last4: '0142' }), { action: 'optout', on: false, hash: H('c'), last4: '0142', phone: '', label: '', reason: '' });
  for (const bad of [{ action: 'optout', on: true }, { action: 'optout', on: true, hash: H('c') }, { action: 'optout', on: 'yes', phone: '713-555-0142' }, { action: 'optout', on: true, phone: '12' }, { action: 'nope' }, null, []]) assert.equal(readRequest(bad), null);
});

test('only Dialpad numbers assigned to a person or a group can send', () => {
  assert.deepEqual(sendingNumbers([{ number: '+17135550100', target_type: 'office' }, { number: '+17135550100', target_type: 'user' }, { number: '+18325550101', target_type: 'user' },
    { number: '+18325550102', target_type: null, status: 'available' }, { number: 'junk', target_type: 'user' }, { number: '+18325550103', target_type: 'room' }]),
    [{ number: '+17135550100', label: '(713) 555-0100 (office)' }, { number: '+18325550101', label: '(832) 555-0101 (a person\u2019s line)' }]);
  assert.deepEqual(sendingNumbers(null), []);
});

test('a test text names the sending number and the words, never who gets it', () => {
  assert.deepEqual(readRequest({ action: 'test', from: '(713) 555-0100', text: '  Cameras Onsite: a technician is on the way to {site} today. ' }),
    { action: 'test', from: '+17135550100', text: 'Cameras Onsite: a technician is on the way to {site} today.' });
  // A number to send to in the request is ignored: the answer carries only from and text.
  assert.deepEqual(Object.keys(readRequest({ action: 'test', from: '7135550100', text: 'Hello there, this is a test.', to: '+18325550199', to_numbers: ['+18325550199'] })).sort(), ['action', 'from', 'text']);
  assert.equal(readRequest({ action: 'test', from: 'nope', text: 'Hello there, this is a test.' }), null);
  assert.equal(readRequest({ action: 'test', from: '7135550100' }), null);
});

test('the Stages call list joins Watchful\u2019s people: Watchful first, one row per number, no Stages row without a number', () => {
  const stages = stagesContacts([{ name: ' Cy  Sample ', number: '+18325550104', account: 'Sample Landing (W)' }, { name: 'Ana Synthetic', number: '+17135550101' }, { name: 'No Number', number: '' }, 7, null]);
  assert.deepEqual(stages, [{ name: 'Cy Sample', phone: '+18325550104' }, { name: 'Ana Synthetic', phone: '+17135550101' }]);
  assert.deepEqual(stagesContacts({ error: 'x' }), []);
  assert.equal(stagesContacts(Array.from({ length: 30 }, (_, i) => ({ name: 'P' + i, number: '+1713555' + String(1000 + i) }))).length, 12);
  const merged = mergeContacts([{ name: 'Ana S.', phone: '(713) 555-0101' }, { name: 'Front Desk', phone: '713-555-0100 x4' }], [...stages, { name: 'Odd', phone: '555' }]);
  assert.deepEqual(merged, [{ name: 'Ana S.', number: '+17135550101', source: 'Watchful' }, { name: 'Front Desk', number: '', source: 'Watchful' }, { name: 'Cy Sample', number: '+18325550104', source: 'Stages' }]);
  assert.deepEqual(mergeContacts([], stages).map((p) => p.source), ['Stages', 'Stages']);
  assert.deepEqual(mergeContacts([], []), []);
});

test('a holiday campaign request is a site id, a name and a private token: never a number, a link or the words', async () => {
  const { readRequest } = await import('./rules.ts');
  const S = '11111111-1111-4111-8111-111111111111', R = '99999999-9999-4999-8999-999999999999', T = 'abcdefghijklmnopqrstuvwxyzABCDEF';
  const ok = { action: 'campaign', kind: 'form', holiday: 'Memorial Day', answer_by: '2027-05-26', request: R, by: 'jmartin@camerasonsite.com', sites: [{ id: S.toUpperCase(), label: 'ACE Spring', token: T }, { id: S, label: 'Twice', token: T }] };
  const a = readRequest(ok);
  assert.equal(a.action, 'campaign');
  assert.deepEqual(a.sites, [{ id: S, label: 'ACE Spring', token: T }]);
  assert.equal(a.test, false);
  assert.equal(readRequest({ ...ok, kind: 'blast' }), null);
  assert.equal(readRequest({ ...ok, answer_by: 'soon' }), null);
  assert.equal(readRequest({ ...ok, sites: [] }), null);
  assert.equal(readRequest({ ...ok, sites: [{ id: S, label: 'ACE Spring', token: 'https://evil.example/x' }] }), null);
  assert.equal(readRequest({ ...ok, sites: [{ id: S, label: '', token: T }] }), null);
  assert.equal(readRequest({ ...ok, test: true, sites: [{ id: S, label: 'ACE Spring', token: 'test-' + T }] }).test, true);
});

test('the holiday text: one link for one site, a line per site for a person on several, and always the way off', async () => {
  const { campaignText, ANSWER_PAGE, CAMPAIGN_TEXT_MAX, dayWords } = await import('./rules.ts');
  const T = 'abcdefghijklmnopqrstuvwxyzABCDEF';
  assert.equal(dayWords('2027-05-26'), 'Wed May 26');
  const one = campaignText('form', 'Memorial Day', '2027-05-26', [{ label: 'Arcosa Aggregate \u2013 Conroe North', token: T }]);
  assert.equal(one, `Cameras Onsite: please choose Memorial Day camera monitoring for Arcosa Aggregate - Conroe North by Wed May 26: ${ANSWER_PAGE}?t=${T} No answer means no change. Questions: (281) 517-7600. Reply STOP to opt out.`);
  assert.ok(/^[\x20-\x7e]+$/.test(one), 'plain keyboard characters only');
  assert.match(campaignText('reminder', 'Memorial Day', '2027-05-26', [{ label: 'ACE Spring', token: T }]), /^Cameras Onsite reminder: we still need your Memorial Day camera monitoring choice for ACE Spring by Wed May 26: https/);
  const two = campaignText('form', 'Memorial Day', '2027-05-26', [{ label: 'Site A', token: T }, { label: 'Site B', token: T + '2' }]);
  assert.equal(two, `Cameras Onsite: please choose Memorial Day camera monitoring for each of your sites by Wed May 26. Site A: ${ANSWER_PAGE}?t=${T} Site B: ${ANSWER_PAGE}?t=${T}2 No answer means no change. Questions: (281) 517-7600. Reply STOP to opt out.`);
  // A link is never followed by a full stop, so a phone opens the right page.
  assert.ok(!/\?t=[A-Za-z0-9_-]+\./.test(one + two));
  const many = campaignText('form', 'Memorial Day', '2027-05-26', Array.from({ length: 30 }, (_, i) => ({ label: 'A long site name number ' + i, token: T })));
  assert.ok(many.length <= CAMPAIGN_TEXT_MAX);
  assert.match(many, /Call us about your other \d+ sites\./);
  assert.match(many, /Reply STOP to opt out\.$/);
});

test('one text per person however many due sites list them; what happened is told site by site', async () => {
  const { campaignPeople, campaignSites } = await import('./rules.ts');
  const A = { id: 'a', label: 'A', token: 't' }, B = { id: 'b', label: 'B', token: 't' }, C = { id: 'c', label: 'C', token: 't' }, D = { id: 'd', label: 'D', token: 't' };
  const p = (n) => ({ number: '+1713555' + n, hash: 'h' + n });
  const people = new Map([['a', [p('0001'), p('0002'), { number: '', hash: '' }]], ['b', [p('0001')]], ['c', []], ['d', null]]);
  const list = campaignPeople([A, B, C, D], people);
  assert.deepEqual(list.map((x) => [x.person.hash, x.sites.map((s) => s.id)]), [['h0001', ['a', 'b']], ['h0002', ['a']]]);
  const sites = campaignSites([A, B, C, D], people, [{ sites: [A, B], state: 'sent' }, { sites: [A], state: 'wait' }]);
  assert.deepEqual(sites.map((s) => [s.id, s.unread, s.people, s.texted, s.waiting]), [['a', false, 2, 1, 1], ['b', false, 1, 1, 0], ['c', false, 0, 0, 0], ['d', true, 0, 0, 0]]);
  const off = campaignSites([A], people, [{ sites: [A], state: 'off' }, { sites: [A], state: 'already' }, { sites: [A], state: 'failed' }]);
  assert.deepEqual([off[0].texted, off[0].off, off[0].failed], [1, 1, 1]);
});

test('a practice run: the real link, marked PRACTICE, and a request that could reach a customer is refused', async () => {
  const { practiceText, readRequest, ANSWER_PAGE } = await import('./rules.ts');
  const T = 'abcdefghijklmnopqrstuvwxyzABCDEF', ID = '11111111-2222-4333-8444-555555555555', REQ = '99999999-2222-4333-8444-555555555555';
  const text = practiceText('form', 'Practice Dec 24, 12:15 AM', '2026-12-24', { label: 'Helios 012 - COS Shop Test', token: T });
  assert.equal(text, `PRACTICE. Cameras Onsite: please choose Practice Dec 24, 12:15 AM camera monitoring for Helios 012 - COS Shop Test by Thu Dec 24: ${ANSWER_PAGE}?t=${T} No answer means no change. Questions: (281) 517-7600. Reply STOP to opt out.`);
  assert.match(practiceText('reminder', 'Practice', '2026-12-24', { label: 'S', token: T }), /^PRACTICE\. Cameras Onsite reminder:/);
  const ask = (extra) => readRequest({ action: 'campaign', kind: 'form', holiday: 'Practice', answer_by: '2026-12-24', request: REQ, by: '', sites: [{ id: ID, label: 'S', token: T }], ...extra });
  assert.equal(ask({}).practice, false, 'an ordinary campaign is never a practice');
  assert.equal(ask({ practice: true }).practice, true);
  assert.equal(ask({ practice: 'true' }).practice, false, 'only the boolean turns it on');
  assert.equal(ask({ practice: true, test: true }), null, 'not a test and a practice at once');
  assert.equal(ask({ practice: true, sites: [{ id: ID, label: 'S', token: 'test-' + T }] }), null, 'a practice carries the real link');
  const three = [0, 1, 2].map((i) => ({ id: ID.slice(0, -1) + i, label: 'S' + i, token: T }));
  assert.equal(ask({ practice: true, sites: three }), null, 'a practice is one or two sites, never a list');
});

// ---- Text replies (24 Dec 2026)
import { ANSWER_PAGE, campaignText, lineTarget, practiceText, REPLY_HOW, centralDay, confirmText, dialpadId, planReply, readAsks, readReply, readSmsEvent, replyLate, verifyEvent } from './rules.ts';
const T = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';

const ask = (over = {}) => ({ label: 'memorial_day_2027', holiday: 'Memorial Day', site: 'ACE Spring', person: 'Pat Lee', sites: 1, practice: false, answerBy: '2027-05-26', token: T, ...over });

test('a reply is read only when the whole message is one of the known answers', () => {
  for (const t of ['1', ' 1 ', '1.', 'Closed', 'CLOSED!', 'we are closed', "We're closed", 'option 1', '1 thanks', 'Hi 1']) assert.equal(readReply(t), 'closed', t);
  for (const t of ['2', 'no change', 'No Change.', 'open', "we're open", 'normal', '2 thank you']) assert.equal(readReply(t), 'normal', t);
  for (const t of ['STOP', 'stop', 'Stop texting me', 'unsubscribe', 'please take me off this list', 'wrong number', 'STOPALL', 'cancel']) assert.equal(readReply(t), 'stop', t);
  assert.equal(readReply('START'), 'start');
  // Anything COS would have to guess at goes to the Owner, never to the cameras.
  for (const t of ['', '1 but only Friday', 'closed Thursday open Friday', 'yes', 'ok', '12', 'call me', 'who is this', '1 2', 'not closed']) assert.equal(readReply(t), 'unclear', t);
});

test('an answer is saved only for one site of one open holiday, on or before the last day to answer', () => {
  const noon = new Date('2027-05-26T17:00:00Z');   // 26 May, noon Central: the last day itself is still in time
  assert.deepEqual(planReply('1', [ask()], noon), { kind: 'answer', ask: ask(), choice: 'closed' });
  assert.deepEqual(planReply('No change', [ask()], noon), { kind: 'answer', ask: ask(), choice: 'normal' });
  assert.equal(planReply('1', [ask()], new Date('2027-05-27T04:59:00Z')).kind, 'answer', '11:59 PM Central on the last day');
  assert.equal(planReply('1', [ask()], new Date('2027-05-27T05:01:00Z')).kind, 'late', 'a minute into the next Central day');
  assert.equal(planReply('1', [], noon).kind, 'unknown', 'a number COS did not text');
  assert.equal(planReply('1', [ask(), ask({ site: 'ACE Tomball' })], noon).kind, 'multi', 'two sites: which one?');
  assert.equal(planReply('1', [ask({ sites: 3 })], noon).kind, 'multi', 'their text listed three sites');
  assert.equal(planReply('1', [ask(), ask({ label: 'july_4_2027' })], noon).kind, 'multi', 'two holidays open at once');
  const odd = planReply('we close at noon friday', [ask()], noon);
  assert.equal(odd.kind, 'unclear'); assert.equal(odd.ask.site, 'ACE Spring', 'the Owner is told who and which site');
  // STOP is honoured from anyone, asked or not, late or not.
  assert.equal(planReply('STOP', [], noon).kind, 'stop');
  assert.equal(planReply('stop', [ask(), ask({ site: 'B' })], new Date('2027-06-30T12:00:00Z')).kind, 'stop');
  assert.equal(replyLate('', noon), true, 'no date is never "in time"');
  assert.equal(centralDay(new Date('2027-01-01T05:59:00Z')), '2026-12-31');
});

test('only well-formed asks are used, one per holiday and site, and the token never has to be a test link', () => {
  const rows = readAsks([{ label: 'a_b_c', holiday: 'A', site: 'S', person: 'P', sites: 1, practice: true, answer_by: '2027-05-26', token: T },
    { label: 'a_b_c', holiday: 'A', site: 'S', token: T }, { label: 'x_y_z', site: 'S', token: 'short' }, { label: 'x_y_z', site: 'S', token: 'test-' + T }, null, 'junk']);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { label: 'a_b_c', holiday: 'A', site: 'S', person: 'P', sites: 1, practice: true, answerBy: '2027-05-26', token: T });
  assert.deepEqual(readAsks(null), []);
});

test('a person with one site is told how to answer by text; several sites and the old wording are unchanged', () => {
  const one = campaignText('form', 'Memorial Day', '2027-05-26', [{ label: 'ACE Spring', token: T }], true);
  assert.equal(one, `Cameras Onsite: please choose Memorial Day camera monitoring for ACE Spring by Wed May 26. ${REPLY_HOW} For other times: ${ANSWER_PAGE}?t=${T} No answer means no change. Questions: (281) 517-7600. Reply STOP to opt out.`);
  assert.match(campaignText('reminder', 'Memorial Day', '2027-05-26', [{ label: 'ACE Spring', token: T }], true), /^Cameras Onsite reminder: we still need your Memorial Day camera monitoring choice for ACE Spring by Wed May 26\. Reply 1 if you will be CLOSED/);
  assert.ok(!/[^\x20-\x7e]/.test(one), 'plain keyboard characters only');
  // The reply line adds no piece: a holiday text was three pieces before it (153 characters a piece) and still is.
  const long = [{ label: 'Arcosa Aggregate - Conroe North', token: T }];
  assert.equal(Math.ceil(campaignText('reminder', 'Memorial Day', '2027-05-26', long, true).length / 153), Math.ceil(campaignText('reminder', 'Memorial Day', '2027-05-26', long).length / 153));
  assert.ok(campaignText('reminder', 'Memorial Day', '2027-05-26', long, true).length <= 459);
  // Without reply reading the words are exactly what they were.
  assert.equal(campaignText('form', 'Memorial Day', '2027-05-26', [{ label: 'ACE Spring', token: T }]), campaignText('form', 'Memorial Day', '2027-05-26', [{ label: 'ACE Spring', token: T }], false));
  assert.ok(!campaignText('form', 'Memorial Day', '2027-05-26', [{ label: 'ACE Spring', token: T }]).includes('Reply 1'));
  // Several sites: links only, whatever the setting, because a bare "1" could not say which site.
  const two = [{ label: 'ACE Spring', token: T }, { label: 'ACE Tomball', token: T.replace('A', 'B') }];
  assert.equal(campaignText('form', 'Memorial Day', '2027-05-26', two, true), campaignText('form', 'Memorial Day', '2027-05-26', two));
  assert.match(practiceText('form', 'Practice', '2026-12-24', { label: 'Solar Spotter 058 Test', token: T }, true), /^PRACTICE\. Cameras Onsite: .* Reply 1 if you will be CLOSED/);
});

test('the text back says what COS understood and how to change it', () => {
  const a = { site: 'ACE Spring', holiday: 'Memorial Day', answerBy: '2027-05-26' };
  assert.equal(confirmText(a, 'closed', '24-hour monitoring from Fri May 28, 6:00 PM through Tue Jun 1, 7:00 AM.'),
    'Cameras Onsite: got it. ACE Spring is set to CLOSED for Memorial Day: 24-hour monitoring from Fri May 28, 6:00 PM through Tue Jun 1, 7:00 AM. Reply 2 for no change by Wed May 26. Questions: (281) 517-7600.');
  assert.equal(confirmText(a, 'normal', 'No change: your site keeps its normal schedule.'),
    'Cameras Onsite: got it. ACE Spring stays on its normal schedule for Memorial Day. Reply 1 if you will be closed by Wed May 26. Questions: (281) 517-7600.');
  assert.ok(!/[^\x20-\x7e]/.test(confirmText({ site: 'Caf\u00e9 \u2013 North', holiday: 'Memorial Day', answerBy: '' }, 'closed', 'x')));
});

const sign = async (payload, secret, alg = 'HS256') => {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), body = enc({ alg, typ: 'JWT' }) + '.' + enc(payload);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return body + '.' + Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))).toString('base64url');
};
test('only an event Dialpad signed with the shared secret is believed', async () => {
  const secret = 'a'.repeat(64), event = { id: 6611389444997120, direction: 'inbound', from_number: '+18325550142', to_number: ['+12815177600'], text: ' 1 ' };
  const jwt = await sign(event, secret);
  assert.deepEqual(readSmsEvent(await verifyEvent(jwt, secret)), { id: '6611389444997120', direction: 'inbound', from: '+18325550142', to: '+12815177600', lines: ['+12815177600'], text: '1' });
  assert.equal(await verifyEvent(jwt, 'b'.repeat(64)), null, 'another secret');
  assert.equal(await verifyEvent(jwt.slice(0, -3) + 'AAA', secret), null, 'a changed signature');
  const [h, , sig] = jwt.split('.');
  assert.equal(await verifyEvent(h + '.' + Buffer.from(JSON.stringify({ ...event, text: 'STOP' })).toString('base64url') + '.' + sig, secret), null, 'changed words');
  assert.equal(await verifyEvent(await sign(event, secret, 'none'), secret), null, 'an unsigned-style header');
  assert.equal(await verifyEvent(JSON.stringify(event), secret), null, 'plain JSON is not a signed event');
  assert.equal(await verifyEvent(jwt, ''), null);
  assert.equal(readSmsEvent(null), null);
});

test('an event without words is told apart from an empty one, and ids are never rounded', () => {
  assert.equal(readSmsEvent({ id: '5095632026419200', direction: 'inbound', from_number: '+18325550142', to_number: '+12815177600' }).text, null, 'no words: the key lacks content export');
  assert.equal(readSmsEvent({ id: 1, direction: 'inbound', from_number: '+18325550142', to_number: [], text_content: 'two' }).text, 'two');
  assert.equal(readSmsEvent({ id: 1, direction: 'inbound', from_number: 'short', to_number: [] }).from, null);
  assert.equal(readSmsEvent({ direction: 'inbound' }), null);
  assert.equal(dialpadId('{"hook_url":"https://x","id":"99999999999999999999","signature":{"algo":"HS256","type":"jwt"}}'), '99999999999999999999');
  assert.equal(dialpadId('{"direction":"inbound","enabled":true,"webhook":{"hook_url":"https://x","id":"6183653394612224","signature":{"algo":"HS256","secret":"s","type":"jwt"}},"id":"5620703441190912"}'), '5620703441190912', 'the subscription, not the webhook inside it');
  assert.equal(dialpadId('{"error":"no"}'), '');
});

test('the new Owner actions are read strictly, and a campaign carries the holiday label or none', () => {
  assert.deepEqual(readRequest({ action: 'replies' }), { action: 'replies' });
  assert.deepEqual(readRequest({ action: 'replies_on' }), { action: 'replies_on' });
  assert.deepEqual(readRequest({ action: 'replies_off' }), { action: 'replies_off' });
  assert.deepEqual(readRequest({ action: 'reply_done', id: 7 }), { action: 'reply_done', id: 7 });
  for (const id of ['7', 0, -1, 1.5, null]) assert.equal(readRequest({ action: 'reply_done', id }), null);
  const c = { action: 'campaign', kind: 'form', holiday: 'Memorial Day', answer_by: '2027-05-26', request: '11111111-2222-4333-8444-555555555555', by: '', sites: [{ id: '11111111-2222-4333-8444-555555555555', label: 'ACE Spring', token: T }] };
  assert.equal(readRequest({ ...c, label: 'memorial_day_2027' }).label, 'memorial_day_2027');
  assert.equal(readRequest(c).label, '', 'an older caller: nobody is told they can reply');
  assert.equal(readRequest({ ...c, label: 'Memorial Day!' }).label, '');
});

test('the office line is found in Dialpad\u2019s number list without ever parsing an id as a number', () => {
  const list = '{"items":[{"area_code":"832","number":"+18325550101","status":"user","target_id":5000000000000001,"target_type":"user"},' +
    '{"area_code":"281","company_id":4000000000000009,"number":"+12815177600","office_id":6000000000000002,"status":"office","target_id":61234567890123456789,"target_type":"office"}],"cursor":"abc"}';
  assert.deepEqual(lineTarget(list, '+12815177600'), { type: 'office', id: '61234567890123456789' });
  assert.deepEqual(lineTarget(list, '+18325550101'), { type: 'user', id: '5000000000000001' });
  assert.equal(lineTarget(list, '+17135550100'), null, 'a number Dialpad does not list');
  assert.equal(lineTarget('{"items":[{"number":"+12815177600","status":"available"}]}', '+12815177600'), null, 'a number that belongs to nobody');
  assert.equal(lineTarget(list, '2815177600'), null);
  assert.equal(lineTarget(null, '+12815177600'), null);
  // A text to several lines is read when the office line is one of them.
  assert.deepEqual(readSmsEvent({ id: 1, direction: 'inbound', from_number: '+18325550142', to_number: ['+18325550101', '(281) 517-7600', 7] }).lines, ['+18325550101', '+12815177600']);
});

import { providerListShape, providerListDiagnostic } from './rules.ts';
test('provider diagnostic request rejects parameters and leaves owner authorization unchanged', () => {
  assert.deepEqual(readRequest({ action: 'reply_provider_diagnostic' }), { action: 'reply_provider_diagnostic' });
  assert.equal(readRequest({ action: 'reply_provider_diagnostic', path: 'sms' }), null);
  assert.equal(allowed({ id: U(1), name: 'O', role: 'owner', active: true }), true);
  assert.equal(allowed({ id: U(1), name: 'T', role: 'tech', active: true }), false);
});
test('provider diagnostic records omission without claiming empty inventory', () => {
  const report = providerListShape({}, 'webhooks', 'https://example.invalid/inbound', null);
  assert.equal(report.shape.items, 'absent');
  assert.equal(report.cursorState, 'absent');
  assert.equal(report.lists[0].count, null);
});
test('provider diagnostic never exposes provider values or arbitrary key names', () => {
  const raw={items:[{hook_url:'https://example.invalid/inbound/',secret:'VERY_PRIVATE'},{hook_url:'https://private.invalid/AA'},{hook_url:null}],cursor:'CURSOR_PRIV', error:'ERR_PRIV', PRIVATE_KEY:'PRIVATE_VAL'};
  const report=providerListShape(raw,'webhooks','https://example.invalid/inbound',null);
  assert.equal(report.lists[0].exactMatches,1);
  assert.equal(report.lists[0].unidentifiable,1);
  assert.equal(report.otherKeyCount,1);
  assert.equal(report.cursorState,'nonempty');
  assert.doesNotMatch(JSON.stringify(report), /VERY_PRIVATE|private.invalid|example.invalid|CURSOR_PRIV|ERR_PRIV|PRIVATE_KEY|PRIVATE_VAL/);
});
test('provider subscription target IDs compare exactly, unsafe numeric IDs remain unknown', () => {
  const report=providerListShape({items:[{target_type:'office',target_id:'12345678901234567890'},{target_type:'office',target_id:12345678901234567890},{target_type:'office',target_id:456},{target_type:'user',target_id:'12345678901234567890'}],cursor:null},'subscriptions','',{type:'office',id:'12345678901234567890'});
  assert.deepEqual(report.lists[0],{key:'items',count:4,exactMatches:1,unidentifiable:1});
  assert.doesNotMatch(JSON.stringify(report),/12345678901234567890|456/);
});
test('provider diagnostic traverses bounded GET pages and preserves explicit versus missing termination', async () => {
  let calls=[];
  const get=async(path,query)=>{calls.push([path,query]);return Response.json(calls.length===1?{items:[],cursor:'CURSOR_PRIVATE'}:{items:[],cursor:null})};
  const report=await providerListDiagnostic(get,'webhooks','',null);
  assert.deepEqual(calls,[['webhooks',''],['webhooks','?cursor=CURSOR_PRIVATE']]);
  assert.equal(report.stop,'explicit_end');
  assert.doesNotMatch(JSON.stringify(report),/CURSOR_PRIVATE/);
  assert.equal((await providerListDiagnostic(async()=>Response.json({}), 'subscriptions/sms','',null)).stop,'missing_cursor');
  assert.equal((await providerListDiagnostic(async()=>Response.json({items:[],cursor:'next'}),'webhooks','',null)).stop,'repeated_cursor');
  let n=0;
  assert.equal((await providerListDiagnostic(async()=>Response.json({items:[],cursor:String(++n)}),'webhooks','',null)).stop,'page_limit');
  assert.equal(n,6);
});
test('provider diagnostic fails safely on errors without returning details', async () => {
  const error=await providerListDiagnostic(async()=>Response.json({message:'PRIVATE_DETAIL',PRIVATE_KEY:'secret'},{status:403}),'subscriptions/sms','',null);
  assert.equal(error.stop,'http_error');assert.equal(error.pages[0].status,403);
  assert.doesNotMatch(JSON.stringify(error),/PRIVATE_DETAIL|PRIVATE_KEY|secret/);
  assert.equal((await providerListDiagnostic(async()=>new Response('SENSITIVE_RAW'),'webhooks','',null)).stop,'not_json');
  assert.equal((await providerListDiagnostic(async()=>{throw Error('SENSITIVE_EXCEPTION')},'webhooks','',null)).stop,'request_failed');
});
