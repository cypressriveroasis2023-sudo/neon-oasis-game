// Needs you (More > Needs you). James Martin, 23 Dec 2026: one list of everything waiting on him.
// Reads only, through the clients each tool already uses (Holiday calendar, Investigate, the Manager view, the Fix
// list, Jobs and POs) and the Fleet board's own count. Nothing is sent, changed or kept by this screen.
// Phone: one column of big cards. Desk: two columns.
import {useCallback, useEffect, useRef, useState} from 'react';
import './needsYouDesk.css';
import {listHolidays} from './holidayCal';
import {readCases} from './investigations/client';
import {ManagerError, readManager, requestBoardView} from './managerBridge';
import {readFixList} from './fixList';
import {readDesk} from './workDesk';
import {textReplies} from './textBlastDesk';
import {workspaceHash} from './workspaceNavigation';
import {boardCount, needList, type NeedGo, type NeedItem, type NeedList, type NeedSources} from './needsYou';

const TONE_WORD: Record<NeedItem['tone'], string> = {bad: 'Now', warn: 'Today', info: 'Good to know'};
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'});

/** Every read at once; one that fails is null (named on the screen), one this sign-in is not offered is undefined. */
export async function readNeedSources(): Promise<NeedSources> {
  const [holidays, cases, manager, fix, desk, replies] = await Promise.all([
    listHolidays().then(r => r.ok ? r.data : null, () => null),
    readCases({action: 'list'}).then(list => list, () => null),
    readManager().then(s => s, (e: unknown) => e instanceof ManagerError && e.gone ? undefined : null),
    readFixList().then(r => r.holds ? r.holds.length : null, () => null),
    readDesk().catch(() => null),
    // Text replies: a server without reply reading answers 400 to the question, which means "not offered", not "unread".
    textReplies('replies').then(r => r.ok ? {open: r.data.open} : r.status === 400 || r.status === 404 ? undefined : null, () => null),
  ]);
  return {board: boardCount(), holidays, cases, manager, fixHolds: fix, desk, replies};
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
        <button type='button' className={(item.tone === 'info' ? 'secondary ' : '') + 'nyd-go'} onClick={() => go(item.go)}>{item.go.label} <span aria-hidden='true'>›</span></button>
      </li>)}
    </ul>}
    {list && !list.items.length && !list.unread.length && <p className='nyd-quiet'>Units, investigations, holiday emails, handoffs and the Fix list were all read. Nothing is waiting.</p>}
  </section>;
}
