// The route rules the morning texts use (cos-route-texts/rules.ts, branch claude/morning-route-texts), copied whole so a
// job in COS names the same units and the same work as the tech's text. A change there must be copied here.
// What the morning route texts say: one opening text, then one per stop with the address, map link, units, the work and
// what the ticket needs before it can close (Cameras Onsite Daily Field Job Closeout Checklist). Pure, so it can be tested.
export type Job = {start: string; allDay?: boolean; tech: string | null; site: string; customer?: string | null; job: string; stage: string; place: string | null; ticket: string | null; ticketStatus: string; hold: boolean; check?: boolean; title?: string | null; address?: string | null; notes?: string[]; more?: boolean};
export type Tech = {id: string; name: string; phone: string};
/** A field unit on mHelp's own list. */
export type Unit = {unit: string; customer: string | null; address: string | null; a: string | null};
export const MAX_TEXT = 1500;
const same = (v: string | null) => (v ?? '').toLowerCase().replace(/[^a-z]/g, '');
// Dialpad text: plain keyboard characters only, so a text is never split into costly pieces.
const keys = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/[^\x20-\x7e\n]/g, '').replace(/ {2,}/g, ' ').trim();
const open = (j: Job) => j.stage !== 'done' && j.stage !== 'withdrawn' && !['closed', 'cancelled', 'ready_ops', 'ready_billing'].includes(j.ticketStatus);
export const jobsFor = (jobs: Job[], name: string) => jobs.filter(j => same(j.tech) === same(name) && open(j)).sort((a, b) => a.start.localeCompare(b.start));
const clock = (iso: string) => new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'}).format(new Date(iso)).replace(/\u202f/g, ' ');
export const dayWords = (day: string) => new Intl.DateTimeFormat('en-US', {timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric'}).format(new Date(day + 'T12:00:00Z'));
/** mHelp sometimes has only the job type where the site name goes. */
const where = (j: Job) => /^(pick-?up|delivery|service call|unit swap|move units?|job)$/i.test(j.site.trim()) ? j.customer || 'see ticket' : j.site;
const line = (j: Job) => [j.allDay ? '' : clock(j.start), j.job, where(j), j.ticket ? '#' + j.ticket : ''].filter(Boolean).join(', ');
const num = (a: string | null | undefined) => /\b\d{2,6}\b/.exec(a ?? '')?.[0] ?? null;
const word = (a: string | null | undefined) => /\b\d{2,6}\b(?:\s+\d\/\d)?\s+(?:[NSEW]\.?\s+)?([A-Za-z]{3,})/.exec(a ?? '')?.[1]?.toLowerCase() ?? null;
export const mapLink = (a: string) => 'https://maps.google.com/?q=' + encodeURIComponent(a.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim()).replace(/%20/g, '+').replace(/%2C/g, ',');
const KIND = /\b(ss(?=\s*\d{3})|solar\s*spotter|solar\s*stand|ss\s*hybrid|spotter|sniper|ranger|helios|cam\s*-?v|recon(?:\s*ii)?|stand|skid)s?\s*#?\s*(\d(?:-\d{2,3})|\d{2,3}(?:\.\d)?(?:HDC?\d?)?)((?:\s*(?:\/|,|and|&)\s*\d{3})*)(?:\s*\(?\s*A#?\s*(\d{6,8})\)?)?/gi;
const cap = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/\b(\w)/g, c => c.toUpperCase()).replace(/Cam ?-?V/i, 'CAM V').replace(/^Ss$/, 'Solar Spotter').replace(/^Ss /, 'SS ').replace(/ Ii$/, ' II');
const id = (s: string) => s.toLowerCase().replace(/^ss(?=\s*\d)/, 'solar spotter').replace(/^st(?=\s*\d)/, 'stand').replace(/[^a-z0-9]/g, '').replace(/^([a-z]+\d{1,4}).*$/, '$1');
const digits = (s: string) => s.replace(/\D/g, '').slice(0, 4);
/** mHelp's list files the unit under this ticket's customer or site. */
const belongs = (u: Unit, j: Job) => [j.site, j.customer ?? ''].map(same).some(k => k.length > 5 ? same(u.customer).includes(k) : k.length > 2 && same(u.customer).startsWith(k));
/** The units a ticket names, in its own order; "Helios 001/002" is two. */
export function unitsNamed(text: string): {name: string; a: string | null}[] {
  const out = new Map<string, {name: string; a: string | null}>();
  for (const m of text.matchAll(KIND)) for (const [i, n] of [m[2], ...(m[3].match(/\d{3}/g) ?? [])].entries()) {
    const name = cap(m[1]) + ' ' + n.toUpperCase(), k = id(name), had = out.get(k), a = i === 0 ? m[4] ?? null : null;
    out.set(k, {name: had && had.name.length > name.length ? had.name : name, a: had?.a ?? a});
  }
  return [...out.values()];
}
// Office lines a tech does not act on: billing, sign-offs, when it was moved.
const OFFICE = /\b(bill|billed|billing|acct|accounting|invoiced?|rent|dispatch(?:ed)?|off rent|last month for the cameras|respectfully|good (?:morning|afternoon)|emailed this in|upload (?:pictures|photos) and notes|per james)\b|^ops notes\b.{0,25}$|\b(?:LLC|Inc)\.?$/i;
export function workOf(j: Job): string[] {
  const head = new Set([j.site, j.customer ?? '', j.title ?? ''].map(same));
  return (j.notes ?? []).map(n => n.replace(/^ops notes\s*:?\s*(?:JM\b)?[\s:\/-]*(?:\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})?[\s:\/-]*/i, '').replace(/[\s\/-]*\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}\s*$/, '').replace(/^\d{1,2}[.)]\s*/, '').trim())
    .filter(n => n.length > 3 && !OFFICE.test(n) && !/^(address|addr)\b/i.test(n) && !head.has(same(n)) && !(j.address && num(n) === num(j.address) && n.length < j.address.length + 40 && word(n) === word(j.address)))
    .filter(n => !/^[A-Z][a-z]+ [A-Z][a-z]+$/.test(n));
}
/** What the ticket needs before the tech leaves, from the closeout checklist. */
export function closeList(job: string, helios: boolean): string[] {
  const k = job.toLowerCase(), pick = /pick-?up/.test(k), swap = /swap/.test(k), put = /deliver|install/.test(k), move = /move/.test(k);
  return [
    swap ? 'Photo of the ID plate on the OLD and the NEW unit, and on the stand. The plate, not the barcode' : 'Photo of the ID plate on the back of each unit and on each stand box. The plate, not the barcode',
    'Unit number and stand number typed in the notes',
    pick ? 'Before photos, photos of everything loaded, and one of the cleared site' : 'Before and after photos, and one overall photo of each unit and stand',
    pick ? 'Count and condition of every unit, stand, panel and battery, and where each one went' : swap ? 'What came out, what went in, and where the old unit went' : put ? 'Exact spot it was set and the monitoring hours' : move ? 'Photo of the new spot and the outlet' : 'The problem, what fixed it and the parts used',
    'Notes: time you got there, what you did, anything left undone',
    pick ? 'Call Victor before you leave: he confirms the units are off monitoring and any camera still there is good' : 'Call Victor before you leave: he checks live view, recording and alarms on every camera there',
    'Victor\'s name and the time he said OK, in the notes',
    ...(helios && !pick ? ['If you changed a Helios battery or box: photo inside showing 100% and the switch on SOLAR'] : []),
  ];
}
export function unitsFor(j: Job, list: Unit[]): {units: string[]; address: string | null; other: string | null} {
  const at = (u: Unit) => !!num(j.address) && num(u.address) === num(j.address) && word(u.address) === word(j.address);
  const ours = list.filter(u => at(u) || belongs(u, j)), own = (n: string) => ours.find(u => id(u.unit) === id(n)) ?? null;
  // "solar Spotter 023" in the words and "Spotter 023" on the site's list are one unit: keep the one that is really there.
  const all = unitsNamed([j.title ?? '', ...(j.notes ?? [])].join(' \n ')), named = all.filter(n => own(n.name) || !all.some(o => o !== n && digits(o.name) === digits(n.name) && own(o.name)));
  const code = (n: {name: string; a: string | null}) => { const any = list.filter(u => id(u.unit) === id(n.name)); return n.a ?? own(n.name)?.a ?? (any.length === 1 ? any[0].a : null); };
  const units = named.length ? named.map(n => n.name + (code(n) ? ` (A#${code(n)})` : '')) : list.filter(at).slice(0, 8).map(u => u.unit.replace(/\s+/g, ' ') + (u.a ? ` (A#${u.a})` : ''));
  const listed = /deliver|install/i.test(j.job) ? null : named.map(n => own(n.name)).find(r => r?.address)?.address ?? null;
  return {units, address: j.address ?? listed, other: j.address && num(j.address) && num(listed) && num(listed) !== num(j.address) ? listed : null};
}
/** One stop, in one text, or two when the work is long. */
export function stopTexts(j: Job, n: number, of: number, list: Unit[]): string[] {
  const u = unitsFor(j, list), work = workOf(j), t = j.ticket ? '#' + j.ticket : 'the ticket';
  const a = [`STOP ${n} of ${of}${j.allDay ? '' : ', about ' + clock(j.start)}`, `${j.job.toUpperCase()}: ${where(j)}`, `Ticket ${t}`, '',
    u.address ? 'Address: ' + u.address : 'Address: not on the ticket. Ask Victor before you drive.', ...(u.address ? ['Map: ' + mapLink(u.address)] : []),
    ...(u.other ? [`CHECK FIRST: mHelp's unit list has ${u.other}. Ask Victor which one is right.`] : []),
    ...(j.more ? ['Contact and any gate info are on the ticket.'] : []), '',
    u.units.length ? 'Units: ' + u.units.join(', ') : 'Units: none listed on the ticket. Ask Victor before you load.', '',
    'What to do:', ...(j.title ? ['- ' + j.title] : []), ...work.map(w => '- ' + w), ...(!j.title && !work.length ? ['- Nothing written on the ticket. Ask Victor before you go.'] : [])];
  const b = [`BEFORE YOU LEAVE, put all of this on ticket ${t}:`, ...closeList(j.job, u.units.some(x => /helios/i.test(x))).map(c => '[ ] ' + c), 'Missing any of it, the ticket stays open.'];
  const one = keys([...a, '', ...b].join('\n'));
  if (one.length <= MAX_TEXT) return [one];
  let first = keys(a.join('\n'));
  if (first.length > MAX_TEXT) { const tail = '\n- More is on the ticket. Read it before you start.'; first = first.slice(0, MAX_TEXT - tail.length).replace(/\n[^\n]*$/, '') + tail; }
  return [first, keys([`STOP ${n} of ${of}, ${where(j)}`, ...b].join('\n'))];
}
/** One tech's day, or null when nothing is booked. A HOLD stop is never numbered as part of the route. */
export function routeTexts(tech: string, day: string, jobs: Job[], list: Unit[] = []): string[] | null {
  const mine = jobsFor(jobs, tech); if (!mine.length) return null;
  const go = mine.filter(j => !j.hold), hold = mine.filter(j => j.hold);
  const out = [`COS: Good morning ${tech.split(' ')[0]}. ${dayWords(day)}:`];
  if (go.length) go.forEach((j, i) => out.push(`${i + 1}. ${line(j)}`)); else out.push('No stop is cleared to go yet.');
  if (hold.length) { out.push('', 'ON HOLD, do not go until you are told it is a go:'); hold.forEach(j => out.push(`- ${line(j)}`)); }
  out.push('', (go.length ? (go.length > 1 ? 'Each stop comes next in its own text. ' : 'The details come next. ') : '') + 'Times are estimates. Finish your truck checks before you leave. Drive safe.');
  return [keys(out.join('\n')), ...go.flatMap((j, i) => stopTexts(j, i + 1, go.length, list))];
}
/** What the Owner is told after a run. Names, never numbers. */
export function ownerNote(day: string, r: {sent: string[]; none: string[]; failed: string[]; unassigned: number}): string {
  return [`Route texts, ${dayWords(day)}.`, r.sent.length ? `Sent: ${r.sent.join(', ')}.` : 'None sent.', r.failed.length ? `NOT fully sent: ${r.failed.join(', ')}.` : '',
    r.none.length ? `Nothing booked for: ${r.none.join(', ')}.` : '', r.unassigned ? `${r.unassigned} job(s) with no Service tech.` : ''].filter(Boolean).join(' ');
}
