// Field jobs in COS: the rules, pure (no reads, no clock of their own). James Martin, 1 Jan 2027: "I would love the
// techs to use cos instead of MHelp"; "telling them what this is and what they need to do is critical. I need this to
// be the step by step"; a stuck tech finishes with a reason; only he approves; and, 9:38 AM: "We need to know if the
// stand or pole or solar panel or batteries etc. I need all equipment documented." First version: pick-ups only.
// The steps are his Daily Field Job Closeout Checklist for a pick-up, one screen each. Every piece with a number plate
// (unit, stand, pole, skid) is its own step; panels, batteries, poles and cords are counted, zero included.
import { mapLink, unitsFor, workOf, type Job as RouteJob, type Unit } from './route.ts';

export type Role = 'owner' | 'it' | 'service';
export type Status = 'assigned' | 'on_site' | 'review' | 'approved' | 'sent_back';
export type StepKind = 'photo' | 'item' | 'parts' | 'tick';
export type StepDef = { key: string; title: string; short: string; kind: StepKind; item: string; min: number; max: number; button: string; lines: string[] };
export type Photo = { id: string; at: string };
export type StepRow = { job_id: string; key: string; state: 'open' | 'done' | 'skipped'; at: string | null; reason: string | null; note: string | null; value: Record<string, unknown> | null; photos: Photo[] };
export type JobRow = { id: string; day: string; ticket: string; tech_id: string; tech_name: string; kind: 'pickup'; site: string; customer: string; address: string; start_at: string | null;
  position: number; of_stops: number; said: string; units: string[]; plan: StepDef[]; status: Status; arrived_at: string | null; finished_at: string | null; tech_note: string; back_note: string;
  decided_at: string | null; decided_by: string | null; drive_folder: string | null; created_at?: string };

export const NOTE_MAX = 1000, GEAR_MAX = 6;
export const REASONS: Record<string, string> = { signal: 'No signal here', victor: 'Can\u2019t reach Victor', customer: 'Customer won\u2019t allow it', other: 'Something else' };
export const ANSWERS: Record<string, string> = { took: 'Took it', left: 'Left it here', missing: 'Not here' };
/** The loose parts a pick-up counts. Every one needs a number, zero included. */
export const PARTS: { key: string; label: string }[] = [{ key: 'panels', label: 'Solar panels' }, { key: 'batteries', label: 'Batteries' }, { key: 'poles', label: 'Poles' }, { key: 'cords', label: 'Power cords' }];

const unitName = (u: string) => u.replace(/\s*\(A#.*$/, '').trim();
/** A pick-up, in the order it is done, for the equipment COS expects at the site. */
export function planFor(gear: string[]): StepDef[] {
  const names = gear.slice(0, GEAR_MAX).map(unitName), all = names.length ? names.join(', ') : 'the unit';
  const items: StepDef[] = (names.length ? names : ['']).map((g, i) => ({ key: 'item' + (i + 1), title: g || 'The unit', short: g || 'Unit', kind: 'item', item: g, min: 1, max: 3, button: 'Take the plate photo',
    lines: [g ? `Find ${g} and its ID plate.` : 'Find the ID plate on the back of the unit.', 'Photo of the whole plate. Not the barcode.', 'Type the number from the plate, then say what you did with it.'] }));
  return [
    { key: 'before', title: 'Before photos', short: 'Before photos', kind: 'photo', item: '', min: 3, max: 6, button: 'Take a photo',
      lines: ['Before you touch anything.', 'Three photos: the front, the side, and where it plugs in.', 'Show any damage that is already there.'] },
    ...items,
    { key: 'parts', title: 'Panels, batteries and the rest', short: 'Panels, batteries, poles, cords', kind: 'parts', item: '', min: 1, max: 6, button: 'Take a photo',
      lines: ['Count what you are taking. Tap a number for each one, even zero.', 'One photo of the parts together.', 'Found something of ours that COS did not list? Type it in.'] },
    { key: 'loaded', title: 'Loaded on the truck', short: 'Loaded on the truck', kind: 'photo', item: '', min: 2, max: 6, button: 'Take a photo',
      lines: [`Load ${all} and everything that came with it.`, 'Two photos: the whole load, and how it is strapped.', 'Every piece you counted goes in the picture.'] },
    { key: 'cleared', title: 'Photo of the cleared site', short: 'Cleared site photo', kind: 'photo', item: '', min: 1, max: 3, button: 'Take the photo',
      lines: ['Stand back where the unit was.', 'Show nothing of ours is left.', 'One photo is enough.'] },
    { key: 'victor', title: 'Call Victor', short: 'Victor: off monitoring', kind: 'tick', item: '', min: 0, max: 0, button: 'Victor said OK',
      lines: ['Call Victor before you leave.', `He takes ${all} off monitoring.`, 'Tap the button when he says it is done.'] },
  ];
}

export const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const centralDay = (now: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const clock = (iso: string | null | undefined) => iso ? new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)).replace(/\u202f/g, ' ') : '';
const text = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/\r/g, '').trim().slice(0, max) : '';
const digits = (s: string) => (s.match(/\d+/g) ?? []).join('').replace(/^0+/, '');
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const streetNo = (a: string | null | undefined) => /\b\d{2,6}\b/.exec(a ?? '')?.[0] ?? null;
const streetWord = (a: string | null | undefined) => /\b\d{2,6}\b(?:\s+\d\/\d)?\s+(?:[NSEW]\.?\s+)?([A-Za-z]{3,})/.exec(a ?? '')?.[1]?.toLowerCase() ?? null;
const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export const isPickup = (j: RouteJob) => /pick-?\s?up/i.test(j.job) && !j.hold && !!j.ticket;
const generic = (s: string) => /^(pick-?up|delivery|service call|unit swap|move units?|job)$/i.test(s.trim());

/** Everything COS expects at the stop: the units the ticket names, then whatever else mHelp lists at that street address
 * (stands, poles, skids, other units). The ticket's own units come first. */
export function gearFor(j: RouteJob, list: Unit[]): { gear: string[]; address: string } {
  const u = unitsFor(j, list), address = u.address ?? '';
  const gear = [...u.units], have = new Set(gear.map(g => keyOf(unitName(g))));
  const no = streetNo(address), word = streetWord(address);
  if (no && word) for (const x of list) {
    if (streetNo(x.address) !== no || streetWord(x.address) !== word) continue;
    const name = x.unit.replace(/\s+/g, ' ').trim(), k = keyOf(name);
    if (!have.has(k)) { have.add(k); gear.push(name + (x.a ? ` (A#${x.a})` : '')); }
  }
  return { gear: gear.slice(0, GEAR_MAX), address };
}

/** One stop from the mHelp schedule as a COS job. Gate codes and phone numbers never reach here (cos-route-read drops them). */
export function jobFromRoute(j: RouteJob, n: number, of: number, list: Unit[], tech: { id: string; name: string }, day: string) {
  const g = gearFor(j, list), work = workOf(j);
  return { day, ticket: String(j.ticket), tech_id: tech.id, tech_name: tech.name, kind: 'pickup' as const,
    site: (generic(j.site) ? j.customer || 'Pick-up' : j.site).slice(0, 120), customer: (j.customer ?? '').slice(0, 120), address: g.address.slice(0, 200),
    start_at: j.allDay ? null : j.start, position: n, of_stops: of, said: work.slice(0, 3).join(' ').slice(0, 400), units: g.gear, plan: planFor(g.gear) };
}
/** Today's other stops, which stay in mHelp for now: one plain line each. */
export const otherLine = (j: RouteJob) => [j.allDay ? '' : clock(j.start), j.job, generic(j.site) ? j.customer || '' : j.site, j.ticket ? '#' + j.ticket : '', j.hold ? 'ON HOLD, do not go' : ''].filter(Boolean).join(' \u00b7 ');

/** Does the number typed match the piece COS expected? null = nothing to compare with. */
export function numberMatch(typed: string, expected: string): boolean | null {
  const want = digits(unitName(expected));
  return want ? digits(typed) === want : null;
}

export type Check = { ok: true; row: Pick<StepRow, 'state' | 'reason' | 'note' | 'value'> } | { ok: false; error: string };
const done = (value: Record<string, unknown> | null, note: string | null): Check => ({ ok: true, row: { state: 'done', reason: null, note, value } });
/** A step the tech says is done. Photos are already saved one by one, so a step only counts them. */
export function checkDone(def: StepDef, b: Record<string, unknown>, have: number): Check {
  if (def.kind === 'photo') return have >= def.min ? done(null, null) : { ok: false, error: def.min === 1 ? 'Take the photo first.' : `This step needs ${def.min} photos. You have ${have}.` };
  if (def.kind === 'item') {
    const answer = String(b.answer ?? ''), note = text(b.note, 300);
    if (!Object.hasOwn(ANSWERS, answer)) return { ok: false, error: 'Tap Took it, Left it here or Not here.' };
    if (answer !== 'took') return note.length >= 5 ? done({ answer, number: '', condition: '', match: null }, note) : { ok: false, error: 'Say why, in a few words. James reads this.' };
    const number = text(b.number, 40), condition = String(b.condition ?? '');
    if (have < 1) return { ok: false, error: 'Take the plate photo first.' };
    if (!/\d/.test(number)) return { ok: false, error: 'Type the number from the plate.' };
    if (condition !== 'good' && condition !== 'damaged') return { ok: false, error: 'Tap Good or Damaged.' };
    if (condition === 'damaged' && note.length < 5) return { ok: false, error: 'Say what is damaged.' };
    return done({ answer, number, condition, match: numberMatch(number, def.item) }, note || null);
  }
  if (def.kind === 'parts') {
    const counts: Record<string, number> = {};
    for (const p of PARTS) {
      const n = (b.counts as Record<string, unknown> | undefined)?.[p.key];
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 40) return { ok: false, error: `Tap a number for ${p.label.toLowerCase()}, even if it is zero.` };
      counts[p.key] = n;
    }
    const any = Object.values(counts).some(n => n > 0), other = text(b.other, 300);
    if ((any || other) && have < 1) return { ok: false, error: 'Take one photo of the parts.' };
    return done({ counts, other }, text(b.note, NOTE_MAX) || null);
  }
  return done(null, null);
}
export function checkSkip(b: Record<string, unknown>): Check {
  const reason = String(b.reason ?? ''), note = text(b.note, 300);
  if (!Object.hasOwn(REASONS, reason)) return { ok: false, error: 'Pick a reason.' };
  if (note.length < 5) return { ok: false, error: 'Tell James what happened, in a few words.' };
  return { ok: true, row: { state: 'skipped', reason, note, value: null } };
}

export type StepView = StepDef & { n: number; state: 'todo' | 'open' | 'done' | 'skipped'; at: string | null; time: string; reason: string | null; reasonText: string; note: string;
  value: Record<string, unknown> | null; photos: Photo[]; said: string; flag: string };
/** What a finished step says, in plain words, and what about it James should look at (flag). */
function saidOf(d: StepDef, r: StepRow | undefined): { said: string; flag: string } {
  if (!r || r.state === 'open') return { said: '', flag: '' };
  if (r.state === 'skipped') return { said: 'Skipped', flag: `Skipped: ${REASONS[r.reason ?? ''] ?? 'no reason'}. "${r.note ?? ''}"` };
  const v = r.value ?? {};
  if (d.kind === 'item') {
    if (v.answer === 'left') return { said: 'Left on site', flag: `${d.short} was left on site. "${r.note ?? ''}"` };
    if (v.answer === 'missing') return { said: 'Not found', flag: `${d.short} was not there. "${r.note ?? ''}"` };
    const wrong = v.match === false ? `He typed ${String(v.number)}. COS expected ${d.item}.` : '', hurt = v.condition === 'damaged' ? `Damaged: "${r.note ?? ''}"` : '';
    return { said: `Took it \u00b7 plate ${String(v.number)} \u00b7 ${v.condition === 'damaged' ? 'damaged' : 'good'}`, flag: [wrong, hurt].filter(Boolean).join(' ') };
  }
  if (d.kind === 'parts') {
    const c = (v.counts ?? {}) as Record<string, number>, other = String(v.other ?? '');
    return { said: PARTS.map(p => `${c[p.key] ?? 0} ${p.label.toLowerCase()}`).join(', ') + (other ? ` \u00b7 also: ${other}` : ''), flag: other ? `Not on COS\u2019s list: ${other}` : '' };
  }
  if (d.kind === 'photo') return { said: plural(r.photos.length, 'photo'), flag: '' };
  return { said: 'Tech says Victor confirmed', flag: '' };
}
export function stepViews(job: Pick<JobRow, 'plan'>, rows: StepRow[]): StepView[] {
  return job.plan.map((d, i) => {
    const r = rows.find(x => x.key === d.key);
    return { ...d, n: i + 1, state: r?.state ?? 'todo', at: r?.at ?? null, time: r && r.state !== 'open' ? clock(r.at) : '', reason: r?.reason ?? null, reasonText: r?.reason ? REASONS[r.reason] ?? '' : '',
      note: r?.note ?? '', value: r?.value ?? null, photos: r?.photos ?? [], ...saidOf(d, r) };
  });
}
export type Tally = { total: number; done: number; skipped: number; left: number; next: string | null; flags: number; photos: number };
export function tally(steps: StepView[]): Tally {
  const ok = steps.filter(s => s.state === 'done').length, skipped = steps.filter(s => s.state === 'skipped').length;
  return { total: steps.length, done: ok, skipped, left: steps.length - ok - skipped, next: steps.find(s => s.state === 'todo' || s.state === 'open')?.key ?? null,
    flags: steps.filter(s => s.flag).length, photos: steps.reduce((n, s) => n + s.photos.length, 0) };
}
/** The one sentence at the top of the review. It only says what was saved. */
export function verdict(t: Tally): string {
  const a = `${t.done} of ${t.total} are in.`;
  return t.left ? `${a} ${plural(t.left, 'step is', 'steps are')} not finished.` : t.skipped ? `${a} ${t.skipped} ${t.skipped === 1 ? 'was' : 'were'} skipped.` : `All ${t.total} are in.`;
}
/** Every piece of equipment, by what happened to it. */
export function gearSummary(steps: StepView[]) {
  const took: string[] = [], left: string[] = [], missing: string[] = [], unknown: string[] = [];
  for (const s of steps) {
    if (s.kind === 'item') {
      const a = s.state === 'done' ? String(s.value?.answer ?? '') : '';
      (a === 'took' ? took : a === 'left' ? left : a === 'missing' ? missing : unknown).push(s.short);
    }
    if (s.kind === 'parts') {
      if (s.state !== 'done') { unknown.push('panels, batteries, poles and cords'); continue; }
      const c = (s.value?.counts ?? {}) as Record<string, number>;
      for (const p of PARTS) if ((c[p.key] ?? 0) > 0) took.push(plural(c[p.key], p.label.toLowerCase().replace(/s$/, ''), p.label.toLowerCase()));
      if (s.value?.other) took.push(String(s.value.other));
    }
  }
  return { took, left, missing, unknown };
}

const STATUS_WORD: Record<Status, string> = { assigned: 'Not started', on_site: 'On site', review: 'Ready for review', approved: 'Approved', sent_back: 'Sent back' };
export type AskRow = { id: string; job_id: string; kind: 'help' | 'equipment'; text: string; by_id: string; at: string; answer: string | null; answered_at: string | null };
export const ASKS: Record<string, string> = { help: 'Help from James', equipment: 'Equipment from the shop' };
export function checkAsk(b: Record<string, unknown>): { ok: true; kind: 'help' | 'equipment'; text: string } | { ok: false; error: string } {
  const kind = String(b.kind ?? ''), words = text(b.text, NOTE_MAX);
  if (kind !== 'help' && kind !== 'equipment') return { ok: false, error: 'Pick what you need.' };
  return words.length >= 5 ? { ok: true, kind, text: words } : { ok: false, error: kind === 'help' ? 'Write what you need from James.' : 'Write what you need from the shop.' };
}
export function jobView(j: JobRow, rows: StepRow[], asks: AskRow[] = []) {
  const steps = stepViews(j, rows.filter(r => r.job_id === j.id)), t = tally(steps);
  return { id: j.id, day: j.day, ticket: j.ticket, kind: j.kind, kindWord: 'Pick-up', site: j.site, customer: j.customer, address: j.address, map: j.address ? mapLink(j.address) : '',
    start: clock(j.start_at), position: j.position, of: j.of_stops, said: j.said, units: j.units, gear: j.plan.filter(d => d.kind === 'item' && d.item).map(d => d.item),
    status: j.status, statusWord: STATUS_WORD[j.status], tech: j.tech_name, arrived: clock(j.arrived_at), finished: clock(j.finished_at), arrived_at: j.arrived_at, finished_at: j.finished_at,
    techNote: j.tech_note, backNote: j.back_note, decided: clock(j.decided_at), folder: j.drive_folder ? 'https://drive.google.com/drive/folders/' + j.drive_folder : '',
    steps, tally: t, verdict: verdict(t), flags: steps.filter(s => s.flag).map(s => s.flag), equipment: gearSummary(steps),
    asks: asks.filter(a => a.job_id === j.id).sort((a, b) => a.at.localeCompare(b.at)).map(a => ({ id: a.id, kind: a.kind, kindWord: ASKS[a.kind], text: a.text, time: clock(a.at), answer: a.answer ?? '', answered: clock(a.answered_at) })) };
}
export type JobView = ReturnType<typeof jobView>;

/** What Tech Check knows about the tech's day (public.cos_my_day_v1), as the screen shows it. Nothing is guessed:
 * a piece he took on a COS pick-up counts as still to bring back until Tech Check has a return for that number. */
export type DayRaw = { inspection: string | null; stock: string | null; take_in: { what: string; from: string; at: string; why: string }[]; returned: { family: string; tag: string | null; at: string; state: string }[] };
const WHY: Record<string, string> = { truck_replenishment: 'for your truck', truck_to_truck: 'from another truck', installation: 'for an install', swap: 'for a swap' };
export function dayView(raw: DayRaw | null, jobs: JobView[]) {
  if (!raw) return null;
  const back: { what: string; note: string; waiting: boolean }[] = raw.returned.filter(r => r.state !== 'checked_in').map(r => ({ what: [r.family, r.tag].filter(Boolean).join(' '), note: `Sent back ${clock(r.at)} \u00b7 Victor has not checked it in`, waiting: true }));
  for (const j of jobs) for (const s of j.steps) {
    if (s.kind !== 'item' || s.state !== 'done' || s.value?.answer !== 'took') continue;
    const no = digits(String(s.value.number ?? ''));
    if (raw.returned.some(r => digits(r.tag ?? '') === no && (!j.arrived_at || Date.parse(r.at) >= Date.parse(j.arrived_at)))) continue;
    back.push({ what: s.item || 'Unit ' + String(s.value.number ?? ''), note: `From the ${j.site} pick-up \u00b7 give it to Victor and send it back in Tech Check`, waiting: false });
  }
  return { checks: [{ key: 'inspection', title: 'Truck and trailer inspection', done: !!raw.inspection, time: clock(raw.inspection) }, { key: 'stock', title: 'Truck stock check', done: !!raw.stock, time: clock(raw.stock) }],
    takeIn: raw.take_in.map(t => ({ what: t.what || 'Equipment', from: t.from || 'IT', time: clock(t.at), why: WHY[t.why] ?? '' })), bringBack: back };
}

/** What Tech Check has waiting for IT (public.cos_it_day_v1), as Victor's screen shows it. Read only; nothing is guessed:
 * every line is a record a tech or IT saved. */
export type ItRaw = {
  take_in: { id: string; family: string | null; tag: string | null; from: string | null; at: string; used: string | null; note: string | null; review: boolean }[];
  unsigned: { what: string | null; to: string | null; at: string; why: string | null }[];
  differences: { what: string | null; to: string | null; at: string }[];
  trucks: { tech: string; type: string; used: boolean; ready: number }[];
  shelf: { family: string; ready: number }[] | null;
  /** How many of each kind the shelf wants (at least 2, or one per Service tech). Older answers do not carry it. */
  want?: number | null;
  not_ready: { family: string | null; tag: string | null; needs: unknown; note: string | null; at: string }[];
  repairs: { family: string | null; tag: string | null; since: string; problem: string | null; from: string | null }[];
  asks: { id: string; job: string; text: string; at: string; tech: string | null; site: string | null; ticket: string | null }[];
};
/** The shelf is low on a kind when fewer are ready than it wants: never fewer than this, and one per Service tech
 * (the shelf page's own rule, start-here/shelf.js LEAST / shelfWant; the database counts the techs and sends `want`). */
export const SHELF_LEAST = 2;
const SENT_FOR: Record<string, string> = { truck_replenishment: 'for the truck', installation: 'for an install', swap: 'for a swap' };
/** "Wed 2:51 PM" in Central time; today's is just the time. */
export function dayClock(iso: string | null | undefined, now: number): string {
  if (!iso || !Number.isFinite(Date.parse(iso))) return '';
  const same = centralDay(Date.parse(iso)) === centralDay(now);
  return (same ? '' : new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short' }).format(new Date(iso)) + ' ') + clock(iso);
}
/** Whole Central days between a saved time and now: 0 = today. */
export function daysSince(iso: string | null | undefined, now: number): number {
  if (!iso || !Number.isFinite(Date.parse(iso))) return 0;
  return Math.max(0, Math.round((Date.parse(centralDay(now) + 'T12:00:00Z') - Date.parse(centralDay(Date.parse(iso)) + 'T12:00:00Z')) / 86400000));
}
const famTag = (family: string | null | undefined, tag: string | null | undefined) => [family, tag].map(x => String(x ?? '').trim()).filter(Boolean).join(' ') || 'Equipment';
export function itView(raw: ItRaw, now: number) {
  const list = <T,>(x: T[] | null | undefined): T[] => Array.isArray(x) ? x : [];
  const shelf = list(raw.shelf).map(s => ({ family: s.family, ready: Number(s.ready) || 0 }));
  const want = Math.max(SHELF_LEAST, Math.floor(Number(raw.want)) || 0);
  return {
    takeIn: list(raw.take_in).map(r => ({ id: r.id, what: famTag(r.family, r.tag), from: r.from || 'A tech', when: dayClock(r.at, now), days: daysSince(r.at, now),
      swap: r.used ? 'Swapped in ' + r.used : '', note: r.note || '', review: r.review === true })),
    unsigned: list(raw.unsigned).map(t => ({ what: t.what || 'Equipment', to: t.to || 'Service', when: dayClock(t.at, now), days: daysSince(t.at, now), why: SENT_FOR[t.why ?? ''] ?? '' })),
    differences: list(raw.differences).map(t => ({ what: t.what || 'Equipment', to: t.to || 'Service', when: dayClock(t.at, now) })),
    trucks: list(raw.trucks).map(t => ({ tech: t.tech, type: t.type, why: t.used ? 'the last one was used on a job' : 'that spot on the truck is empty', ready: Number(t.ready) || 0 })),
    shelf, shelfWant: want, shelfLow: shelf.filter(s => s.ready < want).map(s => ({ ...s, want })),
    notReady: list(raw.not_ready).map(w => ({ what: famTag(w.family, w.tag), needs: (Array.isArray(w.needs) ? w.needs : []).filter((n): n is string => typeof n === 'string').join(', '), note: w.note || '', when: dayClock(w.at, now) })),
    repairs: list(raw.repairs).map(q => ({ what: famTag(q.family, q.tag), problem: q.problem || '', from: q.from || '', when: dayClock(q.since, now), days: daysSince(q.since, now) })),
    asks: list(raw.asks).map(a => ({ id: a.id, job: a.job, text: a.text, tech: a.tech || 'A tech', site: a.site || '', ticket: a.ticket || '', when: dayClock(a.at, now) })),
  };
}
export type ItView = ReturnType<typeof itView>;

/** What James pastes into the mHelp ticket after he approves: only what was saved, with the times. */
export function mhelpNote(v: JobView, approver: string, now: number): string {
  const e = v.equipment, lines = [`COS close-out, ${v.kindWord} ticket #${v.ticket}, ${v.site}.`,
    `${v.tech} on site ${v.arrived || '?'} to ${v.finished || '?'}${v.address ? ', ' + v.address : ''}.`,
    'EQUIPMENT TAKEN: ' + (e.took.join(', ') || 'none') + '.',
    e.left.length ? 'LEFT ON SITE: ' + e.left.join(', ') + '.' : '', e.missing.length ? 'NOT FOUND: ' + e.missing.join(', ') + '.' : '', e.unknown.length ? 'NOT DOCUMENTED: ' + e.unknown.join(', ') + '.' : ''];
  for (const s of v.steps) lines.push(`${s.n}. ${s.short}: ${s.state === 'todo' || s.state === 'open' ? 'not done' : s.said}${s.state === 'skipped' ? ` (${s.reasonText}: ${s.note})` : s.note ? ` Note: ${s.note}` : ''}${s.state === 'done' && s.time ? ' (' + s.time + ')' : ''}`);
  if (v.techNote) lines.push('Tech note: ' + v.techNote);
  if (v.folder) lines.push('Photos: ' + v.folder);
  lines.push(`Reviewed and approved in COS by ${approver}, ${clock(new Date(now).toISOString())}.`);
  return lines.filter(Boolean).join('\n');
}

/** A JPEG the phone made smaller before sending: real JPEG bytes, and not a huge one. */
export function jpegBytes(b64: unknown): Uint8Array | null {
  if (typeof b64 !== 'string' || b64.length < 400 || b64.length > 2_800_000 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) return null;
  let bin: string;
  try { bin = atob(b64); } catch { return null; }
  if (bin.charCodeAt(0) !== 0xff || bin.charCodeAt(1) !== 0xd8 || bin.charCodeAt(2) !== 0xff) return null;
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
