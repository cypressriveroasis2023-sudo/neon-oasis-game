// cos-down-jobs (Tech Check). James Martin, 26 Dec 2026, "Do it all": COS opens the IT job for a down unit, after looking
// for an open mHelp ticket, and closes it when the unit is back. The rules are SQL (cos-down-jobs-v1.sql).
// Cron only (camera cron secret). Reads mHelp tickets from Operations cos-down-unit-roster; writes nothing to mHelp,
// touches no camera and sends no email or text.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { lookUp, type Due } from './tickets.ts';
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const secret = req.headers.get('x-camera-cron-secret') ?? '';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: secret });
  if (valid !== true) return json({ error: 'Forbidden' }, 403);
  const { data, error } = await db.rpc('cos_down_jobs_due_v1');
  if (error) return json({ ok: false, error: 'due_failed' }, 502);
  const due = (Array.isArray(data) ? data : []) as Due[];
  let found = {};
  if (due.length) {
    // No ticket answer, no new jobs: a unit already ticketed in mHelp must never get a second job. The next run tries again.
    try {
      const r = await fetch('https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-down-unit-roster', { method: 'POST', signal: AbortSignal.timeout(30000),
        headers: { 'Content-Type': 'application/json', 'x-camera-cron-secret': secret }, body: JSON.stringify({ action: 'roster', want: due.map(d => d.pid).filter(Boolean).slice(0, 20) }) });
      const b = await r.json();
      if (!r.ok || b?.fresh !== true || !Array.isArray(b.tickets)) return json({ ok: false, error: 'mhelp_not_current' }, 502);
      found = lookUp(due, b.tickets, b.ticketChecked ?? {});
    } catch { return json({ ok: false, error: 'mhelp_not_current' }, 502); }
  }
  const out = await db.rpc('cos_down_jobs_apply_v1', { p_tickets: found });
  return out.error ? json({ ok: false, error: 'apply_failed' }, 502) : json({ ok: true, due: due.length, ...out.data });
});
