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
