import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {summarize} from '../src/loadTiming.ts';

const source = name => readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
const phone = {
  at: 'Fri 7:20 AM', device: 'iPhone', frameAt: 1700, codeAt: 2100, host: {answered: 120, ready: 1600, loaded: 2000}, hidden: false,
  seen: {shell: 2900, cameras: 4700, official: 6200},
  stalls: [[2950, 800], [5400, 300]],
  code: [[1750, 2050, 'index.js'], [2110, 2400, 'CosBoardLanding.js']],
  reads: [[2150, 2900, 'cos-operations-pages'], [3900, 4600, 'cos-unit-camera-status'], [3950, 5300, 'cos-operations-pages'], [3960, 5000, 'cos-vrm-history']],
};

test('the readout names each stage of an open and says whether the device was busy or waiting', () => {
  const lines = summarize(phone), text = lines.join('\n');
  assert.equal(lines[0], 'Load timing · Fri 7:20 AM · iPhone');
  for (const line of [
    'Tech Check page starting: 1.70 s', '   before this screen exists',
    'COS code ready: +0.40 s',
    'Sign-in check: 0.75 s',
    // 2900 to 3900 with an 800 ms busy spell inside it.
    'Pause before the next read: +1.00 s', '   device busy for 0.80 s of it',
    'Camera status read: 0.70 s',
    'Saved board read: 1.35 s', '   done at 5.30 s',
    'Building the board: +0.90 s', '   device busy for 0.30 s of it',
    'Official count on screen at: 6.20 s',
    'Device too busy, total: 1.10 s (2 times)',
    '   0.80 s at 2.95 s', '   0.30 s at 5.40 s',
    '  2.15 to 2.90 s  cos-operations-pages', '  1.75 to 2.05 s', '     index.js',
  ]) assert.ok(lines.includes(line), line + '\n' + text);
  // Short enough for a phone: nothing wider than the screen's 42 characters.
  assert.ok(lines.every(line => line.length <= 42), lines.filter(line => line.length > 42).join('\n'));
});
test('a pause with no busy spell reads as waiting, and a background open is called out', () => {
  const lines = summarize({...phone, stalls: [], hidden: true});
  assert.equal(lines[lines.indexOf('Pause before the next read: +1.00 s') + 1], '   device was free: it was waiting');
  assert.ok(lines.some(line => /in the background/.test(line)));
  assert.ok(summarize({...phone, reads: []}).includes('No sign-in check was seen in this open.'));
});
test('with the Tech Check page\'s own notes, the readout says whether the wait was the device or the files', () => {
  // James's iPhone, 18 Dec 7:34 AM: 6.75 s before the screen existed, then 3.68 s for index.js.
  const real = {...phone, frameAt: 6750, codeAt: 10970, stalls: [[13620, 320]], seen: {shell: 11050, official: 14080},
    code: [[7250, 10930, 'index.js', 482], [10980, 11360, 'CosBoardLanding.js', 0]],
    reads: [[11050, 11510, 'cos-operations-pages'], [11530, 13470, 'cos-operations-pages'], [11530, 13990, 'cos-unit-camera-status']],
    hostBusy: [[900, 2400], [7300, 3100]],
    hostFiles: [[400, 3100, 'technician-wizard-owner-dashboard-v5.js', 0], [300, 900, 'supabase-js@2']]};
  const lines = summarize(real);
  for (const line of [
    'Tech Check page starting: 6.75 s', '   device busy for 2.40 s of it',
    'COS code ready: +4.22 s', '   device busy for 3.10 s of it',
    'Tech Check page busy: 5.50 s (2 times)',
    'Tech Check page, slowest files:', '  0.40 to 3.10 s  saved copy', '     technician-wizard-owner-dashboard-v5',
    '  0.30 to 0.90 s', '     supabase-js@2',
    '  7.25 to 10.93 s  482 KB', '     index.js', '  10.98 to 11.36 s  saved copy',
  ]) assert.ok(lines.includes(line), line + '\n' + lines.join('\n'));
  assert.ok(lines.every(line => line.length <= 42), lines.filter(line => line.length > 42).join('\n'));
  // A free device means the files were still arriving.
  const free = summarize({...real, hostBusy: []});
  assert.equal(free[free.indexOf('COS code ready: +4.22 s') + 1], '   device was free: files were arriving');
  // An older saved open has none of these lines.
  assert.ok(!summarize(phone).some(line => /slowest files|Tech Check page busy/.test(line)));
});
test('the probe keeps to timing records: no request, no COS record, no sign-in value, and only this device', () => {
  const probe = source('loadTiming.ts');
  assert.doesNotMatch(probe, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|api\.(?:get|post)|postMessage|accessToken|Authorization|addEventListener\('message'/);
  assert.doesNotMatch(probe, /\.search\b|\.hash\b|document\.cookie|sessionStorage/);
  assert.equal((probe.match(/localStorage\.(?:setItem|getItem)\(KEY/g) || []).length, 2);
  assert.match(probe, /new URL\(address\)\.pathname\.split\('\/'\)\.pop\(\)/);
  // A file handed over by the service worker reports no size, so none is shown for it.
  assert.match(probe, /if \(entry\.workerStart > 0\) return row;/);
  assert.match(source('main.tsx'), /startLoadProbe\(\);/);
  assert.match(source('OperationsAreas.tsx'), /data-tool='Load timing' onClick=\{openLoadTiming\}/);
});
test('the Tech Check page\'s probe only keeps a clock: it asks for nothing and never runs in a frame', () => {
  const probe = readFileSync(new URL('../../cos-load-probe.js', import.meta.url), 'utf8');
  assert.match(probe, /if \(window\.top !== window \|\| !window\.performance\) return;/);
  assert.doesNotMatch(probe, /\bfetch\b|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|postMessage|document\.cookie|supabase|location\b/);
  assert.match(probe, /window\.__cosHostBusy = busy;/);
});
