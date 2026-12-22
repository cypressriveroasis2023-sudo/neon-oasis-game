// Video wall client (James, 11 Dec 2026): only Tech Check camera-wall links reach the board.
import test from 'node:test';
import assert from 'node:assert/strict';
import {captureSettingsFrame, parseWall, readWall, snapWall, snapAvig} from '../src/cameraWall.ts';
const good = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/415.mp4?token=t';
test('a wall row keeps only a camera-wall link', () => {
  const rows = parseWall({cameras: [{id: 415, unit: 'SOLARSPOTTER 030', camera: 'SS030_4', ok: true, url: good}, {id: 2, unit: 'X', camera: 'Y', url: 'https://evil.example/a.mp4'}, {id: 'x'}]});
  assert.equal(rows.length, 2);
  assert.equal(rows[0].url, good);
  assert.equal(rows[1].url, null);
  assert.equal(parseWall({}), null);
});
test('read and snap', async () => {
  assert.deepEqual(await readWall(async () => ({status: 403, json: async () => ({})}), 't'), {ok: false, status: 403});
  assert.deepEqual(await snapWall(415, async () => ({status: 200, json: async () => ({id: 415, url: good, takenAt: '2026-12-11T21:00:00Z'})}), 't'), {ok: true, url: good, takenAt: '2026-12-11T21:00:00Z'});
  assert.equal((await snapWall(415, async () => ({status: 502, json: async () => ({error: 'No picture: camera did not answer.'})}), 't')).error, 'No picture: camera did not answer.');
});

test('masking requests one fresh frame for the exact camera and bypasses the saved Wall picture', async () => {
  const at = Date.now(), signal = new AbortController().signal, calls = [];
  const result = await captureSettingsFrame(415, signal, async (url, init) => {
    calls.push({url, init});
    return calls.length === 1 ? {status: 200, json: async () => ({id: 415, url: good, takenAt: new Date(at).toISOString()})}
      : new Response('fixture clip');
  }, 't');
  assert.equal(result.at, at);
  assert.equal(await result.clip.text(), 'fixture clip');
  assert.equal(calls.length, 2);
  assert.deepEqual(JSON.parse(calls[0].init.body), {action: 'snap', camera_id: 415});
  assert.equal(calls[1].url, good + '&cacheNonce=' + at);
  assert.ok(calls.every(({init}) => init.cache === 'no-store' && init.signal === signal));
  assert.equal(calls[1].init.headers, undefined);
});

test('masking never downloads the wrong device, a saved picture or a picture with an unverified time', async () => {
  const now = Date.now(), goodShot = {id: 415, url: good, takenAt: new Date(now).toISOString()};
  for (const override of [{id: 416}, {id: undefined}, {url: good.replace('415.mp4', '416.mp4')},
    {url: good.replace('415.mp4', 'thumbs/415-100.jpg')}, {url: 'https://example.com/415.mp4'},
    {takenAt: null}, {takenAt: 'bad'}, {takenAt: '2026-12-15'}, {takenAt: new Date(now - 60000).toISOString()},
    {takenAt: new Date(now + 60000).toISOString()}]) {
    let calls = 0;
    const result = await captureSettingsFrame(415, new AbortController().signal, async () => {
      calls++;
      return {status: 200, json: async () => ({...goodShot,...override})};
    }, 't');
    assert.equal(result.ok, false);
    assert.equal(calls, 1);
  }
});

// James, 14 Dec 2026 ("I Need this video wall to work all the time"): the newest JPEG any device made is kept for a tile
// to show while the current picture is made; only Tech Check's own camera-wall links pass.
test('parseWall keeps the last kept JPEG and its time, and drops foreign links', () => {
  const good = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/thumbs/98-1797305000.jpg?token=t';
  const [a, b] = parseWall({cameras: [
    {id: 98, unit: 'HELIOS 001', camera: 'Helios 001 / Cam 001', ok: true, lastThumb: good, lastThumbAt: '2026-12-15T02:56:00.000Z'},
    {id: 97, unit: 'HELIOS 001', camera: 'Helios 001 / Cam 002', ok: true, lastThumb: 'https://evil.example/x.jpg', lastThumbAt: 5}]});
  assert.equal(a.lastThumb, good);
  assert.equal(a.lastThumbAt, '2026-12-15T02:56:00.000Z');
  assert.equal(b.lastThumb, null);
  assert.equal(b.lastThumbAt, null);
});

// James, 15 Dec 2026 ("make a work around to get it"): Sniper and CAM V cameras' still pictures; only camera-wall links pass.
test('readAvigs keeps each camera and drops foreign links', async () => {
  const {readAvigs} = await import('../src/cameraWall.ts');
  const ok = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/avigilon/648-1400.jpg?token=t';
  const r = await readAvigs(async () => ({status: 200, json: async () => ({avigs: [
    {device: 648, unit: 'CAMV 008', port: 1400, camera: 'Camera 1', at: '2026-12-15T15:00:00Z', url: ok, skip: null},
    {device: 648, unit: 'CAMV 008', port: 1500, camera: 'Camera 2', at: '2026-12-15T15:00:00Z', url: 'https://evil.example/x.jpg'},
    {device: 'x', unit: 'CAMV 008', port: 1600},
    {device: 601, unit: 'SNIPER 328', port: 0, camera: 'Camera 1', at: '2026-12-15T11:59:22Z', src: 'watchful',
      url: 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/watchful/601-d2abc56a.jpg?token=t', skip: null}]})}), 't');
  assert.equal(r.ok, true);
  assert.equal(r.data.length, 3);
  assert.equal(r.data[0].src, 'direct');
  assert.equal(r.data[2].src, 'watchful');
  assert.ok(r.data[2].url);
  assert.equal(r.data[0].url, ok);
  assert.equal(r.data[1].url, null);
  assert.deepEqual(await readAvigs(async () => ({status: 403, json: async () => ({})}), 't'), {ok: false, status: 403});
});

// James, 15 Dec 2026 ("if i press "new pic" in the camera area will it grab a new pic from the camera and update it"):
// a Sniper or CAM V camera's new picture, with only a camera-wall link let through.
test('snapAvig asks for one camera port and keeps only a camera-wall link', async () => {
  const pic = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/avigilon/900-1500.jpg?token=t';
  let sent;
  const ok = await snapAvig(900, 1500, async (_u, init) => { sent = JSON.parse(init.body); return {status: 200, json: async () => ({ok: true, url: pic, at: '2026-12-15T16:30:00Z'})}; }, 't');
  assert.deepEqual(sent, {action: 'avsnap', device: 900, port: 1500});
  assert.deepEqual(ok, {ok: true, url: pic + '&cacheNonce=' + Date.parse('2026-12-15T16:30:00Z'), takenAt: '2026-12-15T16:30:00Z'});
  assert.equal((await snapAvig(900, 1500, async () => ({status: 200, json: async () => ({url: 'https://evil.example/a.jpg'})}), 't')).ok, false);
  assert.equal((await snapAvig(900, 0, async () => ({status: 502, json: async () => ({error: 'The camera did not answer, so this is still the last picture.'})}), 't')).error, 'The camera did not answer, so this is still the last picture.');
});

test('snapAvig verifies device, requested port and capture time, including a refresh from a Watchful backup', async () => {
  const base = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
  const at = '2026-12-15T16:30:00.123Z';
  const snap = (port, path, overrides = {}) => snapAvig(900, port, async () => ({
    status: 200, json: async () => ({ok: true, url: base + path + '?token=t', at, ...overrides}),
  }), 't');
  const file = 'avigilon/900-1900.jpg';
  assert.deepEqual(await snap(0, file), {ok: true, takenAt: at, url: base + file + '?token=t&cacheNonce=' + Date.parse(at)});
  assert.equal((await snap(1500, file)).ok, false);
  for (const path of ['avigilon/901-1500.jpg', 'avigilon/900-0.jpg', 'avigilon/900-1450.jpg', 'watchful/900-1500.jpg', '900.mp4']) {
    for (const port of [1500, 0]) assert.equal((await snap(port, path)).ok, false);
  }
  for (const overrides of [{at: null}, {at: 'bad'}, {at: '2026-12-15'}, {at: '2026-12-15T16:30:00'}, {ok: false}])
    assert.equal((await snap(1900, file, overrides)).ok, false);
  let calls = 0;
  for (const [device, port] of [[0, 1400], [900.5, 1500], [900, 1500.1], [900, 2000]])
    assert.equal((await snapAvig(device, port, async () => { calls++; }, 't')).ok, false);
  assert.equal(calls, 0);
});

test('verified picture requests distinguish a Field hold from a busy camera, a denied session and a lost reply',async()=>{
  for(const ask of [send=>snapWall(415,send,'token','2000012'),send=>snapAvig(901,1400,send,'token','2000012')]){
    const reply=status=>async(_url,{body})=>{
      assert.equal(JSON.parse(body).pid,'2000012');
      assert.equal(JSON.parse(body).auto,true);
      return new Response(null,{status});
    };
    const held=await ask(reply(409)), busy=await ask(reply(204));
    assert.ok(held.skipped && held.unverified && !held.denied);
    assert.ok(busy.skipped && !busy.unverified);
    assert.ok((await ask(reply(403))).denied);
    assert.ok((await ask(async()=>{throw new Error('Connection lost');})).uncertain);
  }
});
