// cos-down-alerts: the COS Board "Down alerts" tab (James, Sun 6 Dec 2026: "I want something to be able to use this
// info on COS"). Read only. Answers what the down-unit email watch (cos-down-unit-email) knows right now: units down,
// units waiting on a second check, units that keep dropping, and every email sent in the last 48 hours with who it was
// meant for and where it went, and (17 Dec 2026) every restart sent from COS in the last 48 hours. COS Owner and IT only,
// checked against their own sign-in. Nothing is written. (28 Dec 2026) `actions`: customer emails sent and open mHelp
// service tickets, so a down card can say what has already been done. (28 Dec 2026, 7:51 PM) `approve` / `unapprove`: a
// 110 V customer's approval to service a unit, recorded against the exact mHelp work order with the contact, the date and the
// supporting email or call note (James: "That will let me manage dispatch without guessing"). The only writes here.
// (29 Dec 2026) `updown {unit, days}`: when each of a unit's cameras went up and down (app_private.camera_updown, read only).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { clean, readApproval } from './approval.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);

function headers(request: Request): Headers {
  const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const origin = request.headers.get('Origin');
  if (origin && ORIGINS.has(origin)) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Access-Control-Allow-Headers', 'authorization, content-type');
    h.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    h.set('Vary', 'Origin');
  }
  return h;
}
const reply = (request: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers(request) });

/** Owner and IT only, active, not archived. Same check as cos-helios-speaker-check. Answers who, or null. */
async function ownerOrIt(token: string): Promise<{ id: string; name: string } | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at,full_name,username&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  if (!p || p.user_id !== u.id || p.archived_at || p.active !== true || (p.role !== 'owner' && p.role !== 'it')) return null;
  return { id: u.id, name: String(p.full_name || p.username || '').slice(0, 120) };
}

const ROSTER = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-down-unit-roster';
// deno-lint-ignore no-explicit-any
type Db = any;
/** mHelp service tickets still open for a unit, from the Operations ticket census (read through the down-unit roster, the
 *  same way the card's Email the customer reads it). mHelp statuses: New, Open, Closed, Withdrawn; a type ending COMPLETE
 *  is done work, never open. `checked` is when the census last read that unit's own ticket list. Nothing is written. */
async function openTickets(db: Db): Promise<Record<string, unknown>> {
  const secret = await db.rpc('cos_vendor_log_secret_v1', {});
  if (secret.error || !secret.data) return {};
  const r = await fetch(ROSTER, { method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', 'x-camera-cron-secret': String(secret.data) }, body: JSON.stringify({ action: 'roster' }) });
  if (!r.ok) return {};
  const j = await r.json();
  if (!j || j.fresh !== true || !Array.isArray(j.tickets)) return {};
  const open = j.tickets.filter((t: Record<string, unknown>) => t && typeof t.equipmentId === 'string'
    && !/^(closed|withdrawn)$/i.test(String(t.status || '').trim()) && !/COMPLETE/i.test(String(t.type || '')))
    .slice(0, 400).map((t: Record<string, unknown>) => ({ product: t.equipmentId, number: String(t.number || '').slice(0, 20),
      status: String(t.status || '').slice(0, 40), type: String(t.type || '').slice(0, 80), created: t.created || null, scheduled: t.scheduled || null }));
  const checked: Record<string, string> = {};
  if (j.ticketChecked && typeof j.ticketChecked === 'object') for (const [k, v] of Object.entries(j.ticketChecked)) if (typeof v === 'string') checked[k] = v;
  return { tickets: open, ticketsKnown: j.ticketsKnown === true, ticketChecked: checked };
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply(request, { error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply(request, { error: 'Down alerts are unavailable.' }, 503);
  let body: Record<string, unknown> = {};
  try { const b = await request.json(); if (b && typeof b === 'object' && !Array.isArray(b)) body = b; } catch { /* checked below */ }
  const action = body.action;
  if (action !== 'read' && action !== 'approve' && action !== 'unapprove' && action !== 'updown') return reply(request, { error: 'The request could not be read.' }, 400);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token || token.length > 8192) return reply(request, { error: 'Sign in to COS to continue.' }, 401);
  let who: { id: string; name: string } | null = null;
  try { who = await ownerOrIt(token); } catch { return reply(request, { error: 'Your sign-in could not be checked.' }, 503); }
  if (!who) return reply(request, { error: 'Down alerts are for COS Owner and IT accounts.' }, 403);
  const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  if (action === 'approve') {
    const a = readApproval(body);
    if (!a.ok) return reply(request, { error: a.why }, 400);
    const r = await db.rpc('cos_customer_approval_save_v1', { p_work_order: a.row.wo, p_unit: a.row.unit || null, p_contact: a.row.contact,
      p_on: a.row.on, p_how: a.row.how, p_note: a.row.note, p_actor: who.id, p_actor_name: who.name, p_outage_since: a.since });
    if (r.error) return reply(request, { error: r.error.code === '22023' ? String(r.error.message || 'The approval could not be saved.').slice(0, 200) : 'The approval could not be saved.' }, r.error.code === '22023' ? 400 : 503);
    return reply(request, { saved: r.data });
  }
  if (action === 'updown') {
    const unit = clean(body.unit, 80), days = Number(body.days);
    if (!/[A-Za-z0-9]/.test(unit)) return reply(request, { error: 'Say which unit.' }, 400);
    const r = await db.rpc('cos_camera_updown_v1', { p_unit: unit, p_days: Number.isInteger(days) && days >= 1 && days <= 120 ? days : 30 });
    if (r.error) return reply(request, { error: r.error.code === 'PGRST202' ? 'Up and down history is not set up yet.' : 'The history could not be read.' }, r.error.code === 'PGRST202' ? 404 : 503);
    return reply(request, { updown: r.data });
  }
  if (action === 'unapprove') {
    const id = Number(body.id), why = clean(body.reason, 300);
    if (!Number.isSafeInteger(id) || id < 1) return reply(request, { error: 'The approval could not be found.' }, 400);
    if (why.length < 3) return reply(request, { error: 'Say why it is being taken back.' }, 400);
    const r = await db.rpc('cos_customer_approval_withdraw_v1', { p_id: id, p_actor: who.id, p_actor_name: who.name, p_reason: why });
    if (r.error) return reply(request, { error: 'The approval could not be taken back.' }, 503);
    return reply(request, { withdrawn: r.data === true });
  }
  const { data, error } = await db.rpc('cos_down_alerts_board_v1');
  if (error || !data) return reply(request, { error: 'Down alerts are unavailable right now.' }, 503);
  // Restarts sent from COS in the last 48 hours (James, 17 Dec 2026: "A then b"): cameras, recorders, Snipers and routers.
  // An extra: if it cannot be read, the alerts still go out without it.
  try {
    const r = await db.rpc('cos_restarts_recent_v1', { p_hours: 48 });
    if (!r.error && Array.isArray(r.data) && data && typeof data === 'object') (data as Record<string, unknown>).restarts = r.data;
  } catch { /* alerts without restarts */ }
  // What COS has already done for each unit (James, 28 Dec 2026: "put on these cards that we emailed the customer or there is
  // an active service call for them etc… that way we know what we have done"). Extras: a part that cannot be read is left out.
  if (data && typeof data === 'object') {
    const actions: Record<string, unknown> = {};
    try {
      const r = await db.rpc('cos_unit_actions_v1', { p_days: 14 });
      if (!r.error && Array.isArray(r.data)) actions.emails = r.data;
    } catch { /* no email list */ }
    try { Object.assign(actions, await openTickets(db)); } catch { /* no ticket list */ }
    try {
      const r = await db.rpc('cos_customer_approvals_v1', { p_days: 30 });
      if (!r.error && Array.isArray(r.data)) actions.approvals = r.data;
    } catch { /* no approval list */ }
    (data as Record<string, unknown>).actions = actions;
    // Up / down history per camera (29 Dec 2026, James: "Yes"; cos_outage_history_v1). An extra: left out if it cannot be read.
    try {
      const r = await db.rpc('cos_outage_history_v1', { p_days: 30 });
      if (!r.error && r.data && typeof r.data === 'object') (data as Record<string, unknown>).history = r.data;
    } catch { /* alerts without history */ }
  }
  return reply(request, data);
});
