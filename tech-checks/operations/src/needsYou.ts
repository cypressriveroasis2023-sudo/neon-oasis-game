// Needs you (More > Needs you). James Martin, 23 Dec 2026: "Okay let's do all upgrades"; the first is one list of
// everything waiting on him, instead of hunting through Alerts, the Holiday calendar, Investigate, the Manager view
// and the Fix list. This file is the list itself: pure, no reads. Each source is read by its own existing client and
// handed in; a source that could not be read is named, never taken as "nothing waiting".
//
// The down units are the Fleet board's own (the board hands its count here as it draws), so this list and the board
// cannot disagree (James, 12 Dec 2026: "I need all numbers to match everywhere all the time").
import {dayWords, phaseOf, type Holiday} from './holidayCalModel';
import type {Investigation} from './investigations/client';
import type {ManagerSnapshot} from './managerBridge';
import type {DeskJob, DeskPo} from './workDesk';
import type {Schedule} from './mhelpSchedule';
import {replyLines, type TextReply} from './textBlast';
import {WATCH_FRESH_MS, watchWhen, type SiteWatch} from './siteWatch';

export type NeedTone = 'bad' | 'warn' | 'info';
export type NeedKind = 'down' | 'watch' | 'help' | 'po' | 'reply' | 'holiday' | 'case' | 'handoff' | 'selftest' | 'report' | 'truck' | 'fix';
export type NeedGo = {workspace: string; unitLabel?: string; boardView?: string; label: string};
export type NeedItem = {id: string; kind: NeedKind; tone: NeedTone; title: string; detail: string; todo: string; go: NeedGo; /** A site only the Owner can mark monitored or not. */ watch?: {key: string; name: string; ask: boolean}};

/** What the Fleet board last drew. Memory only: it is gone on a reload, and then the list says so. */
export type BoardCount = {at: number; official: boolean; down: number; issues: number; unknown: number; up: number; downUnits: {name: string; site: string; /** When it last answered (ms), 0 if never seen. */ seen?: number; /** The board's own likely cause. */ why?: string; /** 110 V or solar, from the stands at its site (opsBoard.powerOf). */ power?: 'solar' | '110' | 'unsure'}[]};
let board: BoardCount | null = null;
const text = (v: unknown, max = 90) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim().slice(0, max) : '';
const seenAt = (v: unknown, now: number) => typeof v === 'number' && Number.isFinite(v) && v > 1e12 && v <= now + 60000 ? Math.round(v) : 0;
const whole = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v < 100000 ? v : 0;
export function noteBoardCount(value: unknown, now = Date.now()): void {
  if (!value || typeof value !== 'object') return;
  const v = value as Record<string, unknown>;
  const units = Array.isArray(v.downUnits) ? v.downUnits.slice(0, 400).filter(u => u && typeof u === 'object')
    .map(u => ({name: text((u as any).name, 60), site: text((u as any).site, 90), seen: seenAt((u as any).seen, now), why: text((u as any).why, 160), ...(['solar', '110', 'unsure'].includes((u as any).power) ? {power: (u as any).power as 'solar' | '110' | 'unsure'} : {})})).filter(u => u.name) : [];
  board = {at: now, official: v.official === true, down: whole(v.down), issues: whole(v.issues), unknown: whole(v.unknown), up: whole(v.up), downUnits: units};
}
export const boardCount = (): BoardCount | null => board;
export const forgetBoardCount = (): void => { board = null; };

export type NeedSources = {
  board: BoardCount | null;
  /** Cached appointment + authoritative ticket status, independent of field completion. */
  schedule?: Schedule | null;
  /** null = could not be read; undefined = not offered to this sign-in. */
  holidays?: {today: string; holidays: Holiday[]} | null;
  cases?: Investigation[] | null;
  manager?: ManagerSnapshot | null;
  fixHolds?: number | null;
  /** Jobs and POs (the work desk): tech help requests, PO requests waiting, jobs nobody reported on. */
  desk?: {jobs: DeskJob[]; pos: DeskPo[]} | null;
  /** Text replies COS could not handle by itself (Text customers > Replies). */
  replies?: {open: TextReply[]} | null;
  /** Field sites nobody is watching (cos-site-watch). */
  watch?: SiteWatch | null;
};
export type NeedList = {items: NeedItem[]; act: number; unread: string[]; headline: string};

/** A board reading older than this is not "now" (the board itself calls a camera reading Unknown after 20 minutes). */
export const BOARD_FRESH_MS = 20 * 60000;
const RANK: Record<NeedTone, number> = {bad: 0, warn: 1, info: 2};
const KIND_ORDER: NeedKind[] = ['watch', 'down', 'help', 'case', 'po', 'reply', 'holiday', 'handoff', 'selftest', 'report', 'truck', 'fix'];
const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const hours = (h: number | null) => h == null ? '' : h >= 48 ? Math.round(h / 24) + ' days' : Math.round(h) + ' h';

export function needList(src: NeedSources, now = Date.now()): NeedList {
  const items: NeedItem[] = [], unread: string[] = [];

  // Down units: the board's own list, one line each, up to eight; the rest as one line.
  const b = src.board;
  if (!b || now - b.at > BOARD_FRESH_MS) unread.push('Fleet board (open it once so its count is current)');
  else {
    const fleet: NeedGo = {workspace: 'Fleet Dashboard', label: 'Open the unit'};
    b.downUnits.slice(0, 8).forEach(u => items.push({id: 'down:' + u.name, kind: 'down', tone: 'bad', title: u.name + ' is down',
      detail: u.site || 'No site recorded', todo: 'Open the unit: its card says what it likely needs and what to bring.', go: {...fleet, unitLabel: u.name}}));
    if (b.downUnits.length > 8) items.push({id: 'down:more', kind: 'down', tone: 'bad', title: plural(b.downUnits.length - 8, 'more unit') + ' down',
      detail: b.downUnits.slice(8, 20).map(u => u.name).join(', '), todo: 'Open the Fleet board and tap Down.', go: {workspace: 'Fleet Dashboard', label: 'Open the Fleet board'}});
    // The board counted a down unit this list was not given by name: say the number, never drop it.
    if (b.down > b.downUnits.length) items.push({id: 'down:count', kind: 'down', tone: 'bad', title: plural(b.down - b.downUnits.length, 'more unit') + ' down on the board',
      detail: 'Counted by the Fleet board.', todo: 'Open the Fleet board and tap Down.', go: {workspace: 'Fleet Dashboard', label: 'Open the Fleet board'}});
  }

  // Sites nobody is watching: each one is named, never folded into a count.
  if (src.watch === null) unread.push('Site monitoring check');
  else if (src.watch) {
    if (now - src.watch.okAt > WATCH_FRESH_MS) unread.push('Site monitoring check (last good check is over 20 hours old)');
    for (const w of src.watch.sites) if (w.state === 'bad' || w.state === 'ask') items.push({id: 'watch:' + w.key, kind: 'watch', tone: w.state === 'bad' ? 'bad' : 'warn',
      title: w.state === 'bad' ? 'Nobody is watching ' + w.name : 'Is this site watched? ' + w.name,
      detail: [w.problem, watchWhen(w, now), w.units.slice(0, 8).join(', ')].filter(Boolean).join(' \u00b7 '), todo: w.todo, go: {workspace: 'Fleet Dashboard', label: 'Open the Fleet board'},
      watch: {key: w.key, name: w.name, ask: w.state === 'ask' && w.code === 'missing'}});
  }

  // Jobs and POs: a tech asked for his help, a PO request waits for his approval, a job went a workday with no report.
  if (src.desk === null) unread.push('Jobs and POs');
  else if (src.desk) {
    const go: NeedGo = {workspace: 'Work Desk', label: 'Open Jobs and POs'};
    for (const j of src.desk.jobs) if (j.status === 'open' && j.helpOpen) items.push({id: 'help:' + j.helpOpen.id, kind: 'help', tone: 'bad', title: j.tech + ' needs your help',
      detail: j.title + ' \u00b7 ' + text(j.helpOpen.need_text, 200), todo: 'Open Jobs and POs and send your answer.', go});
    for (const p of src.desk.pos) if (p.status === 'asked') items.push({id: 'po:' + p.id, kind: 'po', tone: 'warn', title: p.who + ' asks for a PO',
      detail: p.vendor + ' \u00b7 up to $' + p.amount_limit.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' \u00b7 ' + text(p.what, 160), todo: 'Open Jobs and POs, PO requests, and approve or decline.', go});
    const missed = new Map<string, number>();
    for (const j of src.desk.jobs) if (j.status === 'open' && j.missed) missed.set(j.tech, (missed.get(j.tech) ?? 0) + 1);
    for (const [tech, n] of missed) items.push({id: 'report:' + tech, kind: 'report', tone: 'warn', title: tech + ' did not report on ' + plural(n, 'job') + ' last workday',
      detail: 'The ' + (n === 1 ? 'job is' : 'jobs are') + ' still on the list, marked for today.', todo: 'Ask ' + tech + ' for the report, or take the job off the list.', go});
  }

  // Text replies: a customer texted back something COS could not act on by itself (not a clear 1 or 2, too late,
  // more than one site, a number it did not ask). Four by name, the rest as one line.
  if (src.replies === null) unread.push('Text replies');
  else if (src.replies) {
    const go: NeedGo = {workspace: 'Text customers', label: 'Open Text customers'};
    src.replies.open.slice(0, 4).forEach(r => { const l = replyLines(r); items.push({id: 'reply:' + r.id, kind: 'reply', tone: 'warn', title: 'Text reply from ' + l.who,
      detail: (l.words ? '\u201c' + text(l.words, 160) + '\u201d' : 'No words arrived') + (l.where ? ' \u00b7 ' + l.where : ''), todo: text(l.did, 220) + ' Read it in Text customers, Replies, then tap Done.', go}); });
    if (src.replies.open.length > 4) items.push({id: 'reply:more', kind: 'reply', tone: 'warn', title: plural(src.replies.open.length - 4, 'more text reply', 'more text replies') + ' to read',
      detail: 'Replies COS could not handle by itself.', todo: 'Open Text customers and read them under Replies.', go});
  }

  // Investigations: a stopped case waits on him; a finished report waits for his approval.
  if (src.cases === null) unread.push('Investigations');
  else for (const c of src.cases || []) {
    const go: NeedGo = {workspace: 'Fleet Dashboard', label: 'Open the Fleet board'};
    const title = text(c.title, 80) || 'Investigation';
    if (c.status === 'needs_input') items.push({id: 'case:' + c.id, kind: 'case', tone: 'bad', title: 'Investigation needs your answer', detail: title + (c.question ? ' · ' + text(c.question, 160) : ''), todo: 'On the Fleet board, tap Investigate and answer the question so the case can go on.', go});
    else if (c.status === 'failed') items.push({id: 'case:' + c.id, kind: 'case', tone: 'bad', title: 'Investigation stopped', detail: title + (c.stage ? ' · ' + text(c.stage, 120) : ''), todo: 'On the Fleet board, tap Investigate. Start the case again, or cancel it.', go});
    else if (c.status === 'ready') items.push({id: 'case:' + c.id, kind: 'case', tone: 'warn', title: 'Report ready for your approval', detail: title, todo: 'On the Fleet board, tap Investigate. Read the report, then approve it or ask for changes.', go});
  }

  // Holiday calendar: customer emails wait for Approve and send.
  if (src.holidays === null) unread.push('Holiday calendar');
  else if (src.holidays) for (const h of src.holidays.holidays) {
    if (phaseOf(h, src.holidays.today).tone !== 'gold') continue;
    items.push({id: 'holiday:' + h.label, kind: 'holiday', tone: 'warn', title: h.name + ': customer emails wait for your OK',
      detail: plural(h.counts?.sites ?? 0, 'site') + ' ready. Emails are set to go ' + dayWords(h.send_on) + '.', todo: 'Open the Holiday calendar and press Approve and send.',
      go: {workspace: 'Holidays', label: 'Open the Holiday calendar'}});
  }

  // Tech Check: handoffs that are late, returns IT has not checked in, units on a truck with no handoff, a failed self-test.
  if (src.manager === null) unread.push('Trucks and handoffs');
  else if (src.manager) {
    const m = src.manager, go: NeedGo = {workspace: 'Fleet Dashboard', boardView: 'manager', label: 'Open the Manager view'};
    const g = m.gaps;
    if (g === null) unread.push('Handoff check');
    else {
      for (const r of g.late) items.push({id: 'late:' + r.units.join('+') + r.to, kind: 'handoff', tone: 'warn', title: 'Handoff waiting' + (hours(r.hours) ? ' ' + hours(r.hours) : ''),
        detail: (r.units.join(', ') || 'Equipment') + ' · ' + r.from + ' to ' + r.to, todo: 'Ask ' + r.to + ' to open Tech Check and receive it.', go});
      for (const r of g.returns) items.push({id: 'return:' + r.unit, kind: 'handoff', tone: 'warn', title: r.unit + ' came back and is not checked in' + (hours(r.hours) ? ' (' + hours(r.hours) + ')' : ''),
        detail: 'Sent back by ' + r.from, todo: 'Ask IT to check it in on Tech Check.', go});
      if (g.noHandoff.length) items.push({id: 'nohandoff', kind: 'handoff', tone: 'warn', title: plural(g.noHandoff.length, 'unit') + ' on a truck with no handoff',
        detail: g.noHandoff.slice(0, 6).map(r => r.unit + ' (' + r.tech + ')').join(', '), todo: 'Have IT hand each one over in Tech Check, or take it off the truck.', go});
      const s = g.selftest;
      if (s && s.failed > 0) items.push({id: 'selftest', kind: 'selftest', tone: 'bad', title: 'Last night\u2019s handoff self-test failed',
        detail: plural(s.failed, 'step') + ' failed of ' + (s.passed + s.failed) + (s.fails[0] ? ' · first: ' + s.fails[0].step : ''), todo: 'Open the Manager view, Handoff check. Handoffs may be refusing techs.', go});
    }
    const real = m.techs.filter(t => !t.test);
    const noCheck = real.filter(t => !t.inspection.done);
    if (noCheck.length) items.push({id: 'truck:inspection', kind: 'truck', tone: 'info', title: plural(noCheck.length, 'truck') + ' with no morning check today',
      detail: noCheck.map(t => t.name).join(', '), todo: 'Nothing if they are off today. Otherwise ask for the morning check.', go});
  }

  if (src.fixHolds === null) unread.push('Fix list');
  else if (src.fixHolds) items.push({id: 'fix', kind: 'fix', tone: 'info', title: plural(src.fixHolds, 'unit') + ' held on the Fix list',
    detail: 'Records COS will not count until they are fixed.', todo: 'On the Fleet board, tap Punch list and work them down with Continue.', go: {workspace: 'Fleet Dashboard', label: 'Open the Fleet board'}});

  // Most urgent first, then by kind.
  items.sort((a, c) => RANK[a.tone] - RANK[c.tone] || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(c.kind));
  // Within one kind the order the source gave stands (the board lists down units its own way).
  const act = items.filter(i => i.tone !== 'info').length;
  // "Nothing needs you" is only said when every source answered.
  const headline = act ? plural(act, 'thing needs', 'things need') + ' you' : unread.length ? 'Nothing found, but not everything could be read' : 'Nothing needs you right now';
  return {items, act, unread, headline};
}

// A changed sign-in ends anything the board drew for the person before.
if (typeof window !== 'undefined') window.addEventListener('cos-private-data-invalidated', forgetBoardCount);
