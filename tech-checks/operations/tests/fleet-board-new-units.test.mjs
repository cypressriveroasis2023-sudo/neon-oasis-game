// The patched reader runs here on a made-up sheet; only the network is replaced.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';

const repo = fileURLToPath(new URL('../../../', import.meta.url)), FILE = 'productTcpRuntime.ts';
const patch = JSON.parse(readFileSync(join(repo, '.github/function-patches/cos-operations-pages/new-units-v175.json'), 'utf8'));
const sha = s => createHash('sha256').update(s).digest('hex');
const original = readFileSync(join(repo, patch.sourceDir, FILE), 'utf8');
let patched = original;
for (const e of patch.edits) { assert.equal(e.file, FILE); assert.equal(patched.split(e.needle).length - 1, e.occurrences); patched = patched.split(e.needle).join(e.replacement); }
const dir = mkdtempSync(join(tmpdir(), 'board-new-units-'));
const load = async (name, text) => { writeFileSync(join(dir, name), stripTypeScriptTypes(text)); return import(pathToFileURL(join(dir, name)).href); };
const before = await load('before.mjs', original), after = await load('after.mjs', patched);

const BOOK = '1eV9dx7z1deyA5w9iaVNpP0D5_otkfF-dLiC5wuAlbtA', LABEL = 'MHelpDesk pull accepted 2026-11-04 06:36 CT', HASH = 'a'.repeat(64);
const unit = (productId, unitNumber, placement, ip = '') => ({productId, unitNumber, placement, ip, customer: placement === 'SHOP' ? 'Cameras Onsite LLC' : 'Site ' + productId});
const base = [unit('11', 'Sniper 1', 'FIELD', '8.8.8.8'), unit('12', 'Sniper 2', 'FIELD', '8.8.4.4'), unit('13', 'Stand 3', 'SHOP')];
const shop = unit('90', 'Helios 021', 'SHOP'), field = unit('91', 'Helios 022', 'FIELD');

async function ask(runtime, {mhelp = base, overview = base, index = base} = {}) {
  const now = Date.now(), at = new Date(now - 60000).toISOString(), calls = [];
  const sheets = {
    'UNIT OVERVIEW!A': [['EQUIPMENT TYPE', 'UNIT #', 'PLACEMENT', 'STATUS', 'CUSTOMER'], ...overview.map(u => ['SNIPERS', u.unitNumber, u.placement, '', u.customer])],
    'UNIT OVERVIEW!O': [['MHELP EQUIPMENT ID'], ...overview.map(u => [u.productId])],
    'UNIT OVERVIEW!Q': [['TRACKER PLACEMENT', 'MHELP PLACEMENT'], ...overview.map(u => [u.placement, u.placement])],
    'MHELP MATCH INDEX!A': [['TRACKER MATCH KEY', 'MHELP EQUIPMENT ID'], ...index.map(u => ['SNIPERS|' + u.unitNumber, u.productId])],
    'MHELP MATCH INDEX!D': [['MHELP EQUIPMENT NAME', 'MHELP CUSTOMER / SITE'], ...index.map(u => [u.unitNumber, u.customer])],
    'MHELP MATCH INDEX!H': [['MHELP SOURCE EXPORT'], ...index.map(() => [LABEL])],
    'UNIT OVERVIEW!H': [['IP'], ...overview.map(u => [u.ip])],
    'WALL-E!A': [['UNIT #', 'PLACEMENT']], 'WALL-E!G': [['IP']], 'WALL-E!BE': [['MHELP EQUIPMENT ID', 'MASTER MEMBERSHIP', 'MHELP PLACEMENT', 'LIFECYCLE RESTRICTION']],
  };
  const tab = (sheetId, title, columnCount) => ({properties: {sheetId, title, sheetType: 'GRID', gridProperties: {rowCount: 200, columnCount}}});
  const fetch = async input => {
    const url = String(input); calls.push(url);
    if (url.startsWith('https://oauth2')) return Response.json({access_token: 'made-up', token_type: 'Bearer'});
    if (url.includes('values:batchGet')) return Response.json({valueRanges: new URL(url).searchParams.getAll('ranges').map(range => ({range, majorDimension: 'ROWS', values: sheets[range.match(/^'([^']+)'!([A-Z]+)/).slice(1).join('!')]}))});
    return Response.json({spreadsheetId: BOOK, properties: {title: '2027 UNIT TRACKER'}, sheets: [tab(1132540236, 'UNIT OVERVIEW', 23), tab(1900169011, 'MHELP MATCH INDEX', 9), tab(1900162011, 'WALL-E', 65)]});
  };
  const account = {type: 'service_account', client_email: 'a@b.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\n' + 'QUJD'.repeat(500) + '\n-----END PRIVATE KEY-----\n', private_key_id: 'a'.repeat(40), token_uri: 'https://oauth2.googleapis.com/token', project_id: 'made-up-project'};
  const io = runtime.existingNativeProductSourceContext({source: {}, googleSheets: {getServiceAccountJson: () => JSON.stringify(account), signAssertion: async () => 'a.b.c', fetch}, now: () => now});
  const warned = [], keep = console.warn; console.warn = (...a) => warned.push(a.join(' '));
  try {
    const candidate = mhelp.map(({productId, unitNumber, customer, placement}) => ({productId, unitNumber, customer, placement}));
    const tracker = await io.tracker(candidate, HASH, new AbortController().signal, []);
    const records = mhelp.map(u => ({productId: u.productId, recordId: 'mhelp_product:' + u.productId, placement: u.placement, uploadLifecycle: 'UNFLAGGED', binding: null}));
    const n = p => records.filter(r => r.placement === p).length;
    const census = {contract: 'COS_MHELP_UPLOAD_INVENTORY_V1', countBasis: 'mhelp_product_records_not_unique_physical_units', source: 'mhelpdesk_api', sourceSha256: HASH, receivedAt: at, lastApiReadAt: at, records,
      summary: {totalRecords: records.length, fieldRecords: n('FIELD'), shopRecords: n('SHOP'), unflaggedFieldRecords: n('FIELD'), doNotUseRecords: 0, missingRecords: 0}};
    const devices = base.filter(u => u.ip).map((u, i) => ({deviceId: i + 1, publicIp: u.ip, expectedPorts: [80], connectionRevision: 1, monitoringEnabled: true, activationState: 'active',
      portStatus: {80: {online: true, attempted: true, latency_ms: 5}, _connection: {ip: u.ip, revision: 1, status: 'online', reachable: true, checkedAt: at}}}));
    const judge = t => runtime.buildTrackerIpReachability(census, t, devices, now);
    return {tracker, judge, board: judge(tracker), warned, sheetReads: calls.filter(u => u.includes('sheets.googleapis')).length};
  } finally { console.warn = keep; }
}
const statuses = r => r.board.items.map(i => [i.productId, i.status]);

test('the recorded hashes are what these edits make', () => {
  assert.equal(sha(original), patch.expectedBefore[FILE]);
  assert.equal(sha(patched), patch.expectedAfter[FILE]);
  assert.deepEqual(Object.keys(patch.expectedAfter).filter(k => patch.expectedAfter[k] !== patch.expectedBefore[k]), [FILE]);
});

test('with every unit on the tracker the answer is the same as today', async () => {
  const a = await ask(before), b = await ask(after);
  assert.deepEqual(statuses(b), [['11', 'online'], ['12', 'online']]);
  assert.deepEqual(statuses(a), statuses(b));
  assert.deepEqual(a.tracker.records, b.tracker.records);
  assert.equal(a.tracker.trackerSourceSha256, b.tracker.trackerSourceSha256);
  assert.equal(b.sheetReads, a.sheetReads); assert.deepEqual(b.warned, []);
});

test('28 Dec: today a new unit stops the board; with the fix only that unit is held', async () => {
  const mhelp = [...base, shop, field];
  await assert.rejects(() => ask(before, {mhelp}), /Protected 2027/);
  const r = await ask(after, {mhelp});
  assert.deepEqual(statuses(r), [['11', 'online'], ['12', 'online'], ['91', 'unknown']]);
  assert.equal(r.sheetReads, 3, 'the sheet is not downloaded twice');
  assert.match(r.warned[0], /Helios 021/);
});

test("the saved board's own check accepts the answer with a held Field unit", async () => {
  // The live board keeps its reader private; take that block out of the file as it is.
  const board = readFileSync(join(repo, patch.sourceOverrides['savedFleetBoard.mjs']), 'utf8');
  assert.equal(sha(board), patch.expectedBefore['savedFleetBoard.mjs']);
  const from = board.indexOf('var EXACT_PRODUCT_CONNECTION_CONTRACT'), to = board.indexOf('var sourceReview', from);
  assert.ok(from > 0 && to > from);
  const evidence = board.slice(board.indexOf('var CAMERA_FRESH_MS'), board.indexOf('var CAMERA_FRESH_MS') + 1200).match(/function cameraTimestamp[\s\S]*?\n}\n/)[0];
  const names = [...new Set(board.slice(from, to).match(/\bobject\d*\b/g))];
  const read = new Function('CAMERA_FRESH_MS', ...names, evidence + board.slice(from, to) + 'return readExactProductConnections;')(20 * 60e3, ...names.map(() => v => !!v && typeof v === 'object' && !Array.isArray(v)));
  const r = await ask(after, {mhelp: [...base, shop, field]});
  assert.ok(read(r.board, HASH, ['11', '12', '91'], Date.now()));
  assert.ok(!read({...r.board, items: r.board.items.slice(0, 2)}, HASH, ['11', '12', '91'], Date.now()), 'a missing Field unit is refused');
});

test('any other tracker problem still refuses the whole read', async () => {
  const mhelp = [...base, shop];
  for (const bad of [
    {index: base.slice(1)},                              // on one tab only
    {overview: [...base, unit('77', 'Sniper 77', 'FIELD', '1.1.1.1')]}, // a row mHelp does not have
    {mhelp, overview: [...base, base[0]]},               // a new unit and a doubled one
    {overview: [], index: []},                           // an emptied tracker
    {mhelp: [...base, ...Array.from({length: 101}, (_, i) => unit(String(1000 + i), 'Helios ' + i, 'SHOP'))]},
  ]) await assert.rejects(() => ask(after, bad), /Protected 2027/, JSON.stringify(bad).slice(0, 80));
});

test('the board accepts a held row only in its exact form', async () => {
  const r = await ask(after, {mhelp: [...base, field]}), rows = r.tracker.records, held = rows.at(-1);
  assert.deepEqual(held, {productId: '91', recordId: 'mhelp_product:91', placement: 'FIELD', publicIp: null, reviewReasons: ['not_on_2027_tracker'], sourceRow: null});
  for (const wrong of [{publicIp: '9.9.9.9'}, {placement: 'SHOP'}, {reviewReasons: []}, {reviewReasons: ['not_on_2027_tracker', 'identity_mismatch']}, {sourceRow: 5}])
    assert.equal(r.judge({...r.tracker, records: [...rows.slice(0, -1), {...held, ...wrong}]}), null, JSON.stringify(wrong));
});
