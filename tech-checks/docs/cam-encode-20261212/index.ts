// cos-cam-encode-20261212: ONE-OFF SD-camera stream cap change (James, 12 Dec 2026, on the 21-camera finding: "You are my
// manager, please manage it and fix it"). Main stream (ID 0) only: BitRate cap set to 2048 kbps when it is higher;
// resolution, frame rate, codec, VBR and sub streams untouched. action 'dry' reads only; 'apply' GETs, PUTs the changed
// page, GETs again; 'restore' PUTs the saved page back exactly. Only that one page (GET/PUT) and the sign-in PUT, on the
// camera's own web port. Saved passwords one try each; refuses recorders (.19, port 81). Cron secret only.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { login, get, dig, SEARCH } from './camera.ts';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const LOGIN = '/LAPI/V1.0/System/Security/Login';
const PAGE = '/LAPI/V1.0/Channel/0/Media/Video/Streams/DetailInfos';
const PORTS = [80, 1400, 1500, 1600, 1700];
const CAP = 2048;
function limited(host: string): typeof fetch {
  const real = globalThis.fetch;
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    const ok = u.protocol === 'http:' && u.hostname === host && PORTS.includes(Number(u.port || 80)) &&
      ((m === 'PUT' && (u.pathname === LOGIN || u.pathname === PAGE)) || (m === 'GET' && (u.pathname === PAGE || u.pathname === SEARCH)));
    return ok ? real(input, init) : Promise.reject(new Error(`blocked: ${m} ${u.pathname}`));
  }) as typeof fetch;
}
async function put(s: any, path: string, body: unknown) {
  const uri = s.key ? `${path}?randomKey=${encodeURIComponent(s.key)}` : path;
  const r = await s.f(s.base + uri, { method: 'PUT', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: await dig(s, 'PUT', uri) }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const t = await r.text().catch(() => ''); let j: any = null; try { j = JSON.parse(t); j = j?.Response ?? j; } catch { /* */ }
  return { http: r.status, code: j?.ResponseCode ?? null, status: j?.StatusString ?? j?.ResponseString ?? null, text: j ? undefined : t.slice(0, 300) };
}
const capped = (data: any) => {
  const d = structuredClone(data);
  for (const v of d?.VideoStreamInfos ?? []) {
    const e = v?.VideoEncodeInfo;
    if (v?.ID !== 0 || !e) continue;
    if (Number(e.BitRate) > CAP) e.BitRate = CAP;
    e.BitRateType = 1;
  }
  return d;
};
async function session(host: string, port: number, user: string, passes: string[]) {
  let last: unknown = null; const now = Math.floor(Date.now() / 1000);
  for (const p of passes) {
    try {
      const s = await login(limited(host), host, port, user, p);
      if ((await get(s, SEARCH, `Begin=${now - 3600}&End=${now - 3540}`)).http !== 401) return s;
      last = new Error('record search HTTP 401');
    } catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
  }
  throw last ?? new Error('no stored camera login');
}
Deno.serve(async req => {
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') ?? '' });
  if (valid !== true) return new Response('forbidden', { status: 403 });
  const body = await req.json().catch(() => ({}));
  const id = Number(body.id), host = String(body.host ?? ''), port = Number(body.port), action = String(body.action ?? 'dry');
  const { data: dev } = await db.from('camera_devices').select('id, unit_key, device_name, public_ip, source_metadata').eq('id', id).single();
  if (!dev || dev.public_ip !== host || !PORTS.includes(port) || dev.source_metadata?.localIp === '192.168.10.19')
    return Response.json({ error: 'not an SD camera on that address' }, { status: 400 });
  const { data: cred } = await db.rpc('get_camera_playback_secrets'); const c0 = Array.isArray(cred) ? cred[0] : cred;
  const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
  const out: any = { id, unit: dev.unit_key, camera: dev.device_name, action };
  try {
    const s: any = await session(host, port, c0.username, passes);
    const before = (await get(s, PAGE)).json?.Data;
    if (!before?.VideoStreamInfos) throw new Error('stream page did not answer');
    out.before = before;
    if (action === 'apply' || action === 'restore') {
      const want = action === 'apply' ? capped(before) : body.restore;
      if (!want?.VideoStreamInfos) throw new Error('no settings to send');
      out.sent = want; out.put = await put(s, PAGE, want);
      out.after = (await get(s, PAGE)).json?.Data;
    } else out.would = capped(before);
  } catch (e) { out.error = String((e as Error)?.message || e).slice(0, 200); }
  return Response.json(out);
});
