// Needs you (More > Needs you). James Martin, 23 Dec 2026: one list of everything waiting on him.
// Reads, through the clients each tool already uses (Holiday calendar, Investigate, the Manager view, the Fix
// list, Jobs and POs) and the Fleet board's own count. The one thing it saves is the Owner's word on whether a site is monitored.
// Phone: one column of big cards. Desk: two columns.
import {useCallback, useEffect, useRef, useState} from 'react';
import './needsYouDesk.css';
import {readNeedSources} from './needSources';
import {requestBoardView} from './managerBridge';
import {setWatch} from './siteWatch';
import {workspaceHash} from './workspaceNavigation';
import {boardCount, needList, type NeedGo, type NeedItem, type NeedList, type NeedSources} from './needsYou';

const TONE_WORD: Record<NeedItem['tone'], string> = {bad: 'Now', warn: 'Today', info: 'Good to know'};
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'});

/** The Owner's word on a site: monitored, or not monitored and why. The list is read again once it is saved. */
function SiteWord({site, done}: {site: NonNullable<NeedItem['watch']>; done: () => void}) {
  const [open, setOpen] = useState(false), [why, setWhy] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const save = async (status: 'monitored' | 'not_monitored') => {
    setBusy(true); setError('');
    const r = await setWatch(site.key, status, status === 'monitored' ? '' : why);
    setBusy(false);
    if (r.ok) done(); else setError(r.error);
  };
  return <div className='nyd-word'>
    {site.ask && !open && <button type='button' className='nyd-go' disabled={busy} onClick={() => void save('monitored')}>Yes, it should be monitored</button>}
    {!open ? <button type='button' className='secondary nyd-no' disabled={busy} onClick={() => setOpen(true)}>Not monitored…</button>
      : <form onSubmit={e => { e.preventDefault(); void save('not_monitored'); }}>
        <label>Why is {site.name} not monitored?<input value={why} maxLength={300} autoFocus onChange={e => setWhy(e.target.value)} placeholder='Who said so, and when' /></label>
        <button type='submit' className='nyd-go' disabled={busy || why.trim().length < 5}>{busy ? 'Saving…' : 'Save: not monitored'}</button>
        <button type='button' className='secondary nyd-no' disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      </form>}
    {error && <p role='alert'>{error}</p>}
  </div>;
}

export default function NeedsYouDesk({owner, navigate, read = readNeedSources}: {owner: boolean; navigate: (workspace: string) => void; read?: () => Promise<NeedSources>}) {
  const [list, setList] = useState<NeedList | null>(null);
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const gen = useRef(0);
  const load = useCallback(async () => {
    const g = ++gen.current;
    setBusy(true);
    const src = await read().catch(() => ({board: boardCount(), holidays: null, cases: null, manager: null, fixHolds: null, desk: null} as NeedSources));
    if (g !== gen.current) return;
    setList(needList(src)); setAt(Date.now()); setBusy(false);
  }, [read]);
  useEffect(() => {
    if (!owner) return;
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5 * 60000);
    return () => { gen.current++; window.clearInterval(timer); };
  }, [owner, load]);

  const go = (target: NeedGo) => {
    if (target.boardView) requestBoardView(target.boardView);
    if (target.unitLabel) window.location.hash = workspaceHash({workspace: 'Fleet Dashboard', jobId: '', detail: false, unitLabel: target.unitLabel});
    else navigate(target.workspace);
  };

  if (!owner) return <section className='nyd' aria-label='Needs you'><p className='nyd-quiet' role='status'>This list is for the owner sign-in.</p></section>;
  return <section className='nyd' aria-label='Needs you'>
    <header className={'nyd-hero' + (list && list.act ? ' nyd-hero-act' : '')}>
      <div role='status' aria-live='polite'>
        <h2>{list ? list.headline : 'Reading what is waiting on you…'}</h2>
        {list && <p>{list.items.length > list.act ? (list.items.length - list.act) + ' more good to know. ' : ''}Read {clock(at)}.</p>}
      </div>
      <button type='button' className='secondary nyd-refresh' disabled={busy} onClick={() => void load()}>{busy ? 'Reading…' : 'Read again'}</button>
    </header>
    {list && list.unread.length > 0 && <p className='nyd-unread' role='alert'><b>Could not read:</b> {list.unread.join('; ')}. Anything waiting there is not on this list.</p>}
    {list && <ul className='nyd-list'>
      {list.items.map(item => <li key={item.id} className={'nyd-card nyd-' + item.tone} data-kind={item.kind}>
        <span className='nyd-tone'>{TONE_WORD[item.tone]}</span>
        <h3>{item.title}</h3>
        {item.detail && <p className='nyd-detail'>{item.detail}</p>}
        <p className='nyd-todo'><b>Do:</b> {item.todo}</p>
        {item.watch ? <SiteWord site={item.watch} done={() => void load()} /> : <button type='button' className={(item.tone === 'info' ? 'secondary ' : '') + 'nyd-go'} onClick={() => go(item.go)}>{item.go.label} <span aria-hidden='true'>›</span></button>}
      </li>)}
    </ul>}
    {list && !list.items.length && !list.unread.length && <p className='nyd-quiet'>Units, investigations, holiday emails, handoffs, site monitoring and the Fix list were all read. Nothing is waiting.</p>}
  </section>;
}
