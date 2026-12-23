// Owner report (More > Owner report). James Martin, 23 Dec 2026: a one-tap weekly summary for the company owner.
// The screen shows exactly what the file will say, so he reviews it first; his notes are typed here and go into the
// file only. Reads only, through the clients each tool already uses. The PDF is made on this device and handed to the
// phone's share sheet (a computer downloads it). COS keeps no copy of the file or the notes.
// Phone: one column, the Get button pinned at the bottom. Desk: two columns of sections.
import {useCallback, useEffect, useRef, useState} from 'react';
import './ownerReportDesk.css';
import {readCases} from './investigations/client';
import {ManagerError, readManager} from './managerBridge';
import {readRouterDetails} from './routerDetails';
import {readSdCards} from './sdCards';
import {readDesk} from './workDesk';
import {boardCount} from './needsYou';
import {NOTES_MAX, NOT_YET, buildOwnerPdf, cleanNotes, ownerReport, ownerReportFileName, type OwnerReport, type OwnerSources, type ReportLogo} from './ownerReport';

/** Every read at once; one that fails is null (named on the screen), one this sign-in is not offered is undefined. */
export async function readOwnerSources(): Promise<OwnerSources> {
  const [desk, cases, manager, sd, routers] = await Promise.all([
    readDesk().catch(() => null),
    readCases({action: 'list'}).then(list => list, () => null),
    readManager().then(s => s, (e: unknown) => e instanceof ManagerError && e.gone ? undefined : null),
    readSdCards().then(r => r.ok ? r.data : r.status === 401 || r.status === 403 || r.status === 404 ? undefined : null, () => null),
    readRouterDetails().then(r => r.ok ? r.data : r.denied ? undefined : null, () => null),
  ]);
  return {board: boardCount(), desk, cases, manager, sd, routers};
}

/* The COS wordmark for the file's black header, drawn once. Without it the file prints the name in type. */
let logoAsked: Promise<ReportLogo | null> | null = null;
export function reportLogo(): Promise<ReportLogo | null> {
  logoAsked ??= new Promise(resolve => {
    const done = window.setTimeout(() => resolve(null), 4000);
    try {
      const img = new Image();
      img.onerror = () => { window.clearTimeout(done); resolve(null); };
      img.onload = () => {
        try {
          const c = document.createElement('canvas'); c.width = 596; c.height = 212;
          const g = c.getContext('2d'); if (!g) throw new Error('no canvas');
          g.fillStyle = '#0a0a0d'; g.fillRect(0, 0, 596, 212); g.drawImage(img, 0, 0, 596, 212);
          c.toBlob(b => { window.clearTimeout(done); if (!b) return resolve(null); b.arrayBuffer().then(a => resolve({jpeg: new Uint8Array(a), width: 596, height: 212}), () => resolve(null)); }, 'image/jpeg', 0.9);
        } catch { window.clearTimeout(done); resolve(null); }
      };
      img.src = new URL('./resources/company-logo-poster.webp', document.baseURI).href;
    } catch { window.clearTimeout(done); resolve(null); }
  });
  return logoAsked;
}
export const onPhone = () => { try { return window.matchMedia('(pointer: coarse)').matches && window.matchMedia('(max-width: 900px)').matches; } catch { return false; } };
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'});

export default function OwnerReportDesk({owner, by = '', read = readOwnerSources}: {owner: boolean; by?: string; read?: () => Promise<OwnerSources>}) {
  const [report, setReport] = useState<OwnerReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState('');
  const [made, setMade] = useState<{url: string; name: string; bytes: number; shared: boolean} | null>(null);
  const [making, setMaking] = useState(false);
  const [problem, setProblem] = useState('');
  const gen = useRef(0);
  const load = useCallback(async () => {
    const g = ++gen.current;
    setBusy(true);
    const src = await read().catch((): OwnerSources => ({board: boardCount(), desk: null, cases: null, manager: null, sd: null, routers: null}));
    if (g !== gen.current) return;
    setReport(ownerReport(src)); setBusy(false);
  }, [read]);
  useEffect(() => {
    if (!owner) return;
    void load();
    return () => { gen.current++; };
  }, [owner, load]);
  // A made file belongs to the report and notes it was made from: any change clears it.
  const dropMade = useCallback(() => setMade(old => { if (old) URL.revokeObjectURL(old.url); return null; }), []);
  useEffect(() => () => { setMade(old => { if (old) URL.revokeObjectURL(old.url); return null; }); }, []);

  const get = async () => {
    if (!report || making) return;
    setMaking(true); setProblem('');
    try {
      const name = ownerReportFileName(report);
      const file = new File([buildOwnerPdf({report, notes: cleanNotes(notes), by, logo: await reportLogo()})], name, {type: 'application/pdf'});
      let shared = false;
      if (onPhone()) {
        try { if (navigator.share && navigator.canShare && navigator.canShare({files: [file]})) { await navigator.share({files: [file], title: 'Cameras Onsite weekly report'}); shared = true; } }
        catch (e) { if ((e as {name?: string})?.name === 'AbortError') { setMaking(false); return; } }
      }
      const url = URL.createObjectURL(file);
      if (!shared) { const a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
      setMade(old => { if (old) URL.revokeObjectURL(old.url); return {url, name, bytes: file.size, shared}; });
    } catch { setProblem('The report file could not be made. Read again, then try once more.'); }
    setMaking(false);
  };

  if (!owner) return <section className='ord' aria-label='Owner report'><p className='ord-quiet' role='status'>This report is for the owner sign-in.</p></section>;
  const phone = onPhone();
  return <section className='ord' aria-label='Owner report'>
    <header className='ord-hero'>
      <div role='status' aria-live='polite'>
        <span className='ord-week'>{report ? 'Week of ' + report.week : 'Weekly report'}</span>
        <h2>{report ? report.headline : 'Reading this week\u2019s numbers\u2026'}</h2>
        {report && report.summary && <p>{report.summary}</p>}
        {report && <p className='ord-read'>Read {clock(report.madeAt)}. Review it here, then get the file.</p>}
      </div>
      <button type='button' className='secondary ord-refresh' disabled={busy} onClick={() => { dropMade(); void load(); }}>{busy ? 'Reading\u2026' : 'Read again'}</button>
    </header>
    {report && report.missing.length > 0 && <p className='ord-unread' role='alert'><b>Left out, could not be read:</b> {report.missing.join('; ')}. The file will not mention {report.missing.length === 1 ? 'it' : 'them'}.</p>}

    {report && <label className='ord-notes'>
      <span>Your notes for the owner <small>(optional, printed first under From the manager)</small></span>
      <textarea value={notes} maxLength={NOTES_MAX} rows={4} placeholder='Anything the numbers do not say: what you fixed, what you need, what is coming.'
        onChange={e => { setNotes(cleanNotes(e.target.value)); dropMade(); }}/>
      <small className='ord-count'>{notes.length} of {NOTES_MAX}. Kept on this screen only, not saved in COS.</small>
    </label>}

    {report && <ul className='ord-list'>
      {report.sections.map(s => <li key={s.key} className='ord-card' data-section={s.key}>
        <h3>{s.title}</h3>
        <p className='ord-asof'>{s.asOf}</p>
        {s.facts.length > 0 && <dl className='ord-facts'>{s.facts.map(f => <div key={f.label} className={f.bad ? 'ord-bad' : ''}><dd>{f.value}</dd><dt>{f.label}</dt></div>)}</dl>}
        {s.lines.length > 0 && <ul className='ord-lines'>{s.lines.map((l, i) => <li key={i} className={l.bad ? 'ord-bad' : ''}><b>{l.text}</b>{l.sub && <span>{l.sub}</span>}</li>)}</ul>}
        {s.more && <p className='ord-more'>{s.more}</p>}
        {s.note && <p className='ord-note'>{s.note}</p>}
      </li>)}
    </ul>}
    {report && <p className='ord-quiet'><b>Not in this report yet:</b> {NOT_YET.join(' ')} Put them in your notes if the owner needs them this week.</p>}

    {report && <footer className='ord-get'>
      <button type='button' className='ord-go' disabled={making || !report.sections.length} onClick={() => void get()}>
        {making ? 'Making the file\u2026' : made ? (phone ? 'Send it again' : 'Save it again') : phone ? 'Get the report' : 'Save the report'}</button>
      <p role='status' aria-live='polite'>
        {problem ? <span className='ord-problem'>{problem}</span>
          : made ? <>{made.shared ? 'Handed to your phone.' : 'Saved to this device.'} <a href={made.url} target='_blank' rel='noopener' data-bytes={made.bytes}>Open {made.name}</a></>
          : <span className='ord-hint'>{phone ? 'A red and black COS PDF, made on this phone. Send it from Mail or Messages.' : 'A red and black COS PDF, saved to this computer\u2019s Downloads.'}</span>}
      </p>
    </footer>}
  </section>;
}
