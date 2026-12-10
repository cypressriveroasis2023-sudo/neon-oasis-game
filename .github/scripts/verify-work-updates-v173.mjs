// Read-only release rehearsal for #730; never writes, deploys, or exports source.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {countOccurrences, liveMatchesPrecondition, readServedFunctionBody, replaceAll, SERVED_BODY_MAX_BYTES, sha256} from './deploy-recorded-function.mjs';

const PREFIX = 'cos-operations-pages/';
const SCRIPT = PREFIX + 'serve.ts';
const PARSER = PREFIX + 'unitWorkUpdates.ts';
const IMPORTS = PREFIX + 'deno.json';
const ENDPOINT = 'https://api.supabase.com/v1/projects/tughscoxralhofrckvxy/functions/cos-operations-pages';
const LOCAL_PARSER = new URL('../../tech-checks/supabase/functions/cos-operations-pages/unitWorkUpdates.ts', import.meta.url);

export const PINNED = {
  "live": {
    "status": "ACTIVE",
    "version": 173,
    "ezbr_sha256": "dad48cbb1d774c7e5eacb95cd336f505b1de6d391fb08e016bbce6d2d5664a91"
  },
  "base": {
    "cos-operations-pages/serve.ts": "559d73fbd35673c1b0b747b8c6b4d30eacba4c2a86375a50f84aa9d08a80c25d",
    "cos-operations-pages/savedFleetBoard.mjs": "f93b82b3c9aee80bb7921617fb1cca50ad72758dcd0a86d29e578cc796f2957a",
    "cos-operations-pages/productCheckSource.ts": "1f3fecc56b7752f7052735a19048e30dc82b5fb57e4cc96077f92015079f62f7",
    "cos-operations-pages/productVerifyNow.ts": "e7f3f02c633fe12a66646cdc4c005f813577f716b282234202011cd9b9ab9e92",
    "cos-operations-pages/trackerEndpointRead.mjs": "593e3b46bfbf300906dac021917b556de8fe76c7104e4a9a2b27a5019347f420",
    "cos-operations-pages/trackerEndpointProducer.mjs": "8bf105fccfbd89729ced6763ca4f7e5572a98b7563bec37628b43ada52ee362c",
    "cos-operations-pages/productTcpRuntime.ts": "0bfa306792b2989cbd63108c01ea84bb0c5db564d24e469f7942691004e44e5e",
    "cos-operations-pages/deno.json": "c9c2133a7e174b1092ba12c48275ffebf3f904562cb057072fb01f359e9ca1be"
  },
  "after": {
    "cos-operations-pages/serve.ts": "7d964ced33595d34097ea2bde6bd5ebf7a70939f4a91cd5fc8ecd0adefcfdbe2",
    "cos-operations-pages/savedFleetBoard.mjs": "f93b82b3c9aee80bb7921617fb1cca50ad72758dcd0a86d29e578cc796f2957a",
    "cos-operations-pages/productCheckSource.ts": "1f3fecc56b7752f7052735a19048e30dc82b5fb57e4cc96077f92015079f62f7",
    "cos-operations-pages/productVerifyNow.ts": "e7f3f02c633fe12a66646cdc4c005f813577f716b282234202011cd9b9ab9e92",
    "cos-operations-pages/trackerEndpointRead.mjs": "593e3b46bfbf300906dac021917b556de8fe76c7104e4a9a2b27a5019347f420",
    "cos-operations-pages/trackerEndpointProducer.mjs": "8bf105fccfbd89729ced6763ca4f7e5572a98b7563bec37628b43ada52ee362c",
    "cos-operations-pages/productTcpRuntime.ts": "0bfa306792b2989cbd63108c01ea84bb0c5db564d24e469f7942691004e44e5e",
    "cos-operations-pages/deno.json": "c9c2133a7e174b1092ba12c48275ffebf3f904562cb057072fb01f359e9ca1be",
    "cos-operations-pages/unitWorkUpdates.ts": "309c63cefff39a4c7405a55bd0e9655fcc129815b02e8c517a5d8a271415845f"
  },
  "edits": [
    {
      "needle": "import * as CosProductTcpDisabledStage from \"./productTcpRuntime.ts\";",
      "replacement": "import * as CosProductTcpDisabledStage from \"./productTcpRuntime.ts\";\nimport {parseUnitWorkUpdate} from \"./unitWorkUpdates.ts\";"
    },
    {
      "needle": "function fleetRouteAllowed(method,path){return ",
      "replacement": "function fleetRouteAllowed(method,path){return (method===\"GET\"||method===\"POST\")&&path===\"/api/unit-work-updates\"||"
    },
    {
      "needle": "if(path===\"/api/fleet-saved-board\"||path===\"/api/fleet-saved-board/refresh\"||path===\"/api/fleet-saved-board/produce\"){",
      "replacement": "if (path === '/api/unit-work-updates') {\n        if (method === 'GET') return json(await rpc('cos_unit_work_updates_read_v1',actorPayload,request.signal));\n        if (method !== 'POST') fail16('Use POST to record a work update.',405);\n        if (body === null) body = await requestBody(request);\n        const update = parseUnitWorkUpdate(body);\n        if (!update) return json({error:'Choose a work update and enter a valid date.'},422);\n        const receipt = await rpc('cos_mhelp_placement_snapshot',actorPayload,request.signal);\n        let records;\n        try { records = CosProductTcpDisabledStage.currentMhelpProductConnectionCensus(receipt?.upload).census.records; }\n        catch { fail16('The current mHelp inventory is unavailable. Nothing was saved.',503); }\n        const matches = records.filter(row=>String(row.productId)===update.productId);\n        if (matches.length!==1 || matches[0].binding.state==='held' || matches[0].uploadLifecycle!=='UNFLAGGED')\n          return json({error:'The exact active mHelp product could not be verified. Nothing was saved.'},409);\n        return json(await rpc('cos_unit_work_updates_append_v1',{\n          ...actorPayload,p_id:update.requestId,p_product_id:update.productId,p_kind:update.kind,\n          p_status:update.status,p_work_date:update.workDate,p_note:update.note,\n          p_actor_name:String(context.name||'COS team member').slice(0,120),\n        },request.signal));\n      }\nif(path===\"/api/fleet-saved-board\"||path===\"/api/fleet-saved-board/refresh\"||path===\"/api/fleet-saved-board/produce\"){"
    }
  ]
};

function proofFailure(code) { throw Error('COS_WORK_UPDATE_PREFLIGHT:' + code); }
function requirePinnedMetadata(metadata, spec) {
  if (!metadata || liveMatchesPrecondition(metadata, spec.live).length ||
      metadata.slug !== 'cos-operations-pages' || metadata.verify_jwt !== false || metadata.import_map !== true ||
      typeof metadata.entrypoint_path !== 'string' || !metadata.entrypoint_path.endsWith('/' + SCRIPT) ||
      typeof metadata.import_map_path !== 'string' || !metadata.import_map_path.endsWith('/' + IMPORTS))
    proofFailure('metadata_drift');
}
function normalizeFiles(files, spec) {
  const out = new Map();
  if (!Array.isArray(files) || files.length !== Object.keys(spec.base).length) proofFailure('recorded_file_count');
  for (const file of files) {
    const supplied = file?.name;
    if (typeof supplied !== 'string' || !/^(?:cos-operations-pages\/)?[a-zA-Z0-9_.-]+$/.test(supplied))
      proofFailure('recorded_file_name');
    const name = supplied.startsWith(PREFIX) ? supplied : PREFIX + supplied;
    if (!Object.hasOwn(spec.base, name) || out.has(name)) proofFailure('recorded_file_name');
    if (typeof file.content !== 'string' && !Buffer.isBuffer(file.content)) proofFailure('recorded_file_format');
    const bytes = Buffer.from(file.content);
    if (sha256(bytes) !== spec.base[name]) proofFailure('recorded_file_hash');
    out.set(name, bytes);
  }
  return out;
}
export function verifyOverlay(files, parserBytes, spec = PINNED) {
  const out = normalizeFiles(files, spec);
  if (sha256(parserBytes) !== spec.after[PARSER] || out.has(PARSER)) proofFailure('parser_hash');
  let bytes = out.get(SCRIPT);
  for (const {needle, replacement} of spec.edits) {
    const from = Buffer.from(needle), to = Buffer.from(replacement);
    if (!from.length || countOccurrences(bytes, from) !== 1) proofFailure('overlay_anchor');
    bytes = replaceAll(bytes, from, to);
  }
  out.set(SCRIPT, bytes);
  out.set(PARSER, Buffer.from(parserBytes));
  if (out.size !== Object.keys(spec.after).length) proofFailure('candidate_file_count');
  for (const [name, bytes] of out) {
    if (sha256(bytes) !== spec.after[name]) proofFailure('candidate_file_hash');
  }
  // Return only proof counts. Original and prepared sources remain in-process.
  return {version: spec.live.version, originalFiles: Object.keys(spec.base).length, candidateFiles: out.size};
}

async function checkedGet(fetcher, endpoint, token, accept) {
  let response;
  try { response = await fetcher(endpoint, {
    method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
    headers: {Authorization: 'Bearer ' + token, Accept: accept}
  }); }
  catch { proofFailure('read_unavailable'); }
  if (!response?.ok || !response.body) proofFailure('read_unavailable');
  const len = Number(response.headers.get('content-length'));
  if (len > SERVED_BODY_MAX_BYTES) proofFailure('read_size');
  const stream = response.body.getReader();
  let count = 0;
  const chunks = [];
  try {
    for (;;) {
      const {done, value} = await stream.read();
      if (done) break;
      count += value.byteLength;
      if (count > SERVED_BODY_MAX_BYTES) {
        await stream.cancel().catch(() => {});
        proofFailure('read_size');
      }
      chunks.push(value);
    }
  } finally { stream.releaseLock(); }
  return {bytes: Buffer.concat(chunks, count), contentType: response.headers.get('content-type') || ''};
}
async function pinnedMetadata(fetcher, token, spec) {
  const packet = await checkedGet(fetcher, ENDPOINT, token, 'application/json');
  let value;
  try { value = JSON.parse(packet.bytes); } catch { proofFailure('metadata_format'); }
  requirePinnedMetadata(value, spec);
}
export async function verifyRecordedWorkUpdates({token, parserBytes, fetcher = fetch, spec = PINNED}) {
  if (typeof token !== 'string' || !token || /\s/.test(token)) proofFailure('missing_read_token');
  // Read the pinned function first; the second metadata read prevents returning
  // a proof if the served function drifted while its body was being fetched.
  await pinnedMetadata(fetcher, token, spec);
  const packet = await checkedGet(fetcher, ENDPOINT + '/body', token, 'multipart/form-data');
  const files = readServedFunctionBody(packet.contentType, packet.bytes);
  const result = verifyOverlay(files, parserBytes, spec);
  await pinnedMetadata(fetcher, token, spec);
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 2) proofFailure('unexpected_argument');
    await verifyRecordedWorkUpdates({
      token: process.env.SUPABASE_READ_ACCESS_TOKEN,
      parserBytes: readFileSync(LOCAL_PARSER)
    });
  } catch { process.exitCode = 1; }
}
