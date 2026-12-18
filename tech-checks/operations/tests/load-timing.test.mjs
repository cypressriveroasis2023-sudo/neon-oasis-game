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
    '  2.15 to 2.90 s  cos-operations-pages',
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
test('the probe keeps to timing records: no request, no COS record, no sign-in value, and only this device', () => {
  const probe = source('loadTiming.ts');
  assert.doesNotMatch(probe, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|api\.(?:get|post)|postMessage|accessToken|Authorization|addEventListener\('message'/);
  assert.doesNotMatch(probe, /\.search\b|\.hash\b|document\.cookie|sessionStorage/);
  assert.equal((probe.match(/localStorage\.(?:setItem|getItem)\(KEY/g) || []).length, 2);
  assert.match(probe, /new URL\(address\)\.pathname\.split\('\/'\)\.pop\(\)/);
  assert.match(source('main.tsx'), /startLoadProbe\(\);/);
  assert.match(source('OperationsAreas.tsx'), /data-tool='Load timing' onClick=\{openLoadTiming\}/);
});
