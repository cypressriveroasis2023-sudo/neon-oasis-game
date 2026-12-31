// The COS tray: the Owner's tabs across the top, on the computer and the phone, with every other tool one tap away
// under All tools (James Martin, 31 Dec 2026: "i would like my tabs to be in a tray at the top so i dont hsve to go to
// more"). Presentation only: App keeps the routes and who may open what; this only calls navigate.
import AnimatedEye from './AnimatedEye';
import {useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import './cosRedGold.css';
import {HOME, lastHomeCount, onHomeCount, readPins, savePins, togglePin, trayGroups, trayTabs, type TrayIcon, type TrayMay, type TrayTool} from './cosTray';
import {openWatchfulSetup} from './watchfulSetupDoor';
import {openLoadTiming} from './loadTiming';

const PATHS: Record<TrayIcon, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  fleet: 'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2V5z M9 3v16 M15 5v16',
  check: 'M9 4H5v17h14V4h-4 M9 2h6v5H9z M8 13l3 3 5-6',
  jobs: 'M4 8h16v11H4z M9 8V5h6v3',
  cal: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5',
  router: 'M3 14h18v6H3z M7 17h.01 M11 17h.01 M12 14V9 M8 6a6 6 0 0 1 8 0',
  power: 'M13 2L4 14h7l-1 8 10-13h-7z',
  text: 'M4 5h16v11H9l-5 4z',
  team: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2 M9 3a4 4 0 110 8 4 4 0 010-8 M20 21v-2a4 4 0 00-3-3.87',
  eye: 'M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z M12 9a3 3 0 100 6 3 3 0 000-6z',
  list: 'M4 6h16 M4 12h16 M4 18h16',
  doc: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 13h7 M9 17h7',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4z M10 21h4',
  sim: 'M7 3h7l4 4v14H7z M10 12h5v6h-5z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z',
  pulse: 'M3 12h4l2-6 4 12 2-6h6',
  plus: 'M12 5v14 M5 12h14',
  boards: 'M3 4h18v16H3z M3 9h18 M9 9v11 M15 9v11',
  camera: 'M3 7h12v10H3z M15 10l6-3v10l-6-3',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 4 9-4 M12 11v10',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18z M12 7v5l3 2',
  swap: 'M4 8h14l-3-3 M20 16H6l3 3',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  gauge: 'M4 18a8 8 0 1116 0 M12 18l4-6',
};
export function TrayGlyph({name}: {name: TrayIcon}) {
  return <svg viewBox='0 0 24 24' aria-hidden='true' focusable='false' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round'><path d={PATHS[name]}/></svg>;
}
const GRID = 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z';

type Props = TrayMay & {active: string; navigate: (workspace: string) => void; onVision: () => void; onSignOut: () => void;
  /** 'ok' = signed in and connected, 'wait' = still checking, 'no' = no access. */ link: 'ok' | 'wait' | 'no'; name?: string | null};

export default function CosTray({active, navigate, tracker, power, onVision, onSignOut, link, name}: Props) {
  const [pins, setPins] = useState<string[]>(() => readPins());
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const count = useSyncExternalStore(onHomeCount, lastHomeCount, () => null);
  const all = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null), strip = useRef<HTMLDivElement>(null);
  // The older side menu and bottom bar stand down while the tray is on the page (cosRedGold.css reads this mark).
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.cosTray = 'on';
    // The logo for the banner on every tool page, from the app's own resources folder.
    root.style.setProperty('--cos-wordmark', 'url("' + new URL('./resources/cos-wordmark.webp', document.baseURI).href + '")');
    return () => { delete root.dataset.cosTray; root.style.removeProperty('--cos-wordmark'); };
  }, []);
  const may = useMemo<TrayMay>(() => ({tracker, power}), [tracker, power]);
  // Phone or desk, by the same 700px line the rest of the shell uses.
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width:700px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(max-width:700px)'), on = () => setNarrow(query.matches);
    query.addEventListener('change', on); on();
    return () => query.removeEventListener('change', on);
  }, []);
  const tabs = trayTabs(pins, may, active);
  const groups = trayGroups(may, query);

  const close = (focus = true) => { setOpen(false); setQuery(''); setNote(''); if (focus) all.current?.focus(); };
  const go = (tool: TrayTool) => {
    close(false);
    if (tool.action === 'vision') onVision();
    else if (tool.action === 'watchful') openWatchfulSetup();
    else if (tool.action === 'timing') openLoadTiming();
    else navigate(tool.key);
  };
  const pin = (key: string) => { const next = togglePin(pins, key); setNote(next.note); if (next.pins !== pins) setPins(savePins(next.pins)); };
  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab' || !panel.current) return;
      const stops = Array.from(panel.current.querySelectorAll<HTMLElement>('button:not(:disabled),input,summary')).filter(el => el.getClientRects().length > 0);
      const first = stops[0], last = stops[stops.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [open]);
  // On a phone the tabs scroll sideways: keep the one you are on in sight. Only the strip is moved: scrollIntoView would also
  // scroll the page, and any box on it that hides what does not fit, to line the tab up.
  useEffect(() => {
    const box = strip.current, tab = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!box || !tab) return;
    const b = box.getBoundingClientRect(), t = tab.getBoundingClientRect();
    const first = box.firstElementChild as HTMLElement | null;
    // On a desk Home stays put at the left of the strip, so a tab is only in sight to the right of it.
    const left = first && first !== tab && getComputedStyle(first).position === 'sticky' ? first.getBoundingClientRect().right + 8 : b.left;
    if (t.left < left) box.scrollLeft -= left - t.left; else if (t.right > b.right) box.scrollLeft += t.right - b.right;
  }, [active]);
  // The tray stays at the top of the window, so anything the page scrolls to must stop below it, not under it.
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = bar.current; if (!el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty('--cos-tray-h', Math.round(el.getBoundingClientRect().height) + 'px');
    set();
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(set) : null;
    watch?.observe(el);
    return () => { watch?.disconnect(); root.style.removeProperty('--cos-tray-h'); };
  }, []);

  return <>
    <header className={'cos-tray' + (open ? ' cos-tray-open' : '')} ref={bar}>
      {/* The moving Cameras Onsite logo, under the class the phone and the desk each knew it by. */}
      <div className={(narrow ? 'company-mobile-brand' : 'company-brand') + ' cos-tray-brand'}><AnimatedEye full/></div>
      <nav className='cos-tray-tabs' aria-label='COS tray' ref={strip as never}>
        {tabs.map(tab => <button type='button' key={tab.key} className={'cos-tray-tab' + (tab.here ? ' cos-tray-here' : '') + (tab.pinned ? '' : ' cos-tray-visiting')}
          aria-current={tab.here ? 'page' : undefined} data-tray={tab.key} onClick={() => go(tab)}>
          <TrayGlyph name={tab.icon}/><span>{tab.short}</span>
          {tab.key === HOME && typeof count === 'number' && count > 0 && <b className='cos-tray-badge' aria-label={count + ' need a person'}>{count}</b>}
        </button>)}
      </nav>
      {/* The same words, and the same class, as the old top bar's line: a dot to the eye, the words to a screen reader. */}
      <span className={'cos-tray-link company-connection cos-tray-link-' + link} role='status' title={link === 'ok' ? 'Connected' : link === 'wait' ? 'Checking your sign-in' : 'No access'}>{link === 'ok' ? 'OPERATIONS CONNECTED' : link === 'wait' ? 'VERIFYING ACCESS' : 'ACCESS UNAVAILABLE'}</span>
      <button type='button' ref={all} className='cos-tray-all' aria-expanded={open} aria-controls='cos-tray-panel' onClick={() => (open ? close() : setOpen(true))}>
        <svg viewBox='0 0 24 24' aria-hidden='true' focusable='false' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round' strokeLinejoin='round'><path d={GRID}/></svg><span>All tools</span>
      </button>
      <button type='button' className='cos-tray-vision' aria-label='Ask Vision' onClick={onVision}><TrayGlyph name='eye'/></button>
    </header>
    {open && <>
      <button type='button' className='cos-tray-backdrop' aria-label='Close All tools' tabIndex={-1} onClick={() => close()}/>
      <div className='cos-tray-panel' id='cos-tray-panel' role='dialog' aria-modal='true' aria-label='All tools' ref={panel}>
        <div className='cos-tray-panel-head'>
          <h2>Every tool, one tap away</h2>
          <p>Tap Pin to keep a tool in the tray. Tap In tray to take it out.</p>
          <label className='cos-tray-search'><span>Find a tool</span><input ref={search} type='search' value={query} maxLength={120} onChange={event => setQuery(event.target.value)} placeholder='Search tools' autoComplete='off' spellCheck={false}/></label>
          <button type='button' className='cos-tray-close' onClick={() => close()}>Close <span aria-hidden='true'>×</span></button>
        </div>
        <p className='cos-tray-note' role='status' aria-live='polite'>{note || (query.trim() && !groups.length ? 'No tool matches. Clear the search to see them all.' : '')}</p>
        <div className='cos-tray-groups'>{groups.map(group => <section key={group.label} className={'cos-tray-group' + (group.folded && !query.trim() ? ' cos-tray-group-quiet' : '')} aria-label={group.label}>
          <h3>{group.label}</h3>
          <ul>{group.items.map(tool => { const pinned = pins.includes(tool.key), fixed = tool.key === HOME, can = tool.action !== 'timing';
            return <li key={tool.key}>
              <button type='button' className={'cos-tray-tool' + (tool.key === active ? ' cos-tray-tool-here' : '')} data-tool={tool.key} onClick={() => go(tool)}><TrayGlyph name={tool.icon}/><span>{tool.label}</span></button>
              {can && <button type='button' className='cos-tray-pin' aria-pressed={pinned} disabled={fixed} aria-label={fixed ? 'Home is always in the tray' : pinned ? 'Take ' + tool.label + ' out of the tray' : 'Pin ' + tool.label + ' to the tray'}
                onClick={() => pin(tool.key)}>{pinned ? 'In tray' : 'Pin'}</button>}
            </li>; })}</ul>
        </section>)}</div>
        <div className='cos-tray-foot'><span>{name ? 'Signed in as ' + name : 'COS workspace'}</span><button type='button' className='cos-tray-out' onClick={() => { close(false); onSignOut(); }}>Sign out</button></div>
      </div>
    </>}
  </>;
}
