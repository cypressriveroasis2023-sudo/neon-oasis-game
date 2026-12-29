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
const patch = JSON.parse(readFileSync(join(repo, '.github/function-patches/cos-operations-pages/tracker-labels-v176.json'), 'utf8'));
const live = JSON.parse(readFileSync(join(repo, '.github/function-patches/cos-operations-pages/new-units-v175.json'), 'utf8'));
const sha = s => createHash('sha256').update(s).digest('hex');
const original = readFileSync(join(repo, patch.sourceDir, FILE), 'utf8');
let livePatched = original;
for (const e of live.edits) livePatched = livePatched.split(e.needle).join(e.replacement);
let patched = original;
for (const e of patch.edits) { assert.equal(e.file, FILE); assert.equal(patched.split(e.needle).length - 1, e.occurrences); patched = patched.split(e.needle).join(e.replacement); }
const dir = mkdtempSync(join(tmpdir(), 'board-tracker-labels-'));
const load = async (name, text) => { writeFileSync(join(dir, name), stripTypeScriptTypes(text)); return import(pathToFileURL(join(dir, name)).href); };
const before = await load('before.mjs', livePatched), after = await load('after.mjs', patched);

const BOOK = '1eV9dx7z1deyA5w9iaVNpP0D5_otkfF-dLiC5wuAlbtA', LABEL = 'MHelpDesk pull accepted 2026-11-04 06:36 CT', HASH = 'a'.repeat(64);
const unit = (productId, unitNumber, placement, ip = '') => ({productId, unitNumber, placement, ip, customer: placement === 'SHOP' ? 'Cameras Onsite LLC' : 'Site ' + productId});
const base = [unit('11', 'Sniper 1', 'FIELD', '8.8.8.8'), unit('12', 'Sniper 2', 'FIELD', '8.8.4.4'), unit('13', 'Stand 3', 'SHOP')];
const shop = unit('90', 'Helios 021', 'SHOP'), field = unit('91', 'Helios 022', 'FIELD');

async function ask(runtime, {mhelp = base, overview = base, index = base, labels = null} = {}) {
  const now = Date.now(), at = new Date(now - 60000).toISOString(), calls = [];
  const sheets = {
    'UNIT OVERVIEW!A': [['EQUIPMENT TYPE', 'UNIT #', 'PLACEMENT', 'STATUS', 'CUSTOMER'], ...overview.map(u => ['SNIPERS', u.unitNumber, u.placement, '', u.customer])],
    'UNIT OVERVIEW!O': [['MHELP EQUIPMENT ID'], ...overview.map(u => [u.productId])],
    'UNIT OVERVIEW!Q': [['TRACKER PLACEMENT', 'MHELP PLACEMENT'], ...overview.map(u => [u.placement, u.placement])],
    'MHELP MATCH INDEX!A': [['TRACKER MATCH KEY', 'MHELP EQUIPMENT ID'], ...index.map(u => ['SNIPERS|' + u.unitNumber, u.productId])],
    'MHELP MATCH INDEX!D': [['MHELP EQUIPMENT NAME', 'MHELP CUSTOMER / SITE'], ...index.map(u => [u.unitNumber, u.customer])],
    'MHELP MATCH INDEX!H': [['MHELP SOURCE EXPORT'], ...(labels || index.map(() => [LABEL]))],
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

test('the recorded hashes: live v176 before, this patch after, only one file changes', () => {
  assert.equal(sha(livePatched), live.expectedAfter[FILE]);
  assert.equal(sha(patched), patch.expectedAfter[FILE]);
  assert.deepEqual(patch.expectedBefore, live.expectedBefore);
  assert.deepEqual(Object.keys(patch.expectedAfter).filter(k => patch.expectedAfter[k] !== live.expectedAfter[k]), [FILE]);
  assert.equal(patch.requireLiveBeforeDeploy.ezbr_sha256.slice(0, 8), 'b63a7966');
});

test('one label on every row: the same answer as live, nothing logged', async () => {
  const a = await ask(before), b = await ask(after);
  assert.deepEqual(statuses(b), [['11', 'online'], ['12', 'online']]);
  assert.deepEqual(a.tracker.records, b.tracker.records);
  assert.equal(a.tracker.trackerSourceSha256, b.tracker.trackerSourceSha256);
  assert.deepEqual(b.warned, []);
});

test('29 Dec: rows with their own label stop the live board; with the fix it reads', async () => {
  const labels = [[LABEL], ['MHelpDesk exact asset transfer verified 2026-12-29 | WO 23154'], [LABEL]];
  await assert.rejects(() => ask(before, {labels}), /Protected 2027/);
  const r = await ask(after, {labels});
  assert.deepEqual(statuses(r), [['11', 'online'], ['12', 'online']]);
  assert.equal(r.tracker.trackerSourceSha256, (await ask(after)).tracker.trackerSourceSha256, 'same answer as a clean column H');
  assert.match(r.warned[0], /Fleet board: MHELP MATCH INDEX column H made the same/);
});

test('blank, stray or another valid label: all read; new units still held alone', async () => {
  for (const labels of [[[LABEL], [], [LABEL]], [[LABEL], ['MHelpDesk pull accepted 2026-12-29 10:00 CT'], [LABEL]], [[LABEL], [LABEL], [LABEL], ['stray']]]) {
    const r = await ask(after, {labels}); assert.deepEqual(statuses(r), [['11', 'online'], ['12', 'online']], JSON.stringify(labels));
  }
  const r = await ask(after, {mhelp: [...base, shop, field], labels: [[LABEL], ['WO 23167'], [LABEL]]});
  assert.deepEqual(statuses(r), [['11', 'online'], ['12', 'online'], ['91', 'unknown']]);
  assert.equal(r.sheetReads, 3);
});

test('no valid label at all, or a real identity problem, still refuses', async () => {
  for (const bad of [
    {labels: [['junk'], ['junk'], ['junk']]},
    {index: base.slice(1), labels: [[LABEL], ['x']]},
    {overview: [...base, base[0]], labels: [[LABEL], ['x'], [LABEL]]},
    {overview: [], index: []},
  ]) await assert.rejects(() => ask(after, bad), /Protected 2027/, JSON.stringify(bad).slice(0, 80));
});
