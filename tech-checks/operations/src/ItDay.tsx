// My day for IT: the first screen an IT sign-in opens on (James Martin, 1 Jan 2027, 11:26 AM CT: "I would like Victor to
// have the same look and feel when he opens his phone ... they can see what they need to do, what they need to send back
// and take in and things they haven't done to close jobs out"; 11:28 AM: "what they can ask for ... like a po option").
// Reads, through the clients each tool already uses: what Tech Check has waiting for IT (cos-field-jobs it_day), the
// jobs James put on the work desk, and the SD check. The one thing it saves is a line of his own daily schedule crossed off
// (or put back): James, 7:53 PM, "make sure the schedule is set for his day to day". Every other button opens
// the tool that already does the work (Tech Check, the shelf, the unit card, My work). The list itself is itDay.ts.
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import './cosRedGold.css';
import './itDay.css';
import {CosBanner} from './ManagerHome';
import {greeting, homeDay} from './managerHome';
import {readSdCards} from './sdCards';
import {readDeskJobs, readMyDay, tickMyDay, type DayLine} from './workDesk';
import {readItShop} from './fieldJobs';
import {requestBoardView} from './managerBridge';
import {workspaceHash} from './workspaceNavigation';
import {IT_GROUPS, itDay, type ItAct, type ItCard, type ItFilter, type ItSources} from './itDay';

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'});
const SHOW = 6;
const gone = (status: number) => status === 401 || status === 403 || status === 404;

/** Each list by itself: one that cannot be read is named on the screen, never taken as "nothing waiting". */
export async function readItSources(): Promise<ItSources> {
  const [shop, jobs, sd, mine] = await Promise.all([
    readItShop().catch(() => null),
    // The desk answers an IT sign-in with that person's own jobs. The Owner's answer is every tech's list, which is not a "my day".
    readDeskJobs().then(a => a.ok ? (a.data.role === 'it' ? a.data.jobs : undefined) : gone(a.status) ? undefined : null, () => null),
    readSdCards().then(r => r.ok ? r.data : gone(r.status) ? undefined : null, () => null),
    readMyDay().catch(() => null),
  ]);
  return {shop, jobs, sd, mine};
}

/** A Tech Check page outside this app (My work): built from the app's own address and opened in the whole window. */
function openTechCheckPage(path: string): void {
  const page = new URL('../../' + path, window.location.href).href;
  try { (window.top || window).location.assign(page); } catch { window.location.assign(page); }
}

/** My day's own button on the phone bar (the side menu draws its own). */
export function ItDayIcon() {
  return <svg viewBox='0 0 24 24' aria-hidden='true' focusable='false' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round'><path d='M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z'/></svg>;
}

function DayCard({card, run}: {card: ItCard; run: (a: ItAct) => void}) {
  return <li className={'crg-card crg-it-' + card.group + (card.late ? ' crg-it-late' : '')} data-card={card.id}>
    <div className='crg-card-head'>
      <h3>{card.title}</h3>
      {card.where && <span className='crg-where'>{card.where}</span>}
      <span className='crg-pill'>{card.pill}</span>
      {card.tag && <span className='crg-tag'>{card.tag}</span>}
    </div>
    {card.detail && <p className='crg-detail'>{card.detail}</p>}
    {card.todo && <p className='crg-todo'><b>Do:</b> {card.todo}</p>}
    <div className='crg-actions'>
      {card.primary && <button type='button' className={card.primary.act.kind === 'unit' ? 'crg-btn' : 'crg-btn crg-gold'} onClick={() => run(card.primary!.act)}>{card.primary.label}</button>}
      {card.second && <button type='button' className='crg-btn' onClick={() => run(card.second!.act)}>{card.second.label}</button>}
    </div>
  </li>;
}

export default function ItDay({name, navigate, read = readItSources}: {name?: string | null; navigate: (workspace: string) => void; read?: () => Promise<ItSources>}) {
  const [data, setData] = useState<ItSources | null>(null);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<ItFilter>('all');
  const [more, setMore] = useState<Record<string, boolean>>({});
  const [, setTick] = useState(0);
  const [saving, setSaving] = useState('');
  const [oops, setOops] = useState('');
  const gen = useRef(0);
  // The Fleet board stays loaded behind this screen (App keeps it mounted), as it does behind the Owner's Home, so a
  // unit or the shelf opens at once. The mark on <html> moves it off the screen before the first paint.
  useLayoutEffect(() => { document.documentElement.dataset.cosHome = 'on'; return () => { delete document.documentElement.dataset.cosHome; }; }, []);
  const load = useCallback(async () => {
    const g = ++gen.current;
    setBusy(true);
    const next = await read().catch(() => null);
    if (g !== gen.current) return;
    if (next) { setData(next); setAt(Date.now()); }
    setBusy(false);
  }, [read]);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5 * 60000);
    const minute = window.setInterval(() => setTick(x => x + 1), 60000);
    return () => { gen.current++; window.clearInterval(timer); window.clearInterval(minute); };
  }, [load]);

  const now = Date.now();
  const day = useMemo(() => data ? itDay(data, now) : null, [data, Math.floor(now / 60000)]);

  const fleet = (extra: {unitLabel?: string} = {}) => { window.location.hash = workspaceHash({workspace: 'Fleet Dashboard', jobId: '', detail: false, ...extra}); };
  const run = (a: ItAct) => {
    if (a.kind === 'unit') return fleet({unitLabel: a.unit});
    if (a.kind === 'techcheck') return navigate('Tech Check');
    if (a.kind === 'shelf') { requestBoardView('shelf'); return fleet(); }
    openTechCheckPage('my-work.html');
  };

  // Cross a line off, or put it back. The mark shows at once and goes back if it did not save.
  const cross = async (l: DayLine) => {
    if (saving) return;
    const mark = (done: boolean) => setData(d => d?.mine ? {...d, mine: {...d.mine, lines: d.mine.lines.map(x => x.id === l.id ? {...x, done, doneAt: done ? clock(Date.now()) : ''} : x)}} : d);
    gen.current++; setBusy(false); setSaving(l.id); setOops(''); mark(!l.done);
    const r = await tickMyDay(l.id, !l.done).catch(() => ({ok: false as const, error: 'No connection. Try again.'}));
    if (!r.ok) { mark(l.done); setOops('"' + l.title + '" did not save. ' + r.error); }
    setSaving('');
  };
  const mine = data?.mine, lines = mine?.lines ?? [], crossed = lines.filter(l => l.done).length, shopTech = mine?.kind === 'shop';
  // A shop tech with nothing but his own list gets no row of zeros.
  const plain = shopTech && filter === 'all' && !day?.counts.all;

  const c = day?.counts;
  const tiles = c ? [
    {key: 'all', value: String(c.all), label: 'All', tone: 'white' as const},
    ...IT_GROUPS.filter(g => !shopTech || g.key === 'late' || g.key === 'james').map(g => ({key: g.key as string, value: String(c[g.key]), label: g.tile, tone: g.key === 'late' ? 'red' as const : 'gold' as const})),
  ] : [];
  const shown = (g: string) => filter === 'all' || filter === g;
  return <section className='crg crg-home crg-itday' aria-label='My day'>
    <CosBanner eyebrow={homeDay(now) + ' \u00b7 My day'} title={greeting(name, now)} line={day ? (lines.length ? `${crossed} of ${lines.length} crossed off today. ` : '') + (shopTech && !day.counts.all ? '' : day.line) : 'Reading what is waiting on you\u2026'}
      tiles={plain ? [] : tiles} picked={filter} pick={k => setFilter(k as ItFilter)} hint={day && !plain ? 'Tap a number to see only those.' : undefined}
      side={<button type='button' className='crg-btn crg-small' disabled={busy} onClick={() => void load()}>{busy ? 'Reading\u2026' : at ? 'Read again \u00b7 ' + clock(at) : 'Read again'}</button>}/>
    {day && day.unread.length > 0 && <p className='crg-unread' role='alert'><b>Could not read:</b> {day.unread.join('; ')}. Anything waiting there is not on this screen.</p>}
    {day && <div className='crg-cols'>
      <div className='crg-main'>
        {oops && <p className='crg-unread' role='alert'>{oops}</p>}
        {mine && filter === 'all' && <section className='crg-group' data-group='plan' aria-label='My schedule today'>
          <div className='crg-group-head'><h2>My schedule today</h2>{lines.length > 0 && <span className='crg-count'>{crossed} of {lines.length}</span>}<small>{lines.length ? 'Tap a line when it is done.' : ''}</small></div>
          {!lines.length ? <p className='crg-quiet'>James has not put anything on your schedule today.</p> : <ul className='crg-plan'>{lines.map(l => <li key={l.id}>
            <button type='button' role='checkbox' aria-checked={l.done} aria-label={l.title} data-line={l.id} disabled={saving === l.id} className={l.done ? 'crg-plan-done' : l.late ? 'crg-plan-late' : ''} onClick={() => void cross(l)}>
              <i aria-hidden='true'>{l.done ? '\u2713' : ''}</i><span><b>{l.title}</b><span>{[l.at, l.done ? 'Done ' + l.doneAt : l.late ? 'Left over' : ''].filter(Boolean).join(' \u00b7 ')}</span>{l.detail && <span>{l.detail}</span>}</span>
            </button></li>)}</ul>}
        </section>}
        {IT_GROUPS.filter(g => shown(g.key)).map(g => {
          const list = day.cards.filter(x => x.group === g.key), open = more[g.key] || filter === g.key, cut = open ? list : list.slice(0, SHOW);
          // A group with nothing in it is one quiet line when it was asked for, and left out of the whole list.
          if (!list.length && filter === 'all') return null;
          return <section key={g.key} className='crg-group' data-group={g.key} aria-label={g.title}>
            <div className='crg-group-head'><h2>{g.title}</h2><span className='crg-count'>{list.length}</span><small>{g.note}</small></div>
            {!list.length ? <p className='crg-quiet'>{g.none}</p> : <ul className='crg-cards'>{cut.map(card => <DayCard key={card.id} card={card} run={run}/>)}</ul>}
            {list.length > cut.length && <button type='button' className='crg-more' onClick={() => setMore(m => ({...m, [g.key]: true}))}>Show all {list.length}</button>}
          </section>;
        })}
        {filter === 'all' && !day.cards.length && !shopTech && <p className='crg-quiet crg-it-clear' role='status'>{day.unread.length ? 'Nothing found in the lists that could be read.' : 'Nothing is waiting on you right now. Check back after the techs come in.'}</p>}
      </div>
      <div className='crg-side' role='complementary' aria-label='Today'>
        <section className='crg-box crg-it-ask'>
          <h2>Need something?</h2>
          <p>A part, a tool or a cable: ask for a PO. James approves it and you get the PO number.</p>
          <div className='crg-actions'>
            <button type='button' className='crg-btn crg-gold' onClick={() => openTechCheckPage('my-work.html?tab=pos')}>Ask for a PO</button>
            <button type='button' className='crg-btn' onClick={() => openTechCheckPage('my-work.html')}>My jobs and reports</button>
          </div>
        </section>
        {day.shelf && day.shelf.length > 0 && <section className='crg-box'>
          <h2>Shelf now</h2>
          <ul className='crg-facts'>{day.shelf.map(s => <li key={s.family} className={'crg-fact ' + (s.ok ? 'crg-fact-ok' : 'crg-fact-bad')}><b>{s.ready} ready</b><span>{s.family}</span></li>)}</ul>
          <button type='button' className='crg-link' onClick={() => run({kind: 'shelf'})}>Open the shelf</button>
        </section>}
        {day.good.length > 0 && <section className='crg-box'>
          <h2>Good to know</h2>
          <ul className='crg-good'>{day.good.map(r => <li key={r.id}><b>{r.title}</b>{r.detail && <span>{r.detail}</span>}</li>)}</ul>
        </section>}
        <section className='crg-box crg-key' aria-label='What the colors mean'>
          <span><i className='crg-dot crg-dot-gold'/>Gold: yours to act on</span>
          <span><i className='crg-dot crg-dot-red'/>Red: left over or down</span>
          <span><i className='crg-dot crg-dot-green'/>Green: done or ready</span>
        </section>
      </div>
    </div>}
  </section>;
}
