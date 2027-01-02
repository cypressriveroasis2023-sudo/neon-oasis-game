// Home, the manager view (James Martin, 31 Dec 2026: "i would definitly need it to be my manager view first when i
// turn on the program, i would like to know everything that needs my attention thast cos could not fix").
// This file is the list itself: pure, no reads. It is built on the one list the Manager tab and the phone already
// use (managerToday.ts), on the SD check's own sorting of units (sdReport.ts) and on the Fleet board's own count,
// so Home cannot disagree with any of them (James, 12 Dec 2026: numbers match everywhere).
import type {DayPerson} from './workDesk';
import {walkLine, walkOk, type WalkTest} from './walkTests';
import {managerToday, type TodayGo, type TodayRow, type TodayTile} from './managerToday';
import {BOARD_FRESH_MS, type NeedSources} from './needsYou';
import {caseSteps} from './investigations/caseTools';
import {sdIssues, sdRows, sdNightsText, type SdIssueUnit} from './sdReport';
import type {SdReport} from './sdCards';
import type {Schedule} from './mhelpSchedule';
import type {FieldJob} from './fieldJobs';

export type HomeGroup = 'you' | 'stuck' | 'down' | 'team';
export type HomeFilter = 'all' | HomeGroup | 'fixed';
export type HomeStep = {label: string; state: 'done' | 'now' | 'stop' | 'todo'};
export type HomeAct = {kind: 'unit'; unit: string} | {kind: 'go'; go: TodayGo} | {kind: 'text'; title: string; text: string} | {kind: 'job'; id: string} | {kind: 'walk'; id: string};
export type HomeCard = {id: string; group: HomeGroup; title: string; where: string; pill: string; tag: string; steps: HomeStep[]; detail: string; todo: string;
  primary: {label: string; act: HomeAct} | null; second: {label: string; act: HomeAct} | null};
export type HomeFixed = {unit: string; note: string};
export type Home = {
  cards: HomeCard[]; counts: Record<HomeFilter, number>; fixed: HomeFixed[]; fixedCameras: number; working: string[];
  facts: TodayTile[]; good: TodayRow[]; unread: string[]; downKnown: boolean; sdDay: string | null; line: string;
};
export type HomeSources = {/** Camera walk tests (cos-walk-test). null = could not be read, undefined = not there. */ walks?: WalkTest[] | null; /** Each IT and shop tech's schedule today. null = could not be read, undefined = not there. */ day?: DayPerson[] | null; src: NeedSources & {schedule?: Schedule | null}; /** null = could not be read, undefined = not read yet. */ sd?: SdReport | null;
  /** Field jobs in COS (cos-field-jobs). null = could not be read, undefined = not there for this sign-in. */ jobs?: FieldJob[] | null};

const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const centralDay = (now: number) => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
/** "6 DAYS", "5 H", "31 MIN": how long a unit has been down, for its pill. */
export function downFor(seen: number | undefined, now: number): string {
  if (!seen) return '';
  const min = Math.max(0, Math.round((now - seen) / 60000));
  return min < 60 ? min + ' MIN' : min < 48 * 60 ? Math.round(min / 60) + ' H' : Math.round(min / 1440) + ' DAYS';
}
const YOURS = /^(help|po|case|reply|holiday):/;

function yourSteps(row: TodayRow, src: NeedSources): HomeStep[] {
  const kind = row.id.split(':')[0];
  if (kind === 'case') {
    const c = (src.cases || []).find(x => 'case:' + x.id === row.id);
    const steps = c ? caseSteps(c) : [];
    return steps.map(s => ({label: s.label, state: s.state === 'done' ? 'done' : s.state === 'next' ? 'todo' : 'now'}));
  }
  const line = (labels: string[], at: number): HomeStep[] => labels.map((label, i) => ({label, state: i < at ? 'done' : i === at ? 'now' : 'todo'}));
  if (kind === 'po') return line(['Asked', 'Your OK', 'PO number', 'Bought'], 1);
  if (kind === 'help') return line(['Tech asked', 'Your answer', 'Tech carries on'], 1);
  if (kind === 'reply') return line(['Text sent', 'Reply came', 'You read it', 'Done'], 2);
  if (kind === 'holiday') return line(['List ready', 'Your OK', 'Customers asked', 'Cameras switch'], 1);
  return [];
}

function stuckCard(u: SdIssueUnit): HomeCard {
  const restarted = u.rows.some(x => x.fix?.restartedAt);
  const access = u.kind === 'access';
  const todo = u.rows.map(x => x.todo).find(Boolean) || (access ? 'Have IT fix the camera login, or send a tech.' : 'Send a tech to look at it.');
  const go = access ? 'Send to IT' : 'Send a tech';
  const why = u.cos?.text || 'COS could not get it recording again.';
  return {id: 'stuck:' + u.unit, group: 'stuck', title: u.unit, where: u.customer || '', pill: 'Needs a person', tag: sdNightsText(u.nights),
    steps: [{label: 'Found', state: 'done'}, {label: restarted ? 'COS restarted it' : 'COS checked again', state: 'done'}, {label: go, state: 'now'}, {label: 'Recording', state: 'todo'}],
    detail: why, todo,
    primary: {label: go, act: {kind: 'text', title: go + ': ' + u.unit, text: u.unit + (u.customer ? ' (' + u.customer + ')' : '') + ': ' + why + ' ' + todo}},
    second: {label: 'Open unit', act: {kind: 'unit', unit: u.unit}}};
}

/** A field job as a Home card: one waiting for his review is his to answer; one still out is the team's. */
export function jobCard(j: FieldJob): HomeCard | null {
  if (j.status === 'approved') return null;
  const review = j.status === 'review', at = j.status === 'assigned' ? 0 : j.status === 'review' ? 3 : j.tally.left ? 1 : 2;
  const steps: HomeStep[] = ['Assigned', 'On site', 'Proof in', 'Your review'].map((label, i) => ({label, state: i < at ? 'done' : i === at ? 'now' : 'todo'}));
  const sofar = `${j.tally.done + j.tally.skipped} of ${j.tally.total} steps`;
  const unit = j.gear[0] || '';
  return {id: 'job:' + j.id, group: review ? 'you' : 'team', title: `${j.kindWord}: ${j.site}`, where: [j.tech, 'Ticket #' + j.ticket, unit].filter(Boolean).join(' \u00b7 '),
    pill: review ? 'Ready for your review' : j.status === 'sent_back' ? 'Sent back' : j.status === 'on_site' ? 'On site' : 'Not started',
    tag: j.tally.skipped ? j.tally.skipped + ' skipped' : j.flags.length ? j.flags.length + ' to look at' : '', steps,
    detail: review ? [j.verdict, ...j.flags].join(' ') : j.status === 'sent_back' ? `You sent it back: "${j.backNote}"` : j.status === 'on_site' ? `There since ${j.arrived}. ${sofar}.` : j.start ? 'About ' + j.start + '.' : '',
    todo: review ? 'Look it over, then approve it or send it back.' : '',
    primary: {label: review ? 'Review' : 'See it', act: {kind: 'job', id: j.id}}, second: unit ? {label: 'Open unit', act: {kind: 'unit', unit}} : null};
}

/** Everything for the screen. `now` and the sources are handed in, so the same inputs always give the same Home. */
export function managerHome({src, sd, jobs, day, walks}: HomeSources, now = Date.now()): Home {
  const today = managerToday(src, now);
  const cards: HomeCard[] = [], good: TodayRow[] = [];
  const unread = today.unread.filter(u => !u.startsWith('Fleet board'));

  // Waiting on you, and the team and trucks: the one manager list, minus the down units (drawn below, one card each).
  for (const row of today.rows) {
    if (row.id === 'down' || row.id === 'sd') continue;
    if (row.tone === 'info') { good.push(row); continue; }
    const yours = YOURS.test(row.id);
    cards.push({id: row.id, group: yours ? 'you' : 'team', title: row.title, where: '', pill: yours ? 'Waiting on you' : row.tone === 'bad' ? 'Needs you today' : 'Today',
      tag: '', steps: yours ? yourSteps(row, src) : [], detail: row.detail, todo: row.todo, primary: {label: row.button, act: {kind: 'go', go: row.go}}, second: null});
  }

  // Field jobs in COS: the ones waiting for his review first, then the ones still out; approved today is good to know.
  if (jobs === null) unread.push('Field jobs');
  else if (jobs) {
    const rank = (j: FieldJob) => j.status === 'review' ? 0 : j.status === 'sent_back' ? 1 : j.status === 'on_site' ? 2 : 3;
    for (const j of [...jobs].sort((a, b) => rank(a) - rank(b))) {
      const card = jobCard(j);
      // What a tech asked for on a job: help is his to answer; equipment is for IT, and he sees it is asked.
      for (const a of j.asks ?? []) if (!a.answer) cards.push({id: 'ask:' + a.id, group: a.kind === 'help' ? 'you' : 'team', title: a.kind === 'help' ? `${j.tech} asks for help` : `${j.tech} needs equipment from the shop`,
        where: `${j.kindWord}: ${j.site} \u00b7 Ticket #${j.ticket}`, pill: a.kind === 'help' ? 'Waiting on you' : 'For Victor', tag: a.time, steps: [], detail: `"${a.text}"`,
        todo: a.kind === 'help' ? 'Answer, so the tech can go on.' : 'Victor gets it ready. Answer here if you want to say something.', primary: {label: 'Answer', act: {kind: 'job', id: j.id}}, second: null});
      if (card && (j.status !== 'assigned' || j.day === centralDay(now))) cards.push(card);
      else if (j.status === 'approved' && j.day === centralDay(now)) good.push({id: 'job:' + j.id, tone: 'info', title: `${j.kindWord} closed: ${j.site}`, detail: `${j.tech} \u00b7 #${j.ticket} \u00b7 approved ${j.decided}`, todo: '', button: '', go: {}});
    }
  }

  // Camera walk tests a tech sent: his to look at, the ones with something wrong first.
  if (walks === null) unread.push('Camera tests');
  else if (walks) for (const t of walks.filter(x => x.status === 'sent').sort((a, b) => Number(walkOk(a)) - Number(walkOk(b)))) cards.push({id: 'walk:' + t.id, group: 'you', title: 'Camera test: ' + t.unit, where: [t.customer, t.tech, t.day].filter(Boolean).join(' \u00b7 '),
    pill: walkOk(t) ? 'All good' : 'Look at this', tag: '', steps: [], detail: walkLine(t), todo: walkOk(t) ? 'See the pictures.' : 'See what was not good, then decide if a tech goes back.', primary: {label: 'See the pictures', act: {kind: 'walk', id: t.id}}, second: {label: 'Open unit', act: {kind: 'unit', unit: t.unit}}});

  // The daily schedules: how far each tech is, and from 4 PM Central what is still not crossed off.
  if (day === null) unread.push('Daily schedules');
  else if (day) {
    const hour = Number(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hour: 'numeric', hour12: false}).format(now)) % 24;
    for (const p of day) {
      if (p.test || !p.lines.length) continue;
      const left = p.lines.filter(l => !l.done), who = p.name.split(' ')[0], said = `${p.lines.length - left.length} of ${p.lines.length} crossed off`;
      if (hour >= 16 && left.length) cards.push({id: 'day:' + p.id, group: 'team', title: `${who} has ${left.length} left on today\u2019s schedule`, where: said, pill: 'Not crossed off', tag: '', steps: [], detail: left.map(l => l.title).slice(0, 5).join(' \u2022 ') + (left.length > 5 ? ` \u2022 and ${left.length - 5} more` : ''),
        todo: 'Ask ' + who + ' about it.', primary: {label: 'See the schedule', act: {kind: 'go', go: {workspace: 'Work Desk', section: 'day'}}}, second: null});
      else good.push({id: 'day:' + p.id, tone: 'info', title: `${who}: ${said} today`, detail: left.length ? 'Next: ' + left[0].title : 'All done.', todo: '', button: '', go: {}});
    }
  }

  // COS tried and could not fix: the SD check's own "somebody needs to physically look at this unit" units.
  let fixed: HomeFixed[] = [], fixedCameras = 0, working: string[] = [], sdDay: string | null = null;
  if (sd === null) unread.push('SD card check');
  else if (sd) {
    sdDay = sd.day;
    const issues = sdIssues(sdRows(sd.cameras, null, now), sd as never, centralDay(now));
    for (const u of [...issues.card, ...issues.access]) {
      if (u.cos?.state === 'physical') cards.push(stuckCard(u));
      else if (u.cos?.state === 'working') working.push(u.unit);
    }
    fixed = issues.fixed.map(u => ({unit: u.unit, note: [plural(u.rows.length, 'camera'), u.nights && u.nights > 1 ? 'after ' + u.nights + ' nights' : ''].filter(Boolean).join(', ')}));
    fixedCameras = issues.fixed.reduce((n, u) => n + u.rows.length, 0);
  }

  // Down right now: the Fleet board's own list, longest first, with what COS has logged for each.
  const b = src.board && now - src.board.at <= BOARD_FRESH_MS ? src.board : null;
  if (b) {
    const units = [...b.downUnits].sort((x, y) => (x.seen || 0) - (y.seen || 0));
    for (const u of units) {
      const done = u.done || [], has = (k: string) => done.some(d => d.k === k);
      const restarted = has('restart'), ticket = has('ticket'), emailed = has('email'), known = Array.isArray(u.done);
      const said = done.filter(d => d.k !== 'none' && d.k !== 'noticket').map(d => d.text);
      cards.push({id: 'down:' + u.name, group: 'down', title: u.name, where: u.site, pill: 'Down' + (downFor(u.seen, now) ? ' ' + downFor(u.seen, now).toLowerCase() : ''), tag: '',
        steps: [{label: 'Down', state: 'stop'}, {label: restarted ? 'COS restarted it' : 'COS checked', state: 'done'},
          {label: ticket ? 'Service call open' : emailed ? 'Customer told' : 'Send a person', state: ticket ? 'done' : known ? 'now' : 'todo'}, {label: 'Back up', state: 'todo'}],
        detail: [u.why, ...said].filter(Boolean).join(' \u2022 '),
        todo: ticket ? 'A service call is open. Check it is on a route.' : 'Open the unit: its card says what it likely needs and what to bring.',
        primary: {label: 'Open unit', act: {kind: 'unit', unit: u.name}}, second: null});
    }
    if (b.down > b.downUnits.length) cards.push({id: 'down:count', group: 'down', title: plural(b.down - b.downUnits.length, 'more unit') + ' down on the board', where: '', pill: 'Down', tag: '', steps: [],
      detail: 'Counted by the Fleet board.', todo: 'Open the Fleet board and tap Down.', primary: {label: 'Open the Fleet board', act: {kind: 'go', go: {view: 'board'}}}, second: null});
  }

  const n = (g: HomeGroup) => cards.filter(c => c.group === g).length;
  const counts: Record<HomeFilter, number> = {you: n('you'), stuck: n('stuck'), down: b ? b.down : 0, team: n('team'), all: 0, fixed: fixedCameras};
  counts.all = counts.you + counts.stuck + counts.down + counts.team;
  const line = (counts.all ? plural(counts.all, 'thing needs', 'things need') + ' a person today.' : unread.length || !b ? 'Nothing found so far.' : 'Nothing needs a person right now.')
    + (fixedCameras ? ' COS fixed ' + plural(fixedCameras, 'camera') + ' by itself overnight.' : '');
  return {cards, counts, fixed, fixedCameras, working, facts: today.tiles.filter(t => t.key !== 'down' && t.key !== 'cases' && t.key !== 'sd'), good, unread, downKnown: !!b, sdDay, line};
}

export const HOME_GROUPS: {key: HomeGroup; title: string; note: string; tile: string}[] = [
  {key: 'you', title: 'Waiting on you', note: 'Only you can do these.', tile: 'Your answer'},
  {key: 'stuck', title: 'COS tried and could not fix', note: 'What COS did, and what a person has to do.', tile: 'Could not fix'},
  {key: 'down', title: 'Down right now', note: 'Longest first.', tile: 'Down now'},
  {key: 'team', title: 'Team and trucks', note: 'Things your techs still have to do.', tile: 'Team and trucks'},
];
/** "Good morning", by the Central clock. */
export function greeting(name: string | null | undefined, now = Date.now()): string {
  const hour = Number(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hour: 'numeric', hour12: false}).format(now)) % 24;
  const first = String(name || '').trim().split(/\s+/)[0];
  return (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening') + (first ? ', ' + first : '') + '.';
}
export const homeDay = (now = Date.now()) => new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', weekday: 'long', month: 'short', day: 'numeric'}).format(now);
