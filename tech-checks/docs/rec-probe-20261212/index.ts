// cos-rec-probe-20261212: ONE-OFF, READ-ONLY look at Spotter recorders (James, 12 Dec 2026: "find out why we are only
// getting such a short time on the recording"). Only GET under /LAPI/V1.0/ plus the sign-in PUT. One sign-in try per
// recorder with the password it is known to take (camera_login_hints). Nothing is written to any recorder. Cron secret only.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { login, get, recSearch } from './camera.ts';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const LOGIN = '/LAPI/V1.0/System/Security/Login';
function readOnly(host: string): typeof fetch {
  const real = globalThis.fetch;
  return ((input: any, init?: RequestInit) => {
    const u = new URL(typeof input === 'string' ? input : input.url), m = String(init?.method ?? 'GET').toUpperCase();
    const ok = u.protocol === 'http:' && u.hostname === host && u.port === '81' &&
      ((m === 'PUT' && u.pathname === LOGIN) || (m === 'GET' && u.pathname.startsWith('/LAPI/V1.0/')));
    return ok ? real(input, init) : Promise.reject(new Error(`blocked: ${m} ${u.pathname}`));
  }) as typeof fetch;
}
const cut = (x: unknown, n = 1800) => { const s = typeof x === 'string' ? x : JSON.stringify(x); return s && s.length > n ? s.slice(0, n) + '…' : s; };
Deno.serve(async req => {
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') ?? '' });
  if (valid !== true) return new Response('forbidden', { status: 403 });
  const body = await req.json().catch(() => ({}));
  const ids: number[] = (body.ids ?? []).map(Number).slice(0, 6);
  const paths: string[] = (body.paths ?? []).filter((p: string) => typeof p === 'string' && p.startsWith('/LAPI/V1.0/')).slice(0, 30);
  const { data: cred } = await db.rpc('get_camera_playback_secrets'); const c0 = Array.isArray(cred) ? cred[0] : cred;
  const { data: hints } = await db.from('camera_login_hints').select('camera_device_id, password_index').in('camera_device_id', ids);
  const { data: devs } = await db.from('camera_devices').select('id, unit_key, public_ip').in('id', ids);
  const out: any[] = [];
  await Promise.all((devs ?? []).map(async (d: any) => {
    const k = (hints ?? []).find((h: any) => h.camera_device_id === d.id)?.password_index ?? 0;
    const pass = k === 0 ? c0.password : ((c0.alt_passwords ?? [])[k - 1] ?? c0.password);
    const r: any = { unit: d.unit_key, id: d.id, got: {} };
    try {
      const s = await login(readOnly(d.public_ip), d.public_ip, 81, c0.username, pass);
      const chs = ((await get(s, '/LAPI/V1.0/Channels/System/DeviceInfos')).json?.Data?.DeviceInfos ?? []) as any[];
      const cams = chs.filter(c => String(c?.SerialNumber ?? '').trim()).map(c => Number(c.ID));
      r.channels = chs.map(c => ({ id: c.ID, model: c.DeviceModel ?? c.Model, fw: c.FirmwareVersion, serial: !!String(c?.SerialNumber ?? '').trim() }));
      for (const p of paths) {
        for (const n of (p.includes('{n}') ? cams.slice(0, 1) : [0])) {
          const path = p.replace('{n}', String(n)); const g = await get(s, path).catch(e => ({ http: 0, text: String(e) }));
          r.got[path] = { http: g.http, body: cut(g.json ?? g.text) };
        }
      }
      // oldest recording still on the drive (channel 1): one search over 3-12 days back, earliest Begin (read only)
      if (cams.length) { const now0 = Math.floor(Date.now() / 1000);
        const g = await get(s, recSearch(cams[0]), `Begin=${now0 - 12 * 86400}&End=${now0 - 2 * 86400}`);
        const b = ((g.json?.Data?.RecordInfos ?? []) as any[]).map(x => Number(x.Begin)).filter(x => x > 0);
        r.oldest = b.length ? Math.min(...b) : null; r.oldestNums = g.json?.Data?.Nums ?? null; }
      // how many days the drive really holds: walk back a day at a time, one hour each, until nothing is found
      const now = Math.floor(Date.now() / 1000); r.daysBack = [];
      for (let dd = 1; dd <= 14 && cams.length; dd++) {
        const b = now - dd * 86400; const g = await get(s, recSearch(cams[0]), `Begin=${b}&End=${b + 3600}`);
        const n = (g.json?.Data?.RecordInfos ?? []).length; r.daysBack.push(n);
        if (dd === 1) r.recordSample = cut(g.json?.Data?.RecordInfos?.slice?.(0, 2), 600);
        if (!n && dd > 2) break;
      }
    } catch (e) { r.error = String((e as Error)?.message || e).slice(0, 160); }
    out.push(r);
  }));
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
});
