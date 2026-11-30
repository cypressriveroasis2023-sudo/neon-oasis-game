// r5 §14.6: POST /api/signal/imports/{watchful|inhand|placement} for an approved reader. NOT DEPLOYED (needs James's go).
// Auth: COS's own API service token, read from the platform secret store (env COS_SIGNAL_IMPORT_TOKEN); never in the repo,
// a row or a log. Body: {"read_at": "<ISO with time zone>", "rows": [...]} with the same columns as the CSV screens.
// Rows are cut to the allowlist here, in memory, before anything is written; the database applies the same rules again.
// Nothing is logged except counts. No route here writes to a device or to Watchful.
import {cutRows, sha256Hex} from '../signal-model.js?v=ws-v2';

const KINDS = new Set(['watchful', 'inhand', 'placement']);
const json = (status, body) => new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json', 'cache-control': 'no-store'}});
function sameToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i % a.length) || 0) ^ (b.charCodeAt(i % b.length) || 0);
  return diff === 0;
}

// env: {token, supabaseUrl, serviceKey}; fetchImpl: fetch (injected for tests)
export async function handle(req, env, fetchImpl = fetch) {
  const url = new URL(req.url);
  const m = /^\/api\/signal\/imports\/([a-z]+)$/.exec(url.pathname);
  if (req.method !== 'POST' || !m || !KINDS.has(m[1])) return json(404, {error: 'not found'});
  const auth = req.headers.get('authorization') || '';
  if (!sameToken(auth.replace(/^Bearer\s+/i, ''), env.token)) return json(401, {error: 'unauthorized'});
  let body;
  try { body = await req.json(); } catch { return json(400, {error: 'body must be JSON'}); }
  if (typeof body?.read_at !== 'string' || !/([zZ]|[+-]\d{2}:?\d{2})$/.test(body.read_at) || Number.isNaN(Date.parse(body.read_at))) return json(400, {error: 'read_at with a time zone is required'});
  if (!Array.isArray(body.rows) || !body.rows.length || body.rows.length > 5000) return json(400, {error: 'rows: 1 to 5000'});
  let cut;
  try { cut = cutRows(m[1], body.rows); } catch { return json(400, {error: 'rows could not be read'}); }
  // idempotent on (source, read_at, sha256 of what was received)
  const sha = await sha256Hex(JSON.stringify(body.rows));
  const r = await fetchImpl(env.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/ws_signal_api_import_v1', {
    method: 'POST', headers: {'content-type': 'application/json', apikey: env.serviceKey, authorization: 'Bearer ' + env.serviceKey},
    body: JSON.stringify({p_kind: m[1], p_body: {read_at: body.read_at, sha256: sha, rows: cut.rows, dropped_columns: cut.dropped}})});
  if (!r.ok) return json(502, {error: 'the import was not saved'});
  const out = await r.json();
  return json(200, {rows: out.rows, matched: out.matched, unmatched: out.unmatched, rejected: (out.rejected || 0), droppedColumns: out.dropped, repeat: out.repeat,
    rejectedRows: cut.rejected});
}

if (globalThis.Deno?.serve) {
  const env = {token: Deno.env.get('COS_SIGNAL_IMPORT_TOKEN'), supabaseUrl: Deno.env.get('SUPABASE_URL'), serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')};
  Deno.serve(req => handle(req, env));
}
