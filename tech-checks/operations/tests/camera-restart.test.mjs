// Reset on the camera card (James, 17 Dec 2026: "I want there to be a reset button on the camera card somewhere in COS").
// Reset restarts one camera and changes no setting. These pin who is offered it, what the server refuses, and what it says.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RESET_GAP_MS, RESET_PORTS, resetId, resetQuestion, shortName} from '../src/cosBoard/boardRestart.ts';
import {restartCamera} from '../src/cameraRestart.ts';
import {CAM_PORTS, GAP_MS, LAB_UNITS, REBOOT, SETTING, cameraPort, firmwareBusy, outcomeOf, plainError, readRequest, targetOf, tooSoon} from '../../supabase/functions/cos-camera-restart/rules.ts';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const NOW = Date.parse('2026-12-17T13:00:00Z');
const device = (over = {}) => ({id: 3322, unit_key: 'HELIOS 015', device_name: 'Helios 015 / Cam 001', device_model: 'ALI-PB50-LUAIS-D', device_serial: 'SER-1',
  public_ip: '38.246.195.72', activation_state: 'active', monitoring_enabled: true, source: 'vigilant_control_center', source_metadata: {localIp: '192.168.10.14'}, ...over});

test('the row offers Reset only for a Star4Live camera on its own port that COS can address', () => {
  const check = {id: 3322, port: 1400};
  assert.equal(resetId({name: 'Cam', p: 1400, model: 'ALI-PB50-LUAIS-D'}, true, check), 3322);
  assert.equal(resetId({name: 'Cam', p: 1400}, true, check), 3322, 'a row with no model listed is left to the server');
  assert.equal(resetId({name: 'Cam', p: 1400}, false, check), 0, 'not a Star4Live unit');
  assert.equal(resetId({name: 'Cam', p: 1400}, true, null), 0, 'no port check: not Owner or IT, or COS has no address');
  assert.equal(resetId({name: 'Cam', p: 1500}, true, check), 0, 'the check is for another port');
  assert.equal(resetId({name: 'NVR', p: 1900}, true, {id: 9, port: 1900}), 0, 'never the recorder port');
  assert.equal(resetId({name: 'NVR', p: 1400, model: 'ALI-NR080F-1'}, true, check), 0, 'never a recorder');
  assert.equal(resetId({name: 'Cam', p: 1400}, true, {id: 0, port: 1400}), 0);
  assert.deepEqual(RESET_PORTS, CAM_PORTS);
  assert.equal(RESET_GAP_MS, GAP_MS, 'the row brings Reset back when the server would take it');
});

test('the question names the camera and says what a Reset does', () => {
  assert.equal(shortName('HELIOS 015 / Cam 001'), 'Cam 001');
  assert.equal(shortName('Spotter 222 Cam 2'), 'Spotter 222 Cam 2');
  assert.equal(shortName(''), 'this camera');
  assert.equal(resetQuestion('HELIOS 015 / Cam 001'), 'Restart Cam 001 now? It is off for about 2 minutes. No setting is changed.');
});

test('the request is exactly restart + camera + unit; lab:true is the only extra', () => {
  assert.deepEqual(readRequest({action: 'restart', camera_id: 3322, unit: ' helios  015 '}), {cameraId: 3322, unit: 'HELIOS 015', lab: false});
  assert.deepEqual(readRequest({action: 'restart', camera_id: 3313, unit: 'HELIOS 012', lab: true}), {cameraId: 3313, unit: 'HELIOS 012', lab: true});
  for (const bad of [null, [], {action: 'reboot', camera_id: 1, unit: 'X'}, {action: 'restart', camera_id: '1', unit: 'X'}, {action: 'restart', camera_id: 0, unit: 'X'},
    {action: 'restart', camera_id: 1.5, unit: 'X'}, {action: 'restart', camera_id: 1_000_000, unit: 'X'}, {action: 'restart', camera_id: 1, unit: ' '},
    {action: 'restart', camera_id: 1, unit: 'X', lab: false}, {action: 'restart', camera_id: 1, unit: 'X', path: '/LAPI/V1.0/System/FactoryReset'}, {action: 'restart', camera_id: 1}]) {
    assert.equal(readRequest(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual([...LAB_UNITS], ['HELIOS 012']);
});

test('only an active Alibi camera of that unit, on its own camera port of a public address, with a serial', () => {
  assert.deepEqual(targetOf(device(), 'HELIOS 015'), {ok: true, host: '38.246.195.72', port: 1400, serial: 'SER-1', name: 'Helios 015 / Cam 001', unit: 'HELIOS 015'});
  const code = (d, unit = 'HELIOS 015') => { const t = targetOf(d, unit); return t.ok ? 'ok' : t.code; };
  assert.equal(code(null), 'not_found');
  assert.equal(code(device(), 'HELIOS 016'), 'not_found', 'the card names its unit, and the camera must be on it');
  assert.equal(code(device({activation_state: 'deactivated'})), 'not_active');
  assert.equal(code(device({source: 'reconeyez'})), 'not_active');
  assert.equal(code(device({device_model: 'ALI-NR080F-1'})), 'recorder');
  assert.equal(code(device({device_model: 'ALI-HR040F-1'})), 'recorder');
  assert.equal(code(device({device_model: 'H5A-BO-IR'})), 'not_alibi');
  assert.equal(code(device({device_model: null})), 'not_alibi');
  assert.equal(code(device({source_metadata: {localIp: '192.168.10.19'}})), 'no_address', 'the recorder address is never a camera');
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
});

test('the camera\'s answer is said plainly, and no answer is never called a failure', () => {
  const sent = outcomeOf({http: 200, code: 0, text: 'Succeed'});
  assert.deepEqual([sent.state, sent.answer], ['sent', 'sent: Succeed']); assert.match(sent.message, /off for about 2 minutes\. Then tap Recheck cameras/);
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
