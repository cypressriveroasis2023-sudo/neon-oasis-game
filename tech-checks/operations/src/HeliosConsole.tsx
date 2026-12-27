// The Helios unit console (James, 25 Dec 2026: "something that is like this when we click on the unit itself and
// it opens this", with screenshots of Victron's own console: Brief, Overview, Notifications, Settings).
// Opens over the Victron page when a unit is tapped. It only shows saved Victron readings COS already has;
// it sends nothing to Victron and changes nothing on the unit.
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {VrmUnit} from '../../supabase/functions/cos-operations-pages/vrm';
import type {SafeVrmPower} from '../../supabase/functions/cos-operations-pages/vrmSafePower';
import {consoleCharge, consoleExtras, consoleFirmware, consoleReading, readingClock, signed, solarBars, STATE_LABEL, tempText, type ConsoleCharge, type ConsoleExtras, type ConsoleFirmware, type ConsoleReading} from './heliosConsole';
import {tonightHeadline, type HistoryPoint, type Tonight, type WithoutSun} from './vrmHistory';
import type {HeliosExtra, Mppt} from './vrmMppt';
import type {VictronPlacement} from './victronAttention';
import './heliosConsole.css';

export type ConsoleNotice = {kind: string; line: string};
type Tab = 'brief' | 'overview' | 'alerts' | 'details';
const TABS: {key: Tab; label: string}[] = [{key: 'brief', label: 'Brief'}, {key: 'overview', label: 'Overview'}, {key: 'alerts', label: 'Alerts'}, {key: 'details', label: 'Details'}];

// COS-drawn line icons (24 x 24), in the text colour. None is a stock or emoji icon.
const ICON = {
  brief: 'M12 20.5a8.5 8.5 0 1 1 8.5-8.5M12 16.6a4.6 4.6 0 1 1 4.6-4.6M12 12.9a.9.9 0 1 0 0-1.8.9.9 0 0 0 0 1.8Z',
  overview: 'M4.5 6.5h15v10h-15zM9 20h6M12 16.5V20M2.5 10.5h2M19.5 10.5h2',
  alerts: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2ZM10 20.5a2 2 0 0 0 4 0M12 3v2',
  details: 'M5 5.5h14M5 12h14M5 18.5h14M8.5 3.5v4M15.5 10v4M10.5 16.5v4',
  sun: 'M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9ZM12 2v2.2M12 19.8V22M2 12h2.2M19.8 12H22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6',
  battery: 'M7 6.5h10v14H7zM10 4h4v2.5h-4zM9.5 10h5M9.5 13.5h5M9.5 17h5',
  loads: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM7.5 10.5h9M8 14h1.5M11.2 14h1.6M14.5 14H16',
  moon: 'M20 14.2A8 8 0 0 1 9.8 4a8 8 0 1 0 10.2 10.2Z',
  fill: 'M6.5 7.5h10v9h-10zM16.5 10.5h2v3h-2M12.6 9l-2.2 3.4h2.9l-2 3.1',
  inverter: 'M4.5 6.5h15v11h-15zM7.5 13.5c1-2.6 2-2.6 3 0s2 2.6 3 0M15.5 10.5h1.5M15.5 13.5h1.5M8 17.5V20M16 17.5V20',
  plug: 'M9 3.5v4M15 3.5v4M6.5 7.5h11v3.5a5.5 5.5 0 0 1-11 0zM12 16.5v4',
  days: 'M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4M9 14.5h2M13 14.5h2',
  check: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM8 12.3l2.8 2.8L16.2 9.4',
  warn: 'M12 4 2.8 19.5h18.4L12 4ZM12 10v4.5M12 17.2v.3',
  unknown: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2.9-1.2 1.9M12 16.8v.3',
  back: 'M14.5 5.5 8 12l6.5 6.5', next: 'M9.5 5.5 16 12l-6.5 6.5', close: 'M6 6l12 12M18 6 6 18',
  open: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  device: 'M5 4.5h9v15H5zM14 9.5h5v10h-5M8 8h3M8 11.5h3M16.5 16.5h.1',
} as const;
const Icon = ({name}: {name: keyof typeof ICON}) => <svg className='hc-ico' viewBox='0 0 24 24' aria-hidden='true' focusable='false'><path d={ICON[name]}/></svg>;

// The Brief dial: a ring for the battery and an arc on each side, on one circle of the same centre.
const CX = 200, CY = 96, RING = 70, SIDE = 176, SPAN = 27;
const at = (r: number, deg: number) => [CX + r * Math.cos(deg * Math.PI / 180), CY + r * Math.sin(deg * Math.PI / 180)] as const;
const arc = (r: number, from: number, to: number) => {
  const [x1, y1] = at(r, from), [x2, y2] = at(r, to);
  return 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' A' + r + ' ' + r + ' 0 ' + (Math.abs(to - from) > 180 ? 1 : 0) + ' ' + (to > from ? 1 : 0) + ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1);
};

function Brief({r, charge, placement, now}: {r: ConsoleReading; charge: ConsoleCharge | null; placement: VictronPlacement; now: number}) {
  const pct = r.soc === null ? 0 : Math.max(0, Math.min(100, r.soc));
  // Both side arcs fill upward from the bottom, the way Victron's do.
  const left = arc(SIDE, 180 - SPAN, 180 - SPAN + 2 * SPAN * r.solarShare), right = arc(SIDE, SPAN, SPAN - 2 * SPAN * r.loadShare);
  const under = r.state === 'old' ? 'Old reading' : r.state === 'none' ? 'No reading yet' : r.state === 'unavailable' ? 'Unavailable'
    : (r.volts !== null ? r.volts.toFixed(2) + ' V' : '-- V') + '   ' + signed(r.battW) + ' W';
  return <div className='hc-brief'>
    <svg className={'hc-dial hc-tone-' + r.tone} viewBox='0 0 400 192' role='img'
      aria-label={'Battery ' + (r.soc === null ? 'not reported' : Math.round(r.soc) + ' percent') + ', ' + STATE_LABEL[r.state].toLowerCase() + '. Solar ' + (r.solarW === null ? 'not reported' : Math.round(r.solarW) + ' watts') + '. DC loads ' + (r.loadW === null ? 'not reported' : Math.round(r.loadW) + ' watts') + '.'}>
      <path className='hc-arc-track' d={arc(SIDE, 180 - SPAN, 180 + SPAN)}/>
      {r.solarShare > 0 && <path className='hc-arc-fill hc-arc-solar' d={left}/>}
      <path className='hc-arc-track' d={arc(SIDE, -SPAN, SPAN)}/>
      {r.loadShare > 0 && <path className='hc-arc-fill hc-arc-load' d={right}/>}
      <circle className='hc-ring-track' cx={CX} cy={CY} r={RING}/>
      {pct > 0 && <circle className='hc-ring-fill' cx={CX} cy={CY} r={RING} pathLength={100} strokeDasharray={pct + ' 100'} transform={'rotate(-90 ' + CX + ' ' + CY + ')'}/>}
      <text className='hc-dial-label' x={CX} y={CY - 30} textAnchor='middle'>Battery</text>
      <text className='hc-dial-soc' x={CX} y={CY + 14} textAnchor='middle'>{r.soc === null ? '--' : Math.round(r.soc)}<tspan className='hc-dial-unit' dx='3'>%</tspan></text>
      <text className='hc-dial-under' x={CX} y={CY + 40} textAnchor='middle' xmlSpace='preserve'>{under}</text>
      <text className='hc-dial-side-label' x='50' y={CY - 16}>Solar</text>
      <text className='hc-dial-side' x='50' y={CY + 10}>{r.solarW === null ? '--' : Math.round(r.solarW)}<tspan className='hc-dial-unit' dx='3'>W</tspan></text>
      <text className='hc-dial-side-label' x='350' y={CY - 16} textAnchor='end'>DC loads</text>
      <text className='hc-dial-side' x='350' y={CY + 10} textAnchor='end'>{r.loadW === null ? '--' : Math.round(Math.abs(r.loadW))}<tspan className='hc-dial-unit' dx='3'>W</tspan></text>
    </svg>
    <p className={'hc-state hc-state-' + r.state}><b>{STATE_LABEL[r.state]}</b>
      <span>{r.story || (r.state === 'old' ? (placement === 'shop' ? 'In the shop and not powered. Not counted as down.' : 'Nothing current from this unit.') + (r.lastSeen ? ' Last connected ' + readingClock(r.lastSeen, now) + '.' : '')
        : r.state === 'none' ? 'Victron has not sent a battery reading for this unit yet.' : r.state === 'unavailable' ? 'This installation was not in the latest fleet sync.' : '')}</span>
      {charge?.line && <span className={'hc-fullby hc-charge-' + charge.tone}>{charge.line}</span>}</p>
  </div>;
}

function Overview({r, x, charge, bars, tonight, reserve, now}: {r: ConsoleReading; x: ConsoleExtras | null; charge: ConsoleCharge | null; bars: ReturnType<typeof solarBars>; tonight?: Tonight | null; reserve?: WithoutSun | null; now: number}) {
  const peak = Math.max(1, ...bars.map(b => b.watts ?? 0)), any = bars.some(b => b.watts !== null);
  const night = tonight ? (tonight.verdict === 'low' ? 'Will run low' : tonight.verdict === 'tight' ? 'Tight' : tonight.verdict === 'charging' ? 'Holding' : 'OK') : null;
  const pct = r.soc === null ? 0 : Math.max(0, Math.min(100, r.soc));
  // COS's own two estimates. Beside the battery until the server sends Victron's inverter and AC readings;
  // from then on those two take Victron's places and the estimates sit in a row underneath.
  const estimates = <>
    <article className={'hc-card hc-night' + (tonight ? ' hc-night-' + tonight.verdict : '')} aria-label='Tonight'>
      <h4><Icon name='moon'/>Tonight</h4>
      <p className='hc-mid'>{night ?? '--'}</p>
      <p className='hc-sub'>{tonight ? (tonight.verdict === 'low' && tonight.floorAt !== null ? '20% by ' + new Date(tonight.floorAt * 1000).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'}) : 'about ' + tonight.atMorning + '% at 7 AM')
        : new Date(now).getHours() >= 17 || new Date(now).getHours() < 7 ? 'not enough readings yet' : 'estimate starts at 5 PM'}</p>
    </article>
    <article className='hc-card hc-days' aria-label='Without sun'>
      <h4><Icon name='days'/>Without sun</h4>
      <p className='hc-mid'>{reserve ? reserve.fromNow.toFixed(1) : '--'}{reserve && <small>days</small>}</p>
      <p className='hc-sub'>{reserve ? 'at ' + reserve.watts + ' W, from now' : 'needs a night of readings'}</p>
    </article>
  </>;
  return <div className={'hc-overview' + (x ? ' hc-overview-full' : '')}>
    <article className='hc-card hc-solar' aria-label='Solar yield'>
      <h4><Icon name='sun'/>Solar yield</h4>
      <p className='hc-big'>{r.solarW === null ? '--' : Math.round(r.solarW)}<small>W</small></p>
      <p className='hc-sub'>{r.madeToday !== null ? 'Today ' + r.madeToday.toFixed(2) + ' kWh' : r.panelVolts !== null ? 'Panels ' + Math.round(r.panelVolts) + ' V' : ' '}</p>
      <div className='hc-bars' role='img' aria-label={any ? 'Solar by hour over the last 24 hours, peak ' + peak + ' watts' : 'No saved solar history yet'}>
        {bars.map(b => <i key={b.from} className={b.watts === null ? 'is-blank' : ''} style={{height: b.watts === null ? '2px' : Math.max(3, b.watts / peak * 100) + '%'}}/>)}
      </div>
      <p className='hc-axis'><span>24 h ago</span><span>now</span></p>
    </article>
    <i className={'hc-pipe hc-pipe-in' + (r.solarW !== null && r.solarW > 5 ? ' is-flowing' : '')} aria-hidden='true'><b/></i>
    {x ? <>
      <article className={'hc-card hc-inverter' + (x.inverter.on ? ' is-on' : '')} aria-label='Inverter / charger'>
        <h4><Icon name='inverter'/>Inverter / charger</h4>
        <p className='hc-mid'>{x.inverter.label}</p>
        <p className='hc-sub'>{x.inverter.sub}</p>
      </article>
      <article className='hc-card hc-ac' aria-label='AC loads'>
        <h4><Icon name='plug'/>AC loads</h4>
        <p className='hc-mid'>{x.acW === null ? '--' : Math.abs(x.acW)}<small>W</small></p>
        <p className='hc-sub'>{x.acSub}</p>
      </article>
    </> : estimates}
    <article className={'hc-card hc-battery hc-tone-' + r.tone} aria-label='Battery' style={{['--hc-fill' as string]: pct + '%'}}>
      <h4><Icon name='battery'/>Battery</h4>
      <p className='hc-big'>{r.soc === null ? '--' : Math.round(r.soc)}<small>%</small></p>
      <p className='hc-sub hc-battery-state'>{STATE_LABEL[r.state]}{x && x.tempC !== null && r.fresh && <span className='hc-temp' aria-label={'Battery temperature ' + tempText(x.tempC)}>{tempText(x.tempC)}</span>}</p>
      <p className='hc-trio'><span>{r.volts === null ? '--' : r.volts.toFixed(2)}<small>V</small></span><span>{signed(r.amps, 1)}<small>A</small></span><span>{signed(r.battW)}<small>W</small></span></p>
    </article>
    <i className={'hc-pipe hc-pipe-out' + (r.loadW !== null && Math.abs(r.loadW) > 2 ? ' is-flowing' : '')} aria-hidden='true'><b/></i>
    <article className='hc-card hc-loads' aria-label='DC loads'>
      <h4><Icon name='loads'/>DC loads</h4>
      <p className='hc-big'>{r.loadW === null ? '--' : Math.round(Math.abs(r.loadW))}<small>W</small></p>
      <p className='hc-sub'>cameras, router, speaker</p>
    </article>
    {x && <div className={'hc-cos' + (charge ? ' hc-cos-three' : '')} role='group' aria-label='COS estimates'>
      {charge && <article className={'hc-card hc-charge hc-charge-' + charge.tone} aria-label='Full charge'>
        <h4><Icon name='fill'/>Full charge</h4>
        <p className='hc-mid'>{charge.head}</p>
        <p className='hc-sub'>{charge.sub}</p>
      </article>}
      {estimates}
    </div>}
  </div>;
}

function Alerts({r, notices, now}: {r: ConsoleReading; notices: ConsoleNotice[]; now: number}) {
  const items = [...r.alarms.map(a => ({key: 'v:' + a.kind, level: a.level === 2 ? 'bad' : 'warn', title: a.kind, line: a.level === 2 ? 'Victron alarm' : 'Victron warning'})),
    ...notices.filter(n => n.kind !== 'alarm' || !r.alarms.length).map((n, i) => ({key: 'c:' + n.kind + i, level: ['low', 'tonight', 'off', 'alarm'].includes(n.kind) ? 'bad' : 'warn', title: n.line, line: 'COS check'}))];
  if (!items.length) return <div className={'hc-alerts-none' + (r.fresh ? '' : ' hc-alerts-unknown')}>
    {r.fresh
      ? <><Icon name='check'/><div><b>No current alerts</b><span>Victron reports no alarm and COS has nothing flagged. Read {readingClock(r.readAt, now)}.</span></div></>
      : <><Icon name='unknown'/><div><b>Alerts not known</b><span>{r.state === 'unavailable' ? 'This installation was not in the latest fleet sync.' : 'There is no current reading from this unit, so alerts cannot be checked.' + (r.lastSeen ? ' Last connected ' + readingClock(r.lastSeen, now) + '.' : '')}</span></div></>}
  </div>;
  return <ul className='hc-alerts' aria-label='Current alerts'>{items.map(item => <li key={item.key} className={'hc-alert-' + item.level}><Icon name='warn'/><div><b>{item.title}</b><span>{item.line}</span></div></li>)}</ul>;
}

function Details({r, unit, placement, health, firmware, now}: {r: ConsoleReading; unit: VrmUnit; placement: VictronPlacement; health?: string; firmware: ConsoleFirmware[]; now: number}) {
  return <div className='hc-details'>
    <h4>Reporting on this unit</h4>
    {r.sources.length ? <ul className='hc-rows'>{r.sources.map(s => <li key={s.key} className={s.fresh ? '' : 'is-old'}><Icon name='device'/><div><b>{s.label}</b><span>{s.line}</span></div><em>{(s.fresh ? '' : 'old · ') + readingClock(s.observedAt, now)}</em></li>)}</ul>
      : <p className='hc-empty'>Nothing has reported for this unit yet.</p>}
    {firmware.length > 0 && <>
      <h4>Firmware</h4>
      <ul className='hc-rows hc-firmware' aria-label='Firmware'>{firmware.map(f => <li key={f.key} className={f.behind ? 'is-behind' : ''}><Icon name='device'/><div><b>{f.label}</b>
        <span>{f.note}</span></div><em>{f.version}</em></li>)}</ul>
      <p className='hc-note'>Updates are done in VRM: Device list, then Firmware update at the bottom. Victron's advice is to leave a working unit alone unless there is a problem.</p>
    </>}
    <h4>Unit</h4>
    <dl className='hc-facts'>
      <div><dt>Placement</dt><dd>{placement === 'field' ? 'Field (mHelp)' : placement === 'shop' ? 'Shop (mHelp)' : 'Not known'}</dd></div>
      <div><dt>Last connected</dt><dd>{r.lastSeen ? new Date(r.lastSeen).toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : 'Not known'}</dd></div>
      <div><dt>Battery health</dt><dd>{health || 'Not measured yet'}</dd></div>
      <div><dt>VRM installation</dt><dd>{unit.installationId}</dd></div>
    </dl>
    <a className='hc-link' href={unit.portalUrl} target='_blank' rel='noopener noreferrer'><Icon name='open'/>Open {unit.name} in VRM</a>
    <p className='hc-foot'>COS shows saved Victron readings and changes nothing on the unit. Settings and firmware updates stay in VRM.</p>
  </div>;
}

export default function HeliosConsole({unit, rows, now, points, mppt, extra, placement, tonight, reserve, health, notices, index, total, onPrev, onNext, onClose}: {
  unit: VrmUnit; rows: SafeVrmPower[]; now: number; points?: HistoryPoint[] | null; mppt?: Mppt | null;
  /** Battery temperature, inverter / charger and AC loads. Undefined until the server sends them; null = this unit not read. */
  extra?: HeliosExtra | null; placement: VictronPlacement;
  tonight?: Tonight | null; reserve?: WithoutSun | null; health?: string; notices: ConsoleNotice[];
  index: number; total: number; onPrev?: () => void; onNext?: () => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>('brief');
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null, root = document.documentElement, overflow = root.style.overflow;
    root.style.overflow = 'hidden';
    box.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== 'Tab' || !box.current) return;
      // Keep the keyboard inside the console while it is open.
      const stops = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')];
      if (!stops.length) return;
      const first = stops[0], last = stops[stops.length - 1], here = document.activeElement;
      if (event.shiftKey && (here === first || here === box.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && here === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); root.style.overflow = overflow; if (before?.isConnected) before.focus(); };
  }, []);
  const r = consoleReading(unit, rows, now, points, mppt);
  const charge = consoleCharge(points, now, r.fresh);
  // Victron's own alarm is listed once, even when the page's Needs attention list repeats it.
  const count = r.alarms.length + notices.filter(n => n.kind !== 'alarm' || !r.alarms.length).length;
  const light = document.documentElement.getAttribute('data-theme') === 'light';
  return createPortal(<div className={'hc-root' + (light ? ' hc-light' : '')} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={box} className='hc-console' role='dialog' aria-modal='true' aria-label={unit.name + ' power console'} tabIndex={-1}>
      <header className='hc-head'>
        <div className='hc-title'><span className='hc-eyebrow'>Helios power</span><h3>{unit.name}</h3></div>
        <p className='hc-when'>{placement !== 'unknown' && <em className={'hc-place hc-place-' + placement}>{placement === 'field' ? 'Field' : 'Shop'}</em>}
          <span className={r.fresh ? '' : 'is-old'}>{r.fresh ? 'Read ' + readingClock(r.readAt, now) : r.lastSeen ? 'Last connected ' + readingClock(r.lastSeen, now) : 'No reading'}</span></p>
        <div className='hc-steps'>
          <button type='button' aria-label='Previous unit in console' disabled={!onPrev} onClick={onPrev}><Icon name='back'/></button>
          <span>{index + 1} / {total}</span>
          <button type='button' aria-label='Next unit in console' disabled={!onNext} onClick={onNext}><Icon name='next'/></button>
          <button type='button' className='hc-close' aria-label='Close console' onClick={onClose}><Icon name='close'/></button>
        </div>
      </header>
      <div className='hc-stage' role='tabpanel' aria-label={TABS.find(t => t.key === tab)!.label}>
        {tab === 'brief' && <Brief r={r} charge={charge} placement={placement} now={now}/>}
        {tab === 'overview' && <Overview r={r} x={consoleExtras(extra, now)} charge={charge} bars={solarBars(points, now)} tonight={tonight} reserve={reserve} now={now}/>}
        {tab === 'alerts' && <Alerts r={r} notices={notices} now={now}/>}
        {tab === 'details' && <Details r={r} unit={unit} placement={placement} health={health} firmware={consoleFirmware(extra)} now={now}/>}
        {tab === 'brief' && tonight && r.fresh && <p className='hc-tonight-line'><Icon name='moon'/>{tonightHeadline(tonight)}</p>}
      </div>
      <nav className='hc-tabs' role='tablist' aria-label='Console views'>{TABS.map(t =>
        <button key={t.key} type='button' role='tab' aria-selected={tab === t.key} className={tab === t.key ? 'is-on' : ''} onClick={() => setTab(t.key)}>
          <span className='hc-tab-ico'><Icon name={t.key}/>{t.key === 'alerts' && count > 0 && <b aria-hidden='true'>{count}</b>}</span>
          <span>{t.label}</span>{t.key === 'alerts' && count > 0 && <span className='hc-sr'> ({count})</span>}
        </button>)}</nav>
    </div>
  </div>, document.body);
}
