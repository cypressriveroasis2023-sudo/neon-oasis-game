// Owner report (More > Owner report). James Martin, 23 Dec 2026, "Okay let's do all upgrades", the fourth: a one-tap
// weekly summary for the company owner, built from what COS already reads. He reviews it on the screen, adds his own
// notes, and the phone makes the PDF (red and black COS sheet) and sends it. COS keeps no copy of the file or the notes.
//
// Pure: no DOM, no reads. Each source is read by its own existing client and handed in. A source that could not be
// read is named on the screen and left out of the file; it is never printed as "nothing to report".
// The fleet numbers are the Fleet board's own count (James, 12 Dec 2026: "I need all numbers to match everywhere").
import type {BoardCount} from './needsYou';
import {BOARD_FRESH_MS} from './needsYou';
import type {Investigation} from './investigations/client';
import {labels as caseLabels} from './investigations/client';
import type {ManagerSnapshot} from './managerBridge';
import type {RouterDetails} from './routerDetails';
import {unitKeyOf} from './routerDetails';
import type {SdReport} from './sdCards';
import {pdfMeasure, sdIssues, sdNightsText, sdRows, shortCam} from './sdReport';
import type {DeskJob, DeskPo} from './workDesk';

export const NOTES_MAX = 1000;
export type OwnerSources = {
  board: BoardCount | null;
  /** null = could not be read; undefined = not offered to this sign-in or not switched on. */
  desk?: {jobs: DeskJob[]; pos: DeskPo[]} | null;
  cases?: Investigation[] | null;
  manager?: ManagerSnapshot | null;
  sd?: SdReport | null;
  routers?: RouterDetails | null;
};
export type Fact = {label: string; value: string; bad?: boolean};
export type Line = {text: string; sub?: string; bad?: boolean};
export type Section = {key: string; title: string; asOf: string; facts: Fact[]; lines: Line[]; more?: string; note?: string};
export type OwnerReport = {from: string; to: string; week: string; madeAt: number; headline: string; summary: string; sections: Section[]; missing: string[]};

const text = (v: unknown, max = 160) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, max) : '';
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const money = (n: number) => '$' + (Math.round(n * 100) / 100).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const natural = new Intl.Collator('en', {numeric: true, sensitivity: 'base'});
/** The Central calendar day of an instant, YYYY-MM-DD. */
export function centralDay(ms: number): string {
  const p = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(new Date(ms));
  const get = (t: string) => p.find(x => x.type === t)?.value ?? '';
  return get('year') + '-' + get('month') + '-' + get('day');
}
const shift = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const dayShort = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', {timeZone: 'UTC', month: 'short', day: 'numeric'});
const stamp = (ms: number) => new Date(ms).toLocaleString('en-US', {timeZone: 'America/Chicago', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
const ago = (ms: number, now: number) => { const h = (now - ms) / 3600000; return h < 1 ? 'under an hour' : h < 48 ? plural(Math.round(h), 'hour') : plural(Math.round(h / 24), 'day'); };
/** The report's week: today and the six Central days before it. */
export const weekOf = (now: number) => { const to = centralDay(now), from = shift(to, -6); return {from, to, week: dayShort(from) + ' to ' + dayShort(to) + ', ' + to.slice(0, 4)}; };
const LIST_MAX = 12;
const capped = (lines: Line[], one: string, many = one + 's'): {lines: Line[]; more?: string} => lines.length > LIST_MAX ? {lines: lines.slice(0, LIST_MAX), more: 'and ' + plural(lines.length - LIST_MAX, 'more ' + one, 'more ' + many) + '.'} : {lines};

export function ownerReport(src: OwnerSources, now = Date.now()): OwnerReport {
  const {from, to, week} = weekOf(now), sections: Section[] = [], missing: string[] = [], said: string[] = [];
  const inWeek = (iso: string | null | undefined) => { const t = iso ? Date.parse(iso) : NaN; if (!Number.isFinite(t) || t > now + 60000) return false; const d = centralDay(t); return d >= from && d <= to; };
  let headline = 'This week at Cameras Onsite';

  // ---- The fleet, as the Fleet board last drew it.
  const b = src.board;
  const downNames = new Set<string>();
  if (!b || now - b.at > BOARD_FRESH_MS) missing.push('Fleet board count (open the Fleet board once, then come back)');
  else {
    const field = b.up + b.down + b.issues + b.unknown;
    headline = b.up + ' of ' + field + ' field camera units up, ' + b.down + ' down';
    const down = b.downUnits.map((u): Line => {
      downNames.add(unitKeyOf(u.name));
      const seen = u.seen ? 'Last seen ' + stamp(u.seen) + ' (' + ago(u.seen, now) + ' ago).' : 'No last-seen time on record.';
      return {text: u.name + (u.site ? ' \u00b7 ' + u.site : ''), sub: seen + (u.why ? ' ' + u.why : ''), bad: true};
    });
    const c = capped(down, 'unit down', 'units down');
    sections.push({key: 'fleet', title: 'Fleet right now', asOf: 'Fleet board, ' + stamp(b.at) + ' Central', facts: [
      {label: 'Up', value: String(b.up)}, {label: 'Down', value: String(b.down), bad: b.down > 0}, {label: 'Camera issues', value: String(b.issues), bad: b.issues > 0},
      {label: 'Unknown', value: String(b.unknown)}, {label: 'In the field', value: String(field)}],
      lines: c.lines, more: b.down > b.downUnits.length ? 'and ' + plural(b.down - b.downUnits.length, 'more unit') + ' down, counted by the board.' : c.more,
      note: b.official ? (b.down ? undefined : 'No field unit is down.') : 'The mHelp count was not confirmed when this was read.'});
  }

  // ---- Repeat problem units: routers that dropped overnight on two or more of the last seven nights.
  if (src.routers === null) missing.push('InHand routers');
  else if (src.routers) {
    const shop = new Set((src.routers.inventory ?? []).filter(i => i.placement === 'SHOP' && i.unit).map(i => unitKeyOf(i.unit!)));
    const seen = new Set<string>();
    const rows = src.routers.routers.filter(r => (r.nightDrops ?? 0) >= 2 && !r.linkDoubt && !shop.has(unitKeyOf(r.unit)))
      .filter(r => { const k = unitKeyOf(r.unit); if (seen.has(k)) return false; seen.add(k); return true; })
      .sort((a, c) => (c.nightDrops ?? 0) - (a.nightDrops ?? 0) || natural.compare(a.unit, c.unit));
    const c = capped(rows.map((r): Line => ({text: r.unit + ' \u00b7 dropped overnight ' + r.nightDrops + ' of the last 7 nights',
      sub: 'Back after sunrise each time: almost always power (battery or panel), not the router.' + (downNames.has(unitKeyOf(r.unit)) ? ' Down right now.' : ''), bad: downNames.has(unitKeyOf(r.unit))})), 'unit');
    sections.push({key: 'repeat', title: 'Repeat problem units', asOf: 'InHand router readings, last 7 nights', facts: [{label: 'Dropping at night', value: String(rows.length), bad: rows.length > 0}],
      lines: c.lines, more: c.more, note: rows.length ? undefined : 'No field router dropped overnight on two or more nights.'});
    if (rows.length) said.push(rows.length === 1 ? '1 unit keeps dropping at night' : rows.length + ' units keep dropping at night');
  }

  // ---- Recording: last night's SD card check.
  if (src.sd === null) missing.push('SD card check');
  else if (src.sd) {
    /* 29 Dec 2026: the SD tab's own count, units with a card or recording problem (sdIssues), so the two agree */
    const rowsAll = sdRows(src.sd.cameras, null, now);
    const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
    const i = sdIssues(rowsAll, src.sd, today);
    const c = capped(i.card.map((u): Line => ({text: u.unit + (u.customer ? ' \u00b7 ' + text(u.customer, 60) : '') + (i.known && u.nights != null ? ' \u00b7 ' + sdNightsText(u.nights) : ''),
      sub: text(u.cos && u.cos.state === 'physical' ? 'Somebody needs to physically look at this unit. ' + u.cos.text
        : u.rows.map(x => shortCam(u.unit, x.camera) + ': ' + x.reason).join(' \u00b7 '), 200), bad: true})), 'unit');
    sections.push({key: 'sd', title: 'Recording', asOf: 'SD card check for ' + dayShort(src.sd.day), facts: [
      {label: 'Units passed', value: String(i.passed)}, {label: 'Card or recording problems', value: String(i.card.length), bad: i.card.length > 0},
      {label: 'COS could not read', value: String(i.access.length)}, {label: 'Fixed by COS', value: String(i.fixed.length)}, {label: 'Not a card problem', value: String(i.power.length)}],
      lines: c.lines, more: c.more, note: 'COS read each camera\u2019s recording list. Playback was not tested. Units that lost power or are offline are on the Board.'});
  }

  // ---- Work this week: IT jobs (Jobs and POs).
  if (src.desk === null) missing.push('Jobs and POs');
  else if (src.desk) {
    const jobs = src.desk.jobs, done = jobs.filter(j => j.status === 'done' && inWeek(j.closed_at)), open = jobs.filter(j => j.status === 'open');
    const help = open.filter(j => j.helpOpen), missed = open.filter(j => j.missed);
    const lines: Line[] = [
      ...done.map((j): Line => ({text: 'Finished \u00b7 ' + j.tech + ' \u00b7 ' + text(j.title, 100), sub: j.last ? text(j.last.did, 200) : undefined})),
      ...open.map((j): Line => ({text: 'Open \u00b7 ' + j.tech + ' \u00b7 ' + text(j.title, 100),
        sub: j.helpOpen ? 'Waiting on the manager: ' + text(j.helpOpen.need_text, 180) : j.last && j.last.left_text ? 'Left: ' + text(j.last.left_text, 180) : j.missed ? 'No report last workday.' : undefined, bad: !!j.helpOpen})),
    ];
    const c = capped(lines, 'job');
    sections.push({key: 'jobs', title: 'IT work this week', asOf: 'Jobs and POs, ' + dayShort(from) + ' to ' + dayShort(to), facts: [
      {label: 'Jobs finished', value: String(done.length)}, {label: 'Still open', value: String(open.length)}, {label: 'Waiting on manager', value: String(help.length), bad: help.length > 0},
      {label: 'No report', value: String(missed.length), bad: missed.length > 0}], lines: c.lines, more: c.more, note: jobs.length ? undefined : 'No IT jobs are on the list yet.'});
    said.push(plural(done.length, 'IT job') + ' finished');

    // ---- Purchase orders approved this week.
    const pos = src.desk.pos, ok = pos.filter(p => p.status === 'approved' && inWeek(p.decided_at)).sort((a, c) => (a.po_number ?? 0) - (c.po_number ?? 0));
    const total = ok.reduce((s, p) => s + (Number.isFinite(p.amount_limit) ? p.amount_limit : 0), 0);
    const waiting = pos.filter(p => p.status === 'asked'), declined = pos.filter(p => p.status === 'declined' && inWeek(p.decided_at));
    const pc = capped(ok.map((p): Line => ({text: 'PO #' + p.po_number + ' \u00b7 ' + p.who + ' \u00b7 ' + text(p.vendor, 60) + ' \u00b7 up to ' + money(p.amount_limit), sub: text(p.what, 200)})), 'PO');
    sections.push({key: 'pos', title: 'Purchase orders this week', asOf: 'Jobs and POs, ' + dayShort(from) + ' to ' + dayShort(to), facts: [
      {label: 'Approved', value: String(ok.length)}, {label: 'Approved up to', value: money(total)}, {label: 'Waiting', value: String(waiting.length), bad: waiting.length > 0}, {label: 'Declined', value: String(declined.length)}],
      lines: pc.lines, more: pc.more, note: 'Amounts are the limits approved in COS, not card charges.'});
    said.push(plural(ok.length, 'PO') + ' approved' + (ok.length ? ' (up to ' + money(total) + ')' : ''));
  }

  // ---- Investigations opened or moved this week.
  if (src.cases === null) missing.push('Investigations');
  else if (src.cases) {
    const touched = src.cases.filter(c => c.status !== 'cancelled' && (inWeek(c.created_at) || inWeek(c.updated_at)));
    const count = (s: string) => touched.filter(c => c.status === s).length;
    const stuck = count('needs_input') + count('failed');
    const c = capped(touched.map((x): Line => ({text: (text(x.title, 100) || 'Investigation') + ' \u00b7 ' + (caseLabels[x.status] ?? x.status), sub: text(x.shortSite || x.site, 120) || undefined,
      bad: x.status === 'needs_input' || x.status === 'failed'})), 'case');
    sections.push({key: 'cases', title: 'Investigations', asOf: 'Opened or updated ' + dayShort(from) + ' to ' + dayShort(to), facts: [
      {label: 'Opened', value: String(src.cases.filter(x => inWeek(x.created_at)).length)}, {label: 'Approved', value: String(count('approved'))}, {label: 'Ready for approval', value: String(count('ready'))},
      {label: 'Stopped', value: String(stuck), bad: stuck > 0}], lines: c.lines, more: c.more, note: touched.length ? undefined : 'No investigation was opened or updated this week.'});
  }

  // ---- Trucks and handoffs, from the Manager view.
  if (src.manager === null) missing.push('Trucks and handoffs');
  else if (src.manager) {
    const m = src.manager, g = m.gaps, real = m.techs.filter(t => !t.test), noCheck = real.filter(t => !t.inspection.done);
    const moved = (m.exchanges ?? []).filter(e => inWeek(e.at)).length;
    const lines: Line[] = [];
    if (g) {
      for (const r of g.late) lines.push({text: 'Handoff waiting \u00b7 ' + (r.units.join(', ') || 'Equipment') + ' \u00b7 ' + r.from + ' to ' + r.to, sub: r.hours != null ? 'Waiting ' + (r.hours >= 48 ? plural(Math.round(r.hours / 24), 'day') : plural(Math.round(r.hours), 'hour')) + '.' : undefined, bad: true});
      for (const r of g.returns) lines.push({text: 'Returned, not checked in \u00b7 ' + r.unit, sub: 'Sent back by ' + r.from + '.', bad: true});
      for (const r of g.noHandoff.slice(0, 8)) lines.push({text: 'On a truck with no handoff \u00b7 ' + r.unit + ' \u00b7 ' + r.tech, bad: true});
      if (g.selftest && g.selftest.failed > 0) lines.push({text: 'Last night\u2019s handoff self-test failed \u00b7 ' + plural(g.selftest.failed, 'step') + ' of ' + (g.selftest.passed + g.selftest.failed), bad: true});
    } else missing.push('Handoff check');
    if (noCheck.length) lines.push({text: 'No morning truck check today \u00b7 ' + noCheck.map(t => t.name).join(', ')});
    const c = capped(lines, 'item');
    sections.push({key: 'trucks', title: 'Trucks and handoffs', asOf: 'Manager view, ' + (Number.isFinite(Date.parse(m.at)) ? stamp(Date.parse(m.at)) + ' Central' : m.day), facts: [
      ...(m.exchanges ? [{label: 'Handoffs this week', value: String(moved)}] : []),
      ...(g ? [{label: 'Handoffs waiting', value: String(g.late.length), bad: g.late.length > 0}, {label: 'Returns not checked in', value: String(g.returns.length), bad: g.returns.length > 0},
        {label: 'No handoff on file', value: String(g.noHandoff.length), bad: g.noHandoff.length > 0}] : []),
      {label: 'Morning checks done', value: (real.length - noCheck.length) + ' of ' + real.length}], lines: c.lines, more: c.more, note: lines.length ? undefined : 'Nothing is waiting on a handoff.'});
  }

  return {from, to, week, madeAt: now, headline: headline + '.', summary: said.length ? 'This week: ' + said.join(', ') + '.' : '', sections, missing};
}

/** What this report does not cover yet, told to the manager on the screen (never printed for the owner). */
export const NOT_YET = ['False alarms and alarm counts for the week (More > Alarm report has each day; COS keeps no weekly total).', 'Ramp card charges (COS does not read Ramp; the PO amounts are approved limits).'];
export const cleanNotes = (v: unknown) => typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, NOTES_MAX) : '';
export const ownerReportFileName = (r: OwnerReport) => 'COS weekly report - ' + r.from + ' to ' + r.to + '.pdf';

/* ---------- the PDF: red and black COS sheet, written by hand like the SD report (nothing new is loaded) ---------- */
type Rgb = [number, number, number];
const INK: Rgb = [0.09, 0.09, 0.1], MUTE: Rgb = [0.4, 0.41, 0.44], RED: Rgb = [0.8, 0.09, 0.15], WHITE: Rgb = [1, 1, 1], BLACK: Rgb = [0.04, 0.04, 0.05], HAIR: Rgb = [0.82, 0.83, 0.85], WASH: Rgb = [0.95, 0.95, 0.96];
const PAGE_W = 612, PAGE_H = 792, M = 36, INNER = PAGE_W - 2 * M, BOTTOM = PAGE_H - 46;
const num = (v: number) => (Math.round(v * 100) / 100).toString();
const {widthOf, pdfText, fit, wrap} = pdfMeasure;
export type ReportLogo = {jpeg: Uint8Array; width: number; height: number};

export const buildOwnerPdf = ({report, notes = '', by = '', logo}: {report: OwnerReport; notes?: string; by?: string; logo?: ReportLogo | null}): Uint8Array =>
  buildSheetPdf({title: 'WEEKLY OPERATIONS REPORT', range: 'Week of ' + report.week, footer: 'Weekly operations report \u00b7 ' + report.from + ' to ' + report.to,
    docTitle: 'Cameras Onsite weekly operations report ' + report.from + ' to ' + report.to, report, notes, by, logo});

/** What one COS sheet prints: a headline, a summary and sections of fact tiles and lines. */
export type SheetReport = {madeAt: number; headline: string; summary: string; sections: Section[]};
/** The red and black COS sheet shared by the weekly owner report and the daily alarm report. */
export function buildSheetPdf({title, range, footer, docTitle, report, notes = '', by = '', logo}: {title: string; range: string; footer: string; docTitle: string;
  report: SheetReport; notes?: string; by?: string; logo?: ReportLogo | null}): Uint8Array {
  const weekLine = range;
  const pages: string[][] = []; let ops: string[] = []; let y = 0;
  const fill = (c: Rgb) => ops.push(c.map(num).join(' ') + ' rg');
  const rect = (x: number, top: number, w: number, h: number, c: Rgb) => { fill(c); ops.push([x, PAGE_H - top - h, w, h].map(num).join(' ') + ' re f'); };
  const put = (s: string, x: number, base: number, size: number, bold = false, c: Rgb = INK, align: 'l' | 'r' = 'l') => {
    if (!s) return;
    const tx = align === 'r' ? x - widthOf(s, size, bold) : x;
    fill(c); ops.push('BT /' + (bold ? 'F2' : 'F1') + ' ' + num(size) + ' Tf ' + num(tx) + ' ' + num(PAGE_H - base) + ' Td (' + pdfText(s) + ') Tj ET');
  };
  const newPage = (first: boolean) => {
    ops = []; pages.push(ops);
    if (first) {
      rect(0, 0, PAGE_W, 96, BLACK);
      if (logo) ops.push('q ' + num(68 * logo.width / logo.height) + ' 0 0 68 ' + M + ' ' + num(PAGE_H - 14 - 68) + ' cm /Im1 Do Q');
      else { put('CAMERAS', M, 46, 22, true, [1, 0.2, 0.25]); put('ONSITE', M, 70, 22, true, WHITE); }
      put(title, PAGE_W - M, 46, 16, true, WHITE, 'r');
      put(weekLine, PAGE_W - M, 63, 10, false, [0.86, 0.86, 0.88], 'r');
      put((by ? 'Prepared by ' + fit(by, 150, 8, false) + ' \u00b7 ' : '') + stamp(report.madeAt) + ' Central', PAGE_W - M, 77, 8, false, [0.66, 0.66, 0.7], 'r');
      rect(0, 96, PAGE_W, 5, RED); y = 124;
    } else {
      rect(0, 0, PAGE_W, 30, BLACK); put(title, M, 19.5, 9.5, true, WHITE); put(weekLine, PAGE_W - M, 19.5, 8.5, false, [0.86, 0.86, 0.88], 'r');
      rect(0, 30, PAGE_W, 2.5, RED); y = 52;
    }
  };
  const room = (need: number) => { if (y + need > BOTTOM) newPage(false); };
  const bar = (label: string, asOf: string, body = 52) => {
    room(28 + body); rect(M, y, INNER, 20, BLACK); rect(M, y, 5, 20, RED); put(label.toUpperCase(), M + 13, y + 13.5, 10, true, WHITE);
    put(fit(asOf, INNER - widthOf(label.toUpperCase(), 10, true) - 40, 7.5, false), PAGE_W - M - 8, y + 13, 7.5, false, [0.78, 0.78, 0.8], 'r'); y += 28;
  };

  newPage(true);
  for (const l of wrap(report.headline, INNER, 17, true)) { put(l, M, y + 4, 17, true, INK); y += 21; }
  if (report.summary) for (const l of wrap(report.summary, INNER, 10.5, false)) { put(l, M, y + 2, 10.5, false, MUTE); y += 14; }
  y += 10;

  const note = notes.trim();
  if (note) {
    bar('From the manager', by);
    for (const para of note.split('\n')) {
      if (!para.trim()) { y += 6; continue; }
      for (const l of wrap(para, INNER - 12, 10.5, false)) { room(14); put(l, M + 6, y + 8, 10.5, false, INK); y += 14; }
    }
    y += 12;
  }

  for (const s of report.sections) {
    // A section whose body is only a note keeps its heading and the note together; a note is not left as two orphan lines.
    const noteLines = s.note ? wrap(s.note, INNER - 10, 8.8, false) : [], noteNeed = noteLines.length <= 16 ? noteLines.length * 11.5 : 0;
    bar(s.title, s.asOf, (s.facts.length ? 58 : 0) + (s.lines.length ? 36 : Math.max(14, noteNeed)));
    if (s.facts.length) {
      const n = s.facts.length, gap = 6, tw = (INNER - gap * (n - 1)) / n;
      s.facts.forEach((f, i) => {
        const x = M + i * (tw + gap);
        rect(x, y, tw, 46, WASH); rect(x, y, tw, 3, f.bad ? RED : BLACK);
        const size = widthOf(f.value, 19, true) > tw - 14 ? 13 : 19;
        put(fit(f.value, tw - 14, size, true), x + 7, y + 27, size, true, f.bad ? RED : INK); put(fit(f.label.toUpperCase(), tw - 12, 6.4, true), x + 7, y + 39, 6.4, true, MUTE);
      });
      y += 58;
    }
    for (const line of s.lines) {
      const head = wrap(line.text, INNER - 18, 10, true), sub = line.sub ? wrap(line.sub, INNER - 18, 8.8, false) : [];
      room(head.length * 12.5 + sub.length * 11 + 8);
      rect(M, y - 1, 3, head.length * 12.5 + sub.length * 11, line.bad ? RED : HAIR);
      for (const l of head) { put(l, M + 10, y + 8, 10, true, INK); y += 12.5; }
      for (const l of sub) { put(l, M + 10, y + 7, 8.8, false, MUTE); y += 11; }
      y += 6;
    }
    if (s.more) { room(14); put(s.more, M + 10, y + 7, 9, true, MUTE); y += 15; }
    if (noteNeed) room(noteNeed);
    for (const l of noteLines) { room(12); put(l, M, y + 7, 8.8, false, MUTE); y += 11.5; }
    y += 14;
  }
  if (!report.sections.length) { put('No section of this report could be read.', M, y + 4, 11, true, RED); y += 18; }

  pages.forEach((p, i) => {
    ops = p; rect(M, PAGE_H - 34, INNER, 0.6, HAIR);
    put(fit('Cameras Onsite \u00b7 ' + footer, INNER - 70, 7.5, false), M, PAGE_H - 22, 7.5, false, MUTE);
    put('Page ' + (i + 1) + ' of ' + pages.length, PAGE_W - M, PAGE_H - 22, 7.5, false, MUTE, 'r');
  });

  const chunks: Uint8Array[] = []; let size = 0; const offsets: number[] = [];
  const latin = (s: string) => { const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i) & 0xff; return out; };
  const push = (v: Uint8Array | string) => { const bytes = typeof v === 'string' ? latin(v) : v; chunks.push(bytes); size += bytes.length; };
  const obj = (n: number, body: string, stream?: Uint8Array) => {
    offsets[n] = size; push(n + ' 0 obj\n' + body + '\n');
    if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
    push('endobj\n');
  };
  const imageId = logo ? 5 : 0, firstPage = logo ? 6 : 5, total = firstPage + pages.length * 2 - 1;
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => (firstPage + i * 2 + 1) + ' 0 R').join(' ') + '] >>');
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  if (logo) obj(5, '<< /Type /XObject /Subtype /Image /Width ' + logo.width + ' /Height ' + logo.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + logo.jpeg.length + ' >>', logo.jpeg);
  pages.forEach((p, i) => {
    const body = latin(p.join('\n')), c = firstPage + i * 2;
    obj(c, '<< /Length ' + body.length + ' >>', body);
    obj(c + 1, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PAGE_W + ' ' + PAGE_H + '] /Contents ' + c + ' 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >>' + (imageId ? ' /XObject << /Im1 ' + imageId + ' 0 R >>' : '') + ' >> >>');
  });
  const xref = size;
  push('xref\n0 ' + (total + 1) + '\n0000000000 65535 f \n');
  for (let n = 1; n <= total; n += 1) push(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  push('trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R /Info << /Title (' + pdfText(docTitle) + ') /Producer (COS) >> >>\nstartxref\n' + xref + '\n%%EOF\n');
  const out = new Uint8Array(size); let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
