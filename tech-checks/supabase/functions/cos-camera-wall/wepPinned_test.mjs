// node --experimental-strip-types --test wepPinned_test.mjs   (needs openssl; makes its own throwaway certificates)
import test from 'node:test'; import assert from 'node:assert/strict';
import https from 'node:https'; import net from 'node:net'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process'; import { createHash, X509Certificate } from 'node:crypto';
import { pinnedConnect, pinnedFetch, PinnedTlsError, cleanPin } from './wepPinned.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-'));
const cnf = path.join(dir, 'f.cnf');
fs.writeFileSync(cnf, '[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=AVIGILON-TEST-ENVR1-000000000000\n[v3]\nbasicConstraints=critical,CA:TRUE\n');
function make(name) {       // a certificate shaped like a recorder's factory one: self-signed, marked as an authority, no alternative names
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(dir, name + '.key'), '-out', path.join(dir, name + '.crt'), '-days', '30', '-config', cnf], { stdio: 'ignore' });
  const cert = fs.readFileSync(path.join(dir, name + '.crt')), key = fs.readFileSync(path.join(dir, name + '.key'));
  return { cert, key, pin: createHash('sha256').update(new X509Certificate(cert).raw).digest('hex') };
}
const A = make('a'), B = make('b');
const connect = ({ hostname, port }) => new Promise((yes, no) => {      // Deno.connect's shape over a node socket
  const s = net.connect(port, hostname), q = []; let wait = null, end = false;
  s.on('data', d => { q.push(d); wait?.(); }); s.on('end', () => { end = true; wait?.(); }); s.on('close', () => { end = true; wait?.(); });
  s.once('error', e => { end = true; wait?.(); no(e); });
  s.once('connect', () => yes({
    async read(p) { while (!q.length && !end) await new Promise(r => { wait = r; }); wait = null; if (!q.length) return null; const d = q.shift(); const n = Math.min(d.length, p.length); p.set(d.subarray(0, n)); if (n < d.length) q.unshift(d.subarray(n)); return n; },
    write(p) { return new Promise((r, x) => s.write(p, e => e ? x(e) : r(p.length))); },
    close() { s.destroy(); },
  }));
});
const servers = [];
const serve = (c, opts = {}) => new Promise(r => { const s = https.createServer({ key: c.key, cert: c.cert, maxVersion: 'TLSv1.2', ...opts }, (req, res) => {
  let b = ''; req.on('data', d => b += d); req.on('end', () => {
    if (req.url === '/chunk') { res.writeHead(200); res.write('one;'); return setTimeout(() => res.end('two'), 10); }
    if (req.url === '/redir') { res.writeHead(302, { location: '/' }); return res.end(); }
    const s = JSON.stringify({ method: req.method, got: b, session: req.headers['x-avg-session'] ?? null }); res.writeHead(200, { 'content-length': Buffer.byteLength(s) }); res.end(s);
  }); }).listen(0, '127.0.0.1', () => { servers.push(s); r(s.address().port); }); });
const code = async f => { try { await f(); return 'none'; } catch (e) { return e instanceof PinnedTlsError ? e.code : 'other:' + e.message; } };
test.after(() => { for (const s of servers) { s.closeAllConnections?.(); s.close(); } fs.rmSync(dir, { recursive: true, force: true }); });

test('the exact certificate on file is accepted, with proof of its key', async () => {
  for (const opts of [{}, { ciphers: 'ECDHE-RSA-AES256-GCM-SHA384', ecdhCurve: 'secp384r1' }, { ciphers: 'ECDHE-RSA-AES128-GCM-SHA256', ecdhCurve: 'prime256v1', sigalgs: 'RSA+SHA256' }, { maxVersion: 'TLSv1.3' }]) {
    const port = await serve(A, opts), f = pinnedFetch(A.pin, { connect });
    const r = await f(`https://127.0.0.1:${port}/x`, { method: 'POST', headers: { 'x-avg-session': 's' }, body: '{"a":1}' });
    assert.deepEqual(await r.json(), { method: 'POST', got: '{"a":1}', session: 's' });
  }
});
test('answers in pieces are put together; a redirect is refused', async () => {
  const port = await serve(A), f = pinnedFetch(A.pin, { connect });
  assert.equal(await (await f(`https://127.0.0.1:${port}/chunk`)).text(), 'one;two');
  await assert.rejects(f(`https://127.0.0.1:${port}/redir`, { redirect: 'error' }), /redirect/);
});
test('any other certificate is refused before anything is sent, even with the same name', async () => {
  const port = await serve(B);
  assert.equal(await code(() => pinnedConnect('127.0.0.1', A.pin, { port, connect })), 'pin_mismatch');
});
test('the right certificate without a valid proof of its key is refused', async () => {
  const port = await serve(A);
  assert.equal(await code(() => pinnedConnect('127.0.0.1', A.pin, { port, connect, _breakProof: true })), 'proof');
});
test('no pin, a short pin, plain http and a TLS 1.3-only or no-ECDHE server never connect', async () => {
  const port = await serve(A);
  assert.equal(await code(() => pinnedConnect('127.0.0.1', '', { port, connect })), 'pin');
  assert.equal(cleanPin('abcd'), ''); assert.equal(cleanPin(A.pin.toUpperCase().replace(/(..)/g, '$1:')), A.pin);
  await assert.rejects(pinnedFetch(A.pin, { connect })(`http://127.0.0.1:${port}/`), /https only/);
  const only13 = await serve(A, { minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3' }), noEcdhe = await serve(A, { ciphers: 'AES256-GCM-SHA384' });
  assert.equal(await code(() => pinnedConnect('127.0.0.1', A.pin, { port: only13, connect })), 'alert');
  assert.equal(await code(() => pinnedConnect('127.0.0.1', A.pin, { port: noEcdhe, connect })), 'alert');
});
