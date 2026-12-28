// Text customers (More > Text customers), 23 Dec 2026, upgrade 6. The screen's pure logic, and that its preview says
// exactly what the server will send.
import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_SITES, findSites, finalText, parsePeople, parseResults, parseSetup, resultLine, sendPlan, stateWords, textProblem, textable} from '../src/textBlast.ts';
import * as serverRules from '../../supabase/functions/cos-text-blast/rules.ts';
const server = serverRules.TEMPLATES ? serverRules : serverRules.default;   // the functions folder is not an ES module package
import {approvedToolGroups} from '../src/approvedCosNavigation.ts';
import {hiddenWorkspaces, readWorkspaceRoute, workspaceHash} from '../src/workspaceNavigation.ts';
import {H, U, people, setup} from './fixtures/text-blast-fixtures.mjs';

test('the preview and the server say the same thing about every message', () => {
  const texts = [...server.TEMPLATES.map(t => t.text), '', 'Hi', 'Tech at {site} now.\nGate is open.', 'Hello {name}.', 'Call us. Reply STOP to opt out.', 'x'.repeat(250), 'x'.repeat(300), 'Closed [DATES].'];
  for (const t of texts) {
    assert.equal(textProblem(t), server.textProblem(t), t);
    for (const site of ['Sample Landing', '', '  Two   Words  ']) assert.equal(finalText(t, site), server.finalText(t, site), t);
  }
  assert.equal(MAX_SITES, server.MAX_SITES);
});

test('the server\u2019s answers are read strictly', () => {
  const s = parseSetup(setup());
  assert.equal(s.dialpad.ready, true);
  assert.deepEqual(s.dialpad.numbers.map(n => n.number), ['+17135550100', '+18325550101']);
  assert.equal(s.sites.length, 4);
  assert.deepEqual(s.templates.map(t => t.key), ['holiday', 'unit_down', 'tech_on_way', 'custom']);
  assert.deepEqual([s.optouts.length, s.recent.today, s.recent.cap, s.recent.sends.length, s.maxTexts, s.quiet], [1, 3, 300, 1, 40, false]);
  assert.equal(parseSetup({dialpad: null}), null);
  assert.equal(parseSetup(null), null);
  const none = parseSetup(setup({sites: null, sitesError: 'Watchful answered 500', dialpad: {ready: false, numbers: [{number: 'junk'}], error: 'Dialpad refused the key.'}}));
  assert.deepEqual([none.sites, none.sitesError, none.dialpad.ready, none.dialpad.numbers.length], [null, 'Watchful answered 500', false, 0]);
  const p = parsePeople({contacts: people()});
  assert.deepEqual(p[U(1)].map(x => [x.name, textable(x)]), [['Ana Synthetic', true], ['Ray Example', false], ['Front Desk', false]]);
  assert.deepEqual(parsePeople(null), {});
  assert.deepEqual(parseResults({results: [{site: U(1), siteName: 'A', name: 'Ana', last4: '0101', state: 'sent'}, 5]}), [{site: U(1), siteName: 'A', name: 'Ana', last4: '0101', state: 'sent', error: ''}]);
});

test('sites are found by every word typed, picked ones left out', () => {
  const sites = parseSetup(setup()).sites;
  assert.deepEqual(findSites(sites, 'sample', []).map(s => s.name), ['Sample Landing', 'Sample Tower']);
  assert.deepEqual(findSites(sites, 'sample  tow', []).map(s => s.name), ['Sample Tower']);
  assert.deepEqual(findSites(sites, 'sample', [U(1)]).map(s => s.name), ['Sample Tower']);
  assert.deepEqual(findSites(sites, '  ', []), []);
});

test('one text per person, never to someone off the list or with no number', () => {
  const p = parsePeople({contacts: people()});
  // Ana is on both sites and ticked on both: she gets one text, from the first site picked.
  const plan = sendPlan([U(1), U(2)], {[U(1)]: [H('a'), H('b'), 'made-up'], [U(2)]: [H('a'), H('d')]}, p);
  assert.deepEqual(plan, {picks: [{site: U(1), hashes: [H('a')]}, {site: U(2), hashes: [H('d')]}], texts: 2, sites: 2});
  assert.deepEqual(sendPlan([U(2), U(1)], {[U(1)]: [H('a')], [U(2)]: [H('a')]}, p).picks, [{site: U(2), hashes: [H('a')]}]);
  assert.deepEqual(sendPlan([U(1)], {[U(1)]: [H('b')]}, p), {picks: [], texts: 0, sites: 0}, 'Ray is off the list');
  assert.deepEqual(sendPlan([U(3)], {[U(3)]: [H('a')]}, p), {picks: [], texts: 0, sites: 0}, 'a site whose people were never read');
});

test('a send is summed up in plain words', () => {
  const rows = ['sent', 'sent', 'off', 'recent', 'failed', 'unknown'].map(state => ({site: U(1), siteName: 'A', name: 'x', last4: '0000', state, error: ''}));
  assert.equal(resultLine(rows), '2 sent, 2 skipped, 1 not sent, 1 not known.');
  assert.equal(resultLine(rows.slice(0, 2)), '2 sent.');
  assert.equal(resultLine([]), '0 sent.');
  assert.equal(stateWords('off'), 'Skipped: off the list');
  assert.equal(stateWords('anything else'), 'Not sent');
});

test('Text customers is a More tool with its own address, last in the list', () => {
  assert.equal(approvedToolGroups[0].items.at(-1), 'Text customers');
  assert.ok(hiddenWorkspaces.includes('Text customers'));
  const hash = workspaceHash({workspace: 'Text customers', jobId: '', detail: false});
  assert.equal(hash, '#text-customers');
  assert.equal(readWorkspaceRoute(hash).workspace, 'Text customers');
});

test('the screen learns only the last four digits of the test number', () => {
  assert.equal(parseSetup(setup()).testLast4, '0199');
  assert.equal(parseSetup(setup({test: null})).testLast4, '');
  assert.equal(parseSetup(setup({test: {last4: '+18325550199'}})).testLast4, '');
});

test('each person carries where they came from, and the Stages list is summed up only when there is one', () => {
  const p = parsePeople({contacts: {[U(1)]: [{name: 'A', phone: '(713) 555-0101', last4: '0101', hash: H('a'), off: false, source: 'Watchful'}, {name: 'B', phone: '(832) 555-0104', last4: '0104', hash: H('d'), off: false, source: 'Stages'},
    {name: 'C', phone: '', last4: '', hash: '', off: false, source: 'Somewhere else'}, {name: 'D', phone: '', last4: '', hash: '', off: false}]}});
  assert.deepEqual(p[U(1)].map(x => x.source), ['Watchful', 'Stages', '', '']);
  assert.equal(parseSetup(setup()).stages, null, 'no list on COS: nothing is claimed');
  assert.equal(parseSetup(setup({stages: {people: 0, sites: 0, at: null}})).stages, null);
  assert.deepEqual(parseSetup(setup({stages: {people: 193, sites: 87, at: '2026-12-23T23:40:00Z'}})).stages, {people: 193, sites: 87, at: '2026-12-23T23:40:00Z'});
});

// ---- Text replies (24 Dec 2026)
test('the reply list: null where the server has no reply reading, and each reply says what COS did', async () => {
  const {parseReplies, parseSetup, replyLines, repliesStatus} = await import('../src/textBlast.ts');
  const fx = await import('./fixtures/text-blast-fixtures.mjs');
  assert.equal(parseSetup(fx.setup()).replies, null, 'the server before reply reading: the screen stays as it was');
  for (const bad of [null, [], 'x', {}, {settings: {}}, {settings: {enabled: 'yes'}}]) assert.equal(parseReplies(bad), null);
  const r = parseSetup(fx.setup({replies: fx.replies()})).replies;
  assert.deepEqual({on: r.on, proven: r.proven, wordless: r.wordless, open: r.open.length, done: r.done.length}, {on: true, proven: true, wordless: false, open: 2, done: 2});
  assert.deepEqual(replyLines(r.open[0]), {who: 'Ana Synthetic \u00b7 ends 0101', words: 'We close at noon Friday', did: 'Could not be read. COS could not read this as 1 (closed) or 2 (no change).', where: 'Memorial Day \u00b7 Sample Landing'});
  assert.deepEqual(replyLines(r.open[1]), {who: 'Number ending 0177', words: 'Who is this?', did: 'No open holiday question. COS has texted this number, but not about a holiday that is still open.', where: ''});
  assert.equal(replyLines(r.done[0]).did, 'Saved: Closed, 24-hour monitoring. COS texted back what it saved.');
  assert.equal(replyLines(parseReplies(fx.replies({done: [fx.reply({kind: 'answer', choice: 'normal', confirm: 'failed'})]})).done[0]).did, 'Saved: No change. The text back did not go.');
  assert.equal(replyLines(r.done[1]).did, 'Taken off the list. COS will not text this number again.', 'the heading words are not said twice');
  // Rows without an id, and fields of the wrong kind, never reach the screen.
  const odd = parseReplies(fx.replies({open: [{id: 0, words: 'x'}, {id: 9, last4: '12', choice: 'maybe', confirm: 7, words: 5}, 'junk']}));
  assert.deepEqual(odd.open.map(x => [x.id, x.last4, x.choice, x.confirm, x.words]), [[9, '', '', '', '']]);

  // The status line never tells the Owner customers can reply before a reply has been seen to arrive with its words.
  assert.equal(repliesStatus(parseReplies(fx.replies({settings: {enabled: false}}))).tone, 'off');
  const unproven = repliesStatus(parseReplies(fx.replies({settings: {proven_at: null}})));
  assert.equal(unproven.tone, 'warn'); assert.match(unproven.text, /customers are not told they can answer by text/);
  const bare = repliesStatus(parseReplies(fx.replies({settings: {proven_at: null, wordless_at: '2026-12-23T15:00:00Z'}})));
  assert.equal(bare.tone, 'warn'); assert.match(bare.text, /Message content export/);
  assert.equal(repliesStatus(r).tone, 'ok');
  // Turned off: nothing claims to be proven.
  assert.equal(parseReplies(fx.replies({settings: {enabled: false}})).proven, false);
});

test('provider diagnostic shows only fixed structural fields and safe numeric counts', async()=>{
 const {providerDiagnosticLines}=await import('../src/textBlast.ts');
 const {providerListShape}=await import('../../supabase/functions/cos-text-blast/rules.ts');
 const raw={items:[],secret:'PRIVATE',cursor:null};
 const result={ok:true,diagnosticOnly:true,exactOfficeTargetVerified:false,webhooks:{stop:'explicit_end',pages:[{status:200,summary:providerListShape(raw,'webhooks','',null)}]},subscriptions:{stop:'missing_cursor',pages:[{status:200,summary:providerListShape({},'subscriptions','',null)}]}};
 const lines=providerDiagnosticLines(result);
 assert.ok(lines.some(l=>l.includes('items=array')));
 assert.ok(lines.some(l=>l.includes('Cursor absent; list not proven complete')));
 assert.doesNotMatch(lines.join(' '),/PRIVATE|secret/);
 assert.equal(providerDiagnosticLines({...result,diagnosticOnly:false}),null);
 assert.equal(providerDiagnosticLines({...result,webhooks:{...result.webhooks,stop:'PRIVATE_URL'}}),null);
 const malformed=structuredClone(result);malformed.webhooks.pages[0].summary.shape.items='https://private.invalid';assert.equal(providerDiagnosticLines(malformed),null);
});
