// cos-text-blast (Tech Check). James Martin, 23 Dec 2026, upgrade 6 of eight: "Pick sites, pick a standard message
// (holiday, unit down, tech on the way), and send through Dialpad. People who asked off the list are skipped."
// The Owner's own COS sign-in on every call (verify_jwt off, like cos-sim-idle). Four actions:
//   setup     the Watchful site list, Dialpad's sending numbers, the standard messages, the off-the-list people and
//             the last sends.
//   contacts  who Watchful lists at up to 25 sites (GET only), plus the people the Stages call list keeps for each
//             site, each marked with where they came from and whether they are off the list.
//   send      texts the picked people, one text per person (never a group text), from the picked Dialpad number.
//             The numbers are read again here, from Watchful and the Stages list: the request only says which site
//             and which person, so a text can only go to a number on file for that site. Off-the-list people are skipped, the same
//             number is not texted twice in ten minutes, never before 8 AM or after 9 PM Central, 40 texts a send and
//             300 a day at most.
//   optout    puts a number on the off-the-list list, or takes it off.
//   campaign  the Holiday calendar's form or reminder by text (James, 23 Dec 2026: "SMS blasts instead of emails for the
//             holidays ... campaign the same way we're doing emails right now"). Only holiday-cal may call it, with the
//             camera cron secret: a browser cannot. It gets the due sites (Watchful id, name, private answer token) and
//             this side texts each person on file ONE text with the answer link of each of their sites, from the office
//             line. Same guards as a send: off-the-list people skipped, 8 AM to 9 PM Central, 300 a day. It can be
//             called again with the same request until every site is done; nobody is texted twice.
//   test      one text of the message to the Owner's own test number (kept in Tech Check, read by cos_text_test_number_v1), so he can see
//             what a customer would get. The request cannot name a number. Not counted, not kept.
//   replies / reply_done / replies_on / replies_off   reading what customers text back (James, 24 Dec 2026: "you can get
//             it to work with cos so that it reads it and then updates the schedules on cameras and accounts when they
//             reply on or before the due date"). replies_on makes a Dialpad webhook and an incoming-SMS subscription
//             that post to this function's /inbound path, signed with a secret kept in the vault.
//   /inbound  (no sign-in: Dialpad's signature is the key) one incoming text. A reply of 1 or 2 from a person the
//             Holiday calendar texted about ONE site, on or before the last day to answer, is saved through the answer
//             page's own save (holiday-cal answer_save), and one text goes back saying what COS understood. STOP takes
//             the number off the list. Everything else is kept for the Owner to read.
// COS keeps no words of what it sends. It keeps the words of a reply for 30 days. Sends and the off-the-list list keep a number only as a keyed hash plus its last four
// digits. The one place customer numbers are kept is the Stages call list (Tech Check app_private.text_stages_contacts,
// loaded from Becklar's Stages Site Contacts report: cell numbers only), read here by cos_text_stages_people_v1.
// The only calls out are GETs to Watchful; at Dialpad GET /api/v2/numbers, POST /api/v2/sms, and making or removing its
// own webhook and SMS subscription; and holiday-cal's answer_save.
import {ownerPilotConfig} from '../cos-staff-text/pilot-config.ts';
import {routeStaffReply} from '../cos-staff-text/replies.ts';
import { signIn } from '../cos-sd-check/watchful.ts';
import { allowed, CAMPAIGN_FROM, campaignPeople, campaignSites, campaignText, practiceText, e164, finalText, MAX_TEXTS, mergeContacts, pretty, quiet, readRequest, sendingNumbers, siteContacts, stagesContacts, TEMPLATES, textProblem,
  confirmText, dialpadId, lineTarget, planReply, readAsks, readSmsEvent, verifyEvent,
  providerListDiagnostic, type CampaignSite, type CampaignSiteResult, type CampaignState, type Profile, type Source } from './rules.ts';

const URL_ = Deno.env.get('SUPABASE_URL') ?? '', SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ADMIN = 'https://api.admin.watchful.cloud/', TENANT = 'fa90f66b-5a94-4dbd-a26e-ff892de0633e', CUSTOMER = '2d635ff8-7d20-40be-a497-be09c7a635ab';
const DIALPAD = 'https://dialpad.com/api/v2/';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io']);
const ownerPilotMode = () => ownerPilotConfig(k=>Deno.env.get(k),()=>rpc('cos_staff_owner_pilot_config_v1',{}));
const PILOT_MARK = 'COS OWNER-ONLY PILOT: ';
const pilotConfig = (s: {on_by?:unknown} | null) => typeof s?.on_by==='string' && s.on_by.startsWith(PILOT_MARK);
const dialpadKey = () => (Deno.env.get('DIALPAD_API_KEY') ?? '').trim();
let lastTest = 0;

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

async function profileOf(token: string): Promise<Profile | null> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return null;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return null;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,full_name,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return null;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  if (!p || p.user_id !== u.id || p.archived_at) return null;
  return { id: u.id, name: typeof p.full_name === 'string' ? p.full_name : '', role: String(p.role || ''), active: p.active === true };
}

async function rpc(name: string, args: unknown) {
  const r = await fetch(URL_ + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE, 'Content-Type': 'application/json' },
    body: JSON.stringify(args), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Error('rpc');
  return r.json();
}

/** The Owner's own test number, or null. A failed read is no test number: the button hides, nothing is texted. */
const testNumber = async (): Promise<string | null> => { try { const n = await rpc('cos_text_test_number_v1', {}); return typeof n === 'string' ? e164(n) : null; } catch { return null; } };

/** A number as COS keeps it: HMAC-SHA256 with the server key. Without that key it cannot be worked back to a number. */
let hashKey: CryptoKey | null = null;
async function hashOf(number: string): Promise<string> {
  hashKey ??= await crypto.subtle.importKey('raw', new TextEncoder().encode('cos-text:' + SERVICE), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', hashKey, new TextEncoder().encode(number)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let watchful: { token: string; at: number } | null = null;
async function wget(path: string) {
  if (!watchful || Date.now() - watchful.at > 10 * 60_000) {
    const email = (Deno.env.get('WATCHFUL_BOT_EMAIL') ?? '').trim(), pass = Deno.env.get('WATCHFUL_BOT_PASSWORD') ?? '';
    if (!email || !pass) throw new Error('The Watchful sign-in is not set up on COS.');
    watchful = { token: await signIn(email, pass), at: Date.now() };
  }
  const url = new URL(path, ADMIN);
  if (url.hostname !== 'api.admin.watchful.cloud') throw new Error('blocked host');
  const r = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(25000), headers: { authorization: `Bearer ${watchful.token}`, accept: 'application/json', 'X-Tenant-Id': TENANT } });
  if (r.status === 401 || r.status === 403) watchful = null;
  if (!r.ok) throw new Error(`Watchful answered ${r.status}`);
  return await r.json();
}
async function sites(): Promise<{ id: string; name: string }[]> {
  const j = await wget(`Customer/${CUSTOMER}/project/search?pageSize=500`);
  // deno-lint-ignore no-explicit-any
  return ((j?.rows ?? []) as any[]).filter((x) => !x?.archivedAt && typeof x?.id === 'string').map((x) => ({ id: String(x.id), name: String(x.name ?? '').slice(0, 160) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Dialpad, fenced: GET numbers, POST sms, and making or removing COS's own webhook and incoming-SMS subscription. */
const DIALPAD_PATHS = /^(GET numbers|GET webhooks|GET subscriptions\/sms|POST sms|POST webhooks|DELETE webhooks\/\d{1,24}|POST subscriptions\/sms|DELETE subscriptions\/sms\/\d{1,24})$/;
async function dialpad(method: 'GET' | 'POST' | 'DELETE', path: string, query = '', body?: unknown): Promise<Response> {
  const key = dialpadKey();
  if (!key) throw new Error('no key');
  if (!DIALPAD_PATHS.test(method + ' ' + path)) throw new Error('blocked path');
  // A body given as a string is sent as written: Dialpad's ids are longer than a JavaScript number holds exactly.
  return await fetch(DIALPAD + path + query, { method, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
}
async function numbers(): Promise<{ ready: boolean; numbers: { number: string; label: string }[]; error?: string }> {
  if (!dialpadKey()) return { ready: false, numbers: [], error: 'The Dialpad key is not on COS yet (Tech Check secret DIALPAD_API_KEY).' };
  // deno-lint-ignore no-explicit-any
  const items: any[] = [];
  let cursor = '';
  try {
    for (let page = 0; page < 6; page += 1) {
      const r = await dialpad('GET', 'numbers', '?limit=200' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
      if (r.status === 401 || r.status === 403) return { ready: false, numbers: [], error: 'Dialpad refused the key. Check DIALPAD_API_KEY.' };
      if (!r.ok) return { ready: false, numbers: [], error: `Dialpad answered ${r.status} when asked for its numbers.` };
      const j = await r.json();
      if (Array.isArray(j?.items)) items.push(...j.items);
      cursor = typeof j?.cursor === 'string' ? j.cursor : '';
      if (!cursor) break;
    }
  } catch { return { ready: false, numbers: [], error: 'Dialpad did not answer.' }; }
  const list = sendingNumbers(items);
  return list.length ? { ready: true, numbers: list } : { ready: false, numbers: [], error: 'Dialpad lists no number assigned to a person or a group.' };
}

type Person = { name: string; number: string; hash: string; source: Source };
/** Everyone on file for a site: Watchful's contacts, then the Stages call list. A Stages list that cannot be read (or is
 *  not there yet) leaves Watchful's people; a failed Watchful read leaves the Stages people when there are any. */
async function peopleAt(site: string): Promise<Person[]> {
  const [w, s] = await Promise.allSettled([wget(`Customer/${CUSTOMER}/project/${site}/contacts`), rpc('cos_text_stages_people_v1', { p_site: site })]);
  const kept = s.status === 'fulfilled' ? stagesContacts(s.value) : [];
  if (w.status === 'rejected' && !kept.length) throw new Error('unread');   // never "nobody here" on a failed Watchful read
  const out: Person[] = [];
  for (const c of mergeContacts(w.status === 'fulfilled' ? siteContacts(w.value) : [], kept))
    out.push({ name: c.name, number: c.number, hash: c.number ? await hashOf(c.number) : '', source: c.source });
  return out;
}

const said = async (r: Response) => (await r.text().catch(() => '')).replace(/\+?\d[\d\s().-]{8,}\d/g, '[number]').replace(/\s+/g, ' ').slice(0, 140);
const CAMPAIGN_ACTOR = '00000000-0000-4000-8000-0000000c05ca';   // the Holiday calendar, for the send record (no person pressed Send)
const CAMPAIGN_MS = 60_000;

/** The Holiday calendar's form or reminder, by text. Safe to call again with the same request: a person already
 *  claimed is never texted twice, and what is left is reported as waiting. */
async function campaign(request: Request, ask: Extract<ReturnType<typeof readRequest>, { action: 'campaign' }>): Promise<Response> {
  const from = e164(Deno.env.get('COS_TEXT_FROM') ?? '') ?? CAMPAIGN_FROM;
  // Reply reading. A customer is told they can answer by text only once a reply has arrived WITH its words (proven);
  // a practice, on the Owner's own phone, says so as soon as reply reading is on, which is how it gets proven.
  const rs = ask.label ? await rpc('cos_text_reply_settings_v1', {}).catch(() => null) : null;
  const pilotState=rs?.enabled===true ? await ownerPilotMode().catch(()=>null):null;
  const replyOn = !!pilotState && !pilotState.active && !pilotConfig(rs) && rs?.enabled === true, replyProven = replyOn && !!rs?.proven_at;
  const asked = (person: { hash: string; number: string; name?: string }, sites: { label: string }[], practice: boolean) => !ask.label ? null
    : rpc('cos_text_reply_asks_v1', { p_rows: sites.map((s) => ({ hash: person.hash, last4: person.number.slice(-4), name: person.name ?? '', label: ask.label, site: s.label, sites: sites.length, practice })) }).catch(() => null);
  if (ask.test) {
    // One text of the first site's form to the Owner's own test number. Its link is a test link: it saves nothing.
    const to = await testNumber();
    if (!to) return reply(request, { ok: false, error: 'No test number is set on COS.' }, 409);
    const site = ask.sites[0], text = campaignText(ask.kind, ask.holiday, ask.answerBy, [{ label: site.label, token: site.token.startsWith('test-') ? site.token : 'test-' + site.token }]);
    try {
      const r = await dialpad('POST', 'sms', '', { from_number: from, to_numbers: [to], text });
      return reply(request, r.ok ? { ok: true, test: { sent: true, last4: to.slice(-4), site: site.label } } : { ok: false, error: `Dialpad answered ${r.status}: ${await said(r)}`.slice(0, 200) });
    } catch { return reply(request, { ok: false, error: 'Dialpad did not answer. The test may still have gone.' }); }
  }
  if (ask.practice) {
    // A practice run: each site's real link goes to the Owner's own test number and to nobody else. No site's people are
    // read, nothing is claimed or logged, and quiet hours do not apply (it is his own phone, as with a test).
    const to = await testNumber();
    if (!to) return reply(request, { ok: false, error: 'No test number is set on COS.' }, 409);
    const sites: CampaignSiteResult[] = [];
    for (const site of ask.sites) {
      try {
        // Who was asked is written first, so a reply that comes back within the second is still matched.
        if (replyOn) await asked({ hash: await hashOf(to), number: to, name: 'Practice (your phone)' }, [site], true);
        const r = await dialpad('POST', 'sms', '', { from_number: from, to_numbers: [to], text: practiceText(ask.kind, ask.holiday, ask.answerBy, site, replyOn) });
        if (!r.ok) return reply(request, { ok: false, error: `Dialpad answered ${r.status}: ${await said(r)}`.slice(0, 200) });
      } catch { return reply(request, { ok: false, error: 'Dialpad did not answer. The practice text may still have gone.' }); }
      sites.push({ id: site.id, label: site.label, unread: false, people: 1, texted: 1, off: 0, failed: 0, waiting: 0 });
    }
    return reply(request, { ok: true, quiet: false, practice: true, sent: sites.length, sites });
  }
  if (quiet()) return reply(request, { ok: true, quiet: true, sent: 0, sites: [] });
  const pad = await numbers();
  if (!pad.ready) return reply(request, { ok: false, error: pad.error || 'Dialpad is not ready.' }, 503);
  if (!pad.numbers.some((n) => n.number === from)) return reply(request, { ok: false, error: 'The office line is not one of the Dialpad numbers that can text.' }, 503);
  const started = Date.now();
  // Everyone on file at each due site, eight sites at a time. A site that cannot be read is tried again next run.
  const people = new Map<string, Person[] | null>(), todo = [...ask.sites];
  await Promise.all(Array.from({ length: 8 }, async () => { for (let s = todo.shift(); s; s = todo.shift()) { try { people.set(s.id, await peopleAt(s.id)); } catch { people.set(s.id, null); } } }));
  // What an earlier run of this same send did to each person, so a text that failed then is not counted as sent now.
  const before: Record<string, string> = await rpc('cos_text_request_states_v1', { p_request: ask.request }).then((j) => j && typeof j === 'object' ? j : {}, () => ({}));
  const done: { sites: CampaignSite[]; state: CampaignState }[] = [];
  let stopped = '', sent = 0;
  for (const q of campaignPeople(ask.sites, people)) {
    const row: { sites: CampaignSite[]; state: CampaignState } = { sites: q.sites, state: 'wait' };
    done.push(row);
    if (stopped || Date.now() - started > CAMPAIGN_MS) continue;
    const first = q.sites[0], name = (first.label + (q.sites.length > 1 ? ` +${q.sites.length - 1} more` : '')).slice(0, 160);
    const claim = await rpc('cos_text_claim_v1', { p_request: ask.request, p_hash: q.person.hash, p_last4: q.person.number.slice(-4), p_site: first.id, p_site_name: name, p_template: 'holiday',
      p_actor: CAMPAIGN_ACTOR, p_name: ('Holiday calendar' + (ask.by ? ', OK by ' + ask.by : '')).slice(0, 80) });
    if (claim !== 'new') { row.state = claim === 'off' ? 'off' : claim === 'already' ? (before[q.person.hash] === 'failed' ? 'failed' : 'already') : 'wait'; if (claim === 'cap') stopped = 'cap'; continue; }
    const finish = (state: string, error: string | null) => rpc('cos_text_finish_v1', { p_request: ask.request, p_hash: q.person.hash, p_state: state, p_error: error }).catch(() => null);
    try {
      // One text per person: to_numbers always holds one number, so nobody lands in a group text.
      // Who was asked is written before the text goes (a reply can come back within the second). A person with one
      // site may answer by text; a person with several gets the links only, and a reply from them goes to the Owner.
      if (replyOn) await asked(q.person, q.sites, false);
      const r = await dialpad('POST', 'sms', '', { from_number: from, to_numbers: [q.person.number], text: campaignText(ask.kind, ask.holiday, ask.answerBy, q.sites, replyProven && q.sites.length === 1) });
      if (r.ok) { row.state = 'sent'; sent += 1; await finish('sent', null); }
      else {
        const error = `Dialpad answered ${r.status}: ${await said(r)}`.slice(0, 200);
        row.state = 'failed'; await finish('failed', error);
        if (r.status === 401 || r.status === 403 || r.status === 429) stopped = error;   // the rest would fail the same way: left waiting, not claimed
      }
    } catch (e) {
      const timeout = /abort|timeout/i.test(String((e as Error).name) + String((e as Error).message));
      row.state = timeout ? 'unknown' : 'failed'; await finish(row.state, timeout ? 'Dialpad did not answer in time. It may still have gone.' : 'Dialpad could not be reached.');
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return reply(request, { ok: true, quiet: false, sent, stopped: stopped || undefined, sites: campaignSites(ask.sites, people, done) });
}

const campaignLine = () => e164(Deno.env.get('COS_TEXT_FROM') ?? '') ?? CAMPAIGN_FROM;
const REPLY_ACTOR = '00000000-0000-4000-8000-0000000c05cb';   // a text reply, for the off-the-list record (no person pressed anything)
const ack = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Saves a text answer the way the answer page does: through holiday-cal's own answer_save, so every rule there holds
 *  (the holiday is still scheduled, the site is still on its list, Watchful is told at once). */
async function saveAnswer(token: string, choice: 'closed' | 'normal', last4: string): Promise<{ ok: true; saved: string } | { ok: false; error: string }> {
  try {
    const r = await fetch(URL_ + '/functions/v1/holiday-cal', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: ANON || SERVICE }, signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ action: 'answer_save', t: token, choice, name: `Text reply (number ending ${last4})`, note: 'Answered by text' }) });
    const j = await r.json().catch(() => null);
    return r.ok && j?.ok === true && j.test !== true ? { ok: true, saved: String(j.saved ?? '').slice(0, 200) } : { ok: false, error: String(j?.error ?? `The holiday calendar answered ${r.status}.`).slice(0, 200) };
  } catch { return { ok: false, error: 'The holiday calendar did not answer. The reply was not saved.' }; }
}

/** One incoming text from Dialpad. Nothing is done unless Dialpad's signature is right and reply reading is on. */
async function inbound(request: Request): Promise<Response> {
  if (request.method !== 'POST') return ack({ error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return ack({ error: 'unavailable' }, 503);
  let raw = '';
  try { raw = (await request.text()).trim(); } catch { return ack({ error: 'unread' }, 400); }
  if (!raw || raw.length > 20000) return ack({ error: 'unread' }, 400);
  if (raw.startsWith('"')) { try { raw = String(JSON.parse(raw)); } catch { /* as sent */ } }
  let secret = '';
  try { const v = await rpc('cos_text_reply_secret_v1', {}); secret = typeof v === 'string' ? v : ''; } catch { return ack({ error: 'unavailable' }, 503); }
  if (!secret) return ack({ error: 'Reply reading is not set up.' }, 503);
  const verified = await verifyEvent(raw, secret);
  const event = readSmsEvent(verified);
  if (!event) return ack({ error: 'Not signed by Dialpad, or not a text.' }, 401);
  // Only a reply sent to the line the holiday texts go from is read. A text to anyone else's Dialpad line is none of
  // COS's business: it is dropped here, unread and unsaved.
  if (event.direction !== 'inbound' || !event.from || !event.lines.includes(campaignLine())) return ack({ ok: true, ignored: true });
  const settings = await rpc('cos_text_reply_settings_v1', {}).catch(() => null);
  if (settings?.enabled !== true) return ack({ ok: true, ignored: true });
  // A separate feature flag keeps existing customer behavior unchanged until reviewed staff intake is deployed.
  const pilotState=await ownerPilotMode().catch(()=>null);
  if(!pilotState)return ack({error:'unavailable'},503);
  const staffEnabled=(pilotState.db||Deno.env.get('COS_STAFF_REPLIES_ENABLED')==='true')&&campaignLine()===CAMPAIGN_FROM;
  const intakeEnabled=pilotState.db||Deno.env.get('COS_STAFF_INTAKE_ENABLED')==='true';
  // Commissioning may temporarily turn on the provider subscription, which must not turn on customer processing.
  // Ignore other numbers before hashing/claiming or reading a customer reply. An unknown owner enrollment is held.
  const pilot=pilotState.active||pilotConfig(settings);
  if(pilot){
    if(!pilotConfig(settings)||!pilotState.active||!staffEnabled||!intakeEnabled)return ack({error:'unavailable'},503);
    const target=await testNumber();
    if(!target)return ack({error:'unavailable'},503);
    if(event.from!==target)return ack({ok:true,ignored:true});
  }
  if(staffEnabled&&(typeof verified?.id==='number'&&!Number.isSafeInteger(verified.id)||String(verified?.id??'')!==event.id||Array.isArray(verified?.to_number)&&verified.to_number.length!==1))return ack({error:'unavailable'},503);
  const staff = await routeStaffReply(event,campaignLine(),staffEnabled,hashOf,
    args=>rpc(intakeEnabled?'cos_staff_reply_claim_v2':'cos_staff_reply_claim_v1',args));
  if(staff==='staff')return ack({ok:true});
  if(staff==='unavailable'||pilot)return ack({error:'unavailable'},503);
  const hash = await hashOf(event.from), last4 = event.from.slice(-4);
  let id: unknown;
  try { id = await rpc('cos_text_reply_claim_v1', { p_event: event.id, p_hash: hash, p_last4: last4, p_line4: event.to ? event.to.slice(-4) : null, p_body: event.text }); } catch { return ack({ error: 'unavailable' }, 503); }
  if (typeof id !== 'number') return ack({ ok: true, seen: true });   // Dialpad sent it before, or one number is flooding
  const finish = (kind: string, a: { person: string; label: string; site: string } | null, choice: string | null, result: string) =>
    rpc('cos_text_reply_finish_v1', { p_id: id, p_kind: kind, p_person: a?.person ?? '', p_label: a?.label ?? '', p_site: a?.site ?? '', p_choice: choice ?? '', p_result: result }).catch(() => null);
  try {
    if (event.text == null) {
      await finish('wordless', null, null, 'Dialpad sent this reply without its words. Make the Dialpad key with Message content export, then turn reply reading off and on.');
      return ack({ ok: true });
    }
    const plan = planReply(event.text, readAsks(await rpc('cos_text_reply_open_v1', { p_hash: hash })));
    if (plan.kind === 'stop') {
      const off = await rpc('cos_text_optout_set_v1', { p_hash: hash, p_last4: last4, p_label: plan.ask?.person ? `${plan.ask.person} \u00b7 ${plan.ask.site}`.slice(0, 120) : 'Replied STOP', p_reason: 'Replied STOP by text', p_on: true, p_actor: REPLY_ACTOR, p_name: 'Text reply' }).catch(() => null);
      await finish(off?.ok ? 'stop' : 'refused', plan.ask, null, off?.ok ? plan.result : 'Asked to stop, but COS could not save it. Take this number off the list by hand.');
    } else if (plan.kind !== 'answer') await finish(plan.kind, plan.ask, null, plan.result);
    else {
      const saved = await saveAnswer(plan.ask.token, plan.choice, last4);
      if (!saved.ok) await finish('refused', plan.ask, plan.choice, `Not saved: ${saved.error}`);
      else {
        await finish('answer', plan.ask, plan.choice, saved.saved);
        // One text back, so the person sees what COS understood. Never to a number that is off the list.
        const off = await rpc('cos_text_optouts_v1', {}).then((l) => Array.isArray(l) && l.some((o) => o?.hash === hash), () => true);
        if (!off) {
          const line = campaignLine();
          const sent = await dialpad('POST', 'sms', '', { from_number: line, to_numbers: [event.from], text: confirmText({ site: plan.ask.site, holiday: plan.ask.holiday, answerBy: plan.ask.answerBy }, plan.choice, saved.saved) }).then((r) => r.ok, () => false);
          await rpc('cos_text_reply_confirm_v1', { p_id: id, p_confirm: sent ? 'sent' : 'failed' }).catch(() => null);
        }
      }
    }
  } catch { await finish('refused', null, null, 'COS could not finish reading this reply. Read it and handle it by hand.'); }
  return ack({ ok: true });
}

/** Removes the webhook and subscription COS made at Dialpad, if any. A failure is not fatal: a later turn-on replaces them. */
async function dropHook(settings: { webhook_id?: unknown; subscription_id?: unknown } | null): Promise<void> {
  const sub = typeof settings?.subscription_id === 'string' && /^\d{1,24}$/.test(settings.subscription_id) ? settings.subscription_id : '';
  const hook = typeof settings?.webhook_id === 'string' && /^\d{1,24}$/.test(settings.webhook_id) ? settings.webhook_id : '';
  if (sub) await dialpad('DELETE', 'subscriptions/sms/' + sub).then((r) => r.body?.cancel(), () => null);
  if (hook) await dialpad('DELETE', 'webhooks/' + hook).then((r) => r.body?.cancel(), () => null);
}
/** Locate the exact Dialpad office-line target; never substitute the company-wide target in owner-only mode. */
async function replyLineTarget():Promise<{type:string;id:string}|null>{
  try {
    for(let page=0,cursor='';page<6;page+=1){
      const r=await dialpad('GET','numbers','?limit=200'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
      if(!r.ok)break;
      const text=await r.text(),target=lineTarget(text,campaignLine());
      if(target)return target;
      cursor=/"cursor"\s*:\s*"([^"]{1,400})"/.exec(text)?.[1]??'';
      if(!cursor)break;
    }
  }catch{}
  return null;
}
/** Read-only complete discovery; preserve fail-closed behavior and expose only safe reason codes. */
type ReplyHookDiscovery = {ok:true}|{ok:false;reason:string};
async function noExistingReplyHook():Promise<ReplyHookDiscovery>{
  try{
    const expected=URL_+'/functions/v1/cos-text-blast/inbound';
    const seen=new Set<string>();
    for(let page=0,cursor='';page<6;page+=1){
      const r=await dialpad('GET','webhooks',cursor?'?cursor='+encodeURIComponent(cursor):'');
      if(!r.ok)return {ok:false,reason:'Dialpad webhook list returned HTTP '+r.status};
      let data:unknown;
      try{data=await r.json()}catch{return {ok:false,reason:'Dialpad webhook list was not JSON'}}
      if(!data||typeof data!=='object'||Array.isArray(data))return {ok:false,reason:'Dialpad webhook list has an invalid envelope'};
      const d=data as {items?:unknown;cursor?:unknown};
      if(!(Array.isArray(d.items)||d.items===null))return {ok:false,reason:'Dialpad webhook list has no valid items field'};
      for(const hook of d.items??[]){
        if(!hook||typeof hook!=='object'||typeof hook.hook_url!=='string'||!hook.hook_url.trim())return {ok:false,reason:'Dialpad webhook list contains an unidentifiable callback'};
        if(hook.hook_url.replace(/\/+$/,'')===expected.replace(/\/+$/,''))return {ok:false,reason:'An existing exact COS callback was found'};
      }
      if(d.cursor===null||d.cursor==='')return {ok:true};
      if(typeof d.cursor!=='string')return {ok:false,reason:'Dialpad webhook list is missing a valid pagination terminator'};
      if(seen.has(d.cursor)||d.cursor===cursor)return {ok:false,reason:'Dialpad webhook list repeated a pagination cursor'};
      seen.add(d.cursor);cursor=d.cursor;
    }
    return {ok:false,reason:'Dialpad webhook listing exceeded the safe page limit'};
  }catch{return {ok:false,reason:'Dialpad webhook list request failed'}}
}
/** Existing reply setup; owner-only commissioning refuses an existing subscription or a company-wide fallback. */
async function repliesOn(name:string,actor:string):Promise<{ok:true}|{ok:false;error:string}>{
  if(!dialpadKey())return {ok:false,error:'The Dialpad key is not on COS yet.'};
  if(!URL_.startsWith('https://'))return {ok:false,error:'COS has no public address for Dialpad to post to.'};
  const settings=await rpc('cos_text_reply_settings_v1',{}).catch(()=>null);
  const pilotState=await ownerPilotMode().catch(()=>null);
  if(!pilotState)return {ok:false,error:'Owner-only configuration could not be verified. No subscription changed.'};
  const pilot=pilotState.active;
  let target:{type:string;id:string}|null=null;
  if(pilot){
    if((!pilotState.db&&(Deno.env.get('COS_STAFF_REPLIES_ENABLED')!=='true'||Deno.env.get('COS_STAFF_INTAKE_ENABLED')!=='true'))||campaignLine()!==CAMPAIGN_FROM)
      return {ok:false,error:'Owner-only commissioning flags and exact office line are required.'};
    if(settings?.enabled!==false||settings.webhook_id!=null||settings.subscription_id!=null)
      return {ok:false,error:'Existing reply configuration cannot be changed by this pilot.'};
    const number=await testNumber();
    if(!number||await rpc('cos_staff_owner_test_ready_v1',{p_actor:actor,p_phone:number,p_hash:await hashOf(number)}).catch(()=>false)!==true)
      return {ok:false,error:'Only the independently verified and enrolled owner test number may commission replies.'};
    target=await replyLineTarget();
    if(!target)return {ok:false,error:'Exact Dialpad office-line target could not be verified. No subscription created.'};
    const discovery=await noExistingReplyHook();
    if(!discovery.ok)return {ok:false,error:discovery.reason+'. No new subscription created.'};
  }else {
    if(pilotConfig(settings))return {ok:false,error:'Turn off the prior Owner test subscription before enabling normal customer replies.'};
    await dropHook(settings);
  }
  const secret=[...crypto.getRandomValues(new Uint8Array(32))].map(b=>b.toString(16).padStart(2,'0')).join('');
  const hook=await dialpad('POST','webhooks','',{hook_url:URL_+'/functions/v1/cos-text-blast/inbound',secret});
  if(!hook.ok)return {ok:false,error:`Dialpad answered ${hook.status} when asked for the webhook: ${await said(hook)}`.slice(0,220)};
  const hookId=dialpadId(await hook.text());
  if(!hookId)return {ok:false,error:'Dialpad made the webhook but did not say its id. Review provider configuration before retrying.'};
  if(!pilot)target=await replyLineTarget();
  const sub = await dialpad('POST', 'subscriptions/sms', '', `{"direction":"inbound","enabled":true,"endpoint_id":${hookId}${target ? `,"target_type":"${target.type}","target_id":${target.id}` : ''}}`);
  const subBody = sub.ok ? await sub.text() : '', subId = dialpadId(subBody);
  if (!sub.ok || !subId) {
    const why = sub.ok ? 'did not say the subscription\u2019s id' : `answered ${sub.status}: ${await said(sub)}`;
    await dropHook({ webhook_id: hookId });
    return { ok: false, error: `Dialpad ${why}. Reply reading is still off.`.slice(0, 220) };
  }
  const set = await rpc('cos_text_reply_settings_set_v1', { p_enabled: true, p_webhook: hookId, p_subscription: subId, p_secret: secret, p_name: pilot ? (PILOT_MARK+name).slice(0,80) : name }).catch(() => null);
  if (set?.ok !== true) { await dropHook({ webhook_id: hookId, subscription_id: subId }); return { ok: false, error: 'COS could not save the setting. Reply reading is still off.' }; }
  return { ok: true };
}

Deno.serve(async (request) => {
  // Dialpad's incoming-text events: no sign-in, the signature is the key.
  if (new URL(request.url).pathname.replace(/\/+$/, '').endsWith('/inbound')) return await inbound(request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(request) });
  if (request.method !== 'POST') return reply(request, { error: 'Use POST.' }, 405);
  if (!URL_ || !SERVICE) return reply(request, { error: 'Texting is unavailable.' }, 503);
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  // The Holiday calendar's call carries the camera cron secret and no sign-in, so it is told apart before the sign-in check.
  const fromCalendar = request.headers.has('x-camera-cron-secret');
  if (!fromCalendar && (!token || token.length > 8192)) return reply(request, { error: 'Sign in to COS to continue.' }, 401);
  let body: unknown;
  try { body = await request.json(); } catch { return reply(request, { error: 'The request could not be read.' }, 400); }
  const ask = readRequest(body);
  if (!ask) return reply(request, { error: 'The request could not be read.' }, 400);
  if (fromCalendar && ask.action !== 'campaign') return reply(request, { error: 'Sign in to COS to continue.' }, 401);
  if (ask.action === 'campaign') {
    // The Holiday calendar's own call. The secret is checked before anything is read or sent.
    const secret = request.headers.get('x-camera-cron-secret') ?? '';
    let known = false;
    try { known = !!secret && secret.length <= 200 && await rpc('verify_camera_health_cron_secret', { candidate: secret }) === true; } catch { return reply(request, { error: 'The caller could not be checked.' }, 503); }
    if (!known) return reply(request, { error: 'Holiday texts are sent by the Holiday calendar only.' }, 403);
    try { return await campaign(request, ask); } catch { return reply(request, { error: 'The holiday texts could not finish. Nothing more was sent.' }, 503); }
  }
  let profile: Profile | null = null;
  try { profile = await profileOf(token); } catch { return reply(request, { error: 'Your sign-in could not be checked.' }, 503); }
  if (!allowed(profile)) return reply(request, { error: 'Texting customers is for the Owner.' }, 403);
  const who = { p_actor: profile!.id, p_name: profile!.name || 'COS Owner' };

  try {
    if (ask.action === 'setup') {
      const [pad, list, off, recent, mine, stages] = await Promise.all([
        numbers(), sites().then((s) => ({ sites: s }), (e) => ({ error: String((e as Error).message).slice(0, 120) })),
        rpc('cos_text_optouts_v1', {}), rpc('cos_text_recent_v1', {}), testNumber(), rpc('cos_text_stages_summary_v1', {}).catch(() => null)]);
      // What customers texted back (null until the reply tables exist: the screen then shows nothing about replies).
      const replies = await rpc('cos_text_replies_v1', {}).catch(() => null);
      return reply(request, { ok: true, dialpad: pad, sites: 'sites' in list ? list.sites : null, sitesError: 'error' in list ? list.error : undefined,
        templates: TEMPLATES, optouts: off, recent, quiet: quiet(), limits: { texts: MAX_TEXTS }, test: mine ? { last4: mine.slice(-4) } : null, stages, replies });
    }

    // Diagnostic only: no commissioning, no database writes, and no send or provider mutation.
    if (ask.action === 'reply_provider_diagnostic') {
      if (!dialpadKey()) return reply(request, { error: 'Dialpad is not configured.' }, 503);
      const expected = URL_ + '/functions/v1/cos-text-blast/inbound';
      const target = campaignLine() === CAMPAIGN_FROM ? await replyLineTarget() : null;
      const get = (path: 'webhooks' | 'subscriptions/sms', query: string) => dialpad('GET', path, query);
      const [webhooks, subscriptions] = await Promise.all([
        providerListDiagnostic(get, 'webhooks', expected, null),
        providerListDiagnostic(get, 'subscriptions/sms', expected, target)
      ]);
      return reply(request, { ok: true, diagnosticOnly: true, exactOfficeTargetVerified: !!target, webhooks, subscriptions });
    }
    if (ask.action === 'replies') return reply(request, { ok: true, replies: await rpc('cos_text_replies_v1', {}) });
    if (ask.action === 'reply_done') {
      const done = await rpc('cos_text_reply_handle_v1', { p_id: ask.id, p_name: who.p_name });
      return reply(request, { ok: true, done: done === true, replies: await rpc('cos_text_replies_v1', {}) });
    }
    if (ask.action === 'replies_on') {
      const on = await repliesOn(who.p_name,who.p_actor);
      return on.ok ? reply(request, { ok: true, replies: await rpc('cos_text_replies_v1', {}) }) : reply(request, { error: on.error }, 409);
    }
    if (ask.action === 'replies_off') {
      await dropHook(await rpc('cos_text_reply_settings_v1', {}).catch(() => null));
      const set = await rpc('cos_text_reply_settings_set_v1', { p_enabled: false, p_webhook: null, p_subscription: null, p_secret: null, p_name: who.p_name });
      return set?.ok === true ? reply(request, { ok: true, replies: await rpc('cos_text_replies_v1', {}) }) : reply(request, { error: 'That could not be saved.' }, 409);
    }

    if (ask.action === 'contacts') {
      const off = new Set<string>((await rpc('cos_text_optouts_v1', {}) as { hash: string }[]).map((o) => o.hash));
      const out: Record<string, { name: string; phone: string; last4: string; hash: string; off: boolean; source: Source }[]> = {};
      await Promise.all(ask.sites.map(async (id) => {
        try { out[id] = (await peopleAt(id)).map((p) => ({ name: p.name, phone: p.number ? pretty(p.number) : '', last4: p.number.slice(-4), hash: p.hash, off: !!p.hash && off.has(p.hash), source: p.source })); }
        catch { /* left out: the screen says the people at that site could not be read */ }
      }));
      return reply(request, { ok: true, contacts: out });
    }

    if (ask.action === 'optout') {
      const hash = ask.hash || await hashOf(ask.phone);
      const result = await rpc('cos_text_optout_set_v1', { p_hash: hash, p_last4: ask.last4, p_label: ask.label, p_reason: ask.reason, p_on: ask.on, ...who });
      return result?.ok ? reply(request, { ok: true, hash, off: ask.on, optouts: await rpc('cos_text_optouts_v1', {}) }) : reply(request, { error: 'That could not be saved.' }, 409);
    }

    if (ask.action === 'test') {
      const to = await testNumber();
      if (!to) return reply(request, { error: 'No test number is set on COS.' }, 409);
      const wrong = textProblem(ask.text);
      if (wrong) return reply(request, { error: wrong }, 400);
      if (Date.now() - lastTest < 15_000) return reply(request, { error: 'A test just went. Wait a few seconds.' }, 429);
      const pad = await numbers();
      if (!pad.ready) return reply(request, { error: pad.error || 'Dialpad is not ready.' }, 503);
      if (!pad.numbers.some((n) => n.number === ask.from)) return reply(request, { error: 'That sending number is not one of your Dialpad numbers.' }, 400);
      lastTest = Date.now();
      try {
        const r = await dialpad('POST', 'sms', '', { from_number: ask.from, to_numbers: [to], text: finalText(ask.text, 'your site') });
        if (r.ok) return reply(request, { ok: true, test: { state: 'sent', last4: to.slice(-4) } });
        const said = (await r.text().catch(() => '')).replace(/\+?\d[\d\s().-]{8,}\d/g, '[number]').replace(/\s+/g, ' ').slice(0, 140);
        return reply(request, { ok: true, test: { state: 'failed', last4: to.slice(-4), error: `Dialpad answered ${r.status}${said ? ': ' + said : ''}` } });
      } catch { return reply(request, { ok: true, test: { state: 'failed', last4: to.slice(-4), error: 'Dialpad did not answer. It may still have gone.' } }); }
    }

    // send
    const problem = textProblem(ask.text);
    if (problem) return reply(request, { error: problem }, 400);
    if (quiet()) return reply(request, { error: 'Texts go out 8 AM to 9 PM Central only. Nothing was sent.' }, 409);
    const pad = await numbers();
    if (!pad.ready) return reply(request, { error: pad.error || 'Dialpad is not ready.' }, 503);
    if (!pad.numbers.some((n) => n.number === ask.from)) return reply(request, { error: 'That sending number is not one of your Dialpad numbers.' }, 400);
    const names = new Map((await sites()).map((s) => [s.id, s.name]));
    type Row = { site: string; siteName: string; name: string; last4: string; state: string; error?: string };
    const rows: Row[] = [], seen = new Set<string>(), queue: { site: string; siteName: string; person: Person }[] = [];
    for (const pick of ask.picks) {
      const siteName = names.get(pick.site);
      if (!siteName) { rows.push({ site: pick.site, siteName: '', name: '', last4: '', state: 'failed', error: 'Watchful no longer lists that site.' }); continue; }
      let people: Person[];
      try { people = await peopleAt(pick.site); } catch { rows.push({ site: pick.site, siteName, name: '', last4: '', state: 'failed', error: 'The people at this site could not be read.' }); continue; }
      for (const h of pick.hashes) {
        const person = people.find((p) => p.hash === h);
        if (!person) { rows.push({ site: pick.site, siteName, name: '', last4: '', state: 'failed', error: 'That person is no longer on file for this site.' }); continue; }
        if (seen.has(h)) continue;   // one text per person, however many sites they are on
        seen.add(h); queue.push({ site: pick.site, siteName, person });
      }
    }
    if (queue.length > MAX_TEXTS) return reply(request, { error: `That is ${queue.length} texts. Send ${MAX_TEXTS} or fewer at a time.` }, 400);
    const started = Date.now();
    let stopped = '';
    for (const q of queue) {
      const row: Row = { site: q.site, siteName: q.siteName, name: q.person.name, last4: q.person.number.slice(-4), state: 'failed' };
      rows.push(row);
      if (stopped) { row.error = stopped; continue; }
      if (Date.now() - started > 100_000) { row.error = 'Out of time. Send the rest again.'; continue; }
      const claim = await rpc('cos_text_claim_v1', { p_request: ask.request, p_hash: q.person.hash, p_last4: row.last4, p_site: q.site, p_site_name: q.siteName, p_template: ask.template, ...who });
      if (claim !== 'new') { row.state = ['off', 'already', 'recent', 'cap'].includes(claim) ? claim : 'failed'; continue; }
      const finish = (state: string, error: string | null) => rpc('cos_text_finish_v1', { p_request: ask.request, p_hash: q.person.hash, p_state: state, p_error: error }).catch(() => null);
      try {
        // One text per person: to_numbers always holds one number, so nobody lands in a group text.
        const r = await dialpad('POST', 'sms', '', { from_number: ask.from, to_numbers: [q.person.number], text: finalText(ask.text, q.siteName) });
        if (r.ok) { row.state = 'sent'; await finish('sent', null); }
        else {
          const said = (await r.text().catch(() => '')).replace(/\+?\d[\d\s().-]{8,}\d/g, '[number]').replace(/\s+/g, ' ').slice(0, 140);
          row.error = `Dialpad answered ${r.status}${said ? ': ' + said : ''}`; await finish('failed', row.error);
          if (r.status === 401 || r.status === 403 || r.status === 429) stopped = 'Not tried: Dialpad refused the one before it.';   // the rest would fail the same way
        }
      } catch (e) {
        // A timeout after Dialpad took it may still have delivered: held as unknown, and the ten-minute guard stops a blind retry.
        const timeout = /abort|timeout/i.test(String((e as Error).name) + String((e as Error).message));
        row.state = timeout ? 'unknown' : 'failed'; row.error = timeout ? 'Dialpad did not answer in time. It may still have gone.' : 'Dialpad could not be reached.';
        await finish(row.state, row.error);
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    return reply(request, { ok: true, results: rows, recent: await rpc('cos_text_recent_v1', {}).catch(() => null) });
  } catch {
    return reply(request, { error: 'Texting could not finish that. Try again.' }, 503);
  }
});
