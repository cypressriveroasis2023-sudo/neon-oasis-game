// node --import tsx --test tech-checks/supabase/functions/cos-sd-check/rules_test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from './rules.ts';
// Node loads rules.ts as CommonJS here (no package.json says module), so its exports arrive on default.
const {centralDay, dayWindow, unionSeconds, judge, judgeRecorder, mailFor, rawEmail, scheduleLines} = R.judge ? R : R.default;
test('Central day and its window', () => {
  assert.equal(centralDay(Date.UTC(2026, 11, 11, 3, 0), 0), '2026-12-10'); // 9 PM CST on the 10th
  assert.equal(centralDay(Date.UTC(2026, 11, 11, 20, 0), -1), '2026-12-10');
  const [b, e] = dayWindow('2026-12-10');
  assert.equal(b, Date.UTC(2026, 11, 10, 6) / 1000); assert.equal(e - b, 86400);
  const [b2, e2] = dayWindow('2026-11-01'); assert.equal(e2 - b2, 90000); // clocks fall back
});
test('overlaps count once and are clipped to the day', () => {
  assert.equal(unionSeconds([{b: 0, e: 100}, {b: 50, e: 150}, {b: 300, e: 400}], 20, 350), 130 + 50);
});
test('verdicts', () => {
  // James, 11 Dec 2026: unreached and not in the shop is Offline, not could-not-check; in the shop stays grey
  assert.equal(judge({reached: false, error: 'timeout'}).verdict, 'offline');
  assert.equal(judge({reached: false, error: 'timeout', placement: 'FIELD'}).reason, 'Offline in the field: COS could not reach the camera (camera or router down)');
  assert.equal(judge({reached: false, error: 'timeout', placement: 'SHOP'}).verdict, 'grey');
  assert.equal(judge({reached: true, sd_num: 0, recorded_s: 0}).verdict, 'red');
  assert.equal(judge({reached: true, sd_num: 0, recorded_s: 86400, week_old: true}).verdict, 'amber');
  assert.equal(judge({reached: true, sd_num: 1, sd_status: 3, recorded_s: 0}).reason, 'No recordings listed for this day');
  assert.equal(judge({reached: true, sd_num: 1, sd_status: 3, recorded_s: 36000, week_old: true}).verdict, 'amber');
  assert.equal(judge({reached: true, sd_num: 1, sd_status: 3, recorded_s: 86400, week_old: false}).verdict, 'green');
  assert.equal(judge({reached: true, sd_num: 1, sd_status: 3, recorded_s: 86400, week_old: true, total_mb: 243712}).reason, '24 h recorded · 238 GB card');
  assert.equal(judge({reached: true, sd_num: 0, placement: 'SHOP'}).verdict, 'grey');
});
test('the email groups a unit into one stop', () => {
  const m = mailFor({day: '2026-12-10', counts: {red: 1, amber: 0, green: 3, grey: 0, notChecked: 0}, cameras: [
    {unit: 'SOLARSPOTTER 030', camera: 'SS030_1', placement: 'FIELD', customer: 'Clark', verdict: 'red', reason: 'No recordings listed for this day'},
    {unit: 'SOLARSPOTTER 030', camera: 'SS030_2', placement: 'FIELD', customer: 'Clark', verdict: 'red', reason: 'No SD card found in the camera'}]}, ['a@b.co']);
  assert.match(m.subject, /^Cameras Onsite SD Report \| Thu, Dec 10 \| 1 card problem$/);
  assert.equal((m.body.match(/SOLARSPOTTER 030/g) || []).length, 1);
});

test('the email lists Watchful schedule gaps', () => {
  const lines = scheduleLines({counts: {gap: 1, extra: 2, match: 3, unlinked: 4}, cameras: [{unit: 'HELIOS 002', camera: 'Helios 002 / Cam 002', site: 'Mesa Village MHP', verdict: 'gap', gapMin: 4350, gaps: ['Mon 5:00 AM to 7:30 PM']}]});
  assert.match(lines.join('\n'), /Helios 002 \/ Cam 002 — Mesa Village MHP: 73 h a week missing, e.g. Mon 5:00 AM to 7:30 PM/);
  assert.match(lines.join('\n'), /3 cameras match Watchful · 2 detect more than Watchful/);
  assert.deepEqual(scheduleLines(null), []);
});

test('recorder verdicts: the worst camera channel decides', () => {
  const full = {hdd_num: 1, hdd_status: 3, total_mb: 953869, week_old: true};
  assert.equal(judgeRecorder({...full, chans: [{n: 1, rec: 86400}, {n: 2, rec: 86400}]}).reason, '2 cameras on the recorder · 24 h minimum · 932 GB drive');
  assert.equal(judgeRecorder({...full, chans: [{n: 1, rec: 86400}, {n: 2, rec: 0}]}).verdict, 'red');
  assert.match(judgeRecorder({...full, chans: [{n: 1, rec: 86400}, {n: 2, rec: 0}]}).reason, /^Cam 2 had no recordings listed/);
  assert.equal(judgeRecorder({...full, chans: [{n: 1, rec: 0}]}).reason, 'No recordings listed on any recorder channel');
  assert.equal(judgeRecorder({...full, hdd_num: 0, chans: [{n: 1, rec: 0}]}).reason, 'Recorder reports no local hard drive');
  assert.equal(judgeRecorder({...full, chans: [{n: 1, rec: 36000}]}).reason, 'Cam 1 missing 14 h of 24 h');
  assert.equal(judgeRecorder({...full, hdd_status: 5, chans: [{n: 1, rec: 86400}]}).verdict, 'amber');
  assert.equal(judgeRecorder({...full, chans: []}).verdict, 'amber');
  assert.equal(judgeRecorder({...full, placement: 'SHOP', chans: [{n: 1, rec: 0}]}).verdict, 'grey');
});

test('the email preserves short retention as information, not dispatch', () => {
  const m = mailFor({day: '2026-12-11', counts: {red: 0, amber: 0, green: 3, grey: 0, underWeek: 2}, cameras: []}, ['a@b.co']);
  assert.match(m.body, /2 otherwise normal entries are flagged for short retention/);
  assert.doesNotMatch(mailFor({day: '2026-12-11', counts: {green: 1}, cameras: []}, ['a@b.co']).body, /flagged for short retention/);
});


test('both formats lead with action, preserve exact camera claims, and keep retention separate', () => {
  const common = {unit: 'Unit <A>', camera: 'Cam 4 & Aux', placement: 'FIELD', customer: 'A & <B>', reason: 'No <video> found'};
  const m = mailFor({day:'2026-12-16', counts:{red:2, offline:1,login:1,amber:1,green:4,grey:2,notChecked:1}, cameras:[
    {...common, verdict:'red'}, {...common, camera:'Cam 2', verdict:'red'},
    {...common, unit:'Unit Two', verdict:'offline'},
    {...common, unit:'Unit Three', verdict:'login'},
    {...common, unit:'Unit Four', verdict:'amber', daysHeld:2.4},
  ]}, ['owner@example.com'], {counts:{gap:1,match:2,extra:0,unlinked:3},cameras:[
    {unit:'Unit Two', camera:'Cam 4', site:'A & <B>', verdict:'gap',gapMin:90,gaps:['Tue 5–6:30 p.m.']},
  ]});
  assert.match(m.subject,/1 card problem$/);
  assert.match(m.body,/1 unit has a card or recording problem/);
  assert.match(m.body,/Cam 4 & Aux: No <video> found/);
  assert.match(m.body,/No camera settings were changed/);
  assert.match(m.body,/Central Station|CENTRAL STATION/);
  assert.doesNotMatch(m.body,/WATCHFUL|Becklar/i);
  assert.ok(m.body.indexOf('CARD OR RECORDING PROBLEMS') < m.body.indexOf('VIDEO RETENTION'));
  assert.match(m.html,/Cam 4 &amp; Aux: No &lt;video&gt; found/);
  assert.match(m.html,/A &amp; &lt;B&gt;/);
  assert.doesNotMatch(m.html,/<video>/);
  assert.match(m.html,/cid:cos-sd-wordmark@camerasonsite.com/);
  assert.match(m.html,/alt="Cameras Onsite"/);
});

test('email MIME has plain text and HTML alternatives and an inline PNG brand asset', () => {
  const m = mailFor({day:'2026-12-16', counts:{}, cameras:[]}, ['owner@example.com', 'not a recipient']);
  const mime = Buffer.from(rawEmail(m,'jmartin@camerasonsite.com','sd-2026-12-16'), 'base64url').toString('utf8');
  assert.match(mime,/To: owner@example.com\r\n/);
  assert.match(mime,/multipart\/alternative/);
  assert.match(mime,/multipart\/related/);
  assert.match(mime,/Content-Type: text\/plain; charset=UTF-8/);
  assert.match(mime,/Content-Type: text\/html; charset=UTF-8/);
  assert.match(mime,/Content-Type: image\/png/);
  assert.match(mime,/Content-ID: <cos-sd-wordmark@camerasonsite.com>/);
  assert.match(mime,/iVBORw0KGgo/);
  assert.match(mime,/--cos-sd-alternative-sd-2026-12-16--\r\n$/);
});

test('empty results are not called verified playback or a completed service visit', () => {
  const r = mailFor({day:'2026-12-16',counts:{notChecked:3},cameras:[]}, ['a@b.co']);
  assert.match(r.body,/3 not checked/);
  assert.match(r.body,/Recording search is not a playback test/);
  assert.doesNotMatch(r.body,/service call scheduled/i);
});

test('gaps: the stretches with no recording, 10 minutes or longer', () => {
  const b = 1000, e = 1000 + 86400;
  assert.deepEqual((R.judge ? R : R.default).gapsOf([], b, e), [[b, e]]);
  assert.deepEqual((R.judge ? R : R.default).gapsOf([{ b: b, e: e }], b, e), []);
  // a 5-minute hole is ignored; a 2-hour hole, and the end of the day after the camera stopped, are kept
  const s = [{ b: b, e: b + 3600 }, { b: b + 3900, e: b + 7200 }, { b: b + 14400, e: b + 50000 }];
  assert.deepEqual((R.judge ? R : R.default).gapsOf(s, b, e), [[b + 7200, b + 14400], [b + 50000, e]]);
  // overlapping and out-of-order segments, and segments outside the day
  assert.deepEqual((R.judge ? R : R.default).gapsOf([{ b: b + 5000, e: e + 99 }, { b: b - 50, e: b + 6000 }], b, e), []);
});

test('the email says what COS found and gives its fix as the next step', () => {
  const { mailFor } = R.judge ? R : R.default;
  const rep = { day: '2026-12-16', counts: { red: 0, amber: 1, green: 0, grey: 0, offline: 0, login: 0 },
    cameras: [{ unit: 'SPOTTER 196', camera: 'Spotter 196HD', placement: 'FIELD', customer: 'Blazer', verdict: 'amber',
      reason: 'Cam 1 only 17 h of 24 h (recorder)', todo: 'Check the power at the site.', recorder: true, recordedS: 61200,
      found: "The unit's router was off too (10:00 AM to 5:00 PM), so the whole unit lost power, not just the cameras." }] };
  const m = mailFor(rep, ['x@y.z']);
  assert.match(m.body, /COS found: The unit's router was off too \(10:00 AM to 5:00 PM\)/);
  assert.match(m.body, /Next: Check the power at the site\./);
});

test('short breaks are counted apart from the long gaps', () => {
  const { holesOf } = R.judge ? R : R.default;
  const b = 0, e = 86400;
  // 3 breaks: 20 s (too short to count), 4 min, 9 min; then a 2 h gap (a long gap, not a short break)
  const s = [{ b: 0, e: 1000 }, { b: 1020, e: 2000 }, { b: 2240, e: 3000 }, { b: 3540, e: 5000 }, { b: 12200, e: 86400 }];
  assert.deepEqual(holesOf(s, b, e), { n: 2, s: 240 + 540 });
  assert.deepEqual(holesOf([], b, e), { n: 0, s: 0 });
});

test('plain and HTML report links identify the recording day and carry no credentials', () => {
  const m=mailFor({day:'2026-12-20',counts:{},cameras:[]},['fixture@example.test']);
  assert.match(m.body,/fleetDashboard=1&sdReport=2026-12-20/);
  assert.match(m.html,/fleetDashboard=1&amp;sdReport=2026-12-20/);
  assert.match(m.html,/>Open SD report<\/a>/);
});

test('v30: only card problems count; power, offline and unreadable units are listed apart, one line per unit', () => {
  const { mailFor, sdKind } = R.judge ? R : R.default;
  const f = (unit, verdict, extra = {}) => ({ unit, camera: unit + ' Cam 1', placement: 'FIELD', customer: 'Site ' + unit, verdict, reason: 'why ' + unit, recordedS: 40000, ...extra });
  const rep = { day: '2026-12-28', followups: true, counts: { field: 9, green: 1 }, scheduled: [{ unit: 'SS 009', until: '2027-01-05', note: 'Victor Tue' }],
    cameras: [
      f('SPOTTER 292', 'red', { recordedS: 0, nights: 1 }), f('SPOTTER 260', 'amber', { cause: 'somecams', nights: 6 }),
      f('SS 009', 'red', { recordedS: 0, nights: 1 }),
      f('HELIOS 012', 'amber', { cause: 'power', nights: 1 }), f('HELIOS 012', 'amber', { cause: 'power', nights: 1, camera: 'H2' }),
      f('SS023.1', 'amber', { cause: 'unitcams', nights: 13 }), f('RANGER 007', 'offline', { recordedS: null, nights: 19 }),
      f('SPOTTER 263', 'login', { recordedS: null, nights: 9 }), f('SS 052', 'amber', { cause: 'cos' }),
      f('GOOD', 'green', { recordedS: 86400 })] };
  const m = mailFor(rep, ['a@b.co']);
  assert.match(m.subject, /\| 2 card problems \(1 new\)$/);
  assert.match(m.body, /2 units have a card or recording problem \(1 new last night\)/);
  assert.match(m.body, /1 unit COS could not read/);
  assert.match(m.body, /3 units off power or offline/);
  assert.match(m.body, /SPOTTER 260 \| Site SPOTTER 260 \| 6 nights in a row/);
  assert.match(m.body, /SPOTTER 292 \| Site SPOTTER 292 \| New last night/);
  assert.match(m.body, /COS has tried 9 nights\. IT: open the camera's web page/);
  assert.match(m.body, /Tech scheduled until 2027-01-05 · Victor Tue/);
  assert.equal((m.body.match(/• HELIOS 012 \|/g) || []).length, 1);
  assert.doesNotMatch(m.body, /SS 052/);
  assert.equal(sdKind({ verdict: 'amber', cause: 'battery', recordedS: 1 }), 'power');
  assert.equal(sdKind({ verdict: 'amber', cause: 'card', recordedS: 1 }), 'card');
  assert.equal(sdKind({ verdict: 'amber', recordedS: null }), 'access');
});
