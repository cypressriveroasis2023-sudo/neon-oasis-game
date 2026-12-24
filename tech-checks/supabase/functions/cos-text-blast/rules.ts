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
export function campaignText(kind: CampaignKind, holiday: string, answerBy: string, sites: { label: string; token: string }[]): string {
  const what = plain(holiday) || 'holiday', by = dayWords(answerBy), due = by ? ` by ${by}` : '';
  const tail = ` No answer means no change. Questions: ${OFFICE}.` + STOP;
  if (sites.length === 1) {
    const name = plain(sites[0].label) || 'your site';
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
export const practiceText = (kind: CampaignKind, holiday: string, answerBy: string, site: { label: string; token: string }) =>
  ('PRACTICE. ' + campaignText(kind, holiday, answerBy, [site])).slice(0, CAMPAIGN_TEXT_MAX);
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
  | { action: 'campaign'; kind: CampaignKind; holiday: string; answerBy: string; request: string; by: string; test: boolean; practice: boolean; sites: CampaignSite[] }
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
    return { action: 'campaign', kind, holiday, answerBy, request: b.request.toLowerCase(), by: line(b.by, 80), test: b.test === true, practice, sites };
  }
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
