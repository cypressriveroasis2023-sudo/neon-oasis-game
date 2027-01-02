// Home: the manager view, the first screen COS opens on for the Owner (James Martin, 31 Dec 2026).
// Reads only, through the clients each tool already uses (needSources.ts, the SD check read) and the Fleet board's own
// count. Nothing is sent, changed or kept by this screen. The look follows the Investigations header he asked for the
// same day: the COS logo in a banner, numbers you can tap, a step line on every card; red, black, gold and white.
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import './cosRedGold.css';
import {readNeedSources} from './needSources';
import {readSdCards} from './sdCards';
import {boardCount, onBoardCount, type NeedSources} from './needsYou';
import {managerHost, requestBoardView} from './managerBridge';
import {workspaceHash} from './workspaceNavigation';
import {openTechText} from './techText';
import {noteHomeCount} from './cosTray';
import {readFieldJobs} from './fieldJobs';
import {readDayAll, wantDeskTab} from './workDesk';
import FieldJobReview from './FieldJobReview';
import WalkTestReview from './WalkTestReview';
import {readWalkTests} from './walkTests';
import {HOME_GROUPS, greeting, homeDay, managerHome, type HomeAct, type HomeCard, type HomeFilter, type HomeSources, type HomeStep} from './managerHome';

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'});
const SHOW = 6;

export async function readHomeSources(): Promise<HomeSources> {
  const [src, sd, jobs, day, walks] = await Promise.all([
    readNeedSources().catch(() => ({board: boardCount(), holidays: null, cases: null, manager: null, fixHolds: null, desk: null} as NeedSources)),
    // A sign-in the SD check does not answer is "not offered"; anything else that fails is "could not be read".
    readSdCards().then(r => r.ok ? r.data : r.status === 401 || r.status === 403 || r.status === 404 ? undefined : null, () => null),
    readFieldJobs().catch(() => null),
    readDayAll().catch(() => null),
    readWalkTests().catch(() => null),
  ]);
  return {src, sd, jobs, day, walks};
}

export function StepLine({steps}: {steps: HomeStep[]}) {
  if (!steps.length) return null;
  return <ol className='crg-steps' aria-label='Where this stands'>{steps.map((s, i) =>
    <li key={i} className={'crg-step crg-' + s.state} aria-current={s.state === 'now' || s.state === 'stop' ? 'step' : undefined}>
      <i aria-hidden='true'>{s.state === 'done' ? '\u2713' : s.state === 'stop' ? '!' : i + 1}</i><span>{s.label}</span>
    </li>)}</ol>;
}

/** The banner every COS page can use: the logo, what the page is, one line, and numbers you can tap. */
export function CosBanner({eyebrow, title, line, tiles, picked, pick, hint, side}: {eyebrow: string; title: string; line: string;
  tiles: {key: string; value: string; label: string; tone?: 'gold' | 'red' | 'green' | 'white'}[]; picked?: string; pick?: (key: string) => void; hint?: string; side?: React.ReactNode}) {
  return <header className='crg-banner'>
    <img className='crg-logo' src={new URL('./resources/cos-wordmark.webp', document.baseURI).href} alt='Cameras Onsite' width={1451} height={506}/>
    <div className='crg-banner-text'>
      <span className='crg-eyebrow'>{eyebrow}</span>
      <h1>{title}</h1>
      <p role='status' aria-live='polite'>{line}</p>
    </div>
    <div className='crg-banner-side'>{(hint || side) && <div className='crg-banner-foot'>{hint && <small>{hint}</small>}{side}</div>}</div>
    {tiles.length > 0 && <div className='crg-tiles' role='group' aria-label='Show only'>{tiles.map(t =>
      <button type='button' key={t.key} className={'crg-tile crg-tone-' + (t.tone || 'white')} aria-pressed={picked === t.key} onClick={() => pick?.(t.key)}>
        <b>{t.value}</b><span>{t.label}</span>
      </button>)}</div>}
  </header>;
}

/** The same top on the Fleet board: the logo, what the page is, and the board's own count in one line. */
export function FleetBanner() {
  const [, setTick] = useState(0);
  useEffect(() => onBoardCount(() => setTick(x => x + 1)), []);
  const b = boardCount();
  const line = b ? b.up + ' up, ' + b.down + ' down, ' + b.issues + ' with camera issues' + (b.unknown ? ', ' + b.unknown + ' unknown' : '') + '. Tap a number below to see only those.' : 'Reading the cameras\u2026';
  // On a desk the board is one screen with nothing to scroll (the 11 Dec rule). It used to take the whole window; now the
  // tray sits over it, so the board is told how much of the window that uses and takes exactly the rest.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = top.current; if (!el) return;
    const root = document.documentElement;
    const tray = document.querySelector('.cos-tray');
    // Where this line is drawn the board starts under it; where it is left off (a desk) the board starts under the tray, which stays at the top.
    const set = () => {
      const line = el.getClientRects().length ? el.getBoundingClientRect().bottom + window.scrollY : 0;
      root.style.setProperty('--cos-board-above', Math.max(0, Math.round(Math.max(line, tray ? tray.getBoundingClientRect().height : 0))) + 'px');
    };
    set();
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(set) : null;
    watch?.observe(el);
    if (tray) watch?.observe(tray);
    window.addEventListener('resize', set);
    return () => { watch?.disconnect(); window.removeEventListener('resize', set); root.style.removeProperty('--cos-board-above'); };
  }, []);
  return <div className='crg crg-top crg-fleet-top' ref={top}><CosBanner eyebrow='Fleet board' title='Every unit in the field.' line={line} tiles={[]}/></div>;
}

function Card({card, run, canText}: {card: HomeCard; run: (a: HomeAct) => void; canText: boolean}) {
  const primary = card.primary && (card.primary.act.kind !== 'text' || canText) ? card.primary : null;
  return <li className={'crg-card crg-' + card.group} data-card={card.id}>
    <div className='crg-card-head'>
      <h3>{card.title}</h3>
      {card.where && <span className='crg-where'>{card.where}</span>}
      <span className='crg-pill'>{card.pill}</span>
      {card.tag && <span className='crg-tag'>{card.tag}</span>}
    </div>
    <StepLine steps={card.steps}/>
    {card.detail && <p className='crg-detail'>{card.detail}</p>}
    {card.todo && <p className='crg-todo'><b>Do:</b> {card.todo}</p>}
    <div className='crg-actions'>
      {primary && <button type='button' className={primary.act.kind === 'unit' ? 'crg-btn' : 'crg-btn crg-gold'} onClick={() => run(primary.act)}>{primary.label}</button>}
      {card.second && <button type='button' className='crg-btn' onClick={() => run(card.second!.act)}>{card.second.label}</button>}
    </div>
  </li>;
}

export default function ManagerHome({owner, name, navigate, read = readHomeSources}: {owner: boolean; name?: string | null; navigate: (workspace: string) => void; read?: () => Promise<HomeSources>}) {
  const [data, setData] = useState<HomeSources | null>(null);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<HomeFilter>('all');
  const [more, setMore] = useState<Record<string, boolean>>({});
  const [review, setReview] = useState<string | null>(null);
  const [walk, setWalk] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const gen = useRef(0);
  // The Fleet board stays loaded behind this screen (App keeps it mounted) so its count is here without a visit. The
  // mark on <html> moves it off the screen before the first paint.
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
    if (!owner) return;
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5 * 60000);
    const minute = window.setInterval(() => setTick(x => x + 1), 60000);
    const off = onBoardCount(() => setTick(x => x + 1));
    return () => { gen.current++; window.clearInterval(timer); window.clearInterval(minute); off(); };
  }, [owner, load]);

  const now = Date.now();
  const board = boardCount();
  const home = useMemo(() => data ? managerHome({...data, src: {...data.src, board: board ?? data.src.board}}, now) : null, [data, board, Math.floor(now / 60000)]);
  useEffect(() => { noteHomeCount(home && home.downKnown ? home.counts.all : null); }, [home?.counts.all, home?.downKnown]);

  const run = (a: HomeAct) => {
    const fleet = (extra: {unitLabel?: string} = {}) => { window.location.hash = workspaceHash({workspace: 'Fleet Dashboard', jobId: '', detail: false, ...extra}); };
    if (a.kind === 'unit') return fleet({unitLabel: a.unit});
    if (a.kind === 'text') return openTechText({text: a.text, title: a.title});
    if (a.kind === 'job') return setReview(a.id);
    if (a.kind === 'walk') return setWalk(a.id);
    const g = a.go;
    if (g.unit) return fleet({unitLabel: g.unit});
    if (g.view) { requestBoardView(g.view); return fleet(); }
    if (g.workspace === 'Work Desk' && g.section === 'day') { wantDeskTab('day'); return navigate(g.workspace); }
    if (g.section) { requestBoardView('manager/' + g.section); return fleet(); }
    if (g.workspace) navigate(g.workspace);
  };

  if (!owner) return <section className='crg crg-home' aria-label='Home'><p className='crg-quiet' role='status'>Home is the manager view. It is for the owner sign-in.</p></section>;
  const c = home?.counts;
  const tiles = c ? [
    {key: 'all', value: home!.downKnown ? String(c.all) : '\u2026', label: 'All', tone: 'white' as const},
    {key: 'you', value: String(c.you), label: 'Your answer', tone: 'gold' as const},
    {key: 'stuck', value: String(c.stuck), label: 'Could not fix', tone: 'gold' as const},
    {key: 'down', value: home!.downKnown ? String(c.down) : '\u2026', label: 'Down now', tone: 'red' as const},
    ...(c.team ? [{key: 'team', value: String(c.team), label: 'Team and trucks', tone: 'white' as const}] : []),
    {key: 'fixed', value: String(c.fixed), label: 'Fixed by COS', tone: 'green' as const},
  ] : [];
  const shown = (g: string) => filter === 'all' || filter === g;
  return <section className='crg crg-home' aria-label='Home'>
    <CosBanner eyebrow={homeDay(now) + ' \u00b7 Manager home'} title={greeting(name, now)} line={home ? home.line : 'Reading what needs a person\u2026'}
      tiles={tiles} picked={filter} pick={k => setFilter(k as HomeFilter)} hint={home ? 'Tap a number to see only those.' : undefined}
      side={<button type='button' className='crg-btn crg-small' disabled={busy} onClick={() => void load()}>{busy ? 'Reading\u2026' : at ? 'Read again \u00b7 ' + clock(at) : 'Read again'}</button>}/>
    {home && home.unread.length > 0 && <p className='crg-unread' role='alert'><b>Could not read:</b> {home.unread.join('; ')}. Anything waiting there is not on this screen.</p>}
    {home && <div className='crg-cols'>
      <div className='crg-main'>
        {HOME_GROUPS.filter(g => shown(g.key)).map(g => {
          const list = home.cards.filter(x => x.group === g.key), open = more[g.key] || filter === g.key, cut = open ? list : list.slice(0, SHOW);
          if (!list.length && g.key === 'team') return null;
          return <section key={g.key} className='crg-group' data-group={g.key} aria-label={g.title}>
            <div className='crg-group-head'><h2>{g.title}</h2><span className='crg-count'>{g.key === 'down' && !home.downKnown ? '\u2026' : list.length}</span><small>{g.note}</small></div>
            {g.key === 'down' && !home.downKnown ? <p className='crg-quiet' role='status'>{'Reading the cameras\u2026'}</p>
              : !list.length ? <p className='crg-quiet'>{g.key === 'you' ? 'Nothing is waiting on you.' : g.key === 'stuck' ? 'Nothing COS tried is left unfixed.' : 'No unit is down.'}</p>
                : <ul className='crg-cards'>{cut.map(card => <Card key={card.id} card={card} run={run} canText={managerHost()}/>)}</ul>}
            {list.length > cut.length && <button type='button' className='crg-more' onClick={() => setMore(m => ({...m, [g.key]: true}))}>Show all {list.length}</button>}
          </section>;
        })}
        {filter === 'fixed' && <section className='crg-group' aria-label='Fixed by COS'>
          <div className='crg-group-head'><h2>Fixed by COS</h2><span className='crg-count'>{home.fixedCameras}</span><small>Nothing for you to do.</small></div>
          {home.fixed.length ? <ul className='crg-fixed-list'>{home.fixed.map(f => <li key={f.unit}><i aria-hidden='true'>{'\u2713'}</i><b>{f.unit}</b><span>{f.note}</span></li>)}</ul>
            : <p className='crg-quiet'>COS did not have to fix a camera since the last SD check.</p>}
        </section>}
      </div>
      <div className='crg-side' role='complementary' aria-label='Today'>
        {home.facts.length > 0 && <section className='crg-box'>
          <h2>Today</h2>
          <ul className='crg-facts'>{home.facts.map(t => <li key={t.key} className={'crg-fact crg-fact-' + t.tone}><b>{t.value}</b><span>{t.label}</span></li>)}</ul>
        </section>}
        <section className='crg-box crg-handled'>
          <h2>COS handled it</h2>
          {home.fixed.length ? <>
            <p>{home.fixedCameras} {home.fixedCameras === 1 ? 'camera was' : 'cameras were'} not recording. COS fixed {home.fixedCameras === 1 ? 'it' : 'them'} overnight. Nothing for you to do.</p>
            <ul className='crg-fixed-list'>{home.fixed.slice(0, 8).map(f => <li key={f.unit}><i aria-hidden='true'>{'\u2713'}</i><b>{f.unit}</b><span>{f.note}</span></li>)}</ul>
          </> : <p>{home.sdDay ? 'No camera needed fixing after the last SD check.' : 'The SD check has not been read yet.'}</p>}
          {home.working.length > 0 && <p>COS is working on {home.working.join(', ')} now.</p>}
          <button type='button' className='crg-link' onClick={() => navigate('COS Health')}>See every automatic job in COS Health</button>
        </section>
        {home.good.length > 0 && <section className='crg-box'>
          <h2>Good to know</h2>
          <ul className='crg-good'>{home.good.map(r => <li key={r.id}><b>{r.title}</b>{r.detail && <span>{r.detail}</span>}</li>)}</ul>
        </section>}
        <section className='crg-box crg-key' aria-label='What the colors mean'>
          <span><i className='crg-dot crg-dot-gold'/>Gold: yours to act on</span>
          <span><i className='crg-dot crg-dot-red'/>Red: down</span>
          <span><i className='crg-dot crg-dot-green'/>Green: done or fixed</span>
        </section>
      </div>
    </div>}
    {walk && <WalkTestReview id={walk} onClose={() => setWalk(null)} onChanged={() => void load()}/>}
    {review && <FieldJobReview id={review} onClose={() => setReview(null)} onChanged={() => void load()}/>}
  </section>;
}
