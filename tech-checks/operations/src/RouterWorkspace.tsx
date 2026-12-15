import {RouterCheckPanel} from './RouterCheckPanel';
import {INHAND_URL} from './cosBoard/boardFix';
import {unitCardPath} from './cameraCardActions';
import {consumeRouterCheck} from './routerCheck';
import { useEffect, useMemo, useRef, useState } from 'react';
import {cosTime} from './cosTime';
import { useRouters } from './useRouters';
import { type RouterRow } from '../../supabase/functions/cos-operations-pages/routers';
import { api } from './api';
import { inventoryPlacement } from './fleetSnapshot';
import { INHAND_ROUTER_FRESHNESS_MS, routerLiveReading } from './inhandRouterStatus';
import { readRouterDetails, linkRouter, suggestUnit, unitKeyOf, type RouterDetails } from './routerDetails';
import {BOLD_ICONS} from './cosBoard/boardBold';
import {loadBoardFonts} from './cosBoard/boardFonts';
import { routerWork, type RouterJob } from './routerWork';
import { coverageCounts, coverageMatches, routerCoverage, type RouterPlacements, type CoverageRow } from './routerCoverage';
import './routers.css';
export const routerTime = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? cosTime(value) : 'Not recorded';
export { routerLiveReading };
export function RouterBadge({ row, now, placement }: { row: RouterRow; now: number; placement?: string | null }) {
  const reading = routerLiveReading(row, placement, now);
  return <StatusBadge reading={reading}/>;
}
function StatusBadge({reading, external, verified}: Pick<CoverageRow, 'reading'|'external'> & {verified?:boolean}) {
  if (external) return <span className="router-badge router-unknown">{external}</span>;
  return <span className={'router-badge router-' + reading.state + (verified && reading.state==='online' ? ' router-verified' : '')} style={reading.color ? {color: reading.color} : undefined}>{reading.label}</span>;
}
// One Owner/IT read per snapshot. Counts, work list, selected unit and available links change together.
function useRouterCoverage() {
  const source = useRouters();
  const [loaded, setLoaded] = useState<{details: RouterDetails | null; placements: RouterPlacements; at: number; warning: string} | null>(null);
  const [pending, setPending] = useState(false);
  const [revision, reload] = useState(0);
  const version = useRef(0);
  const accept = (details:RouterDetails) => {
    version.current++;
    setLoaded({details, placements:new Map(), warning:'', at:Date.now()});
    setPending(false);
  };
  const check = async () => {
    const ticket = ++version.current;
    setPending(true);
    try {
      const result = await readRouterDetails((url,init)=>fetch(url,{...init,signal:AbortSignal.timeout(25000)}));
      if (ticket !== version.current) throw Error('The list changed. Check again.');
      if (!result.ok && result.denied) setLoaded({details:null,placements:new Map(),at:Date.now(),warning:'Sign in again to check router links.'});
      if (!result.ok || !result.data.inventory?.some(i=>i.placement==='FIELD')) {
        throw Error('Check incomplete. Refresh the router list and retry. No links were changed.');
      }
      accept(result.data);
      return result.data;
    } finally { if (ticket === version.current) setPending(false); }
  };
  useEffect(() => {
    if (!source.data) { setLoaded(null); setPending(false); return; }
    const ticket = ++version.current;
    const clear = () => { version.current++; setLoaded(null); setPending(false); };
    window.addEventListener('cos-private-data-invalidated', clear);
    setPending(true);
    void (async () => {
      const result = await readRouterDetails((url,init)=>fetch(url,{...init,signal:AbortSignal.timeout(25000)}));
      if (ticket !== version.current) return;
      if (!result.ok && result.denied) setLoaded(null);
      const details = result.ok ? result.data : null;
      const warning = !result.ok && !result.denied ? result.message : '';
      const placements: RouterPlacements = new Map();
      if (!details?.inventory) {
        try {
          const {data} = await api.get('/api/field-map');
          for (const row of [...(data?.inventoryItems || []), ...(data?.items || [])]) {
            if (row && typeof row.id === 'string' && !placements.has(row.id)) placements.set(row.id, inventoryPlacement(row));
          }
        } catch { /* unresolved placements remain Unknown */ }
      }
      if (ticket !== version.current) return;
      // A failed refresh cannot replace established Product ID links with same-name guesses.
      setLoaded(previous => warning && previous?.details?.inventory ? {...previous, warning} :
        {details, placements, warning, at: Date.now()});
      setPending(false);
    })();
    return () => { version.current++; window.removeEventListener('cos-private-data-invalidated', clear); };
  }, [source.data, revision]);
  const now = Math.max(source.now, loaded?.at || 0);
  const items = useMemo(() => source.data && loaded ?
    routerCoverage(source.data.items, loaded.placements, loaded.details, now) : [], [source.data, loaded, now]);
  const summary = source.data && loaded ? coverageCounts(items) : null;
  return {...source, now, check, accept, loading: source.loading || pending, items, summary, details: loaded?.details || null,
    inventory: !!loaded?.details?.inventory, warning: loaded?.warning, reloadLinks: () => reload(n => n + 1)};
}
export function RouterOverview({ openWorkspace }: { openWorkspace: (name: string) => void }) {
  const { data, error, loading, refresh, summary, inventory, warning } = useRouterCoverage();
  return <section className='panel router-overview' aria-label='InHand router overview'>
    <div className='panelhead'><div><h2>InHand routers</h2><span>Live InHand status</span></div><button className='secondary' disabled={loading} onClick={() => void refresh()}>{loading ? 'Refreshing routers…' : 'Refresh routers'}</button></div>
    {error && <p role='alert'>{error}{data ? ' Showing the previous inventory; status is aged from each InHand time.' : ''}</p>}
    {warning && <p role='status'>{warning} {inventory ? 'Showing the previous Product ID links.' : 'Showing the limited inventory.'}</p>}
    <div className='router-metrics'>{[inventory ? ['IN FIELD', summary?.field] : ['ROUTERS', data?.items.length], ['ONLINE', summary?.online], ['OFFLINE', summary?.offline], ['UNKNOWN', summary?.unknown], ['IN SHOP', summary?.in_shop]].map(([label, count]) => <div key={label}><b>{count ?? '—'}</b><span>{label}</span></div>)}</div>
    {!!summary?.external && <p>{summary.external} field records are tracked outside InHand.</p>}
    <p>Shop units show In Shop and add 0 to the offline count. GPS is not part of this feed. Location pins use stored COS coordinates.</p>
    <div className='purchase-actions'><button onClick={() => openWorkspace('InHand Routers')}>View routers</button><button className='secondary' onClick={() => openWorkspace('Field Map')}>Open location map</button></div>
  </section>;
}
const FILTERS: Array<[string, string]> = [['all', 'All'], ['online', 'Online'], ['offline', 'Offline'], ['unknown', 'Unknown'], ['in_shop', 'In Shop'], ['needs_link', 'No COS match']];
/** Short, phone-friendly age of an InHand reading: "4 min ago", "2 days ago". */
export function routerAge(value: string | null | undefined, now: number) {
  const at = value ? Date.parse(value) : NaN;
  if (!Number.isFinite(at)) return 'No InHand time';
  const minutes = Math.max(0, Math.round((now - at) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + ' min ago';
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours + ' hr ago';
  const days = Math.round(hours / 24);
  return days + (days === 1 ? ' day ago' : ' days ago');
}
function newestReading(rows: CoverageRow[], now: number) {
  let best = NaN;
  for (const row of rows) { const at = row.reportedAt ? Date.parse(row.reportedAt) : NaN; if (Number.isFinite(at) && at <= now && !(at <= best)) best = at; }
  return Number.isFinite(best) ? best : null;
}
// Only bundled camera-card artwork is rendered here. No inventory text enters the SVG.
function RouterIcon({name}:{name:'router'|'fix'|'alert'|'network'|'search'|'hist'}) {
  return <span aria-hidden="true" className={'router-icon ri-'+name} dangerouslySetInnerHTML={{__html:BOLD_ICONS[name]}}/>;
}
type View = 'list'|'alerts'|'unlinked';
export default function RouterWorkspace({ openMap }: { openMap: (unitId: string) => void }) {
  const { data, error, loading, refresh, now, items, summary, details, inventory, warning, reloadLinks, check, accept } = useRouterCoverage();
  const [query, setQuery] = useState(''), [filter, setFilter] = useState('all'), [selectedId, setSelectedId] = useState('');
  useEffect(loadBoardFonts,[]);
  const [unlinkedSearch,setUnlinkedSearch] = useState('');
  const [view,setView] = useState<View>('list');
  const [focus, setFocus] = useState<{productId:string}|null>(null);
  useEffect(() => {
    const id = consumeRouterCheck();
    if (id) setFocus({productId:id});
    const reset = () => { setFocus(null); setUnlinkedSearch(''); setView('list'); setQuery(''); setFilter('all'); setSelectedId(''); };
    window.addEventListener('cos-private-data-invalidated', reset);
    return () => window.removeEventListener('cos-private-data-invalidated', reset);
  }, []);
  const detailRef = useRef<HTMLElement>(null), searchRef = useRef<HTMLInputElement>(null);
  const listRef=useRef<HTMLDivElement>(null);
  const filtered = useMemo(()=>{
    const rows = items.filter(row => coverageMatches(row, filter, query));
    // Keep every record searchable. Bring field links needing a decision to the top on first open.
    if (inventory && filter==='all' && !query.trim()) {
      const rank=(row:CoverageRow)=>coverageMatches(row,'needs_link','')?0:row.reading.state==='offline'?1:2;
      rows.sort((a,b)=>rank(a)-rank(b));
    }
    return rows;
  },[items,filter,query,inventory]);
  const jobs=useMemo(()=>routerWork(items.map(row=>({unit:row.unitKey,state:row.reading.state,blocked:!!row.note})),warning?null:details,now),[items,warning,details,now]);
  const alertCount=jobs.reduce((n,job)=>n+job.units.length,0);
  const canShowUnlinked=!!details && !warning;
  useEffect(()=>{ if (listRef.current) listRef.current.scrollTop=0; },[filter,query,view]);
  const showList=(status='all')=>{
    setQuery(''); setFilter(status); setView('list'); setSelectedId('');
  };
  const selected = filtered.find(row => row.id === selectedId) || filtered[0];
  const ready = !!summary;
  const newest = ready ? newestReading(items, now) : null;
  const feedStale = ready && (inventory ? details!.routers.length > 0 : items.length > 0) && (newest === null || now - newest > INHAND_ROUTER_FRESHNESS_MS);
  const currentView = !inventory || (view==='alerts' && feedStale) || (view==='unlinked' && !canShowUnlinked) ? 'list' : view;
  const listOpen = currentView==='list';
  const reviewing = listOpen && filter==='needs_link';
  const freshMinutes = Math.round(INHAND_ROUTER_FRESHNESS_MS / 60000);
  const choose = (id: string) => {
    setSelectedId(id);
    if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 850px)').matches) requestAnimationFrame(() => detailRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'}));
  };
  const pick = (unit: string) => {
    const key = unit.replace(/ \(address of .*\)$/, '');
    const matches = items.filter(item => unitKeyOf(item.unitKey) === unitKeyOf(key));
    const row = matches.find(item=>item.serial) || matches[0];
    setView('list'); setFilter('all');
    setQuery(row?.unitKey || key);
    if (row) setSelectedId(row.id);
    if (row?.productId && row.note && row.reading.state!=='in_shop' && matches.length===1) {
      setFocus({productId:row.productId});
      return;
    }
    requestAnimationFrame(() => (row ? detailRef : searchRef).current?.scrollIntoView({block: 'center'}));
  };
  const openFix = (productId:string) => setFocus({productId});
  const showUnlinked = (name:string) => {
    setUnlinkedSearch(name); setView('unlinked');
    requestAnimationFrame(()=>{
      const list = document.querySelector('.router-workspace .router-unlinked');
      const matches = Array.from(list?.querySelectorAll<HTMLElement>('[data-router-name]') || []).filter(el=>el.dataset.routerName===name);
      const target = matches.length===1 ? matches[0] : list;
      if (target instanceof HTMLElement) { target.focus({preventScroll:true}); target.scrollIntoView({block:'center'}); }
    });
  };
  const tiles: Array<[string, string, number | undefined]> = [['online', 'Online', summary?.online], ['offline', 'Offline', summary?.offline], ['unknown', 'Unknown', summary?.unknown], ['in_shop', 'In Shop', summary?.in_shop]];
  return <section className='panel module router-workspace' aria-label='InHand Routers workspace'>
    <div className="panelhead">
      <RouterIcon name="router"/>
      <div><h1 aria-label="InHand router status">InHand Routers</h1>
        <span>{summary ? (inventory ? summary.field+' field units' : items.length+' router records') : 'InHand feed'}{newest!==null && ' · '+routerAge(new Date(newest).toISOString(),now).toLowerCase()}</span>
      </div>
      <button type="button" title="Refresh routers" className="secondary router-refresh" aria-label={loading?'Refreshing routers…':'Refresh routers'} disabled={loading} onClick={()=>void refresh()}>
        <RouterIcon name="hist"/><span>{loading?'Refreshing…':'Refresh'}</span>
      </button>
    </div>
    {error && <p className='operations-error' role='alert'>{error}{data && ' Showing the last successful inventory.'}</p>}
    {warning && <p className='router-caption' role='status'>{warning} {inventory ? 'Showing the previous Product ID links.' : 'Showing the limited inventory.'}</p>}
    {feedStale && <div className='router-stale' role='status'><b>InHand feed is behind</b><span>{newest === null ? 'No router has an InHand time yet.' : 'Newest reading is from ' + routerTime(new Date(newest).toISOString()) + ' (' + routerAge(new Date(newest).toISOString(), now) + ').'} Routers show Unknown until a reading less than {freshMinutes} minutes old comes in. Unknown is not Offline.</span></div>}
    {summary && <div className='router-tiles' role='group' aria-label='Router status counts'>{tiles.map(([key, label, count]) => <button type='button' key={key} className={'router-tile router-tile-' + key + (listOpen && filter === key ? ' on' : '')} aria-pressed={listOpen && filter === key} onClick={() => showList(listOpen && filter === key ? 'all' : key)}><b>{count ?? '—'}</b><span>{label}</span></button>)}</div>}
    {summary && details?.inventory && <RouterCheckPanel details={details} now={now} loading={loading} focus={focus} clearFocus={()=>setFocus(null)} nextFix={openFix}
      check={check} accept={accept} warning={!!warning} />}
    {!inventory && !loading && (summary || error || (data && warning)) && <div className="router-notice" role="status">
      <b>Field repair tools unavailable</b>
      <p>Open COS as Owner or IT and retry to load verified Product IDs and router links.</p>
      <button type="button" onClick={()=>data ? reloadLinks() : void refresh()}>Retry repair tools</button>
    </div>}
    {summary && inventory && <div className="router-shortcuts" role="group" aria-label="Router tools">
      <button type="button" aria-label={'Fix links · Review field links ('+summary.review+')'} aria-pressed={reviewing}
        onClick={()=>showList(reviewing?'all':'needs_link')}>
        <RouterIcon name="fix"/><span>Fix links</span><small>{summary.review}</small>
      </button>
      <button type="button" aria-pressed={currentView==='alerts'} disabled={feedStale}
        onClick={()=>currentView==='alerts'?showList():setView('alerts')}>
        <RouterIcon name="alert"/><span>Alerts</span><small>{feedStale?'—':alertCount}</small>
      </button>
      <button type="button" aria-pressed={currentView==='unlinked'} disabled={!canShowUnlinked}
        onClick={()=>{setUnlinkedSearch(''); currentView==='unlinked'?showList():setView('unlinked');}}>
        <RouterIcon name="network"/><span>Unlinked</span><small>{canShowUnlinked?details.unmatched.length:'—'}</small>
      </button>
    </div>}
    {ready && !listOpen && <button type="button" className="secondary router-back" onClick={()=>showList()}>← All routers</button>}
    {ready && !feedStale && (currentView==='alerts'||!inventory) && <RouterWorkList jobs={jobs} pick={pick} showUnlinked={showUnlinked}/>}
    {listOpen && <div className='router-toolbar'>
      <label className="router-search"><RouterIcon name="search"/>
        <input ref={searchRef} aria-label='Search routers' enterKeyHint='search' value={query} onChange={e => setQuery(e.target.value)}
          placeholder={inventory ? 'Unit, A#, serial or model' : 'Search unit, router, or model'}/>
      </label>
      <select aria-label='Router status filter' value={filter} onChange={e => setFilter(e.target.value)}>
        {FILTERS.map(([value, label]) => <option key={value} value={value}>{value === 'all' ? 'All routers' : value === 'needs_link' ? (inventory ? 'Review field links' : 'No unique same-name COS unit') : label}</option>)}
        {inventory && <option value="field">All field units</option>}
        {inventory && !!summary?.external && <option value="external">Outside InHand ({summary.external})</option>}
        {inventory && <option value="unassigned">No Product ID ({summary?.unassigned})</option>}
      </select>
    </div>}
    {!ready && !error && loading && <p role='status'>Loading router inventory…</p>}
    {ready && listOpen && <div className="router-results">
      <span role="status">{filtered.length} {reviewing?'to review':filtered.length===1?'record':'records'}</span>
      {(filter!=='all'||query) && <button className="secondary" type="button" onClick={()=>showList()}>Clear filters</button>}
    </div>}
    {ready && listOpen && <div className='router-layout'><div ref={listRef} className='router-list' aria-label='Router records'>
      {filtered.map(row => {
        const field = row.productId && row.reading.state !== 'in_shop' && !row.external;
        const repair = field && (row.note || row.reading.state==='unknown');
        const action = repair ? 'Fix' : row.unassigned ? 'Find A#' : field ? 'Check' : 'Details';
        return <button type="button" className={'router-row router-row-' + row.reading.state + (selected?.id === row.id ? ' selected' : '')}
          key={row.id} aria-haspopup={field ? 'dialog' : undefined} aria-pressed={field ? undefined : selected?.id===row.id}
          aria-label={action+' '+row.unitKey+(row.productId ? ' · A#'+row.productId : '')}
          onClick={()=>{
            if (field && row.productId) { setSelectedId(row.id); openFix(row.productId); }
            else choose(row.id);
          }}>
          <span className="router-row-main"><strong>{row.unitKey}</strong>
            <small>{[row.productId && 'A#' + row.productId, row.model, !row.external && routerAge(row.reportedAt, now)].filter(Boolean).join(' · ')}</small>
            {row.note && <small className="router-row-note">{row.note}</small>}
          </span>
          <span className="router-row-actions">
            <StatusBadge reading={row.reading} external={row.external} verified={!!row.productId && !loading && !warning && !error}/>
            <span className={repair || row.unassigned ? 'rc-fix' : 'rc-view'}>{action} →</span>
          </span>
        </button>;
      })}
      {!filtered.length && <p className='router-empty'>No routers match this search or filter.</p>}
    </div><section ref={detailRef} className={'router-detail router-detail-' + (selected?.reading.state || 'none')} aria-label='Selected router details'>{selected ? <>
      <div className='router-detail-title'><div><h3>{selected.unitKey}</h3>{selected.name && unitKeyOf(selected.name)!==unitKeyOf(selected.unitKey) && <small>{selected.name}</small>}</div><StatusBadge reading={selected.reading} external={selected.external} verified={!!selected.productId && !loading && !warning && !error}/></div>
      {inventory && selected.productId && selected.reading.state !== 'in_shop' &&
        <button type="button" disabled={loading} onClick={()=>setFocus({productId:selected.productId!})}>Check &amp; Fix this unit</button>}
      {selected.unassigned && details && <div className="router-match">
        <p>Check the A# on the install record. Choose it below to verify the installed serial.</p>
        <FieldPicker data={details} kind="product" openFix={openFix} />
        <a href={unitCardPath(selected.unitKey)} target="_blank" rel="noopener noreferrer">Open {selected.unitKey} in COS ↗</a>
      </div>}
      {selected.external ? <p>A#{selected.productId} · {selected.external} · No InHand link required.</p> : <>
      <dl>
        {inventory && <><div><dt>Product ID</dt><dd>{selected.productId ? 'A#' + selected.productId : 'Unconfirmed'}</dd></div>
          <div><dt>Saved serial</dt><dd>{selected.serial || 'No serial linked'}</dd></div></>}
        <div><dt>Model</dt><dd>{selected.model || 'Not recorded'}</dd></div>
        <div><dt>InHand status</dt><dd>{selected.reading.label}</dd></div>
        <div><dt>InHand time</dt><dd>{routerTime(selected.reportedAt)} <small>({routerAge(selected.reportedAt, now)})</small></dd></div>
        <div><dt>Feed</dt><dd>{selected.reportedSource || 'Not recorded'}</dd></div>
        {!inventory && <div><dt>GPS</dt><dd>Not available from this source</dd></div>}
      </dl>
      <section className='router-match'><b>{selected.note ? 'Check the link' : 'COS unit'}</b>
        {selected.legacy ? <>
          <p>{selected.legacy.match === 'exact_name' ? selected.note || 'Matched to the COS unit with the same name.' : selected.legacy.match === 'ambiguous' ? 'This name is duplicated. No unit is selected automatically.' : 'No exact same-name COS unit was found. Nothing is guessed from a partial name.'}</p>
          {selected.legacy.candidateUnit && !selected.note && <button className='secondary' onClick={() => openMap(selected.legacy!.candidateUnit!.id)}>View same-name COS unit</button>}
        </> : <p>{selected.note || 'The saved Product ID and router serial link to this unit.'}</p>}
      </section></>}
    </> : <p>Select a router.</p>}</section></div>}
    {ready && details && !warning && <div hidden={inventory && currentView!=='unlinked'}>
      <UnlinkedRouters search={unlinkedSearch} setSearch={setUnlinkedSearch} data={details} reload={reloadLinks} openFix={openFix} />
    </div>}
    <details className='router-help'><summary><b>Live InHand status</b><span>How these colors work</span></summary><ul>
      <li>Online and Offline come straight from the InHand feed.</li>
      {inventory && <li>Online, Offline and Unknown count field units only. Routers without a confirmed Product ID appear separately under No Product ID.</li>}
      <li>Unknown means a link needs review, no current InHand reading exists, or the provider is unclear. Confirmed exceptions appear under Outside InHand. Readings expire after {freshMinutes} minutes.</li>
      <li>Shop units show In Shop and are excluded from outages.</li>
      <li>Router status is separate from camera health. Refresh reads the saved feed.</li>
    </ul>{data && <p className='router-caption'>Inventory loaded {routerTime(data.generatedAt)}.</p>}</details>
  </section>;
}

/* What to do about the routers today, worst first (routerWork.ts). The readings are the screen's own; the signal,
   address and night-drop jobs need the Owner/IT details read and are simply left out for anyone else. */
function RouterWorkList({jobs,pick,showUnlinked}: {jobs:RouterJob[];showUnlinked:(name:string)=>void;pick:(unit:string)=>void}) {
  return <section className='router-work' aria-label='Router work list'>
    <h3>Router alerts <small>{jobs.reduce((n, job) => n + job.units.length, 0)}</small></h3>
    {!jobs.length && <p className='router-empty'>No current alerts from linked routers.</p>}
    {jobs.map(job => <article key={job.key} className={'router-job router-job-' + job.tone}>
      <header><b>{job.title}</b><span>{job.units.length}</span></header>
      <p>{job.todo}</p>
      <div className='router-job-units'>{job.units.map(unit => job.key === 'unlinked'
        ? <button className='secondary' type="button" key={unit} onClick={()=>showUnlinked(unit)}>Review {unit} →</button>
        : <button className='secondary' type='button' key={unit} onClick={() => pick(unit)}>{job.key==='link' ? 'Fix ' : ''}{unit} →</button>)}</div>
    </article>)}
  </section>;
}

/* InHand routers that no COS unit has yet. Owner and IT link each one to its unit here; Tech Check writes who linked
   it, when and why into the camera inventory audit. Anyone else sees nothing, because the read itself is refused. */
function FieldPicker({data,kind,openFix}:{data:RouterDetails;kind:'serial'|'product';openFix:(id:string)=>void}) {
  const choices = data.inventory?.filter(i=>i.placement==='FIELD' && (kind==='product' ? i.checks?.allowProduct : i.checks?.serialEntry));
  if (!choices?.length) return <p>No field units are ready for this link. Check the A# and review any holds first.</p>;
  return <select aria-label="Choose field A# to verify" value="" onChange={e=>openFix(e.target.value)}>
    <option value="" disabled>Choose field A# to verify…</option>
    {choices.map(i=><option key={i.productId} value={i.productId}>{i.label} · A#{i.productId}</option>)}
  </select>;
}

function UnlinkedRouters({data, reload, openFix, search, setSearch}: {search:string; setSearch:(text:string)=>void; data: RouterDetails; reload: () => void; openFix:(id:string)=>void}) {
  const [busy, setBusy] = useState('');
  const visible=data.unmatched.filter(r=>[r.name,r.serial,r.model].some(v=>v?.toLowerCase().includes(search.trim().toLowerCase())));
  const [picked, setPicked] = useState<Record<string, string>>({}), [said, setSaid] = useState<Record<string, {ok: boolean; text: string}>>({});
  // A typed label must never override a field hold, address conflict or provider exclusion.
  const units = data.inventory ? data.units.filter(key => {
    const item = data.inventory!.find(i => i.unit && unitKeyOf(i.unit) === unitKeyOf(key));
    // Field links are handled by the serial check above. Keep non-field inventory available.
    return !item || (item.placement === 'SHOP' && (!item.issue || item.issue.startsWith('No InHand serial linked.')));
  }) : data.units;
  const go = async (serial: string, unit: string) => {
    setBusy(serial);
    const res = await linkRouter(unit, serial);
    setSaid(s => ({...s, [serial]: {ok: res.ok, text: res.message}}));
    setBusy('');
    if (res.ok) reload();
  };
  return <section className='router-unlinked' tabIndex={-1} aria-label='InHand routers not linked to a unit'>
    <h3>Unlinked routers <small>{data.unmatched.length}</small></h3>
    <p className='router-caption'>{data.inventory ? 'Choose the field A# and verify the installed serial, or pick a shop unit below.' : 'Check the serial on the installed router, then pick the COS unit and press Link.'} Spares can stay unlinked. COS logs each save.</p>
    {!data.unmatched.length && <p className='router-empty'>Every InHand router is linked to a unit.</p>}
    {data.inventory && data.unmatched.length>0 && <div className="router-field-picker">
      <FieldPicker data={data} kind="serial" openFix={openFix}/>
      <a href={INHAND_URL} target="_blank" rel="noopener noreferrer">Find router in InHand ↗</a>
    </div>}
    <datalist id='router-unit-list'>{units.map(u => <option key={u} value={u}/>)}</datalist>
    {data.unmatched.length>0 && <label className="router-search"><RouterIcon name="search"/>
      <input type="search" aria-label="Search unlinked routers" placeholder="Router name, serial or model" value={search} onChange={e=>setSearch(e.target.value)}/>
    </label>}
    {!visible.length && search && <button type="button" className="secondary" onClick={()=>setSearch('')}>No matches · Clear search</button>}
    <ul>{visible.map(r => {
      const value = picked[r.serial] ?? (data.inventory ? '' : suggestUnit(r.name, units)) ?? '';
      const flagged = /bad|broken|test|retired|do not use/i.test(r.name || '');
      const valid = units.includes(value) && !said[r.serial]?.ok && !flagged;
      const msg = said[r.serial];
      return <li key={r.serial} tabIndex={-1} data-router-name={r.name || r.serial} className={'router-unlinked-row ' + (r.online ? 'on' : 'off')}>
        <span className='router-row-main'><strong>{r.name || 'No name in InHand'}</strong><small>{[r.model, r.serial, r.online ? 'Online' : 'Offline'].filter(Boolean).join(' · ')}</small></span>
        {flagged ? <small>Flagged in InHand. Keep unlinked until IT verifies this serial. <a href={INHAND_URL} target="_blank" rel="noopener noreferrer">Open InHand ↗</a></small> :
        <span className='router-unlinked-pick'>
          <input aria-label={'COS unit for router ' + r.serial} list='router-unit-list' value={value} placeholder={data.inventory?'Shop unit name':'COS unit name'} onChange={e => setPicked(p => ({...p, [r.serial]: e.target.value}))}/>
          <button type='button' disabled={!valid || busy !== ''} onClick={() => void go(r.serial, value)}>{busy === r.serial ? 'Linking…' : data.inventory ? 'Link shop' : 'Link'}</button>
        </span>}
        {msg && <small className={msg.ok ? 'router-ok' : 'operations-error'} role='status'>{msg.text}</small>}
      </li>;
    })}</ul>
  </section>;
}
