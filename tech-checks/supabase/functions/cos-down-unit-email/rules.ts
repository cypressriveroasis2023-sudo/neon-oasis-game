// cos-down-unit-email: pure rules. The unit tests and the edge function both use this file.
// James, Thu 3 Dec 2026: a 110 V unit (Spotter on mains, Sniper, CAM V) that is REALLY down emails the customer on the
// contact card; solar goes to IT with James on Bcc, never the customer. Nothing here talks to a device: the only check
// is a TCP connect from the cloud, done by the caller.
import {SENDER, SIGNATURE} from '../cos-vendor-request/templates.ts';

export {SENDER};
export const IT = 'IT@camerasonsite.com';
export const JAMES = SENDER; // jmartin@camerasonsite.com
/** James, Sun 6 Dec 2026: dry-run copies go to valarm@, not his own inbox. */
export const DRY_RUN_TO = 'valarm@camerasonsite.com';
export type Mode = 'off' | 'dry_run' | 'live' | 'it_first';
export type Cls = 'solar' | '110' | '110_presumed' | 'ambiguous';
export type ProbeOutcome = 'answered' | 'no_answer' | 'error';

export type Config = {
  mode: Mode;
  it_first_since: string | null;
  recheck_minutes: number;        // the second check, this many minutes after the first
  fresh_minutes: number;          // a Tech Check camera reading older than this is not "offline"
  cloud_seen_days: number;        // a unit the cloud has not reached in this many days is Unknown, never down
  baseline_per_run: number;       // units showing up that get a background reachability check each run
  baseline_every_hours: number;
  ports: number[];                // 443, then 80
  refused_counts_as_answer: boolean;
  ticket_hold_days: number;
  ticket_unknown_policy: 'hold' | 'send';
  max_customer_per_run: number;
  window_start_hour: number;      // customer emails, Central time, every day
  window_end_hour: number;
  office_phone: string | null;
  att_contact: string | null;     // the one AT&T address James named; set at apply time, never in the repo
  class_overrides: Record<string, Cls>;
};
export const DEFAULT_CONFIG: Config = {
  mode: 'off', it_first_since: null, recheck_minutes: 5, fresh_minutes: 45, cloud_seen_days: 7, baseline_per_run: 20, baseline_every_hours: 6,
  ports: [443, 80], refused_counts_as_answer: true, ticket_hold_days: 7, ticket_unknown_policy: 'hold',
  max_customer_per_run: 10, window_start_hour: 7, window_end_hour: 19, office_phone: null, att_contact: null, class_overrides: {},
};
const CLASSES = new Set<Cls>(['solar', '110', '110_presumed', 'ambiguous']);
const int = (v: unknown, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
export const EMAIL = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** Bad or missing values fall back to the safe defaults; an unknown mode is 'off'. */
export function readConfig(raw: Record<string, unknown> | null | undefined): Config {
  const r = raw || {};
  const start = typeof r.it_first_since === 'string' && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(r.it_first_since) && Number.isFinite(Date.parse(r.it_first_since)) ? r.it_first_since : null;
  const mode = r.mode === 'it_first' && !start ? 'off' : (['off', 'dry_run', 'live', 'it_first'] as const).includes(r.mode as Mode) ? r.mode as Mode : 'off';
  const ports = Array.isArray(r.ports) ? r.ports.map(Number).filter(p => Number.isInteger(p) && p > 0 && p < 65536).slice(0, 3) : [];
  const overrides: Record<string, Cls> = {};
  if (r.class_overrides && typeof r.class_overrides === 'object') for (const [k, v] of Object.entries(r.class_overrides as Record<string, unknown>)) if (CLASSES.has(v as Cls)) overrides[k.toUpperCase()] = v as Cls;
  const phone = typeof r.office_phone === 'string' && /^[0-9 ()+.-]{7,24}$/.test(r.office_phone.trim()) ? r.office_phone.trim() : null;
  const att = typeof r.att_contact === 'string' && EMAIL.test(r.att_contact.trim()) ? r.att_contact.trim() : null;
  return {
    mode, it_first_since: start, recheck_minutes: int(r.recheck_minutes, 5, 2, 60), fresh_minutes: int(r.fresh_minutes, 45, 5, 180),
    cloud_seen_days: int(r.cloud_seen_days, 7, 1, 60), baseline_per_run: int(r.baseline_per_run, 20, 0, 100),
    baseline_every_hours: int(r.baseline_every_hours, 6, 1, 72), ports: ports.length ? ports : [443, 80],
    refused_counts_as_answer: r.refused_counts_as_answer !== false, ticket_hold_days: int(r.ticket_hold_days, 7, 1, 30),
    ticket_unknown_policy: r.ticket_unknown_policy === 'send' ? 'send' : 'hold', max_customer_per_run: int(r.max_customer_per_run, 10, 1, 50),
    window_start_hour: int(r.window_start_hour, 7, 0, 23), window_end_hour: int(r.window_end_hour, 19, 1, 24),
    office_phone: phone, att_contact: att, class_overrides: overrides,
  };
}

// ---------- units ----------
export const UNIT_CATEGORIES = new Set(['Sniper 2', 'Sniper 4', 'Sniper ES', 'CAM-V', 'Spotter', 'Spotter HD', 'Spotter HDC2', 'Spotter HDC4', 'Solar Spotter']);
export const SOLAR_STANDS = new Set(['Solar Stand 72', 'Solar Pole 72', 'Solar Skid 144']);
export const STAND_110 = 'Stand';

/** One key for a unit in mHelp and in Tech Check: "Sniper 2-344" and "SNIPER 2 344" are both SNIPER 2:344. */
export function unitKeyOf(label: unknown): string | null {
  const s = String(label ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  let m = s.match(/^CAM ?-?V ?0*(\d{1,4})\b/);
  if (m) return 'CAMV:' + Number(m[1]);
  m = s.match(/^SOLAR ?SPOTTER ?0*(\d{1,4})/);
  if (m) return 'SOLAR SPOTTER:' + Number(m[1]);
  m = s.match(/^SNIPER ?([24]) ?[- ] ?0*(\d{2,4})\b/);
  if (m) return 'SNIPER ' + m[1] + ':' + Number(m[2]);
  m = s.match(/^SNIPER ?0*(\d{1,4})\b/);
  if (m) return 'SNIPER:' + Number(m[1]);
  m = s.match(/^SPOTTER ?(?:NVR ?)?0*(\d{1,4})/);
  if (m) return 'SPOTTER:' + Number(m[1]);
  return null;
}
export const kindOf = (category: string) => category === 'Solar Spotter' ? 'Solar Spotter' : category.startsWith('Sniper') ? 'Sniper' : category === 'CAM-V' ? 'CAM V' : 'Spotter';

/** A mHelp customer site: the customer plus the street and zip (one AT&T customer has ~18 sites). */
export function siteKeyOf(customerId: unknown, street: unknown, zip: unknown): string {
  return String(customerId ?? '') + '|' + (String(street ?? '') + String(zip ?? '')).toLowerCase().replace(/[^a-z0-9]/g, '');
}

export type Item = {productId: string; label: string; category: string; placement: string; lifecycle: string; customerId: string;
  customer: string; street: string; city: string; zip: string};
export type Ticket = {equipmentId: string; number: string; status: string; type: string; created: string; scheduled: string | null};
export type Classified = {cls: Cls; why: string};

// mHelp statuses seen 3 Dec: New, Open, Closed, Withdrawn. Its "type" carries the stage, e.g. "*UNIT SWAP COMPLETE*" on a
// ticket still marked New, so a COMPLETE type is done work, never an open ticket.
const CLOSED = /clos|complete|cancel|void|invoic|resolv|done|withdraw/i;
const PICKUP = /pick\s*-?\s*up|swap|remov|retriev/i;
export const isOpen = (t: Ticket) => !CLOSED.test(t.status || '') && !/complete/i.test(t.type || '');
export const isPickupOrSwap = (t: Ticket) => PICKUP.test(t.type || '') && !/complete/i.test(t.type || '');

/** 110 or solar from the other field equipment at the same customer site (design 1.3), plus solar stands on open tickets. */
export function classify(items: Item[], tickets: Ticket[], overrides: Record<string, Cls> = {}): Map<string, Classified> {
  const field = items.filter(i => i.placement === 'FIELD' && i.lifecycle === 'UNFLAGGED');
  const sites = new Map<string, {solar: string[]; stands: string[]; units: number}>();
  const siteOf = (i: Item) => siteKeyOf(i.customerId, i.street, i.zip);
  for (const i of field) {
    const s = sites.get(siteOf(i)) || {solar: [], stands: [], units: 0};
    if (SOLAR_STANDS.has(i.category)) s.solar.push(i.label);
    else if (i.category === STAND_110) s.stands.push(i.label);
    else if (UNIT_CATEGORIES.has(i.category) && i.category !== 'Solar Spotter') s.units++;
    sites.set(siteOf(i), s);
  }
  // A solar stand (field or shop) named on an open ticket of the same customer: the ticket says solar.
  const solarById = new Map(items.filter(i => SOLAR_STANDS.has(i.category)).map(i => [i.productId, i.customerId]));
  const ticketSolar = new Set(tickets.filter(t => isOpen(t) && solarById.has(t.equipmentId)).map(t => solarById.get(t.equipmentId)!));
  const out = new Map<string, Classified>();
  for (const i of items) {
    if (!UNIT_CATEGORIES.has(i.category)) continue;
    const key = unitKeyOf(i.label);
    if (key && overrides[key]) { out.set(i.productId, {cls: overrides[key], why: 'set by James'}); continue; }
    if (i.category === 'Solar Spotter') { out.set(i.productId, {cls: 'solar', why: 'Solar Spotter unit'}); continue; }
    const s = sites.get(siteOf(i)) || {solar: [], stands: [], units: 0};
    let c: Classified;
    if (s.stands.length && s.solar.length) c = {cls: 'ambiguous', why: 'site has both a 110 V stand and a solar stand'};
    else if (s.stands.length) c = {cls: '110', why: '110 V stand at site (' + s.stands.join(', ') + ')'};
    else if (s.solar.length && s.solar.length >= s.units) c = {cls: 'solar', why: 'solar stand at site (' + s.solar.join(', ') + ')'};
    else if (s.solar.length) c = {cls: 'ambiguous', why: s.units + ' units but ' + s.solar.length + ' solar stand(s) at site'};
    else c = {cls: '110_presumed', why: 'no stand or solar gear listed at site'};
    if ((c.cls === '110' || c.cls === '110_presumed') && ticketSolar.has(i.customerId)) c = {cls: 'ambiguous', why: 'an open ticket for this customer lists a solar stand; ' + c.why};
    out.set(i.productId, c);
  }
  return out;
}

// ---------- who gets the email ----------
export type Route = {group: 'customer' | 'internal'; to: string[]; cc: string[]; bcc: string[]; label: string};
export const isATT = (customer: string) => /^\s*AT\s*&\s*T\b/i.test(customer || '');
/** "a@x.com, b@y.com" in one field becomes two addresses. Anything that is not an address is dropped, never guessed. */
export function splitEmails(raw: Array<string | null | undefined>): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const field of raw) for (const part of String(field ?? '').split(/[,;\s]+/)) {
    const e = part.trim().replace(/^<|>$/g, '');
    if (EMAIL.test(e) && !seen.has(e.toLowerCase())) { seen.add(e.toLowerCase()); out.push(e); }
  }
  return out;
}
export function routeFor(cls: Cls, customer: string, contactEmails: Array<string | null | undefined>, cfg: Config): Route {
  const internal = (label: string): Route => ({group: 'internal', to: [IT], cc: [], bcc: [JAMES], label});
  if (cls === 'solar') return internal('SOLAR DOWN');
  if (cls === 'ambiguous') return internal('AMBIGUOUS: classify');
  // AT&T: only the one person James named, never the two shared addresses on the card.
  const emails = isATT(customer) ? (cfg.att_contact ? [cfg.att_contact] : []) : splitEmails(contactEmails);
  if (!emails.length) return internal(isATT(customer) ? 'NO CUSTOMER EMAIL: AT&T contact not set' : 'NO CUSTOMER EMAIL on file');
  return {group: 'customer', to: emails, cc: [IT], bcc: [], label: 'CUSTOMER'};
}

// ---------- time ----------
const ctParts = (d: Date) => Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23',
  month: '2-digit', day: '2-digit', year: 'numeric', minute: '2-digit'}).formatToParts(d).map(p => [p.type, p.value]));
export const ctHour = (d: Date) => Number(ctParts(d).hour) % 24;
export const inCustomerWindow = (d: Date, cfg: Config) => { const h = ctHour(d); return h >= cfg.window_start_hour && h < cfg.window_end_hour; };
export function ctTime(d: Date): string { return new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'}).format(d); }
export function ctDate(d: Date): string { return new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric'}).format(d); }
export function ctDay(d: Date): string { const p = ctParts(d); return p.year + '-' + p.month + '-' + p.day; }

// ---------- tickets ----------
export type TicketState = {known: boolean; hold: Ticket | null; open: Ticket[]};
export function ticketState(productId: string, tickets: Ticket[], known: boolean, now: Date, cfg: Config): TicketState {
  const open = tickets.filter(t => t.equipmentId === productId && isOpen(t));
  const since = now.getTime() - cfg.ticket_hold_days * 86400000;
  const hold = open.filter(t => !isPickupOrSwap(t) && Date.parse(t.created) >= since).sort((a, b) => Date.parse(b.created) - Date.parse(a.created))[0] || null;
  return {known, hold, open};
}

// ---------- emails ----------
export type Mail = {to: string[]; cc: string[]; bcc: string[]; subject: string; body: string};
export type DownFacts = {unit: string; category: string; productId: string; customer: string; site: string; city: string;
  cls: Cls; why: string; since: Date; confirmedAt: Date; checks: Array<{at: Date; outcome: string; detail: string}>;
  contactName?: string | null; recorder?: boolean; tickets: TicketState; note?: string};

const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
/** No IP, IMEI/SIM-like long number, gate code or password ever goes in an email. */
export function assertClean(m: Mail): Mail {
  const text = m.subject + '\n' + m.body;
  if (IPV4.test(text) || /\b\d{15,20}\b/.test(text) || /password|passcode|gate code/i.test(text)) throw new Error('email_content_blocked');
  return m;
}
const minutesBetween = (a: Date, b: Date) => Math.max(1, Math.round((b.getTime() - a.getTime()) / 60000));

export function customerDownMail(f: DownFacts, route: Route, cfg: Config): Mail {
  const where = [f.site, f.city].filter(Boolean).join(', ');
  const cause = f.recorder
    ? "The site's connection is up, but the camera recorder isn't answering. A power cycle (unplug the unit for 30 seconds, then plug it back in) usually clears this."
    : "This unit runs on 110 V power. The most common cause is that it's been unplugged, or the outlet or breaker feeding it has lost power. Could someone on site please check that:\n\n- the unit's power cord is plugged in, and\n- the outlet or breaker has power.";
  const phone = cfg.office_phone ? 'call our office at ' + cfg.office_phone : 'call our office at the number below';
  const body = ['Hello ' + (f.contactName?.trim() || 'there') + ',', '',
    'Our monitoring shows that camera unit ' + f.unit + ' at ' + where + ' has been offline since about ' + ctTime(f.since) + ' CT on ' + ctDate(f.since)
      + '. We checked it more than once over ' + minutesBetween(f.since, f.confirmedAt) + ' minutes before writing to you.', '',
    cause, '',
    "If it comes back on, there's nothing else you need to do. We'll see it reconnect.", '',
    "If the power is on and the unit is still offline, we can send a technician. We won't send a truck without your approval. To approve a service call, reply to this email saying \"approve service\", or " + phone + '.', '',
    'Thank you,', '', SIGNATURE].join('\n');
  return assertClean({to: route.to, cc: route.cc, bcc: route.bcc, subject: 'Camera unit offline at ' + (f.site || f.customer) + ': please check power (' + f.unit + ')', body});
}
export function customerBackMail(f: {unit: string; site: string; at: Date}, route: Route): Mail {
  const body = ['Good news. ' + f.unit + ' at ' + f.site + ' reconnected at about ' + ctTime(f.at) + ' CT on ' + ctDate(f.at) + ' and is recording again. No action is needed. Thank you for checking.', '', SIGNATURE].join('\n');
  return assertClean({to: route.to, cc: route.cc, bcc: route.bcc, subject: 'Back online: ' + f.unit + ' at ' + f.site, body});
}
function ticketLine(t: TicketState): string {
  if (!t.known) return 'mHelp ticket: not read (ticket reader has no current data)';
  if (!t.open.length) return 'mHelp ticket: no open ticket';
  return 'mHelp ticket: ' + t.open.map(x => '#' + x.number + ' ' + (x.status || '?') + (x.type ? ' (' + x.type + ')' : '') + ', opened ' + x.created.slice(0, 10) + (x.scheduled ? ', visit ' + x.scheduled.slice(0, 10) : '')).join('; ');
}
export function internalDownMail(f: DownFacts, label: string, customerLine: string): Mail {
  const body = [
    'Unit: ' + f.unit + ' (' + f.category + ', A# ' + f.productId + ')',
    'Site: ' + f.customer + ': ' + f.site + (f.city ? ', ' + f.city : ''),
    'Class: ' + f.cls + ', because ' + f.why,
    'Down since: ' + ctTime(f.since) + ' CT ' + ctDate(f.since) + ', confirmed ' + ctTime(f.confirmedAt) + ' CT',
    'Checks (TCP connect from the COS cloud, no sign-in): ' + f.checks.map(c => ctTime(c.at) + ' ' + c.outcome + ' (' + c.detail + ')').join('; '),
    ticketLine(f.tickets),
    customerLine,
    ...(f.note ? [f.note] : []),
  ].join('\n');
  return assertClean({to: [], cc: [], bcc: [], subject: '[' + label + '] ' + f.unit + ' at ' + (f.site || f.customer), body});
}
export function internalBackMail(f: {unit: string; site: string; at: Date; since: Date}, label: string): Mail {
  return assertClean({to: [], cc: [], bcc: [], subject: '[BACK ONLINE] ' + f.unit + ' at ' + f.site + (label ? ' (' + label + ')' : ''),
    body: f.unit + ' at ' + f.site + ' answered again at ' + ctTime(f.at) + ' CT ' + ctDate(f.at) + '. Down since ' + ctTime(f.since) + ' CT ' + ctDate(f.since) + '.'});
}

/** dry_run: every email goes only to DRY_RUN_TO (valarm@), with who it would have gone to in the subject. */
export function forMode(m: Mail, mode: Mode): Mail {
  if (mode === 'live') return m;
  const who = 'To ' + m.to.join(', ') + (m.cc.length ? '; Cc ' + m.cc.join(', ') : '') + (m.bcc.length ? '; Bcc ' + m.bcc.join(', ') : '');
  return {to: [DRY_RUN_TO], cc: [], bcc: [], subject: '[DRY RUN would send to: ' + who + '] ' + m.subject, body: m.body};
}

/** Gmail API raw message. Gmail delivers to Bcc and strips the header. */
export function rawEmail(m: Mail, id: string): string {
  const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
  const clean = (list: string[]) => list.filter(e => EMAIL.test(e)).join(', ');
  if (!clean(m.to)) throw new Error('no_recipient');
  const head = 'From: "James Martin" <' + SENDER + '>\r\nTo: ' + clean(m.to) + '\r\n' + (m.cc.length ? 'Cc: ' + clean(m.cc) + '\r\n' : '')
    + (m.bcc.length ? 'Bcc: ' + clean(m.bcc) + '\r\n' : '') + 'Subject: =?UTF-8?B?' + b64(m.subject.replace(/[\r\n]/g, ' ')) + '?=\r\n'
    + 'Message-ID: <cos-down-' + id.replace(/[^A-Za-z0-9-]/g, '') + '@camerasonsite.com>\r\nMIME-Version: 1.0\r\n'
    + 'Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n';
  const body = b64(m.body.replace(/\r?\n/g, '\r\n')).replace(/.{1,76}/g, '$&\r\n');
  return b64(head + body).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
