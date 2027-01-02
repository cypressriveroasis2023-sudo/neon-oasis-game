// The camera walk test, pure rules (James Martin, 1 Jan 2027: "Camera test, never worked the way I hoped"; "A"). The tech
// stands at each camera and taps I'm here; COS takes a live picture; the tech says whether he is in it; Watchful's alarm is
// marked by itself when the site is armed. Nothing is asked twice and nothing is called good without a new picture.
export type Ref = { kind: 'alibi'; id: number } | { kind: 'nvr'; recorder: number; channel: number } | { kind: 'av'; device: number; port: number };
export type Alarm = { state: 'wait' | 'yes' | 'none' | 'off' | 'unknown'; at: string | null; ref: string };
export type Cam = { key: string; name: string; ref: Ref; state: 'open' | 'seen' | 'good' | 'bad' | 'skipped'; tries: number; here_at: string | null; left_at: string | null; pic_at: string | null; why: string; reason: string; note: string; photo: string; alarm: Alarm };
export type Site = { id: string; name: string; zone: string; armed: Record<string, string[]> } | null;
export type Test = { id: string; unit_key: string; customer: string; tech_id: string; tech_name: string; started_at: string; finished_at: string | null; status: 'open' | 'sent' | 'looked'; cams: Cam[]; site: Site; note: string; drive_folder: string | null; rev: number };
export const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
export const sameUnit = (a: string, b: string) => a.replace(/[^a-z0-9]/gi, '').toUpperCase() === b.replace(/[^a-z0-9]/gi, '').toUpperCase();
export const REASONS: Record<string, string> = { reach: 'Could not get to it', customer: 'Customer stopped me', broken: 'Camera is broken', other: 'Something else' };
export const MAX_TRIES = 8;
const ALARM_MS = 5 * 60_000, LEAD_MS = 30_000;
export const noAlarm = (site: Site): Alarm => ({ state: site ? 'wait' : 'unknown', at: null, ref: '' });

/** "SS038_1", "Helios 018 Cam 001", "Camera 2 (new)" -> 1, 18 is the unit so 1, 2. null when the name carries no camera number. */
export function camNumber(name: string): number | null {
  const s = String(name || ''), m = /cam(?:era)?\s*[-_#:]?\s*0*(\d{1,2})(?!\d)/i.exec(s) ?? /_0*(\d{1,2})(?!\d)/.exec(s);
  return m ? Number(m[1]) : null;
}
/** Is the site armed by its regular Watchful week at this moment? Day 0 is Sunday, as Watchful gives it. */
export function armedAt(site: Site, ms: number): boolean {
  if (!site) return false;
  let p: Record<string, string>;
  try { p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: site.zone || 'America/Chicago', hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map(x => [x.type, x.value])); }
  catch { return false; }
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), t = `${p.hour}:${p.minute}:${p.second}`;
  return (site.armed[String(day)] ?? []).some(r => { const [a, b] = String(r).split('-'); return !!a && !!b && a <= t && t <= b; });
}
export type Seen = { ref: string; at: string; camera: string };
/** Marks each camera's alarm from what Watchful has at the site. An alarm counts for a camera only while the tech stood at it
 * (from 30 s before he tapped to when he tapped at the next one, 5 minutes at most), and never when Watchful names another camera or unit. */
export function markAlarms(t: Test, seen: Seen[], complete: boolean, now: number): Cam[] {
  const used = new Set<string>(), unit = /\d+(?!.*\d)/.exec(t.unit_key)?.[0];
  const order = t.cams.filter(c => c.here_at).sort((a, b) => a.here_at!.localeCompare(b.here_at!));
  const out = new Map<string, Alarm>();
  for (const c of order) {
    if (!t.site) { out.set(c.key, noAlarm(null)); continue; }
    if (c.alarm.state === 'yes') { out.set(c.key, c.alarm); used.add(c.alarm.ref); continue; }
    const from = Date.parse(c.here_at!), next = c.left_at ? Date.parse(c.left_at) : Infinity, to = Math.min(from + ALARM_MS, next);
    const hit = seen.filter(s => !used.has(s.ref)).sort((a, b) => a.at.localeCompare(b.at)).find(s => {
      const at = Date.parse(s.at); if (!(at >= from - LEAD_MS && at <= to)) return false;
      const lead = /^\s*0*(\d{2,4})\b/.exec(s.camera); if (lead && unit && Number(lead[1]) !== Number(unit)) return false;
      const theirs = camNumber(s.camera), ours = camNumber(c.name);
      return theirs === null || ours === null || theirs === ours;
    });
    if (hit) { used.add(hit.ref); out.set(c.key, { state: 'yes', at: hit.at, ref: hit.ref }); }
    else if (!armedAt(t.site, from)) out.set(c.key, { state: 'off', at: null, ref: '' });
    // Watchful gets two more minutes to show an alarm, and "no alarm" is only said on a complete read.
    else out.set(c.key, { state: complete && now > to + 120_000 ? 'none' : 'wait', at: null, ref: '' });
  }
  return t.cams.map(c => out.has(c.key) ? { ...c, alarm: out.get(c.key)! } : c);
}
const clock = (iso: string | null) => iso ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '';
export function camWords(c: Cam, sent: boolean): { tone: 'good' | 'bad' | 'warn' | 'open'; said: string; alarm: string } {
  const alarm = !c.here_at || c.state === 'open' || c.state === 'skipped' ? '' : c.alarm.state === 'yes' ? 'Alarm came in at ' + clock(c.alarm.at) : c.alarm.state === 'off' ? 'Alarm not tested. The site was not armed.'
    : c.alarm.state === 'none' ? 'No alarm came in' : c.alarm.state === 'unknown' ? 'Alarm not tested. COS has no Watchful site for this unit.' : sent ? 'Alarm not confirmed' : 'Waiting for the alarm';
  if (c.state === 'good') return { tone: c.alarm.state === 'none' ? 'warn' : 'good', said: 'Camera good at ' + clock(c.pic_at) + '. The tech was in the picture.', alarm };
  if (c.state === 'bad') return { tone: 'bad', said: 'Live picture came in, but the tech was not in it.', alarm };
  if (c.state === 'skipped') return { tone: 'bad', said: 'Not tested: ' + (REASONS[c.reason] ?? c.reason), alarm };
  return { tone: 'open', said: c.why || (c.state === 'seen' ? 'Picture is in. Is the tech in it?' : 'Not tested yet'), alarm };
}
/** What a screen gets: never an address, port, login or camera id. */
export function show(t: Test, now = Date.now()) {
  const sent = t.status !== 'open';
  const cams = t.cams.map((c, i) => ({ key: c.key, n: i + 1, name: c.name, state: c.state, tries: c.tries, here: clock(c.here_at), why: c.why, note: c.note, photo: c.photo, alarmState: c.alarm.state, ...camWords(c, sent) }));
  const n = (f: (c: Cam) => boolean) => t.cams.filter(f).length;
  return { id: t.id, unit: t.unit_key, customer: t.customer, tech: t.tech_name, status: t.status, started: clock(t.started_at), finished: clock(t.finished_at),
    day: new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(t.started_at)), site: t.site?.name ?? '', armed: armedAt(t.site, now), note: t.note,
    folder: t.drive_folder ? 'https://drive.google.com/drive/folders/' + t.drive_folder : '', cams,
    tally: { total: t.cams.length, good: n(c => c.state === 'good'), bad: n(c => c.state === 'bad'), skipped: n(c => c.state === 'skipped'), left: n(c => c.state === 'open' || c.state === 'seen'), alarms: n(c => c.alarm.state === 'yes'), noAlarm: n(c => c.alarm.state === 'none') } };
}
export function jpegBytes(v: unknown): Uint8Array | null {
  if (typeof v !== 'string' || v.length < 200 || v.length > 4_000_000 || !/^[A-Za-z0-9+/]+=*$/.test(v)) return null;
  try { const s = atob(v), b = Uint8Array.from(s, c => c.charCodeAt(0)); return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? b : null; } catch { return null; }
}
