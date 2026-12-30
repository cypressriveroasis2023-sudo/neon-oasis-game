// Reset on the camera card (James, 17 Dec 2026: "I want there to be a reset button on the camera card somewhere in COS").
// Reset restarts one camera and changes no setting. These pin who is offered it, what the server refuses, and what it says.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RESET_GAP_MS, RESET_PORTS, RESET_RECORDER_GAP_MS, resetGap, resetId, resetKind, resetQuestion, shortName} from '../src/cosBoard/boardRestart.ts';
import {restartCamera} from '../src/cameraRestart.ts';
import {CAM_PORTS, GAP_MS, LAB_UNITS, REBOOT, RECORDER_GAP_MS, SETTING, WEB_PORTS, cameraPort, firmwareBusy, outcomeOf, passwordsFor, plainError, readRequest, targetOf, tooSoon} from '../../supabase/functions/cos-camera-restart/rules.ts';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-17T13:00:00Z');
const device = (over = {}) => ({id: 3322, unit_key: 'HELIOS 015', device_name: 'Helios 015 / Cam 001', device_model: 'ALI-PB50-LUAIS-D', device_serial: 'SER-1',
  public_ip: '38.246.195.72', activation_state: 'active', monitoring_enabled: true, source: 'vigilant_control_center', source_metadata: {localIp: '192.168.10.14'}, ...over});

test('the row offers Reset for a Star4Live camera or recorder that COS can address', () => {
  const check = {id: 3322, port: 1400};
  assert.equal(resetId({name: 'Cam', p: 1400, model: 'ALI-PB50-LUAIS-D'}, true, check), 3322);
  assert.equal(resetId({name: 'Cam', p: 1400}, true, check), 3322, 'a row with no model listed is left to the server');
  assert.equal(resetId({name: 'Cam', p: 1400}, false, check), 0, 'not a Star4Live unit');
  assert.equal(resetId({name: 'Cam', p: 1400}, true, null), 0, 'no port check: not Owner or IT, or COS has no address');
  assert.equal(resetId({name: 'Cam', p: 1500}, true, check), 0, 'the check is for another port');
  // "bring the reset for all units": the recorder's row (its place in the unit shows as port 1900) gets one too.
  assert.equal(resetId({name: 'NVR', p: 1900}, true, {id: 9, port: 1900}), 9);
  assert.equal(resetKind({name: 'NVR', p: 1900}), 'recorder');
  assert.equal(resetKind({name: 'NVR', p: 1400, model: 'ALI-NR080F-1'}), 'recorder');
  assert.equal(resetKind({name: 'Cam', p: 1400}), 'camera');
  assert.equal(resetId({name: 'Cam', p: 1400}, true, {id: 0, port: 1400}), 0);
  assert.equal(resetId({name: 'Cam', p: 80}, true, {id: 5, port: 80}), 0, 'a row without a known place in the unit');
  assert.deepEqual(RESET_PORTS, [...CAM_PORTS, 1900]);
  assert.equal(RESET_GAP_MS, GAP_MS, 'the row brings Reset back when the server would take it');
  assert.equal(RESET_RECORDER_GAP_MS, RECORDER_GAP_MS);
  assert.deepEqual([resetGap('camera'), resetGap('recorder')], [GAP_MS, RECORDER_GAP_MS]);
});

test('the question names the camera and says what a Reset does', () => {
  assert.equal(shortName('HELIOS 015 / Cam 001'), 'Cam 001');
  assert.equal(shortName('Spotter 222 Cam 2'), 'Spotter 222 Cam 2');
  assert.equal(shortName(''), 'this camera');
  assert.equal(resetQuestion('HELIOS 015 / Cam 001'), 'Restart Cam 001 now? It is off for about 2 minutes. No setting is changed.');
  assert.equal(resetQuestion('SPOTTER 180 / NVR', 'recorder'), 'Restart this recorder now? Every camera on it drops and nothing is recorded for about 5 minutes. No setting is changed.');
});

test('the request is exactly restart + camera + unit; lab:true and auto:true are the only extras', () => {
  assert.deepEqual(readRequest({action: 'restart', camera_id: 3322, unit: ' helios  015 '}), {cameraId: 3322, unit: 'HELIOS 015', lab: false, auto: false});
  assert.deepEqual(readRequest({action: 'restart', camera_id: 3313, unit: 'HELIOS 012', lab: true}), {cameraId: 3313, unit: 'HELIOS 012', lab: true, auto: false});
  for (const bad of [null, [], {action: 'reboot', camera_id: 1, unit: 'X'}, {action: 'restart', camera_id: '1', unit: 'X'}, {action: 'restart', camera_id: 0, unit: 'X'},
    {action: 'restart', camera_id: 1.5, unit: 'X'}, {action: 'restart', camera_id: 1_000_000, unit: 'X'}, {action: 'restart', camera_id: 1, unit: ' '},
    {action: 'restart', camera_id: 1, unit: 'X', lab: false}, {action: 'restart', camera_id: 1, unit: 'X', path: '/LAPI/V1.0/System/FactoryReset'}, {action: 'restart', camera_id: 1}]) {
    assert.equal(readRequest(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual([...LAB_UNITS], ['HELIOS 012']);
});

test('only an active Alibi camera or recorder of that unit, at a public address COS knows, with a serial', () => {
  assert.deepEqual(targetOf(device(), 'HELIOS 015'), {ok: true, kind: 'camera', host: '38.246.195.72', port: 1400, serial: 'SER-1', name: 'Helios 015 / Cam 001', unit: 'HELIOS 015'});
  // The port COS has proven wins: most Rangers answer on 80, not on the 1400 their place in the unit suggests.
  assert.equal(targetOf(device(), 'HELIOS 015', {host: '38.246.195.72', port: 80}).port, 80);
  assert.equal(targetOf(device(), 'HELIOS 015', {host: '38.246.195.72', port: 8080}).port, 1400, 'a port COS never uses for a camera is not taken');
  assert.equal(targetOf(device(), 'HELIOS 015', {host: '192.168.1.9', port: 80}).port, 1400, 'a private address is not taken');
  assert.equal(targetOf(device(), 'HELIOS 015', null).port, 1400);
  // A recorder: its proven port, else 81.
  const nvr = device({device_name: 'Spotter 180 / NVR', device_model: 'ALI-NR040F-1', source_metadata: {localIp: '192.168.10.19'}});
  assert.deepEqual(targetOf(nvr, 'HELIOS 015', {host: '38.246.195.72', port: 81}), {ok: true, kind: 'recorder', host: '38.246.195.72', port: 81, serial: 'SER-1', name: 'Spotter 180 / NVR', unit: 'HELIOS 015'});
  assert.equal(targetOf(nvr, 'HELIOS 015').port, 81);
  assert.equal(targetOf(device({device_model: 'ALI-HR040F-1'}), 'HELIOS 015').kind, 'recorder');
  assert.deepEqual(WEB_PORTS, [80, 81, 1400, 1500, 1600, 1700, 1900]);
  const code = (d, unit = 'HELIOS 015') => { const t = targetOf(d, unit); return t.ok ? 'ok' : t.code; };
  assert.equal(code(null), 'not_found');
  assert.equal(code(device(), 'HELIOS 016'), 'not_found', 'the card names its unit, and the camera must be on it');
  assert.equal(code(device({activation_state: 'deactivated'})), 'not_active');
  assert.equal(code(device({source: 'reconeyez'})), 'not_active');
  assert.equal(code(device({device_model: 'H5A-BO-IR'})), 'not_alibi');
  assert.equal(code(device({device_model: null})), 'not_alibi');
  assert.equal(code(device({source_metadata: {localIp: '192.168.10.19'}})), 'no_address', 'the recorder address is never a camera');
  assert.equal(code(device({device_model: 'ALI-NR040F-1', public_ip: null})), 'no_address');
  assert.equal(code(device({source_metadata: null})), 'no_address');
  assert.equal(code(device({public_ip: '192.168.1.20'})), 'no_address');
  assert.equal(code(device({device_serial: '  '})), 'no_serial');
  assert.equal(cameraPort('192.168.10.17'), 1700); assert.equal(cameraPort('192.168.10.19'), null); assert.equal(cameraPort('10.0.0.14'), null);
});

test('a firmware update that has not finished blocks the restart, and an unreadable queue is never a yes', () => {
  assert.equal(firmwareBusy([{camera_id: 3322, finished_at: null, state: 'installing'}], 3322), true);
  assert.equal(firmwareBusy([{camera_id: '3322', finished_at: null, state: 'queued'}], 3322), true);
  assert.equal(firmwareBusy([{camera_id: 3322, finished_at: '2026-12-16T20:00:00Z', state: 'done'}, {camera_id: 3323, finished_at: null}], 3322), false);
  assert.equal(firmwareBusy([], 3322), false);
  assert.equal(firmwareBusy(null, 3322), null);
  assert.equal(firmwareBusy({error: 'x'}, 3322), null);
});

test('ten minutes between restarts of one camera, and three tries in ten minutes', () => {
  const row = (minsAgo, answer, setting = SETTING, by = 'teddy@example.com') => ({at: new Date(NOW - minsAgo * 60000).toISOString(), setting, answer, by, ok: true});
  assert.equal(tooSoon([], NOW), null);
  assert.equal(tooSoon(null, NOW), undefined, 'history that cannot be read is not a go-ahead');
  const soon = tooSoon([row(3, 'sent: Succeed'), row(3.1, 'requested: not yet sent')], NOW);
  assert.equal(soon.code, 'too_soon'); assert.match(soon.message, /restarted at 6:57 AM by teddy@example\.com\. Wait 10 minutes/);
  assert.equal(tooSoon([row(4, 'sent, not confirmed: no answer from the camera')], NOW).code, 'too_soon', 'a restart that may have happened counts');
  assert.equal(tooSoon([row(2, 'Succeed')], NOW).code, 'too_soon', 'the earlier one-off restarts are logged this way');
  assert.equal(tooSoon([row(11, 'sent: Succeed')], NOW), null);
  assert.equal(tooSoon([row(1, 'sent: Succeed', 'motion')], NOW), null, 'another setting is not a restart');
  // A try where nothing was sent does not start the wait, but three of them stop the button.
  const failed = n => Array.from({length: n}, (_, i) => [row(i + 1, 'not sent: camera did not answer'), row(i + 1.05, 'requested: not yet sent')]).flat();
  assert.equal(tooSoon(failed(2), NOW), null);
  assert.equal(tooSoon(failed(3), NOW).code, 'too_many_tries');
  assert.equal(GAP_MS, 600000);
  // A recorder waits thirty minutes, and says so.
  assert.equal(tooSoon([row(20, 'sent: Succeed')], NOW), null);
  const rec = tooSoon([row(20, 'sent: Succeed')], NOW, 'recorder');
  assert.equal(rec.code, 'too_soon'); assert.match(rec.message, /This recorder was restarted at 6:40 AM by teddy@example\.com\. Wait 30 minutes/);
  assert.equal(tooSoon([row(31, 'sent: Succeed')], NOW, 'recorder'), null);
  assert.equal(RECORDER_GAP_MS, 1800000);
  // A recorder that refused the login rests for a day; a camera with the same line does not.
  const refused = [row(300, 'not sent: recorder refused the COS login'), row(300.05, 'requested: not yet sent')];
  assert.equal(tooSoon(refused, NOW, 'recorder').code, 'login_rest');
  assert.equal(tooSoon(refused, NOW, 'camera'), null);
  assert.equal(tooSoon([row(25 * 60, 'not sent: recorder refused the COS login')], NOW, 'recorder'), null);
  assert.equal(tooSoon([row(300, 'not sent: recorder did not answer')], NOW, 'recorder'), null, 'a recorder that was only unreachable may be tried again');
});

test('a recorder gets one sign-in try with the password it is known to take; a camera gets each once', () => {
  assert.deepEqual(passwordsFor('camera', 'a', ['b', 'a', 'c'], 0), ['a', 'b', 'c']);
  assert.deepEqual(passwordsFor('recorder', 'a', ['b', 'c'], 0), ['a']);
  assert.deepEqual(passwordsFor('recorder', 'a', ['b', 'c'], 2), ['c']);
  assert.deepEqual(passwordsFor('recorder', 'a', ['b', 'c'], null), ['a'], 'no hint means the main one');
  assert.deepEqual(passwordsFor('recorder', 'a', ['b'], 5), ['a'], 'a hint past the list falls back to the main one, still one try');
  assert.deepEqual(passwordsFor('recorder', '', null, 0), []);
  for (const hint of [0, 1, 2, 9, -1, 1.5, 'x']) assert.ok(passwordsFor('recorder', 'a', ['b', 'c'], hint).length <= 1, 'never more than one try: ' + hint);
});

test('the camera\'s answer is said plainly, and no answer is never called a failure', () => {
  const sent = outcomeOf({http: 200, code: 0, text: 'Succeed'});
  assert.deepEqual([sent.state, sent.answer], ['sent', 'sent: Succeed']); assert.match(sent.message, /camera is off for about 2 minutes\. Then check it again/);
  const nvr = outcomeOf({http: 200, code: 0, text: 'Succeed'}, 'recorder');
  assert.equal(nvr.state, 'sent'); assert.match(nvr.message, /recorder and every camera on it are off for about 5 minutes, and nothing is recorded/);
  assert.match(outcomeOf(null, 'recorder').answer, /^sent, not confirmed: no answer from the recorder/);
  assert.match(plainError(new Error('login refused; not retried'), 'recorder'), /recorder refused the stored COS login.*once only, so its account is not locked/);
  const quiet = outcomeOf(null);
  assert.equal(quiet.state, 'unconfirmed'); assert.match(quiet.answer, /^sent, not confirmed/); assert.match(quiet.message, /may already be restarting/);
  const refused = outcomeOf({http: 401, code: undefined, text: ''});
  assert.equal(refused.state, 'refused'); assert.match(refused.answer, /^not sent/);
  const failed = outcomeOf({http: 200, code: 3, text: 'Not Supported'});
  assert.equal(failed.state, 'failed'); assert.match(failed.answer, /^not sent: HTTP 200, code 3 Not Supported/); assert.match(failed.message, /Nothing was changed/);
  assert.match(plainError(new Error('login refused; not retried')), /refused the stored COS login/);
  assert.match(plainError(new Error('Connection refused (os error 111) 38.246.195.72:1400')), /did not answer/);
  assert.doesNotMatch(plainError(new Error('weird 38.246.195.72 thing')), /38\.246/, 'an address never reaches the card');
});

test('the server sends one restart and nothing else to a camera', () => {
  const index = read('../../supabase/functions/cos-camera-restart/index.ts'), rules = read('../../supabase/functions/cos-camera-restart/rules.ts');
  assert.equal(REBOOT, '/LAPI/V1.0/System/Reboot');
  // The fence allows the sign-in, the camera's own details and the restart. No other path, and never a factory reset.
  assert.match(index, /\(m === 'PUT' && \(u\.pathname === LOGIN \|\| u\.pathname === REBOOT\)\) \|\| \(m === 'GET' && u\.pathname === INFO\)/);
  assert.doesNotMatch(index + rules, /FactoryReset|RestoreDefault|Restore|Upgrade/i);
  assert.equal((index.match(/put\(s, REBOOT\)/g) || []).length, 1, 'one request, never repeated');
  // Sign-in tries come only from passwordsFor, so a recorder can never be handed a second password.
  assert.match(index, /const passwords = passwordsFor\(target\.kind, c0\.password, c0\.alt_passwords, hint\);/);
  assert.match(index, /!WEB_PORTS\.includes\(port\)/);
  // Order: person, camera, firmware, wait, log, sign-in, serial, restart.
  const at = s => { const i = index.indexOf(s); assert.notEqual(i, -1, s); return i; };
  const order = [at('ownerOrIt(token)'), at('targetOf('), at("db.rpc('cos_fw_list_v1')"), at("db.rpc('cos_cam_setting_recent_v1'"), at("'requested: not yet sent'"), at('await login('), at('seen !== target.serial'), at('put(s, REBOOT)')];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(index, /CAMERA_RESTART_OFF/);
});

test('the app asks Tech Check with the person\'s own sign-in and reads the answer', async () => {
  const calls = [];
  const fetcher = (status, json) => async (url, init) => { calls.push({url, init}); return {status, json: async () => json}; };
  const ok = await restartCamera(3322, 'HELIOS 015', fetcher(200, {ok: true, state: 'sent', message: 'Restart sent.', at: '2026-12-17T13:00:00Z'}), 'tok');
  assert.deepEqual(ok, {ok: true, message: 'Restart sent.', at: '2026-12-17T13:00:00Z'});
  assert.match(calls[0].url, /goqrnolcvqnirjmzaeyk\.supabase\.co\/functions\/v1\/cos-camera-restart\?forceFunctionRegion=us-east-1$/);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(calls[0].init.body), {action: 'restart', camera_id: 3322, unit: 'HELIOS 015'});
  const soon = await restartCamera(3322, 'HELIOS 015', fetcher(409, {ok: false, code: 'too_soon', message: 'This camera was restarted at 6:57 AM. Wait 10 minutes between restarts.'}), 'tok');
  assert.deepEqual([soon.ok, soon.message], [false, 'This camera was restarted at 6:57 AM. Wait 10 minutes between restarts.']);
  assert.equal((await restartCamera(3322, 'HELIOS 015', fetcher(200, {ok: false, message: 'x'}), 'tok')).ok, false);
  assert.match((await restartCamera(3322, 'HELIOS 015', fetcher(500, null), 'tok')).message, /not sent \(500\)/);
  assert.match((await restartCamera(3322, 'HELIOS 015', async () => { throw new Error('net'); }, 'tok')).message, /Check your connection/);
  const before = calls.length;
  assert.equal((await restartCamera(3322, 'HELIOS 015', fetcher(200, {ok: true}), null)).message, 'Sign in to COS to continue.');
  assert.equal((await restartCamera(0, 'HELIOS 015', fetcher(200, {ok: true}), 'tok')).ok, false);
  assert.equal(calls.length, before, 'nothing is sent without a sign-in or a camera');
});

test('the board wires Reset into each camera row and the host passes the hook', () => {
  const app = read('../src/cosBoard/boardApp.ts'), host = read('../src/CosBoardLanding.tsx');
  assert.match(app, /deviceRow\(c\.name, cs\.status, meta, camAddr\(ip,c\), camLinks\(c\), "cam", resetBox\(v, c\)\)/);
  assert.match(app, /hooks\.camRestart\(id, v\.k\)/);
  assert.match(app, /\+ RECHECK_CSS \+ RESET_CSS \+/);
  assert.match(host, /camRestart: \(cameraId: number, unit: string\) => restartCamera\(cameraId, unit\)/);
  // Two taps on the card, never a browser dialog.
  assert.doesNotMatch(read('../src/cosBoard/boardRestart.ts'), /\bconfirm\(|\balert\(|\bprompt\(/);
});

// ---------- Snipers and CAM Vs (James, 17 Dec 2026: "A then b") ----------
import {AV_PORTS, BODIES, envelope, cameraName, isAvigilonAction, portRows, readAvigilon, readInfo, rebootAccepted, unitTarget} from '../../supabase/functions/cos-camera-restart/avigilonRules.ts';
import {listAvigilon, restartAvigilon} from '../src/cameraRestart.ts';

test('Sniper / CAM V requests: a list for any unit, a restart only with a camera port, nothing else', () => {
  assert.deepEqual(readAvigilon({action: 'avigilon_list', unit: ' sniper 331 '}), {action: 'list', unit: 'SNIPER 331', lab: false});
  assert.deepEqual(readAvigilon({action: 'avigilon_list', unit: 'CAMV 013', lab: true}), {action: 'list', unit: 'CAMV 013', lab: true});
  assert.deepEqual(readAvigilon({action: 'avigilon_restart', unit: 'SNIPER 331', port: 1600}), {action: 'restart', unit: 'SNIPER 331', port: 1600, lab: false});
  // The lab secret never restarts a Sniper; ports outside 1400-1900, strings and extra keys are refused.
  for (const bad of [{action: 'avigilon_restart', unit: 'SNIPER 331', port: 1600, lab: true}, {action: 'avigilon_restart', unit: 'SNIPER 331', port: 80},
    {action: 'avigilon_restart', unit: 'SNIPER 331', port: '1600'}, {action: 'avigilon_restart', unit: 'SNIPER 331'}, {action: 'avigilon_list', unit: ''},
    {action: 'avigilon_list', unit: 'X', camera_id: 1}, {action: 'avigilon_reboot', unit: 'X', port: 1600}]) assert.equal(readAvigilon(bad), null, JSON.stringify(bad));
  assert.equal(isAvigilonAction({action: 'avigilon_list'}), true);
  assert.equal(isAvigilonAction({action: 'restart'}), false);
  assert.deepEqual(AV_PORTS, [1400, 1500, 1600, 1700, 1800, 1900]);
});

test('only read requests and the one standard restart can be sent; never a Set or factory reset', () => {
  assert.deepEqual(Object.keys(BODIES), ['time', 'info', 'reboot']);
  for (const k of Object.keys(BODIES)) assert.doesNotMatch(envelope(k), /<tds:Set|FactoryDefault|SetSystemFactoryDefault/);
  assert.match(envelope('reboot'), /<tds:SystemReboot\/>/);
  assert.equal(rebootAccepted(200, '<s:Body><tds:SystemRebootResponse><tds:Message>Rebooting</tds:Message></tds:SystemRebootResponse></s:Body>'), true);
  assert.equal(rebootAccepted(200, '<s:Fault>no</s:Fault>'), false);
  assert.equal(rebootAccepted(401, '<tds:SystemRebootResponse/>'), false);
  assert.deepEqual(readInfo('<tds:Manufacturer>Avigilon</tds:Manufacturer><tds:Model>6.0C-H5A-BO1-IR</tds:Model><tds:FirmwareVersion>4.20.0.24</tds:FirmwareVersion><tds:SerialNumber>2203101</tds:SerialNumber>'),
    {maker: 'Avigilon', model: '6.0C-H5A-BO1-IR', firmware: '4.20.0.24', serial: '2203101'});
});

test('the unit must have one active Sniper / CAM V record with one public address', () => {
  const row = (o = {}) => ({id: 622, unit_key: 'SNIPER 331', device_model: 'Sniper', device_type: 'Sniper', public_ip: '166.203.204.81', activation_state: 'active', do_not_use: null, ...o});
  assert.deepEqual(unitTarget([row()], 'Sniper 331'), {ok: true, id: 622, host: '166.203.204.81', unit: 'SNIPER 331'});
  assert.deepEqual(unitTarget([row({id: 645, unit_key: 'CAMV 013', device_model: null, device_type: 'CAMV', public_ip: '166.203.204.168'})], 'CAMV 013').ok, true);
  // A retired or do-not-use row does not count; a second address, a private address or an Alibi camera never qualify.
  assert.equal(unitTarget([row({activation_state: 'deactivated'})], 'SNIPER 331').code, 'not_avigilon');
  assert.equal(unitTarget([row({do_not_use: true})], 'SNIPER 331').code, 'not_avigilon');
  assert.equal(unitTarget([row(), row({id: 700, public_ip: '1.2.3.4'})], 'SNIPER 331').code, 'two_addresses');
  assert.equal(unitTarget([row({public_ip: '192.168.10.14'})], 'SNIPER 331').code, 'no_address');
  assert.equal(unitTarget([row({device_model: 'ALI-PB50-LUAIS-D', device_type: 'IPC'})], 'SNIPER 331').code, 'not_avigilon');
  assert.equal(unitTarget([row()], 'SNIPER 33').code, 'not_avigilon');
});

test('each Sniper camera has its own wait between restarts, by its port', () => {
  const recent = [{setting: SETTING, at: new Date(NOW - 3 * 60000).toISOString(), answer: 'sent: SystemReboot accepted', by: 'it@x', before: {port: 1600}},
    {setting: SETTING, at: new Date(NOW - 4 * 60000).toISOString(), answer: 'requested: not yet sent', by: 'it@x', before: {port: 1600}}];
  assert.equal(portRows(recent, 1600).length, 2);
  assert.equal(tooSoon(portRows(recent, 1600), NOW).code, 'too_soon');
  assert.equal(tooSoon(portRows(recent, 1400), NOW), null);
  assert.equal(cameraName('SNIPER 331', 1600), 'SNIPER 331 / Avigilon camera on 1600');
});

test('the card asks for a unit\'s Sniper cameras and restarts one by its port', async () => {
  const sent = [];
  const fake = answer => async (url, init) => { sent.push({url, body: JSON.parse(init.body), auth: init.headers.Authorization}); return {status: answer.status ?? 200, json: async () => answer.json}; };
  const list = await listAvigilon('SNIPER 331', fake({json: {ok: true, at: '2026-12-17T19:00:00Z', cameras: [{port: 1600, model: 'H5A', serial: 'S', firmware: 'F', login: true, restarted: null}, {port: 80, model: 'x'}]}}), 'tok');
  assert.deepEqual(list, {ok: true, at: '2026-12-17T19:00:00Z', cameras: [{port: 1600, model: 'H5A', serial: 'S', firmware: 'F', login: true, restarted: null}]});
  assert.deepEqual(sent[0].body, {action: 'avigilon_list', unit: 'SNIPER 331'});
  assert.match(sent[0].url, /cos-camera-restart\?forceFunctionRegion=us-east-1$/);
  const r = await restartAvigilon('SNIPER 331', 1600, fake({json: {ok: true, at: '2026-12-17T19:01:00Z', message: 'Restart sent. The camera is off for about 3 minutes. Then check it again.'}}), 'tok');
  assert.equal(r.ok, true);
  assert.deepEqual(sent[1].body, {action: 'avigilon_restart', unit: 'SNIPER 331', port: 1600});
  assert.equal((await restartAvigilon('SNIPER 331', 80, fake({json: {}}), 'tok')).ok, false);
  assert.equal(sent.length, 2);
  assert.deepEqual(await listAvigilon('SNIPER 331', fake({status: 403, json: {ok: false, message: 'Restarting a camera is for COS Owner and IT accounts.'}}), 'tok'),
    {ok: false, message: 'Restarting a camera is for COS Owner and IT accounts.'});
});

// 30 Dec 2026: the SD check's automatic fix asks with {auto: true}; the function then needs the scheduler secret AND a
// device the SD check marked restart_due (cos_sd_autofix_may_restart_v1). Nothing else may carry auto.
test('readRequest takes auto only as true, only on a restart', async () => {
  const { readRequest } = await import('../../supabase/functions/cos-camera-restart/rules.ts');
  assert.deepEqual(readRequest({ action: 'restart', auto: true, camera_id: 12, unit: 'SPOTTER 292' }), { cameraId: 12, unit: 'SPOTTER 292', lab: false, auto: true });
  assert.equal(readRequest({ action: 'restart', auto: 'yes', camera_id: 12, unit: 'SPOTTER 292' }), null);
  assert.equal(readRequest({ action: 'restart', auto: true, lab: true, camera_id: 12, unit: 'SPOTTER 292' }), null);
  assert.equal(readRequest({ action: 'restart', camera_id: 12, unit: 'SPOTTER 292' }).auto, false);
});
