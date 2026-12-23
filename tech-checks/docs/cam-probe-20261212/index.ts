// cos-cam-probe-20261212: ONE-OFF, READ-ONLY look at SD-card cameras whose card holds under a week (James, 12 Dec 2026:
// "I need this report to be accurate on our video footage for the customer"). For each camera: card size and free space,
// how many days of video the card really holds (oldest recording found), and its stream settings. Only GET under
// /LAPI/V1.0/ plus the sign-in PUT, on the camera's own web port. Saved passwords one try each, cameras only (never a
// recorder: this tool refuses .19). Nothing is written to any camera. Cron secret only. Passwords never leave the server.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { login, get, SEARCH, CAM_PORTS } from './camera.ts';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const LOGIN = '/LAPI/V1.0/System/Security/Login';
const STREAM_PATHS = [
  '/LAPI/V1.0/Channel/0/Media/Video/Streams/DetailInfos',
  '/LAPI/V1.0/Channels/0/Media/Video/Streams/DetailInfos',
  '/LAPI/V1.0/Channels/1/Media/Video/Streams/DetailInfos',
  '/LAPI/V1.0/Channel/0/Media/Video/Streams/0/DetailInfo',
];
function readOnly(host: string): typeof fetch {
  const real = globalThis.fetch;
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    const ok = u.protocol === 'http:' && u.hostname === host && CAM_PORTS.includes(Number(u.port || 80)) && u.port !== '81' &&
      ((m === 'PUT' && u.pathname === LOGIN) || (m === 'GET' && u.pathname.startsWith('/LAPI/V1.0/')));
    return ok ? real(input, init) : Promise.reject(new Error(`blocked: ${m} ${u.pathname}`));
  }) as typeof fetch;
}
const cut = (x: unknown, n = 2400) => { const s = typeof x === 'string' ? x : JSON.stringify(x); return s && s.length > n ? s.slice(0, n) + '…' : s; };
async function camSession(host: string, port: number, user: string, passes: string[], probeAt: number) {
  let last: unknown = null;
  for (const p of passes) {
    try {
      const s = await login(readOnly(host), host, port, user, p);
      const t = await get(s, SEARCH, `Begin=${probeAt}&End=${probeAt + 60}`);
      if (t.http !== 401) return s;
      last = new Error('record search HTTP 401');
    } catch (e) { last = e; if (!/login refused/i.test(String((e as Error)?.message || e))) break; }
  }
  throw last ?? new Error('no stored camera login');
}
async function found(s: any, b: number, e: number) {
  const g = await get(s, SEARCH, `Begin=${b}&End=${e}`);
  const list = (g.json?.Data?.RecordInfos ?? []) as any[];
  return list.map(x => Number(x.Begin)).filter(x => x > 0);
}
Deno.serve(async req => {
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') ?? '' });
  if (valid !== true) return new Response('forbidden', { status: 403 });
  const body = await req.json().catch(() => ({}));
  const targets = ((body.targets ?? []) as any[]).slice(0, 8)
    .map(t => ({ id: Number(t.id), host: String(t.host), port: Number(t.port) }))
    .filter(t => t.id > 0 && /^\d+\.\d+\.\d+\.\d+$/.test(t.host) && CAM_PORTS.includes(t.port) && t.port !== 81);
  const { data: devs } = await db.from('camera_devices').select('id, unit_key, device_name, public_ip, source_metadata').in('id', targets.map(t => t.id));
  const { data: cred } = await db.rpc('get_camera_playback_secrets'); const c0 = Array.isArray(cred) ? cred[0] : cred;
  const passes = [c0.password, ...(c0.alt_passwords ?? [])].filter((x: string, k: number, a: string[]) => !!x && a.indexOf(x) === k);
  const out: any[] = [];
  await Promise.all(targets.map(async t => {
    const d = (devs ?? []).find((x: any) => x.id === t.id);
    const r: any = { id: t.id, unit: d?.unit_key, camera: d?.device_name };
    if (!d || d.public_ip !== t.host || d.source_metadata?.localIp === '192.168.10.19') { r.error = 'not a camera on that address'; out.push(r); return; }
    try {
      const now = Math.floor(Date.now() / 1000);
      const s = await camSession(t.host, t.port, c0.username, passes, now - 3600);
      const info = await get(s, '/LAPI/V1.0/System/DeviceInfo');
      r.model = info.json?.Data?.DeviceModel; r.fw = info.json?.Data?.FirmwareVersion;
      const st = await get(s, '/LAPI/V1.0/Storage/Containers/DetailInfos');
      const sd = (st.json?.Data?.SDList ?? [])[0];
      r.card = sd ? { totalMB: Number(sd.TotalCapacity), freeMB: Number(sd.RemainCapacity), status: Number(sd.Status) } : null;
      // still recording? the latest recording segment in the last 15 minutes (v2)
      { const g = await get(s, SEARCH, `Begin=${now - 900}&End=${now}`); const l = (g.json?.Data?.RecordInfos ?? []) as any[];
        r.recent = { http: g.http, segments: l.length, lastEnd: l.length ? Math.max(...l.map(x => Number(x.End))) : null, now }; }
      if (body.quick) { out.push(r); return; }
      r.streams = {};
      for (const p of STREAM_PATHS) { const g = await get(s, p).catch(e => ({ http: 0, text: String(e) })); r.streams[p] = { http: g.http, body: cut((g as any).json ?? (g as any).text) }; if (g.http === 200 && (g as any).json?.Data) break; }
      // days held: one hour at noon of each day back until a day has nothing, then the earliest recording on the last day found
      r.dayHits = []; let lastDay = 0;
      for (let dd = 1; dd <= 30; dd++) {
        const b = now - dd * 86400; const n = (await found(s, b, b + 3600)).length; r.dayHits.push(n);
        if (n) lastDay = dd; else if (dd > lastDay + 1) break;
      }
      if (lastDay) {
        const edge = now - (lastDay + 1) * 86400;
        const b = await found(s, edge, edge + 86400 + 3600);
        r.oldest = b.length ? Math.min(...b) : now - lastDay * 86400;
        r.daysHeld = Math.round(((now - r.oldest) / 86400) * 10) / 10;
      } else r.daysHeld = 0;
    } catch (e) { r.error = String((e as Error)?.message || e).slice(0, 160); }
    out.push(r);
  }));
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
});
