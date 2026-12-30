// SD report groups and the report file (James, 17 Dec 2026): Helios / all but Helios / everything from the one nightly
// report, "recorded, but no video comes out" from the Video Wall's last picture, and the PDF made on the phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSdPdf, sdWarnings, sdDayHours, sdHoursText, inSdGroup, isHelios, sdGroupCameras, sdGroupOf, sdHeadline, sdReportFileName, sdRows, sdTally, sdUnits, sdVisitText, shortCam} from '../src/sdReport.ts';

const NOW = Date.parse('2026-12-17T14:00:00Z');
const cam = (id, unit, camera, verdict, extra = {}) => ({id, unit, camera, placement: 'FIELD', customer: 'Fixture site', verdict, reason: verdict === 'green' ? '24 h recorded · 238 GB card' : 'Fixture reason',
  todo: null, recordedS: verdict === 'green' ? 86400 : null, motion: 0, weekOld: true, totalMb: 243712, freeMb: 700, recorder: false, at: '2026-12-17T09:00:00Z', daysHeld: 12.5, ...extra});
const cameras = [
  cam(1, 'SPOTTER 002', 'SPOTTER 002 / Cam 1', 'red', {recordedS: 0, todo: 'Swap the card.'}),
  cam(2, 'HELIOS 020', 'Helios 020 Cam 001', 'green'), cam(3, 'HELIOS 020', 'Helios 020 Cam 002', 'green'),
  cam(4, 'HELIOS 010', 'Helios 010/ Cam', 'amber', {recordedS: 61200, todo: 'Check the card.'}), cam(5, 'HELIOS 010', 'Helios 010/ Cam 002', 'green'),
  cam(6, 'HELIOS 013', 'Helios 013 Cam 001', 'grey', {placement: 'SHOP', recordedS: null, totalMb: null, freeMb: null, daysHeld: null}),
  cam(7, 'SPOTTER 006', 'Spotter 006HDC-4', 'green', {recorder: true, totalMb: 953869, freeMb: 0}), cam(8, 'RANGER 001', 'Ranger 001', 'login'), cam(9, 'SPOTTER 004', 'SPOTTER 004 / Cam 1', 'offline'),
];
const seen = (id, extra = {}) => ({id, ok: true, error: null, triedAt: '2026-12-17T13:30:00Z', takenAt: '2026-12-17T13:30:00Z', ...extra});
const wall = [seen(2, {ok: false, error: 'camera stopped sending video', takenAt: null}), seen(3, {ok: false, error: 'camera stopped sending video', takenAt: '2026-12-14T06:26:00Z'}), seen(4), seen(5), seen(7)];
const report = {day: '2026-12-16', checkedAt: '2026-12-17T10:57:00Z', mailed: true, counts: {red: 1, offline: 1, login: 1, amber: 1, green: 4, grey: 1, notChecked: 0, underWeek: 0}, cameras, schedule: null, cards: null};

test('a Helios is a unit whose name starts with Helios; the three groups split the same list', () => {
  assert.equal(isHelios('HELIOS 012'), true); assert.equal(isHelios(' helios020'), true);
  assert.equal(isHelios('HELIOSTAT 1'), false); assert.equal(isHelios('SOLARSPOTTER 012'), false); assert.equal(isHelios(''), false);
  assert.equal(inSdGroup('rest', 'SPOTTER 002'), true); assert.equal(inSdGroup('rest', 'HELIOS 001'), false); assert.equal(inSdGroup('all', 'HELIOS 001'), true);
  assert.equal(sdGroupOf('helios'), 'helios'); assert.equal(sdGroupOf('nonsense'), 'all'); assert.equal(sdGroupOf(null), 'all');
  const rows = sdRows(cameras, null, NOW);
  assert.equal(sdGroupCameras(rows, 'helios').length + sdGroupCameras(rows, 'rest').length, rows.length);
  assert.deepEqual(sdGroupCameras(rows, 'helios').map(x => x.id), [2, 3, 4, 5, 6]);
});

test('with no Wall answer the tally is the nightly report\'s own counts', () => {
  const t = sdTally(sdRows(cameras, null, NOW));
  for (const k of ['red', 'offline', 'login', 'amber', 'green', 'grey']) assert.equal(t[k], report.counts[k], k);
  assert.equal(t.novideo, 0); assert.equal(t.need, 4); assert.equal(t.eligible, 8); assert.equal(t.units, 7);
});

test('a failed live picture prompts verification without claiming playback failed', () => {
  const rows = sdRows(cameras, wall, NOW), by = id => rows.find(x => x.id === id);
  assert.equal(by(2).verdict, 'novideo'); assert.equal(by(3).verdict, 'novideo');
  assert.match(by(2).reason, /Recording list shows 24 h.*Live picture failed .*stopped sending video.*Last picture: unknown\./);
  assert.match(by(3).reason, /Last picture: Dec 14/);
  assert.match(by(2).todo, /test recorded playback/);
  assert.equal(by(5).verdict, 'green'); assert.equal(by(5).videoOk, true);
  assert.equal(by(1).verdict, 'red');   // a camera with a job already keeps it
  const helios = sdTally(sdGroupCameras(rows, 'helios'));
  assert.deepEqual([helios.green, helios.novideo, helios.amber, helios.grey, helios.need, helios.eligible], [1, 2, 1, 1, 3, 4]);
  assert.deepEqual(sdHeadline(helios, 'helios'), {count: '1 of 4', rest: ' Helios checks passed', ok: false});
  assert.equal(sdHeadline(sdTally(rows), 'all').rest, ' checks passed');
});

test('offline now, a refused password, a shop unit, an old try or a recent picture are not "no video"', () => {
  const one = (w, extra = {}) => sdRows([cam(2, 'HELIOS 020', 'Helios 020 Cam 001', 'green', extra)], w ? [w] : [], NOW)[0].verdict;
  assert.equal(one(seen(2, {ok: false, error: 'camera stopped sending video', takenAt: null})), 'novideo');
  assert.equal(one(seen(2, {ok: false, error: 'camera did not answer (offline, or router down)', takenAt: null})), 'green');
  assert.equal(one(seen(2, {ok: false, error: "camera refused COS's password", takenAt: null})), 'green');
  assert.equal(one(seen(2, {ok: false, error: 'camera stopped sending video', takenAt: null}), {placement: 'SHOP'}), 'green');
  assert.equal(one(seen(2, {ok: false, error: 'camera stopped sending video', takenAt: null, triedAt: '2026-12-16T20:00:00Z'})), 'green');
  assert.equal(one(seen(2, {ok: false, error: 'camera stopped sending video', takenAt: '2026-12-17T11:00:00Z'})), 'green');
  assert.equal(one(null), 'green');
});

test('units come worst first with their cameras, and camera names lose the unit', () => {
  const units = sdUnits(sdRows(cameras, wall, NOW));
  assert.deepEqual(units.map(u => u.unit), ['SPOTTER 002', 'HELIOS 020', 'RANGER 001', 'SPOTTER 004', 'HELIOS 010', 'SPOTTER 006', 'HELIOS 013']);
  assert.equal(units.find(u => u.unit === 'HELIOS 010').worst, 'amber'); assert.equal(units.find(u => u.unit === 'HELIOS 010').good, 1);
  assert.equal(shortCam('HELIOS 001', 'Helios 001 / Cam 001'), 'Cam 001'); assert.equal(shortCam('HELIOS 010', 'Helios 010/ Cam'), 'Cam');
  assert.equal(shortCam('HELIOS 003', 'Helios 003 / PTZ  003 & 004'), 'PTZ  003 & 004'); assert.equal(shortCam('SPOTTER 006', 'Spotter 006HDC-4'), 'HDC-4');
  assert.equal(shortCam('RANGER 001', 'Ranger 001'), 'Ranger 001'); assert.equal(shortCam('SS053', 'SS053_1'), '1'); assert.equal(shortCam('HELIOS 001', 'Front gate'), 'Front gate');
});

async function pdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0}).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i += 1) pages.push((await (await doc.getPage(i)).getTextContent()).items.map(x => x.str).join(' '));
  return pages;
}
test('the Helios report file is a real PDF holding only Helios units', async () => {
  const bytes = buildSdPdf({report, group: 'helios', wall, now: NOW});
  assert.equal(new TextDecoder('latin1').decode(bytes.slice(0, 8)), '%PDF-1.4');
  const pages = await pdfText(bytes), all = pages.join(' ');
  assert.match(all, /HELIOS SD CARD REPORT/); assert.match(all, /Recordings for Wednesday, Dec 16, 2026/);
  assert.match(all, /2 units have a card or recording problem\./); assert.match(all, /CARD OR RECORDING PROBLEMS \(2 UNITS\)/); assert.match(all, /Live picture failed/);
  assert.match(all, /ALL ENTRIES \(5 ON 3 UNITS\)/); assert.match(all, /HELIOS 013/); assert.match(all, /In the shop/);
  assert.doesNotMatch(all, /SPOTTER|RANGER/);
  assert.equal((all.match(/What to do: Request a new live picture/g) || []).length, 1);   // once for the unit, not per camera
  assert.match(pages.at(-1), /Page \d of \d/);
  assert.equal(sdReportFileName('helios', '2026-12-16'), 'COS SD report - Helios - 2026-12-16.pdf');
});
test('the report without Helios leaves every Helios out, and a long report runs over pages with its header', async () => {
  const many = Array.from({length: 180}, (_, i) => cam(100 + i, 'SPOTTER ' + String(100 + Math.floor(i / 2)), 'SPOTTER ' + (100 + Math.floor(i / 2)) + ' / Cam ' + (i % 2 + 1), 'green'));
  const pages = await pdfText(buildSdPdf({report: {...report, cameras: [...cameras, ...many]}, group: 'rest', wall, now: NOW}));
  assert.ok(pages.length >= 4);
  assert.doesNotMatch(pages.join(' '), /HELIOS \d/); assert.match(pages[0], /SD CARD REPORT, ALL BUT HELIOS/); assert.match(pages[0], /CARD PROBLEMS/); assert.match(pages[0], /COS COULD NOT READ \(1\)/); assert.match(pages[0], /NOT A CARD PROBLEM: POWER OR OFFLINE \(1\)/);
  for (const p of pages.slice(1)) { assert.match(p, /UNIT\s+CAMERA\s+SITE/); assert.match(p, /Page \d+ of \d+/); }
  assert.match(pages.join(' '), /SPOTTER 006 +HDC-4 .*932 GB\*/);   // a recorder's drive is starred
  const logo = {jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 4, height: 2};
  assert.ok(new TextDecoder('latin1').decode(buildSdPdf({report, group: 'all', logo, now: NOW})).includes('/DCTDecode'));
});

test('recording duration never rounds up to an entire day and Central days reflect DST', () => {
  assert.equal(sdHoursText(86399), '23:59');
  assert.equal(sdHoursText(85800), '23:50');
  assert.equal(sdHoursText(3600), '1 h');
  assert.equal(sdHoursText(1), '<1 min');
  assert.equal(sdHoursText(0), '0 h');
  assert.equal(sdHoursText(null), '-');
  assert.equal(sdDayHours('2026-03-08'), 23);
  assert.equal(sdDayHours('2026-03-09'), 24);
  assert.equal(sdDayHours('2026-11-01'), 25);
});

test('a failed picture never conceals a warning or falsely diagnoses a storage fault', () => {
  const warning = cam(2, 'HELIOS 020', '2', 'amber', {reason:'Unable to read storage', todo:'Verify access.', cause:'camera', found:'Access refused.'});
  const row = sdRows([warning], wall, NOW)[0];
  assert.match(row.reason, /Unable to read storage.*Live picture failed/);
  assert.equal(row.todo, warning.todo); assert.equal(row.cause, warning.cause); assert.equal(row.found, warning.found);
  assert.equal(row.verdict, 'amber'); assert.equal(row.videoOk, false);
  const totals = sdTally([row]);
  assert.equal(totals.need, 1); assert.equal(totals.unverified, 1); assert.equal(totals.eligible, 1);
  const future = new Date(NOW+3600000).toISOString();
  const futureRow = sdRows([cameras[1]], [seen(2, {ok:false, takenAt:future, triedAt:future})], NOW)[0];
  assert.equal(futureRow.videoOk, null); assert.equal(futureRow.videoAt, null); assert.equal(futureRow.verdict, 'green');
});

test('pending, stale, cached and inconsistent reports stay visibly qualified in the exported file', async () => {
  assert.deepEqual(sdWarnings(report, NOW), []);
  assert.equal(sdWarnings({...report, checkedAt: '2026-12-16T18:00:00Z'}, NOW).length, 1);
  assert.equal(sdRows([{...cameras[1], recordedS:null}], null, NOW)[0].verdict, 'amber');
  const stale = {...report, day: '2026-12-11', counts: {...report.counts, notChecked: 1, green: 3}};
  const warnings = sdWarnings(stale, NOW, true);
  assert.equal(warnings.length, 4);
  const pdf = (await pdfText(buildSdPdf({report:stale, group:'helios', cached:true, now:NOW}))).join(' ');
  for (const w of warnings) assert.ok(pdf.includes(w), w);
  assert.match(pdf, /Playback was not tested/);
  assert.doesNotMatch(pdf, /Nothing to do|recorded all day/);
  const dst = {...report, day:'2026-03-08'};
  assert.equal(sdWarnings(dst, Date.parse('2026-03-09T05:01:00Z')).some(w=>w.includes('yesterday')),false);
});

/* 29 Dec 2026 (James: "It's showing issues all the time"; option A): only card or recording problems count, by unit. */
test('the tab and the morning email use the same rule for what counts as a card problem', async () => {
  const server = await import('../../supabase/functions/cos-sd-check/rules.ts');
  const {sdKind} = await import('../src/sdReport.ts');
  const cases = [];
  for (const verdict of ['red', 'novideo', 'login', 'offline', 'amber', 'green', 'grey'])
    for (const cause of [null, 'power', 'battery', 'unitcams', 'flickerunit', 'somecams', 'camera', 'card', 'cos', 'flicker'])
      for (const recordedS of [null, 0, 40000]) cases.push({verdict, cause, recordedS});
  for (const c of cases) assert.equal(sdKind(c), server.sdKind(c), JSON.stringify(c));
  assert.deepEqual(server.SD_POWER_CAUSES, (await import('../src/sdReport.ts')).SD_POWER_CAUSES);
});
test('units, not cameras: power and offline are left out, nights and Tech scheduled are kept', async () => {
  const {sdIssues, sdIssueHeadline, sdRows} = await import('../src/sdReport.ts');
  const row = (unit, verdict, extra = {}) => ({id: Math.random(), unit, camera: unit + ' / Cam 1', placement: 'FIELD', customer: 'Site', verdict, reason: 'r', todo: null, recordedS: 40000,
    motion: null, weekOld: null, totalMb: null, freeMb: null, recorder: false, at: null, daysHeld: null, cause: null, found: null, nights: null, storageUnread: false, ...extra});
  const cameras = [
    row('SOLAR SPOTTER 009', 'red', {recordedS: 0, nights: 1}), row('SOLAR SPOTTER 009', 'red', {recordedS: 0, nights: 1, camera: 'b'}), row('SOLAR SPOTTER 009', 'green', {recordedS: 86400, camera: 'c'}),
    row('SPOTTER 260', 'amber', {cause: 'somecams', nights: 6}),
    row('HELIOS 012', 'amber', {cause: 'power', nights: 1}), row('HELIOS 012', 'amber', {cause: 'power', nights: 1, camera: 'b'}), row('HELIOS 012', 'amber', {cause: 'power', nights: 1, camera: 'c'}),
    row('RANGER 007', 'offline', {recordedS: null, nights: 19}),
    row('SPOTTER 263', 'login', {recordedS: null, nights: 9}),
    row('SPOTTER 292', 'red', {recordedS: 0, nights: 3}),
    row('SOLARSPOTTER 052', 'amber', {cause: 'cos'}),
    row('SHOP 1', 'red', {placement: 'SHOP', recordedS: 0}),
    row('GOOD', 'green', {recordedS: 86400})];
  const report = {followups: true, scheduled: [{unit: 'SPOTTER 292', until: '2027-01-02', note: 'Victor Thu', by: 'James', at: null}, {unit: 'GONE', until: '2026-12-01', note: null, by: null, at: null}]};
  const i = sdIssues(sdRows(cameras, null, Date.now()), report, '2026-12-29');
  assert.deepEqual(i.card.map(u => u.unit), ['SOLAR SPOTTER 009', 'SPOTTER 260']);     // newest first
  assert.equal(i.card[0].rows.length, 2); assert.equal(i.card[0].nights, 1); assert.equal(i.fresh, 1);
  assert.deepEqual(i.later.map(u => u.unit), ['SPOTTER 292']);
  assert.deepEqual(i.power.map(u => u.unit), ['HELIOS 012', 'RANGER 007']);
  assert.deepEqual(i.access.map(u => u.unit), ['SPOTTER 263']);
  assert.equal(i.passed, 2);                                                               // GOOD and the COS-restarted unit
  const head = sdIssueHeadline(i);
  assert.equal(head.count + head.rest, '2 units have a card or recording problem');
  assert.equal(head.sub, '1 new last night · 1 Tech scheduled');
  const past = sdIssues(sdRows(cameras, null, Date.now()), report, '2027-01-03');           // the date has gone by: it is back
  assert.ok(past.card.some(u => u.unit === 'SPOTTER 292'));
  assert.equal(sdIssueHeadline(sdIssues([], null, '2026-12-29')).rest, 'No card or recording problems');
});

/* 30 Dec 2026 (James: "you trigger it to fix all that stuff ... Somebody needs to physically look at this unit"). */
test('COS fixed it: the same rule on the tab and in the email; a visit comes first', async () => {
  const server = await import('../../supabase/functions/cos-sd-check/rules.ts');
  const {sdKind, sdIssues, sdIssueHeadline, sdRows} = await import('../src/sdReport.ts');
  for (const fix of [null, {state: 'fixed'}, {state: 'physical'}, {state: 'restarting'}])
    for (const verdict of ['red', 'login', 'offline', 'amber', 'green'])
      for (const cause of [null, 'power', 'camera']) { const c = {verdict, cause, recordedS: verdict === 'amber' ? 40000 : null, fix}; assert.equal(sdKind(c), server.sdKind(c), JSON.stringify(c)); }
  const row = (unit, fix, extra = {}) => ({id: Math.random(), unit, camera: unit + ' / Cam 1', placement: 'FIELD', customer: 'Site', verdict: 'red', reason: 'r', todo: null, recordedS: 0,
    motion: null, weekOld: null, totalMb: null, freeMb: null, recorder: false, at: null, daysHeld: null, cause: null, found: null, nights: 2, storageUnread: false, fix, ...extra});
  const fx = (state, note, why) => ({state, note: note || null, why: why || null, restartedAt: null, at: null});
  const i = sdIssues(sdRows([
    row('SPOTTER 260', fx('restarting', 'COS restarted it and is checking it again.'), {nights: 1}),
    row('SPOTTER 292', fx('physical', null, 'COS restarted the recorder at 7:04 AM, but it is still not recording.'), {nights: 3}),
    row('SOLARSPOTTER 009', fx('fixed', 'COS restarted the camera at 7:06 AM and it is recording again.')),
    row('GOOD', null, {verdict: 'green', recordedS: 86400})], null, Date.now()), {followups: true}, '2026-12-30');
  assert.deepEqual(i.card.map(u => u.unit), ['SPOTTER 292', 'SPOTTER 260']);
  assert.deepEqual(i.card.map(u => u.cos.state), ['physical', 'working']);
  assert.deepEqual(i.fixed.map(u => u.unit), ['SOLARSPOTTER 009']);
  assert.equal(i.physical, 1);
  assert.equal(sdIssueHeadline(i).sub, '1 need someone on site · 1 fixed by COS · 1 new last night');
});

test('Copy for mHelp: site, address, problem, what COS tried and what to bring; never an IP', () => {
  const u = {unit: 'SPOTTER 292', customer: 'Blazer Building', kind: 'card', nights: 2, scheduled: null,
    cos: {state: 'physical', text: 'COS restarted the recorder at 7:04 AM, but it is still not recording (0 of 4 cameras recording).', at: null},
    rows: [{recorder: true, camera: 'SPOTTER 292 NVR', verdict: 'red'}]};
  const t = sdVisitText(u, {site: 'Blazer Building Southwest Hartwood at Windstone', address: '19777 Clay Rd, Katy TX 77449'}, 'The recorder saved no video yesterday.');
  assert.equal(t.split('\n')[0], 'SD card visit: SPOTTER 292');
  assert.match(t, /\nSite: Blazer Building Southwest Hartwood at Windstone\n/);
  assert.match(t, /\nAddress: 19777 Clay Rd, Katy TX 77449\n/);
  assert.match(t, /\nProblem: The recorder saved no video yesterday\. \(2 nights in a row\)\n/);
  assert.match(t, /\nCOS tried: COS restarted the recorder at 7:04 AM/);
  assert.match(t, /\nDevice: recorder\n/);
  assert.match(t, /\nBring: Check the recorder's power and hard drive/);
  const cam = {...u, unit: 'SPOTTER 260', customer: null, nights: 1, rows: [{recorder: false, camera: 'SPOTTER 260 Cam 2', verdict: 'amber'}]};
  const t2 = sdVisitText(cam, {}, 'The camera recorded only 9 of 24 hours yesterday.');
  assert.match(t2, /\nAddress: not on record in COS\n/);
  assert.match(t2, /\(new last night\)/);
  assert.match(t2, /\nCameras: Cam 2\n/);
  assert.match(t2, /\nBring: A spare SD card/);
  assert.doesNotMatch(t + t2, /\b\d{1,3}(\.\d{1,3}){3}\b/);
});

/* 30 Dec 2026 (James: "I definitely need at least 2 weeks of footage for all these cameras and NVR units"). */
test('two weeks of video: the tab and the morning email use the same rule', async () => {
  const server = await import('../../supabase/functions/cos-sd-check/rules.ts');
  const {keepKind, keepReport, keepVisitText, KEEP_DAYS, KEEP_WAIT_DAYS, KEEP_FULL_SHARE, KEEP_SMALL_MB} = await import('../src/sdReport.ts');
  assert.deepEqual([KEEP_DAYS, KEEP_WAIT_DAYS, KEEP_FULL_SHARE, KEEP_SMALL_MB], [server.KEEP_DAYS, server.KEEP_WAIT_DAYS, server.KEEP_FULL_SHARE, server.KEEP_SMALL_MB]);
  const now = Date.parse('2026-12-31T12:00:00Z'), day = 864e5;
  for (const placement of ['FIELD', 'SHOP']) for (const daysHeld of [null, 0, 3.4, 13.9, 14, 30])
    for (const recorder of [false, true]) for (const totalMb of [null, 118 * 1024, 238 * 1024]) for (const freeMb of [null, 1000, 120 * 1024])
      for (const lowered of [null, -1, 2, 20, 22]) {
        const c = {placement, daysHeld, recorder, totalMb, freeMb, loweredAt: lowered == null ? null : new Date(now - lowered * day).toISOString()};
        assert.equal(keepKind(c, now), server.keepKind(c, now), JSON.stringify(c));
      }
  const row = (unit, cam, extra) => ({id: Math.random(), unit, camera: unit + ' / Cam ' + cam, placement: 'FIELD', customer: 'Site', verdict: 'green', reason: 'r', todo: null,
    recordedS: 86400, motion: null, weekOld: null, totalMb: 238 * 1024, freeMb: 30 * 1024, recorder: false, at: null, daysHeld: 20, cause: null, found: null, nights: null,
    storageUnread: false, fix: null, loweredAt: null, videoOk: null, videoAt: null, ...extra});
  const rows = [
    row('HELIOS 005', 1, {daysHeld: 4.2, totalMb: 118 * 1024, freeMb: 17 * 1024}),                                   // small full card: send a tech
    row('SPOTTER 274', 1, {recorder: true, daysHeld: 6.1, totalMb: 1900 * 1024, freeMb: null, loweredAt: '2026-12-30T17:40:00Z'}),  // lowered today
    row('SPOTTER 261', 1, {recorder: true, daysHeld: 5, totalMb: 931 * 1024, freeMb: 0}),                            // COS can still lower
    row('SPOTTER 283', 1, {recorder: true, daysHeld: 5.6, totalMb: 931 * 1024, freeMb: 667 * 1024}),                // recorder drive still filling
    row('SPOTTER 202', 1, {daysHeld: 3, freeMb: 150 * 1024}),                                                         // still filling
    row('SOLARSPOTTER 044', 1, {daysHeld: 9, loweredAt: '2026-12-01T00:00:00Z'}),                                     // lowered a month ago, still short
    row('RANGER 001', 1, {daysHeld: 21}), row('SHOP 9', 1, {placement: 'SHOP', daysHeld: 1})];
  const both = [keepReport(rows, now), server.keepReport(rows, now)];
  for (const r of both) {
    assert.deepEqual(r.counts, {ok: 1, climbing: 1, filling: 2, card: 2, lower: 1});
    assert.equal(r.measured, 7);
    assert.deepEqual(r.units.map(u => u.unit + ':' + u.kind), ['HELIOS 005:card', 'SOLARSPOTTER 044:card', 'SPOTTER 261:lower', 'SPOTTER 274:climbing', 'SPOTTER 202:filling', 'SPOTTER 283:filling']);
    assert.equal(r.readyBy, '2027-01-13');
  }
  const text = keepVisitText(both[0].units[0], {site: 'Yard', address: '1 Main St'});
  assert.match(text, /Bigger SD card visit: HELIOS 005/); assert.match(text, /Cam 1 keeps 4\.2 days on a 118 GB card/); assert.match(text, /1 x 512 GB microSD card\./);
  assert.doesNotMatch(text, /\d+\.\d+\.\d+\.\d+/);
  const mail = server.mailFor({day: '2026-12-30', counts: {}, cameras: rows}, ['a@b.co'], null, now);
  assert.match(mail.body, /TWO WEEKS OF VIDEO\n1 of 7 measured field devices keep 14 days or more\. 1 climbing after COS lowered their data \(should show 14 days by about Jan 13\)\./);
  assert.match(mail.body, /Needs a bigger card \(send a tech\):\n  • HELIOS 005 \| Site: HELIOS 005 \/ Cam 1 keeps 4\.2 days on a 118 GB card/);
  assert.match(mail.body, /COS can still lower:\n  • SPOTTER 261 \| Site: Recorder SPOTTER 261 \/ Cam 1 keeps 5 days/);
  assert.match(mail.html, /Two weeks of video/);
  assert.doesNotMatch(mail.body, /VIDEO RETENTION/);
});
