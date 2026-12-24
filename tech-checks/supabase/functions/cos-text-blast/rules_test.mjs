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
