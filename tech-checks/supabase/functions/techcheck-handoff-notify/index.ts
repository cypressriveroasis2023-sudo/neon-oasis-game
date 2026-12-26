// techcheck-handoff-notify: tells a tech when a unit is sent to them (James Martin, 26 Dec 2026: "C").
// Cron job techcheck-handoff-notify calls it every minute, only when public.techcheck_notices_pending_v1() says
// something is due. The rules live in Tech Check SQL (techcheck-handoff-notices-v1.sql): which notices are due, the
// 15-minute wait, the day hours for texts, and that each notice is taken once.
// Calls out: web push to the person's own phones (the VAPID keys in push_config), and Dialpad POST /api/v2/sms from the
// office line (secret DIALPAD_API_KEY, line COS_TEXT_FROM or the main office number). Nothing else.
// Scheduler secret as the camera health sweep.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { groupPushes, groupTexts, OFFICE_LINE, pushPayload, readTake } from './rules.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fromLine = () => {
  const d = (Deno.env.get('COS_TEXT_FROM') ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? '+1' + d : OFFICE_LINE;
};

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') });
  if (valid !== true) return json({ error: 'Forbidden' }, 403);

  const { data, error } = await db.rpc('techcheck_notices_take_v1');
  if (error) return json({ ok: false, error: 'take_failed' }, 502);
  const { pushes, texts } = readTake(data);
  const result = { ok: true, pushes: 0, pushed: 0, pushFailed: 0, texts: 0, texted: 0, textFailed: 0, note: '' };

  // Phone notifications
  const groups = groupPushes(pushes);
  if (groups.length) {
    const { data: cfg } = await db.from('push_config').select('key,value').in('key', ['vapid_public', 'vapid_private', 'vapid_subject']);
    const config = Object.fromEntries((cfg || []).map((row: { key: string; value: string }) => [row.key, row.value]));
    const ready = !!(config.vapid_public && config.vapid_private && config.vapid_subject);
    if (ready) webpush.setVapidDetails(config.vapid_subject, config.vapid_public, config.vapid_private);
    else result.note = 'push not configured; inbox only';
    for (const g of groups) {
      result.pushes += 1;
      let sent = 0;
      if (ready && g.allowed) {
        for (const t of g.targets) {
          try {
            await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, pushPayload(g, g.ids.length), { TTL: 3600 });
            sent += 1;
          } catch (e) {
            result.pushFailed += 1;
            const status = Number((e as { statusCode?: number })?.statusCode || 0);
            if (status === 404 || status === 410) await db.from('push_subscriptions').update({ enabled: false, updated_at: new Date().toISOString() }).eq('id', t.sub_id);
          }
        }
      }
      result.pushed += sent;
      for (const id of g.ids) await db.rpc('techcheck_notice_result_v1', { p_id: id, p_what: 'push', p_sent: sent, p_status: null });
    }
  }

  // Texts from the office line, for notices nobody opened in 15 minutes
  const key = (Deno.env.get('DIALPAD_API_KEY') ?? '').trim();
  for (const t of groupTexts(texts)) {
    result.texts += 1;
    let status = 'no_key';
    if (key) {
      try {
        const r = await fetch('https://dialpad.com/api/v2/sms', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
          headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ from_number: fromLine(), to_numbers: [t.phone], text: t.text }) });
        await r.body?.cancel();
        status = r.ok ? 'sent' : 'refused_' + r.status;
      } catch {
        status = 'unknown'; // a timeout may still have gone out; never sent again
      }
    }
    if (status === 'sent') result.texted += 1; else result.textFailed += 1;
    for (const id of t.ids) await db.rpc('techcheck_notice_result_v1', { p_id: id, p_what: 'text', p_sent: null, p_status: status });
  }
  return json(result);
});
