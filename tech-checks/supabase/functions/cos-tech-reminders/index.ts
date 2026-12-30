// cos-tech-reminders: texts a Service tech what is still not in, with a link (James Martin, 30 Dec 2026). No AI.
// Which tech, what and when is decided in SQL (cos_tech_reminders_due_v1); nothing comes from the request.
// {test:true} sends one sample to the Owner's own test number only. Scheduler secret.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import { ownerLine, techText, type Due } from './rules.ts';

const OWNER_ID = 'e4abc521-1ef3-45a6-9829-b87faff78210';
const OFFICE_LINE = '+12815177600';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const fromLine = () => {
  const d = (Deno.env.get('COS_TEXT_FROM') ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? '+1' + d : OFFICE_LINE;
};
async function sms(to: string, text: string): Promise<string> {
  const key = (Deno.env.get('DIALPAD_API_KEY') ?? '').trim();
  if (!key) return 'no_key';
  try {
    const r = await fetch('https://dialpad.com/api/v2/sms', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ from_number: fromLine(), to_numbers: [to], text }) });
    await r.body?.cancel();
    return r.ok ? 'sent' : 'refused_' + r.status;
  } catch { return 'unknown'; } // may still have gone out; never sent again
}

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: req.headers.get('x-camera-cron-secret') });
  if (valid !== true) return json({ error: 'Forbidden' }, 403);
  const body = await req.json().catch(() => ({}));
  if (body?.test === true) {
    const { data: number } = await db.rpc('cos_text_test_number_v1');
    const to = String(number ?? '');
    if (!/^\+1\d{10}$/.test(to)) return json({ ok: false, error: 'no_test_number' }, 409);
    return json({ ok: true, test: await sms(to, 'TEST. ' + techText({ reminder_id: null, slot: 8, first_name: 'Josh', full_name: '', phone: to, inspection: true, stock: true })) });
  }
  const { data, error } = await db.rpc('cos_tech_reminders_due_v1', { p_dry: false });
  if (error) return json({ ok: false, error: 'read_failed' }, 502);
  const due = (data ?? []) as Due[];
  if (!due.length) return json({ ok: true, texted: 0, owner: 0 });
  const round = due[0].slot;
  let texted = 0, owner = 0;
  if (round === 8 || round === 9) {
    for (const d of due) {
      const status = await sms(d.phone, techText(d));
      if (status === 'sent') texted += 1;
      await db.rpc('cos_tech_reminder_result_v1', { p_ids: [d.reminder_id], p_status: status });
    }
  }
  if (round === 9 || round === 16) {
    const { data: cfg } = await db.from('push_config').select('key,value').in('key', ['vapid_public', 'vapid_private', 'vapid_subject']);
    const c = Object.fromEntries((cfg || []).map((r: { key: string; value: string }) => [r.key, r.value]));
    if (c.vapid_public && c.vapid_private && c.vapid_subject) {
      webpush.setVapidDetails(c.vapid_subject, c.vapid_public, c.vapid_private);
      const { data: targets } = await db.from('push_subscriptions').select('endpoint,p256dh,auth').eq('user_id', OWNER_ID).eq('enabled', true);
      const payload = JSON.stringify({ title: 'Still open from your techs', body: ownerLine(due).slice(0, 400), url: './?fleetDashboard=1', kind: 'router_down', badge_count: '1' });
      for (const t of targets || []) {
        try { await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, { TTL: 14400 }); owner += 1; } catch { /* the next phone */ }
      }
    }
    if (round === 16) await db.rpc('cos_tech_reminder_result_v1', { p_ids: due.map(d => d.reminder_id), p_status: owner ? 'told' : 'no_phone' });
  }
  return json({ ok: true, texted, owner });
});
