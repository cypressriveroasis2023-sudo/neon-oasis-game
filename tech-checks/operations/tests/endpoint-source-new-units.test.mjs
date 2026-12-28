import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL, fileURLToPath} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';

// The real tracker reader runs here on a made-up sheet; only the network is replaced.
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const RAW = 'https://raw.githubusercontent.com/cypressriveroasis2023-sudo/neon-oasis-game/d962b033234d11a81ada3585725fea9f63749d86/';
const src = join(repo, 'tech-checks/docs/endpoint-source-new-units-20261228/source/');
const dir = mkdtempSync(join(tmpdir(), 'new-units-'));
const runtime = readFileSync(join(repo, 'tech-checks/docs/fleet-provenance-repair-20261104/source/productTcpRuntime.ts'), 'utf8');
writeFileSync(join(dir, 'runtime.mjs'), stripTypeScriptTypes(runtime));
writeFileSync(join(dir, 'newUnits.mjs'), readFileSync(join(src, 'newUnits.mjs'), 'utf8'));
writeFileSync(join(dir, 'source.mjs'), readFileSync(join(src, 'trackerEndpointNativeSource.mjs'), 'utf8').replace(RAW + 'tech-checks/docs/fleet-provenance-repair-20261104/source/productTcpRuntime.ts', './runtime.mjs'));
const {createScheduledNativeEndpointSourceRuntime} = await import(pathToFileURL(join(dir, 'source.mjs')).href);
const {NOT_ON_TRACKER, MAX_NEW} = await import(pathToFileURL(join(dir, 'newUnits.mjs')).href);

const BOOK = '1eV9dx7z1deyA5w9iaVNpP0D5_otkfF-dLiC5wuAlbtA', LABEL = 'MHelpDesk pull accepted 2026-11-04 06:36 CT';
const unit = (productId, unitNumber, placement, ip) => ({productId, unitNumber, placement, ip, customer: placement === 'SHOP' ? 'Cameras Onsite LLC' : 'Site ' + productId});
const base = [unit('11', 'Sniper 1', 'FIELD', '8.8.8.8'), unit('12', 'Sniper 2', 'FIELD', '8.8.4.4'), unit('13', 'Stand 3', 'SHOP', '')];
const helios = ['Helios 021', 'Helios 022'].map((n, i) => unit(String(90 + i), n, 'SHOP', ''));

async function ask({mhelp = base, overview = base, index = base, now = Date.now()} = {}) {
  const hash = 'a'.repeat(64);
  const records = mhelp.map(u => ({productId: u.productId, unitNumber: u.unitNumber, customer: u.customer, category: 'Sniper', placement: u.placement, lifecycle: 'UNFLAGGED', binding: null}));
  const source = {contract: 'COS_MHELP_API_V1', origin: 'mhelpdesk_api', complete: true, reviewed: true, sourceSha256: hash, apiSync: {enabled: true, lastSuccessAt: new Date(now - 60000).toISOString(), errorCode: null}, records, apiMissingRecords: [],
    trackerEndpointMembership: {contract: 'COS_TRACKER_ENDPOINT_MEMBERSHIP_V1', sourceSha256: hash, records: records.map(r => ({productId: r.productId}))}};
  const calls = [];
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
  const fetch = async (input) => {
    const url = String(input); calls.push(url);
    if (url.endsWith('camera-mhelp-readiness')) return Response.json({authenticated: true});
    if (url.includes('/rpc/')) return Response.json(source);
    if (url.startsWith('https://oauth2')) return Response.json({access_token: 'made-up', token_type: 'Bearer'});
    if (url.includes('values:batchGet')) return Response.json({valueRanges: new URL(url).searchParams.getAll('ranges').map(range => ({range, majorDimension: 'ROWS', values: sheets[range.match(/^'([^']+)'!([A-Z]+)/).slice(1).join('!')]}))});
    return Response.json({spreadsheetId: BOOK, properties: {title: '2027 UNIT TRACKER'}, sheets: [tab(1132540236, 'UNIT OVERVIEW', 23), tab(1900169011, 'MHELP MATCH INDEX', 9), tab(1900162011, 'WALL-E', 65)]});
  };
  const key = {type: 'service_account', client_email: 'a@b.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\n' + 'QUJD'.repeat(500) + '\n-----END PRIVATE KEY-----\n', private_key_id: 'a'.repeat(40), token_uri: 'https://oauth2.googleapis.com/token', project_id: 'made-up-project'};
  const handler = createScheduledNativeEndpointSourceRuntime({enabled: true, now: () => now, fetch, signAssertion: async () => 'a.b.c',
    getEnv: n => n === 'SUPABASE_URL' ? 'https://tughscoxralhofrckvxy.supabase.co' : n === 'COS_GOOGLE_SERVICE_ACCOUNT_JSON' ? JSON.stringify(key) : 'synthetic'});
  const keep = [console.warn, console.error], warned = []; console.warn = (...a) => warned.push(a.join(' ')); console.error = () => {};
  try {
    const r = await handler(new Request('https://example.test/x', {method: 'POST', headers: {'content-type': 'application/json', 'x-camera-cron-secret': 'synthetic'}, body: '{"action":"read"}'}));
    return {status: r.status, body: await r.json(), warned, sheetReads: calls.filter(u => u.includes('sheets.googleapis')).length};
  } finally { [console.warn, console.error] = keep; }
}

test('a tracker that has every unit is read once, exactly as before', async () => {
  const r = await ask();
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.products.map(p => [p.productId, p.ip, p.reviewReasons]), [['11', '8.8.8.8', []], ['12', '8.8.4.4', []], ['13', null, []]]);
  assert.equal(r.sheetReads, 3); assert.deepEqual(r.warned, []);
});

test('units new in mHelp and not on the tracker are held alone; the Snipers keep their IPs', async () => {
  const r = await ask({mhelp: [...base, ...helios]});
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.products.filter(p => !p.reviewReasons.length).map(p => [p.productId, p.ip]), [['11', '8.8.8.8'], ['12', '8.8.4.4'], ['13', null]]);
  assert.deepEqual(r.body.products.filter(p => p.reviewReasons.length).map(p => [p.productId, p.ip, p.reviewReasons]), [['90', null, [NOT_ON_TRACKER]], ['91', null, [NOT_ON_TRACKER]]]);
  assert.equal(r.sheetReads, 3, 'the sheet is not downloaded twice');
  assert.match(r.warned[0], /Helios 021/);
});

test('any other tracker problem still refuses the whole read', async () => {
  const bad = [
    {index: base.slice(1)},                                             // on one tab only
    {overview: [...base, unit('77', 'Sniper 77', 'FIELD', '1.1.1.1')]}, // a row mHelp does not have
    {overview: [...base, base[0]]},                                     // the same unit twice
    {mhelp: [...base, ...helios], overview: [...base, base[0]]},        // new units and a double
    {overview: [], index: []},                                          // an emptied tracker
    {mhelp: [...base, ...Array.from({length: MAX_NEW + 1}, (_, i) => unit(String(1000 + i), 'Helios ' + i, 'SHOP', ''))]},
  ];
  for (const b of bad) { const r = await ask(b); assert.equal(r.status, 503, JSON.stringify(b).slice(0, 80)); assert.equal(r.body.code, 'read_unavailable'); }
});
