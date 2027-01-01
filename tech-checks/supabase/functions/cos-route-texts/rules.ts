// What the morning route text says. Pure, so it can be tested without a server.
export type Job = {start: string; allDay?: boolean; tech: string | null; site: string; customer?: string | null; job: string; stage: string; place: string | null; ticket: string | null; ticketStatus: string; hold: boolean; check?: boolean};
export type Tech = {id: string; name: string; phone: string};
export const MAX_TEXT = 1400;
const same = (v: string | null) => (v ?? '').toLowerCase().replace(/[^a-z]/g, '');
// Dialpad text: plain keyboard characters only, so a text is never split into costly pieces.
const keys = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...').replace(/[^\x20-\x7e\n]/g, '').replace(/ {2,}/g, ' ').trim();
const open = (j: Job) => j.stage !== 'done' && j.stage !== 'withdrawn' && !['closed', 'cancelled', 'ready_ops', 'ready_billing'].includes(j.ticketStatus);
export const jobsFor = (jobs: Job[], name: string) => jobs.filter(j => same(j.tech) === same(name) && open(j)).sort((a, b) => a.start.localeCompare(b.start));
const clock = (iso: string) => new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'}).format(new Date(iso)).replace(/\u202f/g, ' ');
export const dayWords = (day: string) => new Intl.DateTimeFormat('en-US', {timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric'}).format(new Date(day + 'T12:00:00Z'));
/** mHelp sometimes has only the job type where the site name goes. */
const where = (j: Job) => /^(pick-?up|delivery|service call|unit swap|move units?|job)$/i.test(j.site.trim()) ? j.customer || 'see ticket' : j.site;
const line = (j: Job) => [j.allDay ? '' : clock(j.start), j.job, where(j), j.place && !where(j).toLowerCase().includes(j.place.toLowerCase()) ? j.place : '', j.ticket ? '#' + j.ticket : ''].filter(Boolean).join(', ');
/** One tech's day, or null when nothing is booked for them. A HOLD stop is never numbered as part of the route. */
export function routeText(tech: string, day: string, jobs: Job[]): string | null {
  const mine = jobsFor(jobs, tech); if (!mine.length) return null;
  const go = mine.filter(j => !j.hold), hold = mine.filter(j => j.hold);
  const out = [`COS: Good morning ${tech.split(' ')[0]}. Your route for ${dayWords(day)}:`];
  if (go.length) go.forEach((j, i) => out.push(`${i + 1}. ${line(j)}${j.check ? ' (check with Victor that access is set before you go)' : ''}`)); else out.push('No stop is cleared to go yet.');
  if (hold.length) { out.push('', 'ON HOLD - do not go until you are told it is a go:'); hold.forEach(j => out.push(`- ${line(j)}`)); }
  out.push('', 'Times are estimates. Open each ticket in mHelp for the address, contact and notes. Finish your truck checks before you leave. Drive safe.');
  const text = keys(out.join('\n'));
  if (text.length > MAX_TEXT) throw Error('too_long');
  return text;
}
/** What the Owner is told after a run. Names, never numbers. */
export function ownerNote(day: string, r: {sent: string[]; none: string[]; failed: string[]; unassigned: number}): string {
  return [`Route texts, ${dayWords(day)}.`, r.sent.length ? `Sent: ${r.sent.join(', ')}.` : 'None sent.', r.failed.length ? `NOT sent: ${r.failed.join(', ')}.` : '',
    r.none.length ? `Nothing booked for: ${r.none.join(', ')}.` : '', r.unassigned ? `${r.unassigned} job(s) with no Service tech.` : ''].filter(Boolean).join(' ');
}
