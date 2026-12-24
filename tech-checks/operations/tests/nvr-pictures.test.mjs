import {test, before, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import * as nvrModule from '../../supabase/functions/cos-nvr-pictures/nvr.ts';
import {readNvrs, snapNvr} from '../src/cameraWall.ts';
const {isAuth, pictureId, picturePath, plain, readRecorder, rotate, streams} = nvrModule.default ?? nvrModule;

// Synthetic units and addresses only; no recorder, network or live database is reached.
const forward = await readFile(new URL('../../docs/db-changes/20261224_nvr_channel_pictures.sql', import.meta.url), 'utf8');
const job = {recorder: 125, host: '192.0.2.5', port: 81, password_index: 0, channels: [2, 3, 4]};
const collect = () => { const rows = []; return {rows, save: async r => { rows.push(r); }}; };

test('each camera has the Camera Desk number, its own file and only recorder streams', () => {
  assert.equal(pictureId(125, 3), 1_012_503);
  assert.equal(picturePath(125, 3), 'nvr/1012503.mp4');
  for (const ch of [2, 3, 4]) for (const path of streams(ch)) assert.match(path, new RegExp('^/unicast/c' + ch + '/s[01]/live$'));
});
test('one dead camera does not hide the others, and says so in plain words', async () => {
  const {rows, save} = collect();
  const taken = await readRecorder(job, async (_, ch) => { if (ch === 3) throw Error('DESCRIBE -> 404'); return {bytes: 9}; }, save);
  assert.equal(taken, 2);
  assert.deepEqual(rows.map(r => [r.channel, r.ok, r.error]), [[2, true, null], [3, false, 'the recorder has no video from this camera'], [4, true, null]]);
});
test('a refused password or a recorder that is gone is asked once, never once per camera', async () => {
  for (const [said, shown] of [['DESCRIBE auth failed', "recorder refused COS's password"], ['connect timed out', 'recorder did not answer (offline, or router down)']]) {
    const {rows, save} = collect(); let asked = 0;
    await readRecorder(job, async () => { asked++; throw Error(said); }, save);
    assert.equal(asked, 1); assert.deepEqual(rows.map(r => r.error), [shown, shown, shown]);
  }
  const slow = collect();
  assert.equal(await readRecorder(job, async (_, ch) => { if (ch === 2) throw Error('time budget'); return {bytes: 1}; }, slow.save), 2);
  assert.ok(isAuth('PLAY -> 401')); assert.match(plain('camera stopped sending'), /stopped sending/);
});
test('a run past its time leaves the rest for the next one, and a repeated address stops it', async () => {
  const {rows, save} = collect();
  await readRecorder(job, async () => ({bytes: 1}), save, 0);
  assert.deepEqual(rows, []);
  await assert.rejects(rotate({rpc: async () => ({data: [job, {...job, recorder: 6}]})}, () => assert.fail('capture')), /Invalid/);
  const r = await rotate({rpc: async (name) => name === 'cos_nvr_batch_v1' ? {data: [job]} : {data: 0}}, async () => ({bytes: 1}));
  assert.equal(r.ok, false); assert.equal(r.unsaved, 3);
});

const link = 'https://goqrnolcvqnirjmzaeyk.supabase.co/storage/v1/object/sign/camera-wall/';
test('the card accepts a picture only from the camera it asked for', async () => {
  const at = '2026-12-24T22:00:00.000Z', asked = [];
  const answer = json => async (url, init) => { asked.push([new URL(url).pathname, JSON.parse(init.body)]); return new Response(JSON.stringify(json), {status: 200}); };
  assert.deepEqual(await snapNvr(125, 3, answer({id: 1012503, takenAt: at, url: link + 'nvr/1012503.mp4?token=x'}), 't', '91000'),
    {ok: true, url: link + 'nvr/1012503.mp4?token=x', takenAt: at});
  assert.deepEqual(asked[0], ['/functions/v1/cos-nvr-pictures', {action: 'snap', recorder: 125, channel: 3, auto: true, pid: '91000'}]);
  assert.equal((await snapNvr(125, 3, answer({id: 1012502, takenAt: at, url: link + 'nvr/1012502.mp4?token=x'}), 't')).ok, false);
  assert.equal((await snapNvr(125, 1, () => assert.fail('camera 1 is the wall\'s'), 't')).ok, false);
  const row = {id: 1012502, recorder: 125, channel: 2, unit: 'SPOTTER 900', camera: 'Camera 2', placement: 'FIELD', ok: true, takenAt: at, url: link + 'nvr/1012502.mp4?token=x'};
  const read = await readNvrs(answer({cameras: [row, {...row, id: 1012599, channel: 3}, {...row, id: 1012505, channel: 5}]}), 't');
  assert.deepEqual(read.data.map(c => [c.id, c.recorder, c.channel]), [[1012502, 125, 2]]);
});

let db;
const q = async (sql, args) => (await db.query(sql, args)).rows;
before(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema app_private; create schema storage;
    create table public.camera_devices(id bigint, unit_key text, device_name text, device_model text, activation_state text, public_ip inet, source_metadata jsonb);
    create table public.camera_login_hints(camera_device_id bigint, password_index smallint);
    create table storage.objects(bucket_id text, name text);
    create table app_private.cos_picture_scope(pilot text, enabled boolean);
    create table app_private.cos_picture_lease(device bigint, port integer, requested timestamptz not null, primary key(device, port));
    create table app_private.cos_pulse_targets(id bigint, pid text, binding text);
    create table app_private.cos_pulse_latest(id bigint, binding text, observed timestamptz, star text, direct boolean, misses integer);
    create function app_private.cos_camera_port_v1(bigint, text) returns integer language sql as 'select 81';
    create function app_private.cos_camera_place_v1(bigint) returns table(placement text, customer text) language sql as $$select 'FIELD', 'Synthetic site'$$;`);
  // The clock guard is tested through its own text; the rest of the rules run at a fixed minute.
  assert.match(forward, /m between 5 and 9 or m between 35 and 39/);
  await db.exec(forward.replace(/ if m between 5 and 9[\s\S]*?then return; end if;/, ''));
});
after(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec(`truncate public.camera_devices, public.camera_login_hints, storage.objects, app_private.cos_picture_scope, app_private.cos_picture_lease,
    app_private.cos_pulse_targets, app_private.cos_pulse_latest, app_private.nvr_channel_pictures;
    insert into app_private.cos_picture_scope values (null, true);
    insert into public.camera_devices values
     (125, 'SPOTTER 900', 'Spotter 900HD', 'ALI-NR040F-1', 'active', '192.0.2.5', '{"localIp":"192.168.10.19","publicIp":"192.0.2.5"}'),
     (126, 'SPOTTER 901', 'Spotter 901HD', 'ALI-NR040F-1', 'active', '192.0.2.6', '{"localIp":"192.168.10.19"}'),
     (127, 'SPOTTER 902', 'Spotter 902HD', 'ALI-NR040F-1', 'active', '192.0.2.7', '{"localIp":"192.168.10.19"}'),
     (128, 'SPOTTER 902', 'Spotter 902 Cam 1', 'ALI-PB50', 'active', '192.0.2.7', '{"localIp":"192.168.10.14"}'),
     (129, 'SOLARSPOTTER 903', 'Solar 903 Cam 1', 'ALI-PB50', 'active', '192.0.2.8', '{"localIp":"192.168.10.14"}');
    insert into app_private.cos_pulse_targets values (125, '91000', 'a'), (127, '91002', 'c'), (129, '91003', 'd');
    insert into public.camera_login_hints values (125, 1);`);
});
const batch = () => q('select * from public.cos_nvr_batch_v1(6)');
const save = rows => q('select public.cos_nvr_save_v1($1::jsonb) n', [JSON.stringify(rows)]);

test('only verified field recorders that are their unit\'s one device are asked, with their known password, once', async () => {
  const [r, ...rest] = await batch();
  assert.equal(rest.length, 0);
  assert.deepEqual([Number(r.recorder), r.host, r.port, r.password_index, r.channels], [125, '192.0.2.5', 81, 1, [2, 3, 4]]);
  assert.deepEqual(await batch(), [], 'a second run at once asks nothing');
});
test('a recorder is never asked while the picture rotation is on it or about to be', async () => {
  for (const [ago, due] of [['20 seconds', 0], ['5 minutes', 1], ['15 minutes', 0], ['40 minutes', 1]]) {
    await db.exec(`truncate app_private.cos_picture_lease; insert into app_private.cos_picture_lease values (125, 0, now() - interval '${ago}')`);
    assert.equal((await batch()).length, due, ago);
  }
});
test('a refused password rests that recorder for 6 hours, for the timer and for an open card', async () => {
  await save([{recorder: 125, channel: 2, ok: false, error: "recorder refused COS's password", bytes: null}]);
  await db.exec("update app_private.nvr_channel_pictures set tried_at = now() - interval '5 hours'");
  assert.equal((await batch()).length, 0);
  assert.equal((await q("select public.cos_nvr_card_claim_v1(125, 3, '91000') s"))[0].s, 'paused');
  await db.exec("update app_private.nvr_channel_pictures set tried_at = now() - interval '7 hours'");
  assert.equal((await batch()).length, 1);
});
test('a failed try keeps the last picture and its own time', async () => {
  await save([{recorder: 125, channel: 4, ok: true, error: null, bytes: 70000}]);
  await db.exec("update app_private.nvr_channel_pictures set taken_at = '2026-12-24T12:00:00Z', tried_at = '2026-12-24T12:00:00Z'");
  await save([{recorder: 125, channel: 4, ok: false, error: 'the recorder has no video from this camera', bytes: null}]);
  await db.exec("insert into storage.objects values ('camera-wall', 'thumbs/1012504-1798113600.jpg'), ('camera-wall', 'thumbs/125-1798113600.jpg')");
  const rows = await q('select * from public.cos_nvr_read_v1()');
  assert.deepEqual(rows.map(r => [Number(r.recorder), r.channel]), [125, 126].flatMap(id => [2, 3, 4].map(ch => [id, ch])));
  const four = rows.find(r => Number(r.id) === 1012504);
  assert.equal(four.taken_at.toISOString(), '2026-12-24T12:00:00.000Z'); assert.equal(four.ok, false);
  assert.equal(four.thumb, 'thumbs/1012504-1798113600.jpg'); assert.equal(four.thumb_at.toISOString(), '2026-12-24T12:00:00.000Z');
});
test('an open card is refused for another unit, camera 1 or a unit with its own camera rows, and shares a fresh picture', async () => {
  const claim = async (id, ch, pid) => (await q('select public.cos_nvr_card_claim_v1($1, $2, $3) s', [id, ch, pid]))[0].s;
  assert.deepEqual([await claim(125, 2, '91002'), await claim(125, 1, '91000'), await claim(127, 2, '91002'), await claim(126, 2, '91001')], ['denied', 'denied', 'denied', 'denied']);
  assert.equal(await claim(125, 2, '91000'), 'capture'); assert.equal(await claim(125, 2, '91000'), 'busy');
  await save([{recorder: 125, channel: 2, ok: true, error: null, bytes: 5}]);
  assert.equal(await claim(125, 2, '91000'), 'saved');
});
test('no browser role can reach the pictures or functions, and the rollback removes all of it', async () => {
  const open = await q(`select r.role, f.fn from (values ('anon'), ('authenticated')) r(role), (values ('public.cos_nvr_read_v1()'), ('public.cos_nvr_batch_v1(integer)'),
    ('public.cos_nvr_save_v1(jsonb)'), ('public.cos_nvr_target_v1(bigint,integer)'), ('public.cos_nvr_card_claim_v1(bigint,integer,text)')) f(fn) where has_function_privilege(r.role, f.fn, 'execute')`);
  assert.deepEqual(open, []);
  const undo = forward.split('-- Rollback')[1].split('\n').slice(1).map(l => l.replace(/^-- /, '')).filter(l => !/cron\.|^Leftover/.test(l)).join('\n');
  await db.exec(undo);
  assert.deepEqual(await q("select proname from pg_proc where proname like 'cos_nvr_%'"), []);
  await db.exec(forward.replace(/ if m between 5 and 9[\s\S]*?then return; end if;/, ''));
});
