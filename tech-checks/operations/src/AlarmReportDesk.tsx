// Alarm report (More > Alarm report). James Martin, 23 Dec 2026, upgrade 5 of eight: "The daily Becklar and Watchful
// numbers on a page, with false alarms totaled by who caused them. One tap sends Mike his copy."
// The screen shows what the file will say. Watchful is read by Tech Check cos-alarm-report; Becklar's morning PDF is
// read on this device (from his Gmail with one read-only Google popup, or a file he picks). Mike's copy is shown in
// full before it goes and takes two taps; it goes from James's own Gmail, To Mike, Bcc James. COS keeps no copy of
// the Becklar file, the report or the email text: only who sent which day's report and when.
// Phone: one column, the Get button pinned at the bottom. Desk: two columns.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import './ownerReportDesk.css';
import './alarmReportDesk.css';
import {becklarFromGmail, becklarPages, readAlarm, readAlarmContacts, sendMike, type AlarmRead, type AlarmSend} from './alarmDesk';
import {MAIL_MAX, alarmFileName, alarmMailBody, alarmReport, alarmSubject, buildAlarmPdf, cleanMail, lastWindow, readBecklar, windowText, type BecklarFile, type Contact} from './alarmReport';
import {boardCount} from './needsYou';
import {onPhone, reportLogo} from './OwnerReportDesk';

const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit'});
const dayClock = (iso: string) => new Date(iso).toLocaleString('en-US', {timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', minute: '2-digit'});
const newId = () => crypto.randomUUID();
export type AlarmDeskReads = {read: typeof readAlarm; contacts: typeof readAlarmContacts; send: typeof sendMike; gmail: typeof becklarFromGmail; pages: typeof becklarPages};
const REAL: AlarmDeskReads = {read: readAlarm, contacts: readAlarmContacts, send: sendMike, gmail: becklarFromGmail, pages: becklarPages};

export default function AlarmReportDesk({owner, by = '', reads = REAL}: {owner: boolean; by?: string; reads?: AlarmDeskReads}) {
  const [win, setWin] = useState(() => lastWindow(Date.now()));
  const [data, setData] = useState<AlarmRead | null>(null);
  const [readError, setReadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [readAt, setReadAt] = useState(0);
  const [file, setFile] = useState<BecklarFile | null>(null);
  const [fileBusy, setFileBusy] = useState('');
  const [fileProblem, setFileProblem] = useState('');
  const [contacts, setContacts] = useState<Record<string, Contact[]> | null>(null);
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [sure, setSure] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{tone: 'ok' | 'bad'; text: string} | null>(null);
  const [sends, setSends] = useState<AlarmSend[]>([]);
  const [made, setMade] = useState<{url: string; name: string; bytes: number; shared: boolean} | null>(null);
  const [making, setMaking] = useState(false);
  const [problem, setProblem] = useState('');
  const gen = useRef(0), asked = useRef('');

  const load = useCallback(async (w: {begin: number; end: number}) => {
    const g = ++gen.current;
    setBusy(true); setReadError('');
    const r = await reads.read(w);
    if (g !== gen.current) return;
    if (r.ok) { setData(r.data); setSends(Array.isArray(r.data.sends) ? r.data.sends : []); } else { setData(null); setReadError(r.error); }
    setReadAt(Date.now()); setBusy(false);
  }, [reads]);
  useEffect(() => {
    if (!owner) return;
    void load(win);
    return () => { gen.current++; };
  }, [owner, load, win]);

  const report = useMemo(() => readAt ? alarmReport({window: win, watchful: data?.watchful ?? null, schedules: data?.schedules ?? null, becklar: file, contacts, board: boardCount()}, readAt) : null,
    [win, data, file, contacts, readAt]);
  // Who to call at the top sites: one read per set of sites, after the numbers are on the screen.
  const callKey = report ? report.callSites.join(',') : '';
  useEffect(() => {
    if (!owner || !data || !callKey || asked.current === callKey) return;
    asked.current = callKey;
    let live = true;
    void reads.contacts(callKey.split(',')).then(r => { if (live && r.ok && r.data.contacts && typeof r.data.contacts === 'object') setContacts(old => ({...old, ...r.data.contacts})); else if (live) asked.current = ''; });
    return () => { live = false; };
  }, [owner, data, callKey, reads]);
  // The email follows the report until he sends: a new read or a new file writes it again.
  const draftKey = report ? report.begin + '|' + report.headline + '|' + report.bullets.join('|') : '';
  useEffect(() => { if (report) { setSubject(alarmSubject(report)); setText(alarmMailBody(report)); setSure(false); } }, [draftKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  const dropMade = useCallback(() => setMade(old => { if (old) URL.revokeObjectURL(old.url); return null; }), []);
  useEffect(() => { dropMade(); }, [draftKey, dropMade]);
  useEffect(() => () => { setMade(old => { if (old) URL.revokeObjectURL(old.url); return null; }); }, []);

  const takeFile = async (bytes: Uint8Array) => {
    const parsed = readBecklar(await reads.pages(bytes));
    setFile(parsed); setFileProblem(''); setSent(null);
    // The file names its own day. Watchful is read again for that day when it is another one.
    if (parsed.begin !== win.begin || parsed.end !== win.end) setWin({begin: parsed.begin, end: parsed.end});
  };
  const fromGmail = async () => {
    if (!data?.google || fileBusy) return;
    setFileBusy('Asking Google\u2026'); setFileProblem('');
    try { const got = await reads.gmail(data.google); setFileBusy('Reading the file\u2026'); await takeFile(got.bytes); }
    catch (e) { setFileProblem(e instanceof Error ? e.message : 'The file could not be read from Gmail. Pick the file instead.'); }
    setFileBusy('');
  };
  const fromPick = async (f: File | undefined) => {
    if (!f || fileBusy) return;
    setFileBusy('Reading the file\u2026'); setFileProblem('');
    try { await takeFile(new Uint8Array(await f.arrayBuffer())); }
    catch (e) { setFileProblem(e instanceof Error ? e.message : 'That file could not be read.'); }
    setFileBusy('');
  };

  const pdf = async () => buildAlarmPdf({report: report!, by, logo: await reportLogo()});
  const get = async () => {
    if (!report || making) return;
    setMaking(true); setProblem('');
    try {
      const name = alarmFileName(report), f = new File([await pdf()], name, {type: 'application/pdf'});
      let shared = false;
      if (onPhone()) {
        try { if (navigator.share && navigator.canShare && navigator.canShare({files: [f]})) { await navigator.share({files: [f], title: 'Cameras Onsite alarm report'}); shared = true; } }
        catch (e) { if ((e as {name?: string})?.name === 'AbortError') { setMaking(false); return; } }
      }
      const url = URL.createObjectURL(f);
      if (!shared) { const a = document.createElement('a'); a.href = url; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
      setMade(old => { if (old) URL.revokeObjectURL(old.url); return {url, name, bytes: f.size, shared}; });
    } catch { setProblem('The report file could not be made. Read again, then try once more.'); }
    setMaking(false);
  };

  const prior = report ? sends.find(s => (s.state === 'sent' || s.state === 'unknown') && Date.parse(s.window_end) === report.end) : undefined;
  const send = async () => {
    if (!report || sending) return;
    if (!sure) { setSure(true); return; }
    setSending(true); setSent(null);
    try {
      const r = await reads.send({window: {begin: report.begin, end: report.end}, requestId: newId(), subject: subject.trim(), body: cleanMail(text).trim(), name: alarmFileName(report), pdf: await pdf(), again: !!prior});
      if (r.ok && r.data.state === 'sent') {
        setSent({tone: 'ok', text: 'Sent to ' + r.data.to + ' at ' + clock(Date.parse(r.data.sent_at) || Date.now()) + ', with a copy to you.'});
        setSends(old => [{window_begin: new Date(report.begin).toISOString(), window_end: new Date(report.end).toISOString(), state: 'sent', to: r.data.to, by, at: r.data.sent_at}, ...old]);
      } else setSent({tone: 'bad', text: r.ok ? 'The email was not sent.' : r.error});
    } catch { setSent({tone: 'bad', text: 'The email could not be made. Nothing was sent.'}); }
    setSending(false); setSure(false);
  };

  if (!owner) return <section className='ord' aria-label='Alarm report'><p className='ord-quiet' role='status'>This report is for the owner sign-in.</p></section>;
  const phone = onPhone(), wf = data?.watchful ?? null;
  const mailOk = !!data?.mail?.canSend && !!report && (report.hasBecklar || report.hasWatchful) && subject.trim().length > 0 && cleanMail(text).trim().length >= 10;
  return <section className='ord' aria-label='Alarm report'>
    <header className='ord-hero'>
      <div role='status' aria-live='polite'>
        <span className='ord-week'>Last 24 hours {'\u00b7'} {windowText(win)}</span>
        <h2>{report ? report.headline : 'Reading the alarm numbers\u2026'}</h2>
        {report && report.summary && <p>{report.summary}</p>}
        {report && <p className='ord-read'>Read {clock(report.madeAt)}. Review it here, then send Mike his copy or get the file.</p>}
      </div>
      <button type='button' className='secondary ord-refresh' disabled={busy} onClick={() => void load(win)}>{busy ? 'Reading\u2026' : 'Read again'}</button>
    </header>

    <ul className='ard-src' aria-label='Where the numbers come from'>
      <li data-source='watchful' data-state={busy && !readAt ? 'wait' : wf ? (wf.complete ? 'ok' : 'wait') : 'bad'}>
        <h3><i aria-hidden='true'/>Watchful</h3>
        <p role='status'>{busy && !readAt ? 'Reading every alert in the window\u2026'
          : wf ? <><b>{wf.alerts.length} alerts read.</b> {wf.complete ? '' : (wf.note || 'The list may be short.') + ' '}{data?.schedules ? 'Armed hours for ' + data.schedules.length + ' sites' + (data.schedulesReadAt ? ', saved ' + dayClock(data.schedulesReadAt) + '.' : '.') : 'Armed hours could not be read.'}</>
          : <><b>Could not be read.</b> {readError || data?.watchfulError || 'Watchful did not answer.'}</>}</p>
      </li>
      <li data-source='becklar' data-state={fileBusy ? 'wait' : file ? 'ok' : fileProblem ? 'bad' : 'idle'}>
        <h3><i aria-hidden='true'/>Becklar activity file</h3>
        <p role='status' aria-live='polite'>{fileBusy ? fileBusy
          : file ? <><b>Read on this device:</b> {file.sites.length} sites, {file.rows.toLocaleString('en-US')} lines, {windowText(file)}.</>
          : fileProblem ? <><b>Not read.</b> {fileProblem}</>
          : 'The Detailed Activity PDF Becklar emails each morning. It adds operator closings, police dispatch and camera video loss. It is read on this device and not kept.'}</p>
        <div className='ard-acts'>
          {data?.google && <button type='button' className='ard-gold' disabled={!!fileBusy} onClick={() => void fromGmail()}>{file ? 'Get it from my Gmail again' : 'Get it from my Gmail'}</button>}
          <label>{file ? 'Choose another file' : 'Choose the file'}<input type='file' accept='application/pdf,.pdf' disabled={!!fileBusy} aria-label='Choose the Becklar Detailed Activity PDF'
            onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void fromPick(f); }}/></label>
        </div>
      </li>
    </ul>
    {report && report.missing.length > 0 && <p className='ord-unread' role='alert'><b>Not in this report:</b> {report.missing.join('; ')}. The file says so and prints no number for {report.missing.length === 1 ? 'it' : 'them'}.</p>}

    {report && <ul className='ord-list'>
      {report.sections.map(s => <li key={s.key} className='ord-card' data-section={s.key}>
        <h3>{s.title}</h3>
        {s.asOf && <p className='ord-asof'>{s.asOf}</p>}
        {s.facts.length > 0 && <dl className='ord-facts'>{s.facts.map(f => <div key={f.label} className={f.bad ? 'ord-bad' : ''}><dd>{f.value}</dd><dt>{f.label}</dt></div>)}</dl>}
        {s.lines.length > 0 && <ul className='ord-lines'>{s.lines.map((l, i) => <li key={i} className={l.bad ? 'ord-bad' : ''}><b>{l.text}</b>{l.sub && <span>{l.sub}</span>}</li>)}</ul>}
        {s.more && <p className='ord-more'>{s.more}</p>}
        {s.note && <p className='ord-note'>{s.note}</p>}
      </li>)}
    </ul>}

    {report && data?.mail && <section className='ard-mail' aria-label={'Mike\u2019s copy'}>
      <h3>Mike{'\u2019'}s copy</h3>
      <dl><dt>To</dt><dd>{data.mail.to}</dd><dt>Bcc</dt><dd>{data.mail.bcc} (you)</dd><dt>From</dt><dd>{data.mail.from}</dd><dt>Attached</dt><dd>{alarmFileName(report)}</dd></dl>
      <label>Subject<input type='text' value={subject} maxLength={160} onChange={e => { setSubject(e.target.value.replace(/[\r\n]+/g, ' ')); setSure(false); }}/></label>
      <label>Message (edit it before it goes)<textarea value={text} maxLength={MAIL_MAX} rows={9} onChange={e => { setText(cleanMail(e.target.value)); setSure(false); }}/></label>
      <p className='ard-sign' aria-label='Added after your message'>{data.mail.closing}</p>
      {prior && !sent && <p data-tone='ok' role='status'>{prior.state === 'sent' ? 'This report already went to Mike' : 'This report may already have gone to Mike'} ({dayClock(prior.at)}{prior.by ? ', ' + prior.by : ''}). Sending again sends a second email.</p>}
      <div className='ard-row'>
        <button type='button' className='ard-send' data-sure={sure ? 'yes' : 'no'} disabled={!mailOk || sending} onClick={() => void send()}>
          {sending ? 'Sending\u2026' : sure ? 'Yes, send it to Mike now' : prior ? 'Send it again' : 'Send Mike his copy'}</button>
        {sure && !sending && <button type='button' className='secondary' onClick={() => setSure(false)}>Not yet</button>}
      </div>
      <p role='status' aria-live='polite' data-tone={sent?.tone}>{sent ? sent.text
        : !data.mail.canSend ? 'This sign-in cannot send Mike\u2019s copy. Get the file below and send it yourself.'
        : sure ? 'This sends the email above from your Gmail, with the PDF attached. Tap again to send.'
        : 'Nothing goes until you tap Send and confirm. Your signature is added once.'}</p>
    </section>}

    {report && <footer className='ord-get'>
      <button type='button' className='ord-go' disabled={making || !(report.hasBecklar || report.hasWatchful)} onClick={() => void get()}>
        {making ? 'Making the file\u2026' : made ? (phone ? 'Send it again' : 'Save it again') : phone ? 'Get the report' : 'Save the report'}</button>
      <p role='status' aria-live='polite'>
        {problem ? <span className='ord-problem'>{problem}</span>
          : made ? <>{made.shared ? 'Handed to your phone.' : 'Saved to this device.'} <a href={made.url} target='_blank' rel='noopener' data-bytes={made.bytes}>Open {made.name}</a></>
          : <span className='ord-hint'>{phone ? 'A red and black COS PDF, made on this phone.' : 'A red and black COS PDF, saved to this computer\u2019s Downloads.'}</span>}
      </p>
    </footer>}
  </section>;
}
