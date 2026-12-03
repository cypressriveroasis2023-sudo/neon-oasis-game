import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {LIVE_FUNCTION_PINS, livePinsMatch} from './preflight-live-function-pins.mjs';

const source = readFileSync(new URL('./preflight-live-function-pins.mjs', import.meta.url));

test('the live archive pins record camera v28 and operations-pages v173 and the file writes nothing', () => {
  assert.equal(createHash('sha256').update(source).digest('hex'), '9194a1b49a5702fdc14e6dca204ea9207b30a9e659bcafcdcf597e7163e886d9');
  assert.equal(LIVE_FUNCTION_PINS['cos-unit-camera-status'].version, 28);
  assert.equal(LIVE_FUNCTION_PINS['cos-unit-camera-status'].ezbr_sha256, 'e1fd4e2f7455c949cdbe3f9e36ae53e5d802695898c4186d520431c5b933c709');
  assert.equal(LIVE_FUNCTION_PINS['cos-operations-pages'].version, 173);
  assert.equal(LIVE_FUNCTION_PINS['cos-operations-pages'].ezbr_sha256, 'dad48cbb1d774c7e5eacb95cd336f505b1de6d391fb08e016bbce6d2d5664a91');
  assert.equal(source.includes('fetch('), false);
  assert.equal(source.includes('writeFile'), false);
  assert.equal(source.includes('deploy'), false);
  assert.deepEqual(livePinsMatch({
    'cos-unit-camera-status': LIVE_FUNCTION_PINS['cos-unit-camera-status'],
    'cos-operations-pages': LIVE_FUNCTION_PINS['cos-operations-pages'],
  }), []);
  assert.equal(livePinsMatch({
    'cos-unit-camera-status': {version: 16, ezbr_sha256: '47f904b7621e97c336d76b0ee7beb1d696fecda6a2f42deed8500dab837d3883'},
    'cos-operations-pages': {version: 169, ezbr_sha256: '5a2b1c67'+'ab'.repeat(28)},
  }).length, 4);
});
