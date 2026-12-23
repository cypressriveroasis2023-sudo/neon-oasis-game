// New install (More > New install). James Martin, 23 Dec 2026, upgrade 8 of eight: "From Summer's contract: site,
// responders, the Watchful and Stages add requests, and the install checklist, all started in one step."
// He picks the signed customer info form from Sumer's new install email. It is read on this device (nothing is
// uploaded and COS keeps none of it); the responders' verbal passwords are never read. The screen shows what the
// form says and what is wrong on it, puts the prep job on a tech's phone through Jobs and POs, and copies the site,
// responders and hours for the monitoring add request. Phone: one column. Desk: two columns.
import {useEffect, useMemo, useState} from 'react';
import './ownerReportDesk.css';
import './newInstallDesk.css';
import {becklarPages} from './alarmDesk';
import {readDeskJobs, saveDeskJob} from './workDesk';
import {UNIT_KINDS, formProblems, hoursText, prepJob, readCustomerForm, readEmailWords, setupBlock, siteLine, type CustomerForm, type InstallExtra} from './newInstall';

export type NewInstallReads = {pages: typeof becklarPages; techs: typeof readDeskJobs; save: typeof saveDeskJob};
const REAL: NewInstallReads = {pages: becklarPages, techs: readDeskJobs, save: saveDeskJob};
const BLANK: InstallExtra = {job: '', kind: '', count: 1, date: '', asap: false};

export default function NewInstallDesk({owner, reads = REAL}: {owner: boolean; reads?: NewInstallReads}) {
  const [form, setForm] = useState<CustomerForm | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [words, setWords] = useState('');
  const [x, setX] = useState<InstallExtra>(BLANK);
  const [techs, setTechs] = useState<{id: string; name: string}[] | null>(null);
  const [tech, setTech] = useState('');
  const [sent, setSent] = useState<{tone: 'ok' | 'bad'; text: string} | null>(null);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (!owner) return;
    let live = true;
    void reads.techs().then(r => { if (!live) return; const list = r.ok ? r.data.techs : []; setTechs(list); if (list.length === 1) setTech(list[0].id); });
    return () => { live = false; };
  }, [owner, reads]);

  const pick = async (f: File | undefined) => {
    if (!f || busy) return;
    setBusy('Reading the form\u2026'); setProblem(''); setSent(null); setCopied('');
    try { setForm(readCustomerForm(await reads.pages(new Uint8Array(await f.arrayBuffer())))); setFileName(f.name); }
    catch (e) { setForm(null); setFileName(''); setProblem(e instanceof Error && /customer info form/.test(e.message) ? e.message : 'That file could not be read. Choose the signed customer info form (a PDF) from the new install email.'); }
    setBusy('');
  };
  const typeWords = (text: string) => { const t = text.slice(0, 2000); setWords(t); setX(old => ({...old, ...readEmailWords(t)})); setSent(null); };
  const set = (patch: Partial<InstallExtra>) => { setX(old => ({...old, ...patch})); setSent(null); };

  const problems = useMemo(() => form ? formProblems(form, x) : [], [form, x]);
  const job = useMemo(() => form ? prepJob(form, x) : null, [form, x]);
  const mine = problems.filter(p => p.who === 'you'), theirs = problems.filter(p => p.who !== 'you');
  const techName = techs?.find(t => t.id === tech)?.name || '';
  const canSend = !!job && !!tech && mine.length === 0 && !sending && sent?.tone !== 'ok';   // one press, one job
  const send = async () => {
    if (!job || !canSend) return;
    setSending(true); setSent(null);
    const r = await reads.save({tech_id: tech, ...job});
    setSent(r.ok ? {tone: 'ok', text: `On ${techName || 'the tech'}\u2019s phone now. It is in Jobs and POs.`} : {tone: 'bad', text: r.error});
    setSending(false);
  };
  const copy = async () => {
    if (!form) return;
    try { await navigator.clipboard.writeText(setupBlock(form, x)); setCopied('Copied. Paste it into the monitoring add request. Passwords are not in it.'); }
    catch { setCopied('This browser would not copy it.'); }
  };

  if (!owner) return <section className='ord' aria-label='New install'><p className='ord-quiet' role='status'>New install is for the owner sign-in.</p></section>;
  return <section className='ord nid' aria-label='New install'>
    <header className='ord-hero'>
      <div role='status' aria-live='polite'>
        <span className='ord-week'>From the signed customer info form</span>
        <h2>{busy || (form ? `${form.company || 'New customer'}${form.site.name ? ' \u00b7 ' + form.site.name : ''}` : 'Start a new install')}</h2>
        <p>{form ? (problems.length ? `${problems.length} ${problems.length === 1 ? 'thing' : 'things'} to settle before a tech programs it.` : 'Nothing is missing on the form.')
          : 'Choose the PDF from Sumer\u2019s new install email. It is read on this device and not kept. Passwords on the form are never read.'}</p>
        {problem && <p className='ord-problem' role='alert'>{problem}</p>}
      </div>
      <label className='nid-pick'>{form ? 'Choose another form' : 'Choose the signed form'}
        <input type='file' accept='application/pdf,.pdf' disabled={!!busy} aria-label='Choose the signed customer info form' onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); }}/></label>
    </header>

    <section className='ord-card nid-extra' aria-label={'From Sumer\u2019s email'}>
      <h3>From Sumer{'\u2019'}s email</h3>
      <label className='nid-wide'>Paste the subject or first line (optional)
        <textarea rows={2} value={words} placeholder={'New install for \u2026 Please see Job#\u2026'} onChange={e => typeWords(e.target.value)}/></label>
      <div className='nid-fields'>
        <label>mHelp job number<input type='text' inputMode='numeric' value={x.job} maxLength={6} onChange={e => set({job: e.target.value.replace(/\D/g, '')})}/></label>
        <label>Unit<select aria-label='Unit' value={x.kind} onChange={e => set({kind: e.target.value})}><option value=''>Pick the unit</option>{UNIT_KINDS.map(k => <option key={k} value={k}>{k}</option>)}</select></label>
        <label>How many<select aria-label='How many' value={x.count} onChange={e => set({count: Number(e.target.value)})}>{[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        <label>Install date<input type='text' value={x.date} maxLength={40} placeholder='Not set yet' onChange={e => set({date: e.target.value})}/></label>
      </div>
      <label className='nid-check'><input type='checkbox' checked={x.asap} onChange={e => set({asap: e.target.checked})}/> ASAP install</label>
    </section>

    {form && <ul className='ord-list'>
      {problems.length > 0 && <li className='ord-card nid-fix' data-section='fix'>
        <h3>Settle before install <span className='nid-n'>{problems.length}</span></h3>
        <ul className='ord-lines'>{[...mine, ...theirs].map(p => <li key={p.key} className='ord-bad'><b>{p.text}</b><span>{p.who === 'you' ? 'Fill it in above.' : 'Ask Sumer or the customer.'}</span></li>)}</ul>
      </li>}
      <li className='ord-card' data-section='site'>
        <h3>Customer and site</h3>
        <dl className='nid-dl'>
          <dt>Company</dt><dd>{form.company || 'Not filled in'}</dd>
          <dt>Site</dt><dd>{form.site.name || 'Not filled in'}</dd>
          <dt>Address</dt><dd>{siteLine(form) || 'Not filled in'}</dd>
          <dt>Site contact</dt><dd>{[form.site.contact, form.site.contactPhone, form.site.email].filter(Boolean).join(' \u00b7 ') || 'None on the form'}</dd>
          <dt>Billing</dt><dd>{[form.billing.contact, form.billing.phone, form.billing.email].filter(Boolean).join(' \u00b7 ') || 'Not filled in'}</dd>
        </dl>
      </li>
      <li className='ord-card' data-section='hours'>
        <h3>Monitoring hours on the form</h3>
        <ul className='ord-lines'>{form.schedule.length ? form.schedule.map((r, i) => <li key={i} className={r.hours ? '' : 'ord-bad'}><b>{r.days || 'Days not named'}</b><span>{r.hours || 'Not filled in'}</span></li>)
          : <li className='ord-bad'><b>The schedule is blank</b></li>}</ul>
        {form.special && <p className='ord-note'>Special instructions: {form.special}</p>}
        <p className='ord-note'>Check these against the mHelp job before anyone programs them. COS does not read the job.</p>
      </li>
      <li className='ord-card' data-section='responders'>
        <h3>Responders</h3>
        <ul className='ord-lines'>{form.responders.length ? form.responders.map(r => <li key={r.n}><b>{r.n}. {r.name || 'No name'}</b><span>{[r.phone1, r.phone2, r.email].filter(Boolean).join(' \u00b7 ') || 'No phone or email'}</span></li>)
          : <li className='ord-bad'><b>No responder is listed</b></li>}</ul>
        <p className='ord-note'>Verbal passwords are not shown. Read them from the signed form in mHelp.</p>
        <div className='nid-acts'><button type='button' className='secondary' onClick={() => void copy()}>Copy for the monitoring add</button></div>
        {copied && <p className='ord-note' role='status'>{copied}</p>}
      </li>
      {job && <li className='ord-card nid-job' data-section='job'>
        <h3>The tech{'\u2019'}s prep job</h3>
        <p className='nid-title'>{job.title}</p>
        <p className='ord-note'>{job.problem}</p>
        <pre className='nid-do'>{job.do_today}</pre>
        <label className='nid-tech'>Who gets it<select aria-label='Who gets it' value={tech} onChange={e => { setTech(e.target.value); setSent(null); }}><option value=''>{techs === null ? 'Reading the techs\u2026' : techs.length ? 'Pick a tech' : 'No IT tech could be read'}</option>{(techs ?? []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <div className='nid-acts'><button type='button' className='nid-go' disabled={!canSend} onClick={() => void send()}>{sending ? 'Sending\u2026' : techName ? `Put it on ${techName}\u2019s phone` : 'Put it on the tech\u2019s phone'}</button></div>
        <p role='status' aria-live='polite' data-tone={sent?.tone} className='nid-say'>{sent ? sent.text : mine.length ? mine[0].text : !tech ? 'Pick who gets it.' : 'No responder, phone number, password or special instruction goes to the tech.'}</p>
      </li>}
    </ul>}
    {form && <p className='ord-quiet'>Read from {fileName || 'the file you chose'} on this device. COS kept nothing. The monitoring add email still goes from the unit card once the unit is picked.</p>}
  </section>;
}
