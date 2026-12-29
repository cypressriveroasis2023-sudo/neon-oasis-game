// cos-inspection-no: tells the Owner's phone that a tech tapped NO on the morning inspection. James Martin, 29 Dec 2026.
// Sent to his devices only; nothing comes from the request. No AI. Scheduler secret (the database calls it).
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const OWNER_ID = 'e4abc521-1ef3-45a6-9829-b87faff78210';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const clock = (t: string) => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') });
  if (valid !== true) return json({ error: 'Forbidden' }, 403);
  const { data: rows, error } = await db.rpc('cos_inspection_no_claim_v1');
  if (error) return json({ ok: false, error: 'read_failed' }, 502);
  if (!rows?.length) return json({ ok: true, pushed: 0, items: 0 });
  const { data: cfg } = await db.from('push_config').select('key,value').in('key', ['vapid_public', 'vapid_private', 'vapid_subject']);
  const c = Object.fromEntries((cfg || []).map((r: { key: string; value: string }) => [r.key, r.value]));
  if (!c.vapid_public || !c.vapid_private || !c.vapid_subject) return json({ ok: false, error: 'push_not_set_up' }, 502);
  webpush.setVapidDetails(c.vapid_subject, c.vapid_public, c.vapid_private);
  const { data: targets } = await db.from('push_subscriptions').select('id,endpoint,p256dh,auth').eq('user_id', OWNER_ID).eq('enabled', true);
  let pushed = 0;
  for (const r of rows as Array<{ tech_name: string; item: string; said_no_at: string }>) {
    const payload = JSON.stringify({ title: `Inspection NO: ${r.tech_name}`, body: `${r.item} (${clock(r.said_no_at)})`.slice(0, 400), url: './?fleetDashboard=1', kind: 'router_down', badge_count: '1' });
    for (const t of targets || []) {
      try { await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, { TTL: 43200 }); pushed += 1; }
      catch (e) {
        const status = Number((e as { statusCode?: number })?.statusCode || 0);
        if (status === 404 || status === 410) await db.from('push_subscriptions').update({ enabled: false, updated_at: new Date().toISOString() }).eq('id', t.id);
      }
    }
  }
  return json({ ok: true, pushed, items: rows.length });
});
