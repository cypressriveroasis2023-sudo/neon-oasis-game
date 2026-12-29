// cos-morning-summary: once a day at about 6:45 AM Central, tell the Owner what is down, by email and phone notification.
// James Martin, 29 Dec 2026. Sent to him only: the address and the devices are fixed here and in the database, never
// taken from the request. No AI and no camera is touched. Scheduler secret; {"test":true} sends now, marked Test.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { googleMailbox, mailbox } from '../cos-vendor-request/mailbox.ts';
import { SENDER } from '../cos-vendor-request/templates.ts';
import { centralDay, centralHour, message } from './summary.ts';

const OWNER_ID = 'e4abc521-1ef3-45a6-9829-b87faff78210';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const env = (k: string) => Deno.env.get(k);
  const db = createClient(env('SUPABASE_URL')!, env('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') });
  if (valid !== true) return json({ error: 'Forbidden' }, 403);
  const test = (await req.json().catch(() => ({})))?.test === true;
  const now = new Date(), day = centralDay(now);
  // The timer runs at 11:45/12:45 UTC so that one of the two is 6:45 Central all year.
  if (!test && centralHour(now) !== 6) return json({ ok: true, skipped: 'hour' });

  const { data, error } = await db.rpc('cos_morning_summary_v1');
  if (error || !data) return json({ ok: false, error: 'read_failed' }, 502);
  if (!test) {
    if (data.enabled !== true) return json({ ok: true, skipped: 'off' });
    const claim = await db.rpc('cos_morning_summary_claim_v1', { p_day: day });
    if (claim.error) return json({ ok: false, error: 'claim_failed' }, 502);
    if (claim.data !== true) return json({ ok: true, skipped: 'already_sent' });
  }
  const m = message(data, now), prefix = test ? 'Test - ' : '';

  let email = 'failed';
  try {
    const sender = mailbox(OWNER_ID, { email: SENDER, name: 'James Martin', owner: true })!;
    const auth = await googleMailbox(sender, null, null, env, fetch);
    const part = (type: string, body: string) => ['--cos-morning', 'Content-Type: ' + type + '; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(body).replace(/.{76}/g, '$&\r\n')];
    const mail = ['To: ' + SENDER, 'From: COS <' + SENDER + '>', 'Subject: ' + prefix + m.title, 'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="cos-morning"', '', ...part('text/plain', m.text), ...part('text/html', m.html), '--cos-morning--', ''].join('\r\n');
    const sent = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', { method: 'POST', redirect: 'error',
      headers: { ...auth, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ raw: b64(mail).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }) });
    email = sent.ok ? 'sent' : 'refused_' + sent.status;
    await sent.body?.cancel();
  } catch (e) { console.error('email', e instanceof Error ? e.message : 'error'); }

  let pushed = 0;
  const targets = (data.targets || []) as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>;
  if (targets.length) {
    const { data: cfg } = await db.from('push_config').select('key,value').in('key', ['vapid_public', 'vapid_private', 'vapid_subject']);
    const c = Object.fromEntries((cfg || []).map((r: { key: string; value: string }) => [r.key, r.value]));
    if (c.vapid_public && c.vapid_private && c.vapid_subject) {
      webpush.setVapidDetails(c.vapid_subject, c.vapid_public, c.vapid_private);
      const payload = JSON.stringify({ title: prefix + m.title, body: m.push.slice(0, 400), url: './?fleetDashboard=1', kind: 'router_down', badge_count: '1' });
      for (const t of targets) {
        try { await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, { TTL: 14400 }); pushed += 1; }
        catch (e) {
          const status = Number((e as { statusCode?: number })?.statusCode || 0);
          if (status === 404 || status === 410) await db.from('push_subscriptions').update({ enabled: false, updated_at: new Date().toISOString() }).eq('id', t.id);
        }
      }
    }
  }
  if (!test) await db.rpc('cos_morning_summary_finish_v1', { p_day: day, p_email: email, p_pushed: pushed });
  return json({ ok: email === 'sent', email, pushed, devices: targets.length, units: data.units.length, shop: data.shop });
});
