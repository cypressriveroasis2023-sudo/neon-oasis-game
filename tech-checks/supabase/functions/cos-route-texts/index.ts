// cos-route-texts: each Service tech's mHelp stops by text, weekday mornings (James Martin, 1 Jan 2027: "Sure").
// Scheduler secret only; nothing in a request names a person or a number. No AI.
// Mode (app_private.route_text_settings): off, owner (every text goes only to the Owner's own test number, marked
// PRACTICE), live (to the techs; the Owner gets one summary). {preview:"YYYY-MM-DD"} answers the words and sends nothing.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { jobsFor, ownerNote, routeTexts, type Job, type Tech, type Unit } from './rules.ts';

const READ = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-route-read';
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const PHONE = /^\+1[2-9]\d{2}[2-9]\d{6}$/;
const fromLine = () => { const d = (Deno.env.get('COS_TEXT_FROM') ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? '+1' + d : '+12815177600'; };
async function sms(to: string, text: string): Promise<string> {
  const key = (Deno.env.get('DIALPAD_API_KEY') ?? '').trim();
  if (!key || !PHONE.test(to)) return 'not_set_up';
  try {
    const r = await fetch('https://dialpad.com/api/v2/sms', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ from_number: fromLine(), to_numbers: [to], text }) });
    await r.body?.cancel(); return r.ok ? 'sent' : 'refused_' + r.status;
  } catch { return 'unknown'; } // may still have gone out; never sent again
}
Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const secret = req.headers.get('x-camera-cron-secret') ?? '';
  const { data: valid } = await db.rpc('verify_camera_health_cron_secret', { candidate: secret });
  if (valid !== true) return json({ error: 'Forbidden' }, 403);
  const body = await req.json().catch(() => ({}));
  const preview = typeof body?.preview === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.preview) ? body.preview : null;
  // {test:"YYYY-MM-DD"}: the Owner asked to see a day now. Always practice, whatever the mode is, and nothing is claimed.
  const test = !preview && typeof body?.test === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.test) ? body.test : null;
  const { data: plan, error } = await db.rpc('cos_route_text_plan_v1', { p_preview: !!preview });
  if (error || !plan) return json({ ok: false, error: 'plan' }, 502);
  if (!preview && !test && !plan.run) return json({ ok: true, ran: false, why: plan.why });
  const day: string = preview ?? test ?? plan.day, techs: Tech[] = plan.techs, practice = !!test || plan.mode !== 'live', owner = String(plan.owner ?? '');
  let jobs: Job[] | null = null;
  try {
    const r = await fetch(READ, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-camera-cron-secret': secret }, body: JSON.stringify({ day }), signal: AbortSignal.timeout(90000) });
    const j = r.ok ? await r.json() : null; if (j?.ok === true && j.day === day && Array.isArray(j.jobs)) jobs = j.jobs;
  } catch { /* told below */ }
  if (!jobs) {
    if (!preview && !test && plan.last_try) { const { data: c } = await db.rpc('cos_route_text_claim_v1', { p_day: plan.sent_day, p_who: 'owner_failed', p_mode: plan.mode }); if (c === true) await sms(owner, 'COS: I could not read the mHelp schedule this morning. No route texts went to the techs. Please check with them.'); }
    return json({ ok: false, error: 'schedule_unreadable' }, 502);
  }
  const unassigned = jobs.filter(j => !techs.some(t => jobsFor([j], t.name).length) && jobsFor([j], j.tech ?? '').length).length;
  const out = { sent: [] as string[], none: [] as string[], failed: [] as string[], unassigned }, words: Record<string, string[] | null> = {};
  const { data: listed } = await db.rpc('cos_route_units_v1'); const units: Unit[] = Array.isArray(listed) ? listed : []; // an extra: without it the ticket's own words still go
  for (const t of techs) {
    let text: string[] | null;
    try { text = routeTexts(t.name, day, jobs, units); } catch { out.failed.push(t.name); continue; }
    words[t.name] = text;
    if (!text) { out.none.push(t.name); continue; }
    if (preview) continue;
    if (!test) { const { data: claimed } = await db.rpc('cos_route_text_claim_v1', { p_day: plan.sent_day, p_who: t.id, p_mode: plan.mode }); if (claimed !== true) continue; }
    let ok = 0, last = ''; // in order, one at a time, so the stops arrive in order
    for (const [i, part] of text.entries()) { if (i) await new Promise(r => setTimeout(r, 2500)); last = practice ? await sms(owner, `PRACTICE for ${t.name}:\n${part}`) : await sms(t.phone, part); if (last === 'sent') ok++; }
    const status = ok === text.length ? 'sent' : `${ok}_of_${text.length}_${last}`.slice(0, 40);
    if (!test) await db.rpc('cos_route_text_finish_v1', { p_day: plan.sent_day, p_who: t.id, p_mode: plan.mode, p_status: status });
    (status === 'sent' ? out.sent : out.failed).push(t.name);
  }
  if (preview) return json({ ok: true, preview: day, words, ...out, sent: [] });
  if (test) return json({ ok: true, test: day, ...out });
  const { data: told } = await db.rpc('cos_route_text_claim_v1', { p_day: plan.sent_day, p_who: 'owner_summary', p_mode: plan.mode });
  if (told === true) await sms(owner, 'COS: ' + (practice ? 'PRACTICE. ' : '') + ownerNote(day, out));
  return json({ ok: true, ran: true, mode: plan.mode, day, ...out });
});
