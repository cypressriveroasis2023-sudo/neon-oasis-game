// New install (More > New install). James Martin, 23 Dec 2026, upgrade 8 of eight: "From Summer's contract: site,
// responders, the Watchful and Stages add requests, and the install checklist, all started in one step."
// Pure: no reads here. The signed customer info form (the PDF Sumer emails with each new install) is read on this
// device into its text and positions; this file turns that into the customer, site, responders and monitoring hours,
// says what is missing or wrong on the form, writes the tech's prep job and the block to copy into the monitoring
// add request.
//
// The responders' verbal passwords are never read: the Password row is skipped whole, so they are in no value this
// file returns. COS keeps none of it; the screen holds it only while it is open.
import type {TextItem} from './alarmReport';

export type Responder = {n: number; name: string; email: string; phone1: string; phone2: string};
export type ScheduleRow = {days: string; hours: string};
export type CustomerForm = {
  company: string; companyPhone: string;
  billing: {address: string; city: string; state: string; zip: string; contact: string; phone: string; email: string};
  site: {name: string; address: string; state: string; zip: string; contact: string; contactPhone: string; email: string};
  responders: Responder[]; schedule: ScheduleRow[]; special: string;
};
/** What the form does not carry: it comes from Sumer's email and the mHelp job. */
export type InstallExtra = {job: string; kind: string; count: number; date: string; asap: boolean};
export const UNIT_KINDS = ['Spotter (110V)', 'Solar Spotter', 'Helios', 'Sniper', 'Ranger', 'CAM V', 'Recon'] as const;

const HEADS = {billing: 'CUSTOMER BILLING INFORMATION', site: 'SITE LOCATION', responders: 'RESPONDER INFORMATION', schedule: 'MONITORING SCHEDULE', special: 'SPECIAL INSTRUCTIONS', sign: 'VERIFICATION AND AUTHORIZATION'};
const LABELS = ['Company Name', 'Company Phone #', 'Company Address', 'City', 'State', 'Zip', 'Billing Contact Name', 'Billing Phone #', 'PO# /Reference', 'Billing Contact Phone',
  'Email invoice', 'Billing Email', 'Tax Exempt', 'Site Name', 'Site Address', 'Site Contact Name', 'Site Contact #', 'Site Email', '1st Responder Name', '2nd Responder Name',
  '3rd Responder Name', 'Email:', 'Ph# 1', 'Ph# 2', 'Send email alerts', 'Password', 'Day of the Week', 'Monitoring'];
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const LABEL_SET = new Set(LABELS.map(l => l.toLowerCase()));
const isLabel = (s: string) => LABEL_SET.has(norm(s).toLowerCase());
const isNoise = (s: string) => /^(yes|no|\u2022)$/i.test(norm(s)) || /^Email a copy of tax exemption form/i.test(norm(s));
type Line = {y: number; items: TextItem[]};

/** Rows of the page, top first. A value sits up to about a point and a half off its label's baseline. */
function lines(items: TextItem[]): Line[] {
  const out: Line[] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.y - it.y) <= 4) last.items.push(it); else out.push({y: it.y, items: [it]});
  }
  for (const l of out) l.items.sort((a, b) => a.x - b.x);
  return out;
}

/** Reads the signed customer info form. Throws when the file is not that form. */
export function readCustomerForm(pages: TextItem[][]): CustomerForm {
  const page = pages[0] || [];
  const all = lines(page.filter(i => i && typeof i.s === 'string' && norm(i.s)));
  const headAt = (text: string) => all.findIndex(l => l.items.some(i => norm(i.s).toUpperCase().startsWith(text)));
  const at = {billing: headAt(HEADS.billing), site: headAt(HEADS.site), responders: headAt(HEADS.responders), schedule: headAt(HEADS.schedule), special: headAt(HEADS.special), sign: headAt(HEADS.sign)};
  if (at.site < 0 || at.responders < 0 || at.schedule < 0 || !(at.site < at.responders && at.responders < at.schedule))
    throw new Error('This is not a Cameras Onsite customer info form. Choose the signed form from the new install email.');
  const end = (from: number) => [at.site, at.responders, at.schedule, at.special, at.sign, all.length].filter(n => n > from).sort((a, b) => a - b)[0];
  const part = (from: number) => from < 0 ? [] : all.slice(from + 1, end(from));

  /** Every value on a label's row: the text between that label and the next label to its right. */
  const values = (rows: Line[], label: string): string[] => {
    const want = label.toLowerCase(), out: string[] = [];
    for (const row of rows) {
      const labels = row.items.filter(i => isLabel(i.s));
      labels.forEach((lab, n) => {
        if (norm(lab.s).toLowerCase() !== want) return;
        const from = lab.x + (lab.w ?? 0) - 1, to = labels[n + 1]?.x ?? Infinity;
        out.push(norm(row.items.filter(i => !isLabel(i.s) && !isNoise(i.s) && i.x >= from && i.x < to).map(i => i.s).join(' ')));
      });
    }
    return out;
  };
  const one = (rows: Line[], label: string) => values(rows, label)[0] || '';
  const bill = part(at.billing < 0 ? -1 : at.billing), site = part(at.site), resp = part(at.responders);
  const billing = at.billing < 0 ? all.slice(0, at.site) : bill;

  const names = ['1st Responder Name', '2nd Responder Name', '3rd Responder Name'].map(l => one(resp, l));
  const emails = values(resp, 'Email:'), ph1 = values(resp, 'Ph# 1'), ph2 = values(resp, 'Ph# 2');
  // The Password row is never read: it is not asked for here, and nothing on that row is used anywhere.
  const responders = names.map((name, i) => ({n: i + 1, name, email: emails[i] || '', phone1: ph1[i] || '', phone2: ph2[i] || ''}))
    .filter(r => r.name || r.email || r.phone1 || r.phone2);

  const schedule: ScheduleRow[] = [];
  for (const row of part(at.schedule)) {
    if (row.items.some(i => isLabel(i.s))) continue;
    const days = norm(row.items.filter(i => i.x < 250).map(i => i.s).join(' ')), hours = norm(row.items.filter(i => i.x >= 250).map(i => i.s).join(' '));
    if (days || hours) schedule.push({days, hours});
  }
  const special = at.special < 0 ? '' : norm(part(at.special).map(l => l.items.map(i => i.s).join(' ')).join(' ')).slice(0, 600);
  return {
    company: one(billing, 'Company Name'), companyPhone: one(billing, 'Company Phone #'),
    billing: {address: one(billing, 'Company Address'), city: one(billing, 'City'), state: one(billing, 'State'), zip: one(billing, 'Zip'),
      contact: one(billing, 'Billing Contact Name'), phone: one(billing, 'Billing Contact Phone') || one(billing, 'Billing Phone #'), email: one(billing, 'Billing Email')},
    site: {name: one(site, 'Site Name'), address: one(site, 'Site Address'), state: one(site, 'State'), zip: one(site, 'Zip'),
      contact: one(site, 'Site Contact Name'), contactPhone: one(site, 'Site Contact #'), email: one(site, 'Site Email')},
    responders, schedule, special,
  };
}

const digits = (s: string) => s.replace(/\D/g, '');
/** A US number a person can dial: ten digits, or eleven starting with 1. */
export const phoneOk = (s: string) => { const d = digits(s); return d.length === 10 || (d.length === 11 && d[0] === '1'); };
const emailOk = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const cap = (s: string) => s.replace(/\b([a-z])/g, m => m.toUpperCase());
export const siteLine = (f: CustomerForm) => [f.site.address, [f.site.state.toUpperCase(), f.site.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
export const hoursText = (f: CustomerForm) => f.schedule.length ? f.schedule.map(r => `${r.days || 'Days not named'}: ${r.hours || 'not filled in'}`).join('; ') : 'not filled in';

export type InstallProblem = {key: string; text: string; who: 'Sumer' | 'you'};
/** What to settle before a tech programs anything. Each one names who can fix it. */
export function formProblems(f: CustomerForm, x: InstallExtra): InstallProblem[] {
  const out: InstallProblem[] = [], add = (key: string, text: string, who: InstallProblem['who'] = 'Sumer') => out.push({key, text, who});
  if (!f.company) add('company', 'The form has no company name.');
  if (!f.site.name) add('siteName', 'The form has no site name.');
  if (!f.site.address) add('siteAddress', 'The form has no site address.');
  if (!f.schedule.length) add('hours', 'The monitoring schedule is blank.');
  for (const r of f.schedule) if (r.days && !r.hours) add('hours:' + r.days, `No monitoring hours for ${r.days}. Do not program the schedule until they are confirmed.`);
  if (!f.responders.length) add('responders', 'No responder is listed. Becklar has nobody to call.');
  for (const r of f.responders) {
    const who = r.name || `Responder ${r.n}`;
    if (!r.name) add('rname' + r.n, `Responder ${r.n} has no name.`);
    if (!r.phone1) add('rphone' + r.n, `${who} has no phone number.`);
    else if (!phoneOk(r.phone1)) add('rphone' + r.n, `${who}\u2019s phone number (${r.phone1}) is not ten digits.`);
    if (r.phone2 && !phoneOk(r.phone2)) add('rphone2' + r.n, `${who}\u2019s second phone number (${r.phone2}) is not ten digits.`);
    if (r.email && !emailOk(r.email)) add('remail' + r.n, `${who}\u2019s email (${r.email}) does not look right.`);
  }
  if (f.companyPhone && !phoneOk(f.companyPhone)) add('companyPhone', `The company phone number (${f.companyPhone}) is not ten digits.`);
  if (f.billing.email && !emailOk(f.billing.email)) add('billingEmail', `The billing email (${f.billing.email}) does not look right.`);
  if (!/^\d{4,6}$/.test(x.job)) add('job', 'Type the mHelp job number from Sumer\u2019s email.', 'you');
  if (!x.kind) add('kind', 'Pick the kind of unit.', 'you');
  return out;
}

/** The job number, unit and rush from the words of Sumer's email (its subject and first lines). Only what is plainly there. */
export function readEmailWords(text: string): Partial<InstallExtra> {
  const t = norm(text || ''), out: Partial<InstallExtra> = {};
  const job = t.match(/\b(?:job|ticket)\s*#?\s*:?\s*(\d{4,6})\b/i) || t.match(/#\s*(\d{4,6})\b/);
  if (job) out.job = job[1];
  if (/\bASAP\b/i.test(t)) out.asap = true;
  const kind = /solar\s*spotter/i.test(t) ? 'Solar Spotter' : /\b110\b.{0,3}spotter|spotter.{0,6}\b110\b|\bspotter/i.test(t) ? 'Spotter (110V)' : /helios/i.test(t) ? 'Helios'
    : /sniper/i.test(t) ? 'Sniper' : /ranger/i.test(t) ? 'Ranger' : /cam\s*v\b/i.test(t) ? 'CAM V' : /recon/i.test(t) ? 'Recon' : '';
  if (kind) out.kind = kind;
  const count = t.match(/\b([2-9])\s*(?:x\s*)?(?:solar\s*spotters?|spotters?|helios|snipers?|rangers?|cam\s*vs?|recons?)/i);
  if (count) out.count = Number(count[1]);
  return out;
}

const BOX = 1000;
const unitWords = (x: InstallExtra) => `${x.count > 1 ? x.count + ' x ' : 'One '}${x.kind || 'unit'}`;
/** The prep job for a tech's phone (Jobs and POs). It is the one thing COS keeps, so no responder, phone number, email,
 *  password or special instruction (which can carry a gate code) goes into it. */
export function prepJob(f: CustomerForm, x: InstallExtra): {title: string; problem: string; do_today: string; unit: string} {
  const company = cap(f.company) || 'New customer', site = cap(f.site.name);
  const gaps = f.schedule.some(r => r.days && !r.hours) || !f.schedule.length;
  const title = `Install prep: ${company}${x.job ? ' #' + x.job : ''}`.slice(0, 120);
  const problem = [`New install${x.asap ? ' (ASAP)' : ''} for ${company}${site ? ', ' + site : ''}.`, siteLine(f) ? `Site: ${siteLine(f)}.` : '',
    `${unitWords(x)}.${x.date ? ' Install: ' + x.date + '.' : ' No install date yet.'}`, `Hours on the signed form: ${hoursText(f)}.`,
    f.special ? 'The form has special instructions: read them on the signed form in mHelp.' : ''].filter(Boolean).join(' ').slice(0, BOX);
  const do_today = [`1. Pull and bench-test ${x.count > 1 ? x.count + ' units' : 'the unit'}: power, network, live view and playback on every camera. SD card or recorder reads Normal.`,
    '2. SIM active and data tested. Router online in InHand.',
    gaps ? '3. Do NOT program the monitoring schedule yet: the form\u2019s hours are not complete. Wait for James.' : '3. Program the monitoring schedule to the hours above. Voice and lights on only while armed.',
    '4. Report the unit number, what passed, and anything blocking it.'].join('\n').slice(0, BOX);
  return {title, problem, do_today, unit: (x.kind || '').slice(0, 80)};
}

/** The site, responders and hours as plain text, to paste into the monitoring add request. Passwords are not in it. */
export function setupBlock(f: CustomerForm, x: InstallExtra): string {
  const out = [`${cap(f.company)}${x.job ? ' (mHelp job ' + x.job + ')' : ''}`, `Site: ${cap(f.site.name) || 'not named'}`, `Address: ${siteLine(f) || 'not filled in'}`, `Units: ${unitWords(x)}`, '',
    `Monitoring hours: ${hoursText(f)}`, ''];
  for (const r of f.responders) out.push(`Responder ${r.n}: ${r.name || 'no name'} | ${[r.phone1, r.phone2].filter(Boolean).join(' / ') || 'no phone'}${r.email ? ' | ' + r.email : ''}`);
  if (!f.responders.length) out.push('Responders: none on the form');
  if (f.special) out.push('', 'Special instructions: ' + f.special);
  out.push('', 'Verbal passwords are not included. Read them from the signed form in mHelp.');
  return out.join('\n');
}
