// cos-rec-encode-20261212: ONE-OFF recorder stream setting change (James, 12 Dec 2026: "Yes" to option A, test on
// SPOTTER 180 first). For each camera channel on the recorder: GET /Channels/{n}/Media/Video/Streams/DetailInfos, keep
// it, set the main recording streams to VBR (normal stream max 2048 kbps, event stream max 4096) with the same
// resolution / frame rate / codec, PUT it back, GET again. action 'restore' PUTs the saved settings back exactly.
// Only that page (GET/PUT) and the sign-in PUT are allowed. One sign-in try with the recorder's known password.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { login, get, dig } from './camera.ts';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const LOGIN = '/LAPI/V1.0/System/Security/Login';
const PAGE = /^\/LAPI\/V1\.0\/Channels\/\d{1,2}\/Media\/Video\/Streams\/DetailInfos$/;
const CHANNELS = '/LAPI/V1.0/Channels/System/DeviceInfos';
function limited(host: string): typeof fetch {
  const real = globalThis.fetch;
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    const ok = u.protocol === 'http:' && u.hostname === host && u.port === '81' && ((m === 'PUT' && u.pathname === LOGIN) ||
      (m === 'GET' && (u.pathname === CHANNELS || PAGE.test(u.pathname))) || (m === 'PUT' && PAGE.test(u.pathname)));
    return ok ? real(input, init) : Promise.reject(new Error(`blocked: ${m} ${u.pathname}`));
  }) as typeof fetch;
}
async function put(s: any, path: string, body: unknown) {
  const parts = s.key ? [`randomKey=${encodeURIComponent(s.key)}`] : [];
  const uri = parts.length ? `${path}?${parts.join('&')}` : path;
  const auth = await dig(s, 'PUT', uri);
  const r = await s.f(s.base + uri, { method: 'PUT', headers: { 'content-type': 'application/json', accept: 'application/json', authorization: auth }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  const t = await r.text().catch(() => ''); let j: any = null; try { j = JSON.parse(t); j = j?.Response ?? j; } catch { /* */ }
  return { http: r.status, code: j?.ResponseCode ?? null, text: j ? undefined : t.slice(0, 300), status: j?.StatusString ?? j?.ResponseString ?? null };
}
const vbr = (data: any) => {
  const d = structuredClone(data);
  for (const v of d?.VideoStreamInfos ?? []) {
    if (v?.ID !== 0 || !v.VideoEncodeInfo) continue;          // main stream only; sub stream (ID 1) untouched
    v.VideoEncodeInfo.BitRateType = 1;
    v.VideoEncodeInfo.BitRate = v.MainStreamType === 1 ? 4096 : 2048;
  }
  return d;
};
Deno.serve(async req => {
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') ?? '' });
  if (valid !== true) return new Response('forbidden', { status: 403 });
  const body = await req.json().catch(() => ({}));
  const id = Number(body.id), action = String(body.action ?? 'dry');   // dry | apply | restore
  const { data: dev } = await db.from('camera_devices').select('id, unit_key, public_ip, source_metadata').eq('id', id).single();
  if (!dev || !String(dev.source_metadata?.localIp ?? '').endsWith('.19')) return Response.json({ error: 'not a recorder' }, { status: 400 });
  const { data: cred } = await db.rpc('get_camera_playback_secrets'); const c0 = Array.isArray(cred) ? cred[0] : cred;
  const { data: hint } = await db.from('camera_login_hints').select('password_index').eq('camera_device_id', id).maybeSingle();
  const k = hint?.password_index ?? 0, pass = k === 0 ? c0.password : ((c0.alt_passwords ?? [])[k - 1] ?? c0.password);
  const out: any = { unit: dev.unit_key, id, action, channels: [] };
  try {
    const s: any = await login(limited(dev.public_ip), dev.public_ip, 81, c0.username, pass);
    const chs = ((await get(s, CHANNELS)).json?.Data?.DeviceInfos ?? []) as any[];
    const cams = chs.filter(c => String(c?.SerialNumber ?? '').trim()).map(c => Number(c.ID));
    for (const n of cams) {
      const path = `/LAPI/V1.0/Channels/${n}/Media/Video/Streams/DetailInfos`;
      const before = (await get(s, path)).json?.Data;
      const row: any = { channel: n, before };
      if (action === 'apply' || action === 'restore') {
        const want = action === 'apply' ? vbr(before) : (body.restore ?? {})[String(n)];
        if (!want) { row.skipped = 'no saved settings for this channel'; out.channels.push(row); continue; }
        row.sent = want; row.put = await put(s, path, want);
        row.after = (await get(s, path)).json?.Data;
      } else row.would = vbr(before);
      out.channels.push(row);
    }
  } catch (e) { out.error = String((e as Error)?.message || e).slice(0, 200); }
  return Response.json(out);
});
