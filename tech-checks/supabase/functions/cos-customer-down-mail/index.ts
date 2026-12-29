// cos-customer-down-mail (Tech Check). James, Sat 19 Dec 2026: "When cameras go down, there needs to be a way for me to
// click it and send the email to the customer we have on file, with the standard email we send when it goes down."
//
// POST {action:'preview', product}                          -> the exact email, who it goes to, and anything to know first
// POST {action:'send', product, request_id, fingerprint}    -> sends it once, from IT@camerasonsite.com
// POST {action:'recent', product}                           -> the last sends for this unit
//
// Owner or IT, the same people and the same mailbox as the Alerts tab's manual send (cos-alert-mail): the text is that
// feature's own standard offline notice (prepare() in ../cos-alert-mail/mail.mjs), sent from IT@ through the verified
// "Send mail as". Recipients: the customer's contact card in mHelp (AT&T: only the one contact James named).
// James, 17 Dec: before any customer email, check the customer's replies and never email anyone who asked to be taken
// off, left the company, or is no longer on the project. If COS cannot read those replies, nothing is sent.
import {readConfig, ticketState, splitEmails, isATT, rawEmail, type Item, type Ticket} from '../cos-down-unit-email/rules.ts';
import {SIGNATURE, SENDER} from '../cos-vendor-request/templates.ts';
import {googleMailbox, mailbox, webClient} from '../cos-vendor-request/mailbox.ts';
// @ts-ignore plain JS module shared with cos-alert-mail
import {prepare, message, valid} from '../cos-alert-mail/mail.mjs';
// @ts-ignore plain JS module shared with cos-alert-mail
import {itAuth, deliver} from '../cos-alert-mail/google.mjs';
import {judgeReplies, ownWords, plainText, type Reply} from './replyJudge.ts';

const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PID = /^[1-9][0-9]{0,14}$/;
export const ROSTER = 'https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-down-unit-roster';

/** Words in a customer's reply that mean: do not email this person about units. */
export const OPT_OUT = /\b(remove (me|us|my email)|take (me|us|my (name|email)) off|unsubscribe|stop (emailing|sending|contacting)|do not (email|contact|send)|don'?t (email|contact|send)|no longer (with|at|on|work|employed|the contact|involved)|left the company|not (on|with) (this|the) (project|job|site)|wrong (person|contact)|off (the|your) (list|call list|email list))\b/i;
export function optOutHit(text: string): string | null {
  const m = OPT_OUT.exec(String(text || ''));
  return m ? m[0] : null;
}
const clean = (v: unknown) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

export type Roster = {fresh: boolean; reason?: string; items: Item[]; contacts: Array<{customerId: string; name: string | null; email: string | null}>;
  tickets: Ticket[]; ticketsKnown: boolean};
export type Mail = {from: string; to: string[]; cc: string[]; subject: string; body: string};
export type Plan = {ok: true; unit: string; customer: string; site: string; mail: Mail; warnings: string[]; blocked: string | null;
  replies: {checked: boolean; addresses: string[]}};

/** Who and what, without Gmail. Pure, so the tests use it directly. */
export async function plan(o: {roster: Roster; product: string; config: unknown; now: Date; lastSent?: string | null}): Promise<Plan | {ok: false; error: string}> {
  if (!o.roster.fresh) return {ok: false, error: 'COS does not have a current mHelp list (' + (o.roster.reason || 'not current') + '). Try again in a few minutes.'};
  const hits = o.roster.items.filter(i => i.productId === o.product);
  if (hits.length !== 1) return {ok: false, error: 'This A# is not on the current mHelp list.'};
  const item = hits[0];
  if (item.placement !== 'FIELD') return {ok: false, error: 'mHelp has this unit in the Shop. Only field units go to a customer.'};
  if (item.lifecycle !== 'UNFLAGGED') return {ok: false, error: 'mHelp marks this unit ' + String(item.lifecycle).replace(/_/g, ' ').toLowerCase() + '. Nothing to send.'};
  const cfg = readConfig((o.config as any) || {});
  const att = isATT(item.customer);
  const emails = (att ? (cfg.att_contact ? [cfg.att_contact] : []) : splitEmails(o.roster.contacts.filter(c => c.customerId === item.customerId).map(c => c.email)))
    .map(e => e.toLowerCase()).filter(valid);
  const to = [...new Set(emails)].sort();
  if (!to.length) return {ok: false, error: att ? 'The AT&T contact for down emails is not set in COS.' : 'No customer email on file for ' + clean(item.customer).split(/\s*\*/)[0] + ' in mHelp. Add the contact in mHelp, then try again.'};
  const tickets = ticketState(item.productId, o.roster.tickets, o.roster.ticketsKnown, o.now, cfg);
  const site = [item.street, item.city, item.zip].map(clean).filter(Boolean).join(', ');
  // The Alerts tab's own standard notice, word for word.
  const prepared = await prepare({unit: clean(item.label), site, to, ticket: tickets.open.length > 0, restricted: false, incident: 'card-' + item.productId,
    product: item.productId, customer: clean(item.customer).split(/\s*\*/)[0], asOf: o.now.toISOString(), issue: null},
    {last: null, revision: 0, pending: false, keyholder: ''}, o.now);
  const warnings: string[] = [];
  if (!tickets.known) warnings.push('mHelp tickets could not be read, so COS cannot tell whether a visit is already set.');
  else if (tickets.open.length) warnings.push('Open mHelp ticket: ' + tickets.open.map(t => '#' + t.number + (t.type ? ' (' + t.type + ')' : '')).join(', ') + '. Check the existing call first.');
  if (o.lastSent) warnings.push('A down email for this unit was already sent ' + o.lastSent + '.');
  return {ok: true, unit: prepared.unit, customer: prepared.customer, site, mail: prepared.envelope, warnings, blocked: null,
    replies: {checked: false, addresses: to}};
}

/** Reads the customer's recent replies in the connected Gmail. Any opt-out wording blocks the send. */
export async function checkReplies(addresses: string[], auth: Record<string, string>, request: typeof fetch,
  judge?: (replies: Reply[]) => Promise<string[] | null>): Promise<{ok: boolean; hits: string[]; judged?: boolean; error?: string}> {
  const hits: string[] = [], replies: Reply[] = [];
  for (const a of addresses.slice(0, 8)) {
    const q = encodeURIComponent('from:' + a + ' newer_than:2y');
    const r = await request('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=15&q=' + q, {headers: auth, redirect: 'error', signal: AbortSignal.timeout(15000)});
    if (!r.ok) { await r.body?.cancel().catch(() => {}); return {ok: false, hits, error: r.status === 403 ? 'read_not_allowed' : 'gmail_' + r.status}; }
    const list = await r.json().catch(() => ({}));
    for (const m of (Array.isArray(list.messages) ? list.messages : []).slice(0, 15)) {
      const g = await request('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(String(m.id)) + '?format=full',
        {headers: auth, redirect: 'error', signal: AbortSignal.timeout(15000)});
      if (!g.ok) { await g.body?.cancel().catch(() => {}); return {ok: false, hits, error: g.status === 403 ? 'read_not_allowed' : 'gmail_' + g.status}; }
      const msg = await g.json().catch(() => ({}));
      const subject = (msg.payload?.headers || []).find((x: any) => String(x.name).toLowerCase() === 'subject')?.value || '';
      const hit = optOutHit(subject + ' ' + String(msg.snippet || ''));
      if (hit) hits.push(a + ' wrote "' + hit + '"');
      else if (judge && replies.length < 40) {
        const text = ownWords(plainText(msg.payload) || String(msg.snippet || ''));
        if (text) replies.push({from: a, text: clean(subject).slice(0, 200) + '\n' + text});
      }
    }
  }
  if (!judge || hits.length) return {ok: true, hits};
  const found = await judge(replies);
  return {ok: true, hits: found || [], judged: found !== null};
}

/** A one-use Google code from the card's popup (Owner only): send and read access for his own Gmail, used once. */
export async function codeAuth(env: (n: string) => string | undefined, code: string, origin: string | null, email: string, request: typeof fetch): Promise<Record<string, string> | null> {
  const prefix = env('COS_VENDOR_GOOGLE_CLIENT_ID') ? 'COS_VENDOR_GOOGLE_' : 'TECHCHECK_GOOGLE_';
  const client_id = env(prefix + 'CLIENT_ID'), client_secret = env(prefix + 'CLIENT_SECRET');
  if (!client_id || !client_secret || !origin || !code || code.length > 4096) return null;
  const r = await request('https://oauth2.googleapis.com/token', {method: 'POST', redirect: 'error', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({client_id, client_secret, grant_type: 'authorization_code', code, redirect_uri: origin}), signal: AbortSignal.timeout(20000)});
  const t = await r.json().catch(() => ({}));
  const scopes = String(t.scope || '').split(/\s+/);
  if (!r.ok || !t.access_token || !scopes.some(x => /gmail\.(send|compose|modify)$|mail\.google\.com\/?$/.test(x)) || !scopes.some(x => /gmail\.(readonly|modify)$|mail\.google\.com\/?$/.test(x))) return null;
  const auth = {Authorization: 'Bearer ' + t.access_token};
  const who = await request('https://openidconnect.googleapis.com/v1/userinfo', {headers: auth, redirect: 'error', signal: AbortSignal.timeout(20000)});
  const me = await who.json().catch(() => ({}));
  return who.ok && me.email_verified === true && String(me.email || '').toLowerCase() === email.toLowerCase() ? auth : null;
}
/** The standard notice as James sends it: from his Gmail, his signature once, IT@ copied. */
export function asOwner(m: Mail): Mail {
  const body = m.body.replace(/\n\nThank you,\nCameras Onsite IT\n[^\n]*$/i, '') + '\n\nThank you,\n\n' + SIGNATURE;
  const it = 'IT@camerasonsite.com';
  return {...m, from: SENDER, body, cc: [...m.cc.filter(e => e.toLowerCase() !== it.toLowerCase()), it]};
}
async function sendOwn(auth: Record<string, string>, m: Mail, id: string, request: typeof fetch): Promise<{state: string; gmail?: string}> {
  try {
    const r = await request('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {method: 'POST', redirect: 'error', headers: {...auth, 'Content-Type': 'application/json'},
      body: JSON.stringify({raw: rawEmail({to: m.to, cc: m.cc, bcc: [], subject: m.subject, body: m.body}, 'customer-' + id)}), signal: AbortSignal.timeout(18000)});
    const sent = await r.json().catch(() => null);
    if (r.ok && sent?.id) return {state: 'sent', gmail: String(sent.id)};
    if ([400, 401, 403, 404, 429].includes(r.status)) return {state: 'failed'};
  } catch { /* unknown below */ }
  return {state: 'unknown'};
}
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
const ct = (iso: string) => new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', minute: '2-digit'}).format(new Date(iso)) + ' CT';

export function createCustomerDownHandler({admin, userClient, env, fetch: request = fetch, now = () => new Date()}: any) {
  const call = async (name: string, args: any) => { const {data, error} = await admin.rpc(name, args); if (error) throw new Error('COS could not read its records.'); return data; };
  return async (req: Request) => {
    const origin = req.headers.get('origin');
    const cors: Record<string, string> = {'Content-Type': 'application/json', 'Vary': 'Origin', 'Cache-Control': 'no-store'};
    if (origin && ORIGINS.has(origin)) Object.assign(cors, {'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS'});
    const reply = (body: any, status = 200) => new Response(JSON.stringify(body), {status, headers: cors});
    if (origin && !ORIGINS.has(origin)) return reply({error: 'Origin not allowed.'}, 403);
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: cors});
    if (req.method !== 'POST') return reply({error: 'POST required.'}, 405);
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return reply({error: 'Sign in required.'}, 401);
    const {data: user, error: userError} = await userClient.auth.getUser(token);
    if (userError || !user?.user?.id) return reply({error: 'Sign in required.'}, 401);
    const actor = await call('cos_vendor_actor_v1', {p_user: user.user.id});
    if (!actor?.owner && !actor?.fleet) return reply({error: 'Only the owner or approved IT can email customers.'}, 403);
    let body: any; try { body = await req.json(); } catch { return reply({error: 'Invalid request.'}, 400); }
    const action = body?.action, product = String(body?.product || '');
    if (!PID.test(product)) return reply({error: 'This unit has no A#. Link it to mHelp first.'}, 400);
    const recent = (await call('cos_customer_down_recent_v1', {p_product: product}) || []) as Array<{state: string; sent_at: string | null; by: string; to: string[]}>;
    if (action === 'recent') return reply({ok: true, recent});
    if (action !== 'preview' && action !== 'send') return reply({error: 'Unknown action.'}, 400);
    const at = now();
    if (recent.some(x => x.state === 'sending' || x.state === 'review')) return reply({ok: false, error: 'A send for this unit is unconfirmed. Check the IT Sent mail before trying again.'}, 409);
    let roster: Roster;
    try {
      const secret = await call('cos_vendor_log_secret_v1', {});
      const r = await request(ROSTER, {method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000),
        headers: {'Content-Type': 'application/json', 'x-camera-cron-secret': String(secret || '')}, body: JSON.stringify({action: 'roster', want: [product]})});
      if (!r.ok) throw new Error(String(r.status));
      roster = await r.json();
    } catch { return reply({ok: false, error: 'COS could not read the mHelp customer list. Try again in a minute.'}, 503); }
    const load = await call('cos_down_email_load_v1', {});
    const lastOk = recent.find(x => x.state === 'sent' && x.sent_at && at.getTime() - Date.parse(x.sent_at) < 24 * 3600000);
    const p = await plan({roster, product, config: load?.config, now: at, lastSent: lastOk ? ct(lastOk.sent_at!) : null});
    if (!p.ok) return reply(p, 409);
    // From IT@ when the connected Google account may send as IT@ (the Alerts tab's way). Otherwise, for the Owner, from
    // his own Gmail (the vendor emails' way): his one signature replaces the IT sign-off, and IT@ is copied.
    let auth: Record<string, string> | null = await itAuth(env, null, origin, request).catch(() => null);
    let asJames = false;
    if (!auth && actor.owner) {
      const sender = mailbox(user.user.id, actor);
      if (sender?.james) { auth = await googleMailbox(sender, null, origin, env, request).catch(() => null); asJames = !!auth; }
    }
    if (!auth) return reply({ok: false, error: 'COS cannot send from IT@ or your Gmail right now (Google connection). Nothing was sent.'}, 409);
    if (asJames) p.mail = asOwner(p.mail);
    // Claude also reads the replies while cos_ai_switch 'reply_check' is on.
    let judge: ((r: Reply[]) => Promise<string[] | null>) | undefined;
    try {
      const {data} = await admin.from('cos_ai_switch').select('enabled').eq('feature', 'reply_check').maybeSingle();
      const key = env('ANTHROPIC_API_KEY');
      if (data?.enabled === true && key) judge = r => judgeReplies(r, key, request);
    } catch { /* the word list still checks */ }
    const unjudged = 'Claude could not read the replies, so only common opt-out wording was checked.';
    const rc: {ok: boolean; hits: string[]; judged?: boolean; error?: string} = await checkReplies(p.replies.addresses, auth, request, judge).catch(() => ({ok: false, hits: [] as string[], error: 'gmail_unavailable'}));
    p.replies.checked = rc.ok;
    if (!rc.ok) p.blocked = rc.error === 'read_not_allowed'
      ? 'COS is not allowed to read the Gmail replies, so it cannot check whether this customer asked to be taken off. Nothing will be sent.'
      : 'COS could not check this customer\'s replies in Gmail right now. Nothing will be sent. Try again in a minute.';
    if (rc.ok && rc.judged === false) p.warnings.push(unjudged);
    if (rc.ok && rc.hits.length) p.blocked = 'Not sent: a reply asks not to be emailed (' + rc.hits.join('; ') + '). Fix the contact in mHelp first.';
    // The saved Google sign-in may only send. The Owner can let COS read his replies for this one send from a Google popup.
    const google = !rc.ok && rc.error === 'read_not_allowed' && asJames && webClient(env) ? {client: webClient(env), email: SENDER} : null;
    // Send must match exactly what was previewed: same unit, recipients and text.
    const fingerprint = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([product, p.mail]))));
    if (action === 'preview') return reply({...p, fingerprint, google});
    if (google && typeof body.code === 'string') {
      const once = await codeAuth(env, body.code, origin, SENDER, request).catch(() => null);
      if (!once) return reply({ok: false, error: 'Google did not allow COS to read your replies for this send. Nothing was sent.'}, 409);
      const again: {ok: boolean; hits: string[]; judged?: boolean} = await checkReplies(p.replies.addresses, once, request, judge).catch(() => ({ok: false, hits: [] as string[], error: 'gmail_unavailable'}));
      if (!again.ok) return reply({ok: false, state: 'blocked', error: 'COS still could not read your replies. Nothing was sent.'}, 409);
      if (again.hits.length) return reply({ok: false, state: 'blocked', error: 'Not sent: a reply asks not to be emailed (' + again.hits.join('; ') + '). Fix the contact in mHelp first.'}, 409);
      p.blocked = null; p.replies.checked = true; auth = once;
    }
    if (p.blocked) return reply({ok: false, state: 'blocked', error: p.blocked}, 409);
    if (typeof body.request_id !== 'string' || !UUID.test(body.request_id)) return reply({error: 'Request ID required.'}, 400);
    if (body.fingerprint !== fingerprint) return reply({ok: false, error: 'Something changed since the preview (contact, ticket or unit). Preview again before sending.'}, 409);
    const claim = await call('cos_customer_down_claim_v1', {p_id: body.request_id, p_product: product, p_unit: p.unit,
      p_mail: {to: p.mail.to, cc: p.mail.cc, subject: p.mail.subject}, p_actor: user.user.id});
    if (claim?.state !== 'new') return reply({ok: claim?.state === 'sent', state: claim?.state, sent_at: claim?.sent_at, error: claim?.error || undefined});
    const delivery = asJames ? await sendOwn(auth, p.mail, body.request_id, request) : await deliver(auth, message(p.mail, body.request_id, null), request);
    await call('cos_customer_down_finish_v1', {p_id: body.request_id, p_state: delivery.state === 'unknown' ? 'review' : delivery.state,
      p_gmail: delivery.gmail || null, p_error: delivery.state === 'sent' ? null : delivery.state});
    if (delivery.state === 'sent') return reply({ok: true, state: 'sent', to: p.mail.to, cc: p.mail.cc});
    return reply({ok: false, state: delivery.state, error: delivery.state === 'unknown' ? 'No clear answer from Gmail. Check the IT Sent mail before trying again.' : 'Gmail refused the email. Nothing was sent.'}, 502);
  };
}
