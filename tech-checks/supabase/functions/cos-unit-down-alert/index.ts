// cos-unit-down-alert: pushes camera and Sniper down / back alerts to the Owner's phone.
// The rules live in Tech Check public.cos_unit_alerts_v1 (docs/db-changes/20261229_unit_down_alerts.sql).
// Deployed as a loader pinned to a commit (it imports the router alert's message.ts). Same scheduler secret as the camera sweep.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { pushPayload, readAlerts, targetsFor } from '../cos-router-down-alert/message.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') });
  if (valid !== true) return json({ error: 'Forbidden' }, 403);

  const { data, error } = await db.rpc('cos_unit_alerts_v1', { p_dry: false });
  if (error) return json({ ok: false, error: 'alerts_failed' }, 502);
  const alerts = readAlerts(data);
  if (!alerts.length) return json({ ok: true, alerts: 0, ...(data && typeof data === 'object' ? { result: data } : {}) });

  const { data: cfg } = await db.from('push_config').select('key,value').in('key', ['vapid_public', 'vapid_private', 'vapid_subject']);
  const config = Object.fromEntries((cfg || []).map((row: { key: string; value: string }) => [row.key, row.value]));
  if (!config.vapid_public || !config.vapid_private || !config.vapid_subject) return json({ ok: true, alerts: alerts.length, pushed: 0, note: 'push not configured; in-app only' });
  webpush.setVapidDetails(config.vapid_subject, config.vapid_public, config.vapid_private);

  // His own saved devices, as the morning summary does: cos_router_alert_push_targets_v1 leaves out anyone whose
  // notification_preferences.browser_notifications is false, which his is. An alert with no recipients goes to nobody.
  const people = [...new Set(alerts.flatMap(a => a.recipients || []))];
  const { data: targets } = people.length
    ? await db.from('push_subscriptions').select('user_id,endpoint,p256dh,auth,sub_id:id').eq('enabled', true).in('user_id', people)
    : { data: [] };
  let pushed = 0, failed = 0;
  for (const alert of alerts) {
    for (const t of targetsFor({ ...alert, recipients: alert.recipients || [] }, (targets || []) as Array<{ user_id: string; endpoint: string; p256dh: string; auth: string; sub_id: string }>)) {
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, pushPayload(alert, alerts.length), { TTL: 3600 });
        pushed += 1;
      } catch (e) {
        failed += 1;
        const status = Number((e as { statusCode?: number })?.statusCode || 0);
        if (status === 404 || status === 410) await db.from('push_subscriptions').update({ enabled: false, updated_at: new Date().toISOString() }).eq('id', t.sub_id);
      }
    }
  }
  return json({ ok: true, alerts: alerts.length, pushed, failed });
});
