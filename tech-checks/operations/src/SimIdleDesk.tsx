// Idle SIMs (More > Idle SIMs). James Martin, 23 Dec 2026, upgrade 7 of eight: the SIM cards COS is likely still
// paying for on routers that have gone dark. One read (Tech Check cos-sim-idle); the screen sorts it into what to do.
// It cancels nothing: Open unit goes to the unit card, where Email a vendor cancels a SIM the way it always has.
// Keep saves one small decision (Owner only) so a spare stops asking for 90 days. The price is typed here and stays
// on this device. Phone: one column, big rows. Desk: the lists pack into two columns.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import './ownerReportDesk.css';
import './simIdleDesk.css';
import {keepSim, readIdle} from './simIdleDesk';
import {buildIdlePdf, idleFileName, idleListText, idleReport, money, readPrice, type IdleData, type IdleGroup, type IdleRow} from './simIdle';
import {onPhone, reportLogo} from './OwnerReportDesk';
import {workspaceHash} from './workspaceNavigation';

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'});
const PRICE_KEY = 'cos.simIdle.price.v1';
const savedPrice = () => { try { return window.localStorage.getItem(PRICE_KEY) || ''; } catch { return ''; } };
/** Long lists open on the first rows; the rest is one tap away. */
const FIRST = 8;
export type SimIdleReads = {read: typeof readIdle; keep: typeof keepSim};
const REAL: SimIdleReads = {read: readIdle, keep: keepSim};

export default function SimIdleDesk({owner, by = '', reads = REAL}: {owner: boolean; by?: string; reads?: SimIdleReads}) {
  const [data, setData] = useState<IdleData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [readAt, setReadAt] = useState(0);
  const [price, setPrice] = useState(savedPrice);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState('');
  const [rowNote, setRowNote] = useState<{key: string; text: string} | null>(null);
  const [copied, setCopied] = useState('');
  const [made, setMade] = useState<{url: string; name: string; bytes: number; shared: boolean} | null>(null);
  const [making, setMaking] = useState(false);
  const [problem, setProblem] = useState('');
  const gen = useRef(0);

  const load = useCallback(async () => {
    const g = ++gen.current;
    setBusy(true);
    const r = await reads.read();
    if (g !== gen.current) return;
    if (r.ok) { setData(r.data); setError(''); } else { setData(null); setError(r.error); }
    setReadAt(Date.now()); setBusy(false);
  }, [reads]);
  useEffect(() => {
    if (!owner) return;
    void load();
    return () => { gen.current++; };
  }, [owner, load]);
  useEffect(() => () => { setMade(old => { if (old) URL.revokeObjectURL(old.url); return null; }); }, []);

  const dollars = readPrice(price);
  const report = useMemo(() => data && readAt ? idleReport(data, readAt, dollars) : null, [data, readAt, dollars]);
  const typePrice = (v: string) => {
    const clean = v.replace(/[^\d.]/g, '').slice(0, 6);
    setPrice(clean);
    try { if (readPrice(clean)) window.localStorage.setItem(PRICE_KEY, clean); else window.localStorage.removeItem(PRICE_KEY); } catch { /* the price is only a convenience */ }
  };

  const keep = async (row: IdleRow, on: boolean) => {
    if (saving) return;
    setSaving(row.key); setRowNote(null);
    const r = await reads.keep(row.serial, on, row.unit || row.title);
    if (r.ok) await load();
    else setRowNote({key: row.key, text: r.error});
    setSaving('');
  };
  const openUnit = (row: IdleRow) => { if (row.unit) window.location.hash = workspaceHash({workspace: 'Fleet Dashboard', jobId: '', detail: false, unitLabel: row.unit}); };
  const copy = async () => {
    if (!report) return;
    try { await navigator.clipboard.writeText(idleListText(report)); setCopied('Copied. Paste it into an email to the vendor.'); }
    catch { setCopied('This browser would not copy it. Save the list instead.'); }
  };
  const get = async () => {
    if (!report || making) return;
    setMaking(true); setProblem('');
    try {
      const name = idleFileName(report), f = new File([buildIdlePdf({report, by, logo: await reportLogo()})], name, {type: 'application/pdf'});
      let shared = false;
      if (onPhone()) {
        try { if (navigator.share && navigator.canShare && navigator.canShare({files: [f]})) { await navigator.share({files: [f], title: 'Cameras Onsite idle SIMs'}); shared = true; } }
        catch (e) { if ((e as {name?: string})?.name === 'AbortError') { setMaking(false); return; } }
      }
      const url = URL.createObjectURL(f);
      if (!shared) { const a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
      setMade(old => { if (old) URL.revokeObjectURL(old.url); return {url, name, bytes: f.size, shared}; });
    } catch { setProblem('The file could not be made. Read again, then try once more.'); }
    setMaking(false);
  };

  if (!owner) return <section className='ord' aria-label='Idle SIMs'><p className='ord-quiet' role='status'>This list is for the owner sign-in.</p></section>;
  const phone = onPhone();
  const group = (g: IdleGroup) => {
    const all = open[g.key] || g.rows.length <= FIRST, shown = all ? g.rows : g.rows.slice(0, FIRST);
    return <li key={g.key} className='ord-card sid-group' data-group={g.key} data-tone={g.tone}>
      <h3>{g.title} <span className='sid-n'>{g.rows.length}</span></h3>
      <p className='ord-asof'>{g.say}</p>
      <p className='sid-todo'><b>Do:</b> {g.todo}</p>
      <ul className='sid-rows'>
        {shown.map(r => <li key={r.key} data-serial={r.serial}>
          <div className='sid-what'>
            <b>{r.title}</b>
            <span className='sid-meta'>{[r.unit ? 'Router ' + r.serial : '', r.carrier, r.model].filter(Boolean).join(' \u00b7 ')}</span>
            <span>{r.dark}</span>
            {r.sub && <span>{r.sub}</span>}
            {r.asked && <span className='sid-ok'>{r.asked}</span>}
            {r.kept && <span className='sid-ok'>{r.kept}</span>}
            {rowNote?.key === r.key && <span className='sid-bad' role='alert'>{rowNote.text}</span>}
          </div>
          <div className='sid-acts'>
            {r.unit && <button type='button' className='sid-open' onClick={() => openUnit(r)} aria-label={'Open unit ' + r.unit}>Open unit</button>}
            {data?.canKeep && g.counts && <button type='button' className='secondary' disabled={!!saving} onClick={() => void keep(r, true)} aria-label={'Keep the SIM on ' + r.title}>{saving === r.key ? 'Saving\u2026' : 'Keep'}</button>}
            {data?.canKeep && g.key === 'kept' && <button type='button' className='secondary' disabled={!!saving} onClick={() => void keep(r, false)} aria-label={'Stop keeping the SIM on ' + r.title}>{saving === r.key ? 'Saving\u2026' : 'Stop keeping'}</button>}
          </div>
        </li>)}
      </ul>
      {!all && <button type='button' className='secondary sid-more' onClick={() => setOpen(o => ({...o, [g.key]: true}))}>Show all {g.rows.length}</button>}
    </li>;
  };

  return <section className='ord sid' aria-label='Idle SIMs'>
    <header className='ord-hero'>
      <div role='status' aria-live='polite'>
        <span className='ord-week'>Routers dark 14 days or more</span>
        <h2>{report ? report.headline : error ? 'The idle SIM list could not be read' : 'Reading the routers\u2026'}</h2>
        {report && report.summary && <p>{report.summary}</p>}
        {!report && error && <p>{error}</p>}
        {report && <p className='ord-read'>Read {clock(report.madeAt)}. COS cannot see the carrier{'\u2019'}s bill: this is which routers are dark, and where their units are.</p>}
      </div>
      <button type='button' className='secondary ord-refresh' disabled={busy} onClick={() => void load()}>{busy ? 'Reading\u2026' : 'Read again'}</button>
    </header>
    {report && report.stale && <p className='ord-unread' role='alert'><b>Not complete:</b> {report.stale}</p>}

    {report && <div className='sid-top'>
      <dl className='ord-facts sid-facts'>{report.facts.map(f => <div key={f.label} className={f.bad ? 'ord-bad' : ''}><dd>{f.value}</dd><dt>{f.label}</dt></div>)}</dl>
      <div className='sid-price'>
        <label htmlFor='sid-price'>What one line costs a month</label>
        <div><span aria-hidden='true'>$</span><input id='sid-price' type='text' inputMode='decimal' autoComplete='off' placeholder='0.00' value={price} onChange={e => typePrice(e.target.value)}/></div>
        <p role='status' aria-live='polite'>{report.monthly ? <><b>Up to {money(report.monthly)} a month</b>, {money(report.monthly * 12)} a year, if all {report.toDecide} are still active.</>
          : report.toDecide ? 'Type your price and COS does the math. It stays on this device.' : 'Nothing to add up.'}</p>
      </div>
    </div>}

    {report && report.groups.length > 0 && <ul className='ord-list'>{report.groups.map(group)}</ul>}
    {report && <section className='ord-card sid-how' aria-label='How this was counted'>
      <h3>How this was counted</h3>
      {report.carriers.length > 0 && <p className='ord-asof'>To decide, by carrier: {report.carriers.map(([name, n]) => name + ' ' + n).join(', ')}.</p>}
      <ul>{report.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
    </section>}

    {report && report.toDecide > 0 && <footer className='ord-get'>
      <button type='button' className='ord-go' disabled={making} onClick={() => void get()}>
        {making ? 'Making the file\u2026' : made ? (phone ? 'Send it again' : 'Save it again') : phone ? 'Get the list' : 'Save the list'}</button>
      <button type='button' className='secondary sid-copy' onClick={() => void copy()}>Copy serials for the vendor</button>
      <p role='status' aria-live='polite'>
        {problem ? <span className='ord-problem'>{problem}</span>
          : made ? <>{made.shared ? 'Handed to your phone.' : 'Saved to this device.'} <a href={made.url} target='_blank' rel='noopener' data-bytes={made.bytes}>Open {made.name}</a></>
          : copied ? <span>{copied}</span>
          : <span className='ord-hint'>{phone ? 'A red and black COS PDF, made on this phone.' : 'A red and black COS PDF, saved to this computer\u2019s Downloads.'}</span>}
      </p>
    </footer>}
  </section>;
}
