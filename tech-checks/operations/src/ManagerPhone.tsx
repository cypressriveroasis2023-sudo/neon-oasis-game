import {openTechText} from './techText';
import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {openLegacy} from './api';
import {readManager, requestBoardView, shelfTally, type ManagerSnapshot, type ManagerTech} from './managerBridge';
import {managerToday, type TodayGo} from './managerToday';
import {readNeedSources} from './needSources';
import {opsBoard, OPS_COLUMNS, type OpsColumn} from './opsBoard';
import type {NeedSources} from './needsYou';
import {workspaceHash} from './workspaceNavigation';
import CosIcon from './CosIcon';
import type {CosIconName} from './cosIcons';
import ViewAsSwitch from './ViewAsSwitch';
import './managerPhone.css';
import './managerPhoneTiles.css';

type Menu = 'home' | 'ops' | 'attention' | 'trucks' | 'completed' | 'tools' | 'records' | 'followup' | 'workTools' | 'teamTools' | 'testTrucks';
const labels: Record<Menu, string> = {
  home: 'What do you need to do?', ops: 'Operations board', attention: 'What needs attention?', trucks: 'Which truck?',
  completed: 'What do you want to review?', tools: 'Which tool?', records: 'Which records?', followup: 'What do you want to follow up?', testTrucks: 'Which test truck?', workTools: 'Which check or workspace?', teamTools: 'Which team tool?',
};
function truckSummary(tech: ManagerTech) {
  const issues = [];
  if (!tech.inspection.done) issues.push('Inspection due');
  else if (!tech.inspection.truck || tech.inspection.trailer === 'not_done') issues.push('Inspection needs review');
  const missing = tech.units.filter(unit => unit.status === 'missing').map(unit => unit.type);
  if (missing.length) issues.push('Missing ' + missing.join(', '));
  else if (tech.stockCheck.state !== 'done') issues.push(tech.stockCheck.state === 'verify' ? 'Stock check due' : 'Stock short');
  return issues.join(' · ') || (tech.ready ? 'Ready' : 'Readiness needs review');
}
// One icon and one colour per job, the way the IT and Service homes do it (James, 23 Dec 2026: one look for everyone).
// The colour lights the tile; it is never a status. A tile that is not named here is a truck or a handoff.
const looks: Record<string, [CosIconName, string]> = {
  'Operations board': ['ticket', '#eee7d3'], 'Needs attention': ['warning', '#ff9b50'], 'Trucks & stock': ['truck', '#f2d680'], 'Truck inventory': ['inventory', '#eee7d3'],
  'Shelf stock': ['inventory', '#2fd3a6'], 'Assign a check': ['ticket', '#eee7d3'], 'Completed': ['signFor', '#2fd3a6'],
  'Truck and field conflicts': ['flag', '#ff9b50'], 'Other checks needing attention': ['warning', '#f3d48a'],
  'Completed checks': ['signFor', '#2fd3a6'], 'Received handoffs': ['checkIn', '#2fd3a6'], 'Check history': ['ticket', '#eee7d3'],
  'Stock settings & records': ['inventory', '#eee7d3'], 'Checks & workspaces': ['ticket', '#eee7d3'], 'Team & accounts': ['person', '#eee7d3'],
  'Check schedule': ['ticket', '#eee7d3'], 'Handoffs & returns': ['handOver', '#22c3e6'], 'IT workspace': ['outToTech', '#eee7d3'],
  'Service workspace': ['truckCheck', '#2fd3a6'], 'Check activity': ['refresh', '#c2bcad'],
  'Truck & team readiness': ['truckCheck', '#2fd3a6'], 'Technician accounts': ['person', '#eee7d3'], 'Test trucks': ['truck', '#c2bcad'],
  'Owner test center': ['flag', '#c2bcad'], 'Truck standards & transfers': ['swaps', '#f2d680'], 'SIM drawer': ['link', '#22c3e6'],
  'Checked equipment': ['inventory', '#eee7d3'], 'Handoffs & follow-up': ['handOver', '#22c3e6'], 'Handoff checks': ['signFor', '#2fd3a6'],
  'Text a tech': ['person', '#f3d48a'], 'Handoff history': ['ticket', '#eee7d3'], 'Vendor follow-up': ['upload', '#eee7d3'], 'Camera status': ['photo', '#eee7d3'],
};
function Tile({label, note, action, kind}: {label: string; note?: string; action: () => void; kind?: 'truck' | 'handoff'}) {
  const [icon, tone] = looks[label] ?? (kind === 'handoff' ? ['handOver', '#22c3e6'] : ['truck', '#f2d680']);
  return <button type="button" className="manager-phone-tile" style={{'--tone': tone} as CSSProperties} onClick={action}><CosIcon name={icon}/><span><b>{label}</b>{note && <small>{note}</small>}</span><span aria-hidden="true">›</span></button>;
}
export default function ManagerPhone({openDetail}: {openDetail: (section: string) => void}) {
  const [menu, setMenu] = useState<Menu>('home');
  const [snapshot, setSnapshot] = useState<ManagerSnapshot | null>(null);
  const [error, setError] = useState('');
  const [attempt, retry] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let current = true;
    readManager(attempt > 0, true).then(data => { if (current) { setSnapshot(data); setError(''); } },
      reason => { if (current) setError(reason instanceof Error ? reason.message : 'Truck records could not be read.'); });
    return () => { current = false; };
  }, [attempt]);
  // The rest of what needs him (down units, investigations, POs, holidays, text replies, the Fix list) is read beside the trucks.
  const [needs, setNeeds] = useState<Awaited<ReturnType<typeof readNeedSources>> | null>(null);
  const [opsCol, setOpsCol] = useState<OpsColumn>('ready');
  useEffect(() => {
    let current = true;
    const load = () => void readNeedSources().then(n => { if (current) { setNeeds(n); if (n.manager) setSnapshot(n.manager); } }, () => undefined);
    load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 5 * 60000);
    return () => { current = false; window.clearInterval(timer); };
  }, [attempt]);
  useEffect(() => { heading.current?.focus({preventScroll: true}); }, [menu]);
  const techs = snapshot?.techs.filter(tech => !tech.test);
  const unready = techs?.filter(tech => !tech.ready);
  const open = snapshot?.exchanges?.filter(x => ['awaiting_service', 'discrepancy'].includes(x.state));
  const restartTrucks = snapshot?.restart?.trucks.filter(t => t.active);
  const shelf = snapshot?.shelf ? shelfTally(snapshot.shelf) : null;
  const tile = (label: string, action: () => void, note?: string) => <Tile key={label} label={label} note={note} action={action}/>;
  const board = (section: string) => () => openDetail(section);
  const fleet = (unitLabel?: string) => { window.location.hash = workspaceHash({workspace: 'Fleet Dashboard', jobId: '', detail: false, ...(unitLabel ? {unitLabel} : {})}); };
  const go = (to: TodayGo) => () => {
    if (to.unit) fleet(to.unit);
    else if (to.section) { if (to.section === 'trucks') setMenu('trucks'); else openDetail(to.section); }
    else if (to.view) { requestBoardView(to.view); fleet(); }
    else if (to.workspace) window.location.hash = workspaceHash({workspace: to.workspace, jobId: '', detail: false});
  };
  const today = snapshot || needs ? managerToday({...(needs ?? {board: null}), manager: snapshot ?? needs?.manager}) : null;
  const reading = !needs && !error;
  const ops = needs ? opsBoard({...needs, manager: snapshot ?? needs.manager}) : null;
  const legacy = (route: string) => () => openLegacy(route);
  const back: Menu = menu === 'followup' ? 'records' : menu === 'testTrucks' ? 'teamTools' : ['records','workTools','teamTools'].includes(menu) ? 'tools' : 'home';
  const truckTile = (tech: ManagerTech) => <Tile key={tech.id} label={tech.name} note={truckSummary(tech)} action={board('truck/' + tech.id)}/>;
  return <section className="manager-phone" aria-label="Manager Tech Check">
    {menu !== 'home' && <button type="button" className="manager-phone-back" onClick={() => setMenu(back)}>‹ Back</button>}
    <p className="manager-phone-kicker">Tech Check · Manager</p>
    <h2 ref={heading} tabIndex={-1}>{menu === 'home' ? today && (today.act || !reading) ? today.headline : error || 'Reading what needs you…' : labels[menu]}</h2>
    {menu === 'home' && <>
      <div className="manager-today" role="region" aria-label="What needs you">
        {today?.rows.map(row => <article key={row.id} className={'manager-need is-' + row.tone} data-need={row.id}>
          <h3>{row.title}</h3>
          {row.detail && <p>{row.detail}</p>}
          {row.units && row.units.length > 0 && <div className="manager-need-units">{row.units.map(u => <button type="button" key={u.name} onClick={go({unit: u.name})}><b>{u.name}</b>{u.site && <span>{u.site}</span>}</button>)}</div>}
          <p className="manager-need-do">{row.todo}</p>
          <button type="button" className="manager-need-go" onClick={go(row.go)}>{row.button}</button>
        </article>)}
        {today && !today.rows.length && !reading && !today.unread.length && <p role="status">Everything was read. Nothing is waiting on you.</p>}
        {reading && <p role="status">Still reading the rest…</p>}
        {!reading && today && today.unread.length > 0 && <p role="status">Could not read: {today.unread.join('; ')}. Anything waiting there is not on this list.</p>}
      </div>
      <section className="manager-workorders" aria-label="Today's MHelp work orders">
        <h3>Today's MHelp work orders</h3>
        <p>{today?.workOrders.note ?? 'Reading MHelp schedule…'}</p>
        {today?.workOrders.rows.map(w=><article className={'manager-need is-'+(w.tone==='ok'?'info':w.tone)} key={w.key} data-wo={w.ticket??''}>
          <h3>{w.ticket ? 'WO #'+w.ticket : 'Unlinked appointment'} · {w.site}</h3>
          <p>{w.job} · {w.tech} · {w.time}</p><p><b>{w.status}</b></p>
          <p className="manager-need-do">{w.next}</p>
          {w.equipment.length>0&&<p>Truck records: {w.equipment.join(', ')}</p>}
        </article>)}
      </section>
      <h3 className="manager-today-more">Open a tool</h3>
      {shelf && tile('Shelf stock', board('shelf'), shelf.ready + ' ready' + (shelf.short.length ? ' · short on ' + shelf.short.map(k => k.type).join(', ') : ''))}
      {tile('Text a tech', () => openTechText(), 'From the office line, to any tech\'s phone')}
      {tile('Operations board', () => setMenu('ops'), ops ? [ops.cards.length + (ops.cards.length === 1 ? ' item' : ' items') + ' today', ops.late ? ops.late + ' late' : '', ops.you ? ops.you + ' need you' : ''].filter(Boolean).join(' · ') : undefined)}
      {tile('Needs attention', () => setMenu('attention'), [unready?.length ? unready.length + (unready.length === 1 ? ' truck needs review' : ' trucks need review') : '', open?.length ? open.length + (open.length === 1 ? ' open handoff' : ' open handoffs') : ''].filter(Boolean).join(' · ') || undefined)}
      {tile('Trucks & stock', () => setMenu('trucks'), techs ? techs.filter(t => t.ready).length + ' of ' + techs.length + ' ready' : undefined)}
      {tile('Assign a check', legacy('assign'))}
      {tile('Completed', () => setMenu('completed'))}
      <button type="button" className="manager-phone-back manager-phone-more" style={{'--tone': '#c2bcad'} as CSSProperties} onClick={() => setMenu('tools')}><CosIcon name="whereIs"/><span>More manager tools</span></button>
      <ViewAsSwitch/>
    </>}
    {menu === 'ops' && <div className="manager-ops" role="region" aria-label="Operations board">
      <div className="manager-ops-tabs" role="group" aria-label="Column">{OPS_COLUMNS.map(k => <button type="button" key={k.key} aria-pressed={opsCol === k.key} onClick={() => setOpsCol(k.key)}>{k.label} {ops ? ops.cols[k.key].length : ''}</button>)}</div>
      {!ops && <p role="status">Reading today’s work…</p>}
      {ops?.cols[opsCol].map(c => <button type="button" key={c.id} data-ops={c.id} className={'manager-ops-card c-' + c.col + (c.late && c.col !== 'done' ? ' late' : '') + (c.you ? ' you' : '')} onClick={go(c.go)}>
        <b>{c.title}</b><span className="o-next">{c.next}</span>
        <span className="o-meta"><span className="o-who">{c.owner}</span><span>{c.when}</span>{c.late && c.col !== 'done' && <span className="o-tag o-late">Late</span>}{c.you && <span className="o-tag o-you">Needs you</span>}{c.tag && <span className="o-tag o-cust">{c.tag}</span>}{c.unverified && <span className="o-tag o-unv">Not confirmed in mHelp</span>}{c.stale && <span className="o-tag o-old">Old reading</span>}</span>
      </button>)}
      {ops && !ops.cols[opsCol].length && <p role="status">{OPS_COLUMNS.find(k => k.key === opsCol)?.empty}</p>}
      {ops && ops.stale.length > 0 && <p role="status">Old reading: {ops.stale.join('; ')}. Cards from it may be out of date.</p>}
      {ops && ops.unread.length > 0 && <p role="status">Could not read: {ops.unread.join('; ')}. Work there is not on this board.</p>}
    </div>}
    {menu === 'attention' && <>
      {unready?.map(truckTile)}
      {open?.map(x => <Tile key={x.id} label={x.items.join(', ') || 'Equipment handoff'} note={x.state === 'discrepancy' ? 'Differences to review' : 'Waiting for ' + x.to} action={board('handoff/' + x.id)} kind="handoff"/>)}
      {snapshot && !snapshot.exchanges && <p role="status">The handoff list could not be read.</p>}
      {unready?.length === 0 && open?.length === 0 && <p>No open handoffs or truck readiness issues.</p>}
      {tile('Truck and field conflicts', board('conflicts'))}
      {tile('Other checks needing attention', legacy('attention'))}
    </>}
    {menu === 'trucks' && <>{techs?.map(truckTile)}{techs?.length === 0 && <p>No Service trucks are set up.</p>}</>}
    {menu === 'testTrucks' && <>{snapshot?.techs.filter(t => t.test).map(truckTile)}{snapshot && !snapshot.techs.some(t => t.test) && <p>No test trucks are set up.</p>}</>}
    {menu === 'completed' && <>
      {tile('Completed checks', legacy('review'))}
      {tile('Received handoffs', board('received'))}
      {tile('Check history', legacy('history'))}
    </>}
    {menu === 'tools' && <>
      {tile('Stock settings & records', () => setMenu('records'))}
      {tile('Checks & workspaces', () => setMenu('workTools'))}
      {tile('Team & accounts', () => setMenu('teamTools'))}
    </>}
    {menu === 'workTools' && <>
      {tile('Check schedule', legacy('calendar'))}{tile('Handoffs & returns', legacy('handoffs'))}
      {tile('IT workspace', legacy('it'))}{tile('Service workspace', legacy('service'))}
      {tile('Check activity', legacy('activity'))}
    </>}
    {menu === 'teamTools' && <>
      {tile('Truck & team readiness', legacy('team'))}{tile('Technician accounts', legacy('accounts'))}
      {tile('Test trucks', () => setMenu('testTrucks'))}{tile('Owner test center', legacy('testcenter'))}
    </>}
    {menu === 'records' && <>
      {restartTrucks && restartTrucks.length > 0 && tile('Truck inventory', board('restart'), restartTrucks.filter(t => t.countedAt).length + ' of ' + restartTrucks.length + ' counted since the fresh start')}
      {tile('Truck standards & transfers', board('standard'))}{tile('SIM drawer', board('sim'))}
      {tile('Checked equipment', legacy('units'))}{tile('Handoffs & follow-up', () => setMenu('followup'))}
    </>}
    {menu === 'followup' && <>
      {tile('Handoff checks', board('gaps'))}{tile('Handoff history', board('handoffs'))}
      {tile('Vendor follow-up', board('vendor'))}{tile('Camera status', board('cameras'))}
    </>}
    {(!snapshot || error) && ['attention','trucks','testTrucks'].includes(menu) && (error ?
      <div role="alert"><p>{error}</p><button type="button" className="manager-phone-back" onClick={() => { setError(''); retry(n => n + 1); }}>Try again</button></div> :
      <p role="status">Reading Tech Check records…</p>)}
  </section>;
}
