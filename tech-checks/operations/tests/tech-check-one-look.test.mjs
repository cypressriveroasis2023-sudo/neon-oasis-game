import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {INTAKE_CHECKS as handoffChecks, INTAKE_QUESTIONS as handoffQuestions, INTAKE_HINTS as handoffHints, RECEIPT_EYE_CHECKS} from '../../transfers/model.js';
import {INTAKE_CHECKS as returnChecks, INTAKE_QUESTIONS as returnQuestions, INTAKE_HINTS as returnHints} from '../../ticketfree-returns/model.js';

// James, 24 Dec 2026: one loop, one look, one set of words between IT and Service.
// The handoff desk, the returns tool and the truck screens were built at different times; these hold them together.
const root = new URL('../../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');

test('a unit coming back is asked the same questions on the handoff desk and in the returns tool', () => {
  assert.deepEqual(Object.keys(handoffQuestions), [...handoffChecks]);
  assert.deepEqual(Object.keys(returnQuestions), returnChecks.map(([key]) => key));
  assert.deepEqual({...returnQuestions}, {...handoffQuestions});
  assert.deepEqual({...returnHints}, {...handoffHints});
  for (const question of Object.values(handoffQuestions)) assert.match(question, /\?$/);
});

test('every IT check reads as a question, so it can be the heading of its own step', () => {
  globalThis.window = globalThis;
  createRequire(import.meta.url)('../../tech-check-rules.js');
  const rules = globalThis.TechCheckRules;
  let seen = 0;
  for (const family of ['Sniper', 'Ranger', 'Spotter', 'Solar Spotter', 'Recon 2', 'Helios']) {
    for (const purpose of ['DELIVERY', 'BACKUP']) {
      for (const step of rules.itChecklist({equipment_type: family, purpose, unit_tag: '001', required_battery_count: 2}, 1)) {
        if (step.kind !== 'bool') continue;
        seen++;
        assert.match(step.label, /\?\s*$/, family + ' ' + purpose + ' ' + step.field);
      }
    }
  }
  assert.ok(seen > 100);
});

test('the answers are the same words in every tool: Pass, Problem, and Not yet at IT check-out', async () => {
  const [desk, guide, returnsHost, returnsPhone] = await Promise.all([
    read('transfers/desk.js'), read('transfers/phone-guide.js'), read('ticketfree-returns/host.js'), read('ticketfree-returns/phone-steps.js'),
  ]);
  assert.match(desk, /twoWay\(pick,'Pass','Problem'\)/);
  assert.match(desk, /twoWay\(n,'Pass','Problem'\)/);
  assert.match(guide, /action\('Pass',\(\) => answer\(true\),true\), no = action\('Not yet'/);
  assert.match(returnsPhone, /\[\['Pass',true\],\['Problem',false\]\]/);
  assert.match(returnsHost, /\['true','Pass'\],\['false','Problem'\]/);
  for (const [name, source] of [['transfers/desk.js', desk], ['ticketfree-returns/host.js', returnsHost], ['ticketfree-returns/phone-steps.js', returnsPhone]]) {
    assert.doesNotMatch(source, /Pass \/ not applicable|Issue found|Needs repair \/ attention/, name);
  }
});

test('the handoff, returns and truck screens carry COS icons, never an emoji', async () => {
  const emoji = /\p{Extended_Pictographic}/u;
  for (const folder of ['transfers', 'ticketfree-returns', 'truck-moves', 'start-here', 'cos-look']) {
    for (const file of await readdir(new URL(folder + '/', root))) {
      if (!/\.(js|css)$/.test(file)) continue;
      const source = await read(folder + '/' + file);
      assert.equal(emoji.exec(source)?.[0], undefined, folder + '/' + file);
    }
  }
});

test('the main button is COS gold with dark words in all three tools, and red is never a filled button', async () => {
  const blue = 'linear-gradient(180deg,#f6dc84 0%,#e2b544 55%,#c9962a 100%)'; // the new COS gold (James, 31 Dec 2026)
  const [desk, returns, truck] = await Promise.all([read('transfers/desk.css'), read('ticketfree-returns/style.css'), read('truck-moves/style.css')]);
  assert.ok(desk.includes('.tc-transfer .tc-guide-next{background:' + blue));
  assert.ok(returns.includes('.cos-ticketfree-dialog .cos-ticketfree-primary,.cos-ticketfree-dialog .cos-simple-receive{background:' + blue));
  assert.ok(truck.includes('.tm-go{background:' + blue));
  // the last .tm-go rule wins; the older filled red one must stay overridden
  assert.ok(truck.lastIndexOf('.tm-go{background:' + blue) > truck.lastIndexOf('.tm-go{background:#c8102e'));
  // one camera button for a photo in each tool (the browser's own file box stays underneath, out of sight)
  assert.match(returns, /\.cos-return-file\{position:absolute!important/);
  assert.match(truck, /\.tm-photo\{gap:12px;min-height:96px/);
});

// Step 2 (24 Dec 2026): when IT hands a unit over, Service answers what eyes can see, in the words a tech already knows
// from taking a unit off another truck. The database accepts exactly these two answers for a receipt.
test('a unit handed over by IT is asked the same two things as a unit taken from another truck', async () => {
  assert.deepEqual(RECEIPT_EYE_CHECKS.map(c => c.field), ['number_matches', 'no_damage']);
  assert.deepEqual(RECEIPT_EYE_CHECKS.map(c => c.ask('Sniper 001')), ['Does the unit say Sniper 001?', 'Is it free of damage?']);
  const truck = await read('truck-moves/host.js');
  assert.match(truck, /\['number_matches', u => 'Does the unit say ' \+ unitName\(u\) \+ '\?'/);
  assert.match(truck, /\['no_damage', \(\) => 'Is it free of damage\?'/);
  const sql = await read('database-maintenance/techcheck-receipt-eye-checks-v1.sql');
  assert.match(sql, /foreach field in array array\['number_matches','no_damage'\] loop/);
  // IT's bench list is no longer put in front of Service on a receipt
  const desk = await read('transfers/desk.js');
  const receipt = desk.slice(desk.indexOf('const receiptChecks='), desk.indexOf('function serviceChecks('));
  assert.ok(receipt.length > 0 && !/itChecklist/.test(receipt));
  for (const check of RECEIPT_EYE_CHECKS) assert.ok(check.problem && !/_/.test(check.problem));
});
