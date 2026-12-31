// COS Health (More > COS Health). James Martin, 31 Dec 2026: "Yes" to a screen where COS itself shows whether its
// automatic jobs are running, instead of someone checking by hand. One read (Tech Check cos-health); cosHealth.ts
// works out what was due and sorts it. It changes nothing: no job, no schedule, no camera.
// Phone: one column, big rows. Desk (900px+): the rows pack into two columns.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import './ownerReportDesk.css';
import './cosHealthDesk.css';
import {readHealth} from './cosHealthDesk';
import {healthReport, type HealthData, type HealthGroup, type JobRow} from './cosHealth';

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'});
/** Long lists open on the first rows; the rest is one tap away. What needs a look is always shown in full. */
const FIRST = 6;
const STATE: Record<JobRow['state'], string> = {failed: 'Did not start', late: 'Late', ok: 'On time', waiting: 'Waiting', off: 'Off'};
export type CosHealthReads = {read: typeof readHealth};
const REAL: CosHealthReads = {read: readHealth};

export default function CosHealthDesk({reads = REAL}: {reads?: CosHealthReads}) {
  const [data, setData] = useState<HealthData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const gen = useRef(0);

  const load = useCallback(async () => {
    const g = ++gen.current;
    setBusy(true);
    const r = await reads.read();
    if (g !== gen.current) return;
    if (r.ok) { setData(r.data); setError(''); } else { setData(null); setError(r.error); }
    setBusy(false);
  }, [reads]);
  useEffect(() => { void load(); return () => { gen.current++; }; }, [load]);

  const report = useMemo(() => data ? healthReport(data) : null, [data]);

  const group = (g: HealthGroup) => {
    const all = g.key === 'look' || open[g.key] || g.rows.length <= FIRST, shown = all ? g.rows : g.rows.slice(0, FIRST);
    return <li key={g.key} className='ord-card chd-group' data-group={g.key} data-tone={g.tone}>
      <h3>{g.title} <span className='chd-n'>{g.rows.length}</span></h3>
      <p className='ord-asof'>{g.say}</p>
      <ul className='chd-rows'>
        {shown.map(r => <li key={r.id} data-job={r.raw} data-state={r.state}>
          <span className='chd-state'>{STATE[r.state]}</span>
          <div className='chd-what'>
            <b>{r.title}</b>
            <span className='chd-line'>{r.line}</span>
            <span className='chd-meta'>{[r.cadence, r.sub].filter(Boolean).join(' \u00b7 ')}</span>
          </div>
        </li>)}
      </ul>
      {!all && <button type='button' className='secondary chd-more' onClick={() => setOpen(o => ({...o, [g.key]: true}))}>Show all {g.rows.length}</button>}
    </li>;
  };

  return <section className='ord chd' aria-label='COS Health'>
    <header className='ord-hero'>
      <div role='status' aria-live='polite'>
        <span className='ord-week'>Automatic jobs on the COS server</span>
        <h2>{report ? report.headline : error ? 'COS Health could not be read' : 'Reading the jobs\u2026'}</h2>
        {report && <p>{report.summary}</p>}
        {!report && error && <p>{error}</p>}
        {report && <p className='ord-read'>Read {clock(report.madeAt)}. Times are Central.</p>}
      </div>
      <button type='button' className='secondary ord-refresh' disabled={busy} onClick={() => void load()}>{busy ? 'Reading\u2026' : 'Read again'}</button>
    </header>

    {report && <dl className='ord-facts chd-facts'>{report.facts.map(f => <div key={f.label} className={f.bad ? 'ord-bad' : ''}><dd>{f.value}</dd><dt>{f.label}</dt></div>)}</dl>}

    {report && <ul className='ord-list'>
      {report.groups.filter(g => g.key === 'look').map(group)}
      <li className='ord-card chd-group chd-answers' data-group='answers' data-tone={report.answers.length ? 'warn' : 'good'}>
        <h3>What came back <span className='chd-n'>{report.answers.length}</span></h3>
        <p className='ord-asof'>{report.answersSay}</p>
        {report.answers.length > 0 && <ul className='chd-rows'>
          {report.answers.map(a => <li key={a.key} data-state='answer'>
            <div className='chd-what'><b>{a.title}</b><span className='chd-meta'>{a.sub}</span></div>
          </li>)}
        </ul>}
      </li>
      {report.groups.filter(g => g.key !== 'look').map(group)}
    </ul>}

    {report && <section className='ord-card chd-how' aria-label='How this is read'>
      <h3>How this is read</h3>
      <ul>{report.notes.map((note, i) => <li key={i}>{note}</li>)}</ul>
    </section>}
  </section>;
}
