/** Pure rules for cos-text-blast, kept apart so they can be tested without a server. */
export type Profile = { id: string; name: string; role: string; active: boolean };
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HASH = /^[0-9a-f]{64}$/;
export const MAX_SITES = 25, MAX_TEXTS = 40, TEXT_MAX = 320, CONTACTS_PER_SITE = 12;

/** Texting customers is the Owner's alone. */
export const allowed = (p: Profile | null) => !!p && p.active && p.role === 'owner';

export type TemplateKey = 'holiday' | 'unit_down' | 'tech_on_way' | 'custom';
/** {site} is filled with the Watchful site name. Words in [SQUARE BRACKETS] must be replaced before sending. */
export const TEMPLATES: { key: TemplateKey; label: string; text: string }[] = [
  { key: 'holiday', label: 'Holiday', text: 'Cameras Onsite: our office is closed [DATES] for the holiday. Monitoring at {site} is not affected.' },
  { key: 'unit_down', label: 'Unit down', text: 'Cameras Onsite: a camera unit at {site} is offline. We are working on it and will update you.' },
  { key: 'tech_on_way', label: 'Tech on the way', text: 'Cameras Onsite: a technician is on the way to {site} today.' },
  { key: 'custom', label: 'My own words', text: '' },
];
const STOP = ' Reply STOP to opt out.';
const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The text one site's people get: the site name filled in, and the opt-out line always on the end. */
export function finalText(text: string, site: string): string {
  const body = clean(text.split('{site}').join(clean(site) || 'your site'));
  return /\bSTOP\b/.test(body) ? body : body + STOP;
}
/** Why a message cannot go, or '' when it can. */
export function textProblem(text: string): string {
  const t = clean(text);
  if (t.length < 10) return 'Write the message first.';
  if (/\[[^\]]*\]/.test(t)) return 'Replace the words in [BRACKETS] first.';
  if (/\{(?!site\})[^}]*\}/.test(t)) return 'Only {site} can be used as a fill-in.';
  if (finalText(t, 'A site name of ordinary length here').length > TEXT_MAX) return `Keep it under ${TEXT_MAX} characters with the site name and the opt-out line.`;
  return '';
}

/** A US number a text can reach, as +1XXXXXXXXXX, or null (extensions and short numbers cannot be texted). */
export function e164(raw: string): string | null {
  const s = String(raw ?? '');
  if (/(ext|x)\.?\s*\d/i.test(s)) return null;
  let d = s.replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  if (d.length !== 10 || /^[01]/.test(d) || /^.{3}[01]/.test(d)) return null;
  return '+1' + d;
}
export const pretty = (n: string) => n.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');

/** Texts go out 8 AM to 9 PM Central only. */
export function quiet(now: Date = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(now));
  return hour < 8 || hour >= 21;
}

/** Everyone Watchful lists for a site, read defensively (the field names differ between Watchful screens). */
// deno-lint-ignore no-explicit-any
export function siteContacts(j: any): { name: string; phone: string }[] {
  const rows = Array.isArray(j?.rows) ? j.rows : Array.isArray(j?.contacts) ? j.contacts : Array.isArray(j) ? j : [];
  const out: { name: string; phone: string }[] = [];
  for (const r of rows) {
    const name = clean(String([r?.firstName, r?.lastName].filter((v) => typeof v === 'string' && v.trim()).join(' ') || r?.name || r?.fullName || r?.contactName || '')).slice(0, 60);
    const phone = clean(String(r?.mobile ?? r?.mobileNumber ?? r?.phoneNumber ?? r?.phone ?? '')).slice(0, 30);
    if (name || phone) out.push({ name, phone });
    if (out.length === CONTACTS_PER_SITE) break;
  }
  return out;
}

/** The people the Stages call list keeps for a site (Tech Check cos_text_stages_people_v1), read defensively. */
// deno-lint-ignore no-explicit-any
export function stagesContacts(j: any): { name: string; phone: string }[] {
  const out: { name: string; phone: string }[] = [];
  for (const r of Array.isArray(j) ? j : []) {
    const name = clean(String(r?.name ?? '')).slice(0, 60), phone = clean(String(r?.number ?? '')).slice(0, 30);
    if (phone) out.push({ name, phone });
    if (out.length === CONTACTS_PER_SITE) break;
  }
  return out;
}
export type Source = 'Watchful' | 'Stages';
/** One list for a site: Watchful's people first, then the Stages people whose number Watchful does not already list.
 *  A person with no number a text can reach is kept (the screen says so), with number ''. */
export function mergeContacts(watchful: { name: string; phone: string }[], stages: { name: string; phone: string }[]): { name: string; number: string; source: Source }[] {
  const out: { name: string; number: string; source: Source }[] = [];
  const add = (rows: { name: string; phone: string }[], source: Source) => {
    for (const c of rows) {
      const number = e164(c.phone) ?? '';
      if (number && out.some((p) => p.number === number)) continue;
      if (!number && source === 'Stages') continue;
      out.push({ name: c.name, number, source });
    }
  };
  add(watchful, 'Watchful'); add(stages, 'Stages');
  return out;
}

// ---- Holiday campaign by text (James Martin, 23 Dec 2026: "I wanna do SMS blasts instead of emails for the holidays
// like we're doing now, but I wanna campaign the same way we're doing emails right now"). The Holiday calendar
// (holiday-cal) decides which sites are due and calls here with the camera cron secret; a browser cannot. This side
// reads who is on file at each site and sends each person ONE text, with the private answer link of each of their sites.
export const OFFICE = '(281) 517-7600', CAMPAIGN_FROM = '+12815177600', CAMPAIGN_TEXT_MAX = 1400, CAMPAIGN_SITES = 200;
export const ANSWER_PAGE = 'https://cypressriveroasis2023-sudo.github.io/neon-oasis-game/tech-checks/holiday.html';
export type CampaignKind = 'form' | 'reminder';
export type CampaignSite = { id: string; label: string; token: string };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2027-05-26" as "Wed May 26". */
export function dayWords(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${DOW[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()]} ${MON[+m[2] - 1]} ${+m[3]}` : '';
}
// Plain keyboard characters only: one long dash in a site name would split the whole text into short pieces.
const plain = (s: string) => clean(String(s ?? '').replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^\x20-\x7e]/g, ''));
export const answerLink = (token: string) => `${ANSWER_PAGE}?t=${encodeURIComponent(token)}`;

/** The one text a person gets: the answer link of their site, or of each of their sites. A link is followed by a
 *  space, never a full stop, so a phone opens the right page. The opt-out line is always on the end. */
export function campaignText(kind: CampaignKind, holiday: string, answerBy: string, sites: { label: string; token: string }[], reply = false): string {
  const what = plain(holiday) || 'holiday', by = dayWords(answerBy), due = by ? ` by ${by}` : '';
  const tail = ` No answer means no change. Questions: ${OFFICE}.` + STOP;
  if (sites.length === 1) {
    const name = plain(sites[0].label) || 'your site';
    // With reply reading on, a person with one site can answer by texting back. The link stays, for other times.
    if (reply) return (kind === 'reminder' ? `Cameras Onsite reminder: we still need your ${what} camera monitoring choice for ${name}${due}. `
      : `Cameras Onsite: please choose ${what} camera monitoring for ${name}${due}. `) + REPLY_HOW + ' For other times: ' + answerLink(sites[0].token) + tail;
    return (kind === 'reminder' ? `Cameras Onsite reminder: we still need your ${what} camera monitoring choice for ${name}${due}: `
      : `Cameras Onsite: please choose ${what} camera monitoring for ${name}${due}: `) + answerLink(sites[0].token) + tail;
  }
  const head = kind === 'reminder' ? `Cameras Onsite reminder: we still need your ${what} camera monitoring choice for each of these sites${due}.`
    : `Cameras Onsite: please choose ${what} camera monitoring for each of your sites${due}.`;
  let body = '', told = 0;
  for (const s of sites) {
    const next = ` ${plain(s.label) || 'Site'}: ${answerLink(s.token)}`, rest = sites.length - told - 1;
    const more = rest > 0 ? ` Call us about your other ${rest} site${rest === 1 ? '' : 's'}.` : '';
    if (told > 0 && (head + body + next + more + tail).length > CAMPAIGN_TEXT_MAX) break;
    body += next; told += 1;
  }
  const rest = sites.length - told;
  return head + body + (rest > 0 ? ` Call us about your other ${rest} site${rest === 1 ? '' : 's'}.` : '') + tail;
}

/** Who gets a text, from everyone on file at the due sites: one entry per number, with every due site that lists it. */
export function campaignPeople<P extends { number: string; hash: string }>(sites: CampaignSite[], people: Map<string, P[] | null>): { person: P; sites: CampaignSite[] }[] {
  const out: { person: P; sites: CampaignSite[] }[] = [];
  for (const site of sites) for (const p of people.get(site.id) ?? []) {
    if (!p.number || !p.hash) continue;
    const have = out.find((x) => x.person.hash === p.hash);
    if (have) { if (!have.sites.some((s) => s.id === site.id)) have.sites.push(site); } else out.push({ person: p, sites: [site] });
  }
  return out;
}
/** A practice run (James Martin, 24 Dec 2026: a practice "on you only": one test site, his phone, the lab unit). The
 *  same words a customer would get, marked PRACTICE, with the site's real link so the answer drives the whole loop. */
export const PRACTICE_SITES = 2;
export const practiceText = (kind: CampaignKind, holiday: string, answerBy: string, site: { label: string; token: string }, reply = false) =>
  ('PRACTICE. ' + campaignText(kind, holiday, answerBy, [site], reply)).slice(0, CAMPAIGN_TEXT_MAX);
export type CampaignState = 'sent' | 'unknown' | 'already' | 'failed' | 'off' | 'wait';
export type CampaignSiteResult = { id: string; label: string; unread: boolean; people: number; texted: number; off: number; failed: number; waiting: number };
/** What happened at each site. texted counts a text that went, may have gone, or went in an earlier run of this send. */
export function campaignSites(sites: CampaignSite[], people: Map<string, unknown[] | null>, done: { sites: CampaignSite[]; state: CampaignState }[]): CampaignSiteResult[] {
  return sites.map((s) => {
    const mine = done.filter((d) => d.sites.some((x) => x.id === s.id)), n = (...st: CampaignState[]) => mine.filter((d) => st.includes(d.state)).length;
    return { id: s.id, label: s.label, unread: people.get(s.id) == null, people: mine.length, texted: n('sent', 'unknown', 'already'), off: n('off'), failed: n('failed'), waiting: n('wait') };
  });
}

export type Pick = { site: string; hashes: string[] };
export type Ask =
  | { action: 'campaign'; kind: CampaignKind; holiday: string; answerBy: string; request: string; by: string; test: boolean; practice: boolean; sites: CampaignSite[]; label: string }
  | { action: 'replies' }
  | { action: 'reply_done'; id: number }
  | { action: 'replies_on' }
  | { action: 'reply_provider_diagnostic' }
  | { action: 'replies_off' }
  | { action: 'setup' }
  | { action: 'contacts'; sites: string[] }
  | { action: 'send'; request: string; from: string; template: TemplateKey; text: string; picks: Pick[] }
  | { action: 'test'; from: string; text: string }
  | { action: 'optout'; on: boolean; hash: string; last4: string; phone: string; label: string; reason: string };

const line = (v: unknown, max: number) => typeof v === 'string' ? clean(v).slice(0, max) : '';
export function readRequest(body: unknown): Ask | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (b.action === 'setup') return { action: 'setup' };
  if (b.action === 'campaign') {
    const kind = b.kind === 'form' || b.kind === 'reminder' ? b.kind : null, holiday = line(b.holiday, 60), answerBy = typeof b.answer_by === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.answer_by) ? b.answer_by : '';
    if (!kind || holiday.length < 2 || !answerBy || typeof b.request !== 'string' || !UUID.test(b.request) || !Array.isArray(b.sites)) return null;
    const sites: CampaignSite[] = [];
    for (const x of b.sites) {
      const r = x as Record<string, unknown>;
      // A site is its Watchful id, its name and its private answer token: never a phone number, a link or the words.
      if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !UUID.test(r.id) || typeof r.token !== 'string' || !/^(test-)?[A-Za-z0-9_-]{20,64}$/.test(r.token)) return null;
      const label = line(r.label, 160), id = r.id.toLowerCase();
      if (!label) return null;
      if (!sites.some((s) => s.id === id)) sites.push({ id, label, token: r.token });
    }
    if (!sites.length || sites.length > CAMPAIGN_SITES) return null;
    // A practice run texts the Owner's own test number only, with each site's real link: never a test link, never both.
    const practice = b.practice === true;
    if (practice && (b.test === true || sites.length > PRACTICE_SITES || sites.some((s) => s.token.startsWith('test-')))) return null;
    // The holiday's own label, so a text back can be matched to it. Without one nobody is told they can reply.
    const label = typeof b.label === 'string' && /^[a-z0-9_]{3,60}$/.test(b.label) ? b.label : '';
    return { action: 'campaign', kind, holiday, answerBy, request: b.request.toLowerCase(), by: line(b.by, 80), test: b.test === true, practice, sites, label };
  }
  if (b.action === 'reply_provider_diagnostic') return Object.keys(b).length === 1 ? { action: b.action } : null;
  if (b.action === 'replies' || b.action === 'replies_on' || b.action === 'replies_off') return { action: b.action };
  if (b.action === 'reply_done') return typeof b.id === 'number' && Number.isSafeInteger(b.id) && b.id > 0 ? { action: 'reply_done', id: b.id } : null;
  if (b.action === 'contacts') {
    const sites = Array.isArray(b.sites) ? [...new Set(b.sites.filter((s): s is string => typeof s === 'string' && UUID.test(s)))] : [];
    return sites.length && sites.length <= MAX_SITES ? { action: 'contacts', sites } : null;
  }
  if (b.action === 'send') {
    const template = TEMPLATES.find((t) => t.key === b.template)?.key;
    const from = typeof b.from === 'string' ? e164(b.from) : null;
    if (!template || !from || typeof b.request !== 'string' || !UUID.test(b.request) || typeof b.text !== 'string' || !Array.isArray(b.picks)) return null;
    const picks: Pick[] = [];
    for (const p of b.picks) {
      if (!p || typeof p !== 'object' || typeof (p as Pick).site !== 'string' || !UUID.test((p as Pick).site) || !Array.isArray((p as Pick).hashes)) return null;
      const hashes = [...new Set((p as Pick).hashes.filter((h): h is string => typeof h === 'string' && HASH.test(h)))];
      if (hashes.length && !picks.some((x) => x.site === (p as Pick).site)) picks.push({ site: (p as Pick).site, hashes });
    }
    if (!picks.length || picks.length > MAX_SITES) return null;
    return { action: 'send', request: b.request.toLowerCase(), from, template, text: clean(b.text).slice(0, 600), picks };
  }
  // A test goes to the Owner's own test number, which only the server knows: the request cannot name a number.
  if (b.action === 'test') {
    const from = typeof b.from === 'string' ? e164(b.from) : null;
    return from && typeof b.text === 'string' ? { action: 'test', from, text: clean(b.text).slice(0, 600) } : null;
  }
  if (b.action === 'optout' && typeof b.on === 'boolean') {
    const hash = typeof b.hash === 'string' && HASH.test(b.hash) ? b.hash : '', phone = typeof b.phone === 'string' ? (e164(b.phone) ?? '') : '';
    const last4 = phone ? phone.slice(-4) : typeof b.last4 === 'string' && /^\d{4}$/.test(b.last4) ? b.last4 : '';
    if ((!hash && !phone) || (hash && phone) || !last4) return null;
    return { action: 'optout', on: b.on, hash, last4, phone, label: line(b.label, 120), reason: line(b.reason, 200) };
  }
  return null;
}

/** Dialpad's numbers that are assigned to a person or a group, so a text can go from them. */
// deno-lint-ignore no-explicit-any
export function sendingNumbers(items: any[]): { number: string; label: string }[] {
  const out: { number: string; label: string }[] = [];
  for (const i of Array.isArray(items) ? items : []) {
    const number = e164(String(i?.number ?? '')), kind = String(i?.target_type ?? '');
    if (!number || !['user', 'office', 'department', 'callcenter'].includes(kind) || out.some((o) => o.number === number)) continue;
    out.push({ number, label: `${pretty(number)} (${kind === 'user' ? 'a person\u2019s line' : kind === 'callcenter' ? 'call center' : kind})` });
  }
  return out.sort((a, b) => a.number.localeCompare(b.number)).slice(0, 60);
}

// ---- Text replies (James Martin, 24 Dec 2026: "you can get it to work with cos so that it reads it and then updates
// the schedules on cameras and accounts when they reply on or before the due date"). Pure: what a reply says, whether it
// is in time, what Dialpad's event holds, and whether Dialpad really sent it.

/** How a person with one site answers by text. The same two choices the answer page saves without asking for times. */
export const REPLY_HOW = 'Reply 1 if you will be CLOSED (24-hour monitoring) or 2 for NO CHANGE.';
export type ReplyMeaning = 'closed' | 'normal' | 'stop' | 'start' | 'unclear';
const STOP_WORDS = new Set(['stop', 'stopall', 'stop all', 'unsubscribe', 'cancel', 'end', 'quit', 'remove', 'remove me', 'opt out', 'optout', 'wrong number']);
const CLOSED_WORDS = new Set(['1', 'one', 'closed', 'close', 'we are closed', 'were closed', 'we will be closed', 'well be closed', 'closed 1', '1 closed', 'option 1']);
const NORMAL_WORDS = new Set(['2', 'two', 'no change', 'nochange', 'open', 'we are open', 'were open', 'we will be open', 'well be open', 'normal', 'no change 2', '2 no change', 'option 2']);
/** What a reply means. Only a whole message that is one of the known answers counts: "1 but only Friday" is unclear and
 *  goes to the Owner, because a wrong guess would switch a site's cameras. */
export function readReply(text: string): ReplyMeaning {
  let t = String(text ?? '').toLowerCase().replace(/[\u2018\u2019']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return 'unclear';
  if (STOP_WORDS.has(t) || /^stop\b/.test(t) || /\b(take me off|remove me|do not text|dont text|stop texting)\b/.test(t)) return 'stop';
  if (t === 'start' || t === 'unstop' || t === 'subscribe') return 'start';
  t = t.replace(/ (thanks|thank you|thx|please|pls)$/, '').replace(/^(hi|hello) /, '');
  if (CLOSED_WORDS.has(t)) return 'closed';
  if (NORMAL_WORDS.has(t)) return 'normal';
  return 'unclear';
}

/** The Central calendar day of a moment, as YYYY-MM-DD. */
export const centralDay = (now: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
/** True once the last day to answer has passed in Central time. A reply on that day is still in time. */
export const replyLate = (answerBy: string, now: Date = new Date()) => !/^\d{4}-\d{2}-\d{2}$/.test(answerBy) || centralDay(now) > answerBy;

export type ReplyAsk = { label: string; holiday: string; site: string; person: string; sites: number; practice: boolean; answerBy: string; token: string };
// deno-lint-ignore no-explicit-any
export function readAsks(j: any): ReplyAsk[] {
  const out: ReplyAsk[] = [];
  for (const a of Array.isArray(j) ? j : []) {
    if (!a || typeof a.label !== 'string' || typeof a.site !== 'string' || typeof a.token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(a.token) || a.token.startsWith('test-')) continue;
    if (out.some((o) => o.label === a.label && o.site === a.site)) continue;
    out.push({ label: a.label, holiday: line(a.holiday, 60), site: a.site.slice(0, 200), person: line(a.person, 60), sites: Number.isInteger(a.sites) && a.sites > 0 ? a.sites : 1,
      practice: a.practice === true, answerBy: typeof a.answer_by === 'string' ? a.answer_by.slice(0, 10) : '', token: a.token });
  }
  return out;
}
export type ReplyPlan =
  | { kind: 'stop' | 'start' | 'unknown' | 'multi' | 'late' | 'unclear'; ask: ReplyAsk | null; result: string }
  | { kind: 'answer'; ask: ReplyAsk; choice: 'closed' | 'normal' };
/** What COS does with one reply. It saves an answer only when the words are one of the known answers, the number was
 *  asked about exactly one site of one open holiday, and the last day to answer has not passed. */
export function planReply(text: string, asks: ReplyAsk[], now: Date = new Date()): ReplyPlan {
  const meaning = readReply(text), one = asks.length === 1 && asks[0].sites === 1 ? asks[0] : null;
  if (meaning === 'stop') return { kind: 'stop', ask: one, result: 'Taken off the list. COS will not text this number again.' };
  if (meaning === 'start') return { kind: 'start', ask: one, result: 'Asked to be texted again. Put the number back on the list if that is right.' };
  if (!asks.length) return { kind: 'unknown', ask: null, result: 'COS has texted this number, but not about a holiday that is still open.' };
  if (!one) return { kind: 'multi', ask: null, result: 'This person has more than one site, so COS cannot tell which one the reply is for. Use each site\u2019s link, or call.' };
  if (meaning === 'unclear') return { kind: 'unclear', ask: one, result: 'COS could not read this as 1 (closed) or 2 (no change).' };
  if (replyLate(one.answerBy, now)) return { kind: 'late', ask: one, result: `Came after the last day to answer (${dayWords(one.answerBy)}). Nothing was changed.` };
  return { kind: 'answer', ask: one, choice: meaning };
}

/** The text COS sends back after it saves an answer, so the person sees what COS understood and how to change it. */
export function confirmText(ask: { site: string; holiday: string; answerBy: string }, choice: 'closed' | 'normal', saved: string): string {
  const name = plain(ask.site) || 'your site', by = dayWords(ask.answerBy), other = choice === 'closed' ? 'Reply 2 for no change' : 'Reply 1 if you will be closed';
  const got = choice === 'closed' ? `${name} is set to CLOSED for ${plain(ask.holiday) || 'the holiday'}: ${plain(saved).replace(/\.$/, '')}.` : `${name} stays on its normal schedule for ${plain(ask.holiday) || 'the holiday'}.`;
  return `Cameras Onsite: got it. ${got} ${other}${by ? ' by ' + by : ''}. Questions: ${OFFICE}.`.slice(0, 480);
}

export type SmsEvent = { id: string; direction: string; from: string | null; to: string | null; /** every line the text was sent to */ lines: string[]; text: string | null };
/** One Dialpad SMS event. The words are there only when the key the subscription was made with may export message content. */
// deno-lint-ignore no-explicit-any
export function readSmsEvent(p: any): SmsEvent | null {
  if (!p || typeof p !== 'object') return null;
  const id = typeof p.id === 'number' || typeof p.id === 'string' ? String(p.id).slice(0, 40) : '';
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) return null;
  const to = Array.isArray(p.to_number) ? p.to_number[0] : p.to_number;
  const words = typeof p.text === 'string' ? p.text : typeof p.text_content === 'string' ? p.text_content : null;
  const lines = (Array.isArray(p.to_number) ? p.to_number : [p.to_number]).map((n: unknown) => typeof n === 'string' ? e164(n) : null).filter((n: string | null): n is string => !!n).slice(0, 10);
  return { id, direction: String(p.direction ?? ''), from: typeof p.from_number === 'string' ? e164(p.from_number) : null, to: typeof to === 'string' ? e164(to) : null, lines,
    text: words == null ? null : words.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 600) };
}

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));
/** A Dialpad event is a JWT signed HS256 with the secret COS gave Dialpad. Returns what it holds, or null when the
 *  signature is not ours (anyone can reach the address; only Dialpad can sign). */
export async function verifyEvent(token: string, secret: string): Promise<Record<string, unknown> | null> {
  try {
    const parts = String(token ?? '').trim().split('.');
    if (parts.length !== 3 || !secret || parts.some((x) => !/^[A-Za-z0-9_-]+$/.test(x))) return null;
    const head = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    if (head?.alg !== 'HS256') return null;
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (!await crypto.subtle.verify('HMAC', key, b64url(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]))) return null;
    const body = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch { return null; }
}
/** The id Dialpad gave something it made, read from the answer's text so a long number is not rounded. */
export const dialpadId = (body: string): string =>
  /"id"\s*:\s*"?(\d{1,24})"?/.exec(String(body ?? '').replace(/"(webhook|websocket|signature)"\s*:\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, ''))?.[1] ?? '';

/** Who a Dialpad number belongs to, read from the raw text of Dialpad's number list (its ids are longer than a
 *  JavaScript number holds, so they are never parsed). Used to ask Dialpad for the office line's texts only. */
export function lineTarget(body: string, number: string): { type: string; id: string } | null {
  if (typeof body !== 'string' || !/^\+1\d{10}$/.test(number)) return null;
  const at = body.search(new RegExp('"number"\\s*:\\s*"\\' + number + '"'));
  if (at < 0) return null;
  // The item is a flat object: walk out to its braces.
  const open = body.lastIndexOf('{', at), close = body.indexOf('}', at);
  if (open < 0 || close < 0) return null;
  const item = body.slice(open, close + 1);
  const type = /"target_type"\s*:\s*"(user|office|department|callcenter|staff|room)"/.exec(item)?.[1], id = /"target_id"\s*:\s*"?(\d{1,24})"?/.exec(item)?.[1];
  return type && id ? { type, id } : null;
}

/** Owner-only diagnostic: return fixed field names, types, counts and identity-match counts only.
 * Never return provider values, arbitrary keys, IDs, URLs, event content, cursor text or errors. */
type DiagnosticTarget = { type: string; id: string } | null;
type DiagnosticList = 'webhooks' | 'subscriptions';
const diagnosticKeys = ['items', 'cursor', 'webhooks', 'subscriptions', 'results', 'data', 'error', 'message', 'status', 'count', 'total'] as const;
const diagnosticType = (v: unknown): string => v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
const diagnosticRecord = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null;
export function providerListShape(value: unknown, kind: DiagnosticList, expected: string, target: DiagnosticTarget) {
  const record = diagnosticRecord(value);
  const shape = Object.fromEntries(diagnosticKeys.map(k => [k, record && Object.hasOwn(record, k) ? diagnosticType(record[k]) : 'absent']));
  const lists = (['items', 'webhooks', 'subscriptions', 'results', 'data'] as const).map(k => ({
    key: k, rows: record && Array.isArray(record[k]) ? record[k] as unknown[] : null
  }));
  // Array at root is reported for diagnosis too, never treated as an accepted list.
  const counts = [...lists, { key: 'root', rows: Array.isArray(value) ? value : null }].map(({key, rows}) => {
    if (!rows) return { key, count: null, exactMatches: null, unidentifiable: null };
    let exactMatches = 0, unidentifiable = 0;
    for (const row of rows) {
      const r = diagnosticRecord(row);
      if (kind === 'webhooks') {
        if (!r || typeof r.hook_url !== 'string' || !r.hook_url.trim()) unidentifiable++;
        else if (r.hook_url.replace(/\/+$/, '') === expected.replace(/\/+$/, '')) exactMatches++;
      } else {
        const id = typeof r?.target_id === 'string' && /^\d{1,24}$/.test(r.target_id) ? r.target_id :
          typeof r?.target_id === 'number' && Number.isSafeInteger(r.target_id) && r.target_id > 0 ? String(r.target_id) : null;
        if (!target || !r || typeof r.target_type !== 'string' || !id) unidentifiable++;
        else if (r.target_type === target.type && id === target.id) exactMatches++;
      }
    }
    return { key, count: rows.length, exactMatches, unidentifiable };
  });
  return { rootType: diagnosticType(value), shape, otherKeyCount: record ? Object.keys(record).filter(k => !diagnosticKeys.some(known => known === k)).length : null,
    cursorState: record && typeof record.cursor === 'string' ? (record.cursor === '' ? 'empty' : 'nonempty') : shape.cursor, lists: counts };
}
export async function providerListDiagnostic(get: (path: 'webhooks' | 'subscriptions/sms', query: string) => Promise<Response>,
  path: 'webhooks' | 'subscriptions/sms', expected: string, target: DiagnosticTarget) {
  const pages: Array<{ status: number; summary?: ReturnType<typeof providerListShape> }> = [];
  const seen = new Set<string>();
  let cursor = '';
  const finish = (stop: string) => ({ pages, stop });
  try {
    for (let page=0; page<6; page++) {
      const response = await get(path, cursor ? '?cursor=' + encodeURIComponent(cursor) : '');
      const result: typeof pages[number] = { status: response.status };
      pages.push(result);
      let value: unknown;
      try { value = await response.json(); } catch { return finish('not_json'); }
      result.summary = providerListShape(value, path === 'webhooks' ? 'webhooks' : 'subscriptions', expected, target);
      if (!response.ok) return finish('http_error');
      const r = diagnosticRecord(value);
      if (!r) return finish('unexpected_root');
      if (r.cursor === null || r.cursor === '') return finish('explicit_end');
      if (!Object.hasOwn(r, 'cursor')) return finish('missing_cursor');
      if (typeof r.cursor !== 'string' || r.cursor.length > 400) return finish('invalid_cursor');
      if (seen.has(r.cursor) || r.cursor === cursor) return finish('repeated_cursor');
      seen.add(r.cursor);
      cursor = r.cursor;
    }
    return finish('page_limit');
  } catch { return finish('request_failed'); }
}
