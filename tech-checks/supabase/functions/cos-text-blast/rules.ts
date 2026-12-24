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

export type Pick = { site: string; hashes: string[] };
export type Ask =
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
