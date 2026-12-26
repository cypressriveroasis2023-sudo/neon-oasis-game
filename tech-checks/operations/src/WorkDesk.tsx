// Jobs and POs (More > Jobs and POs). James Martin, 23 Dec 2026, "Okay let's do all upgrades":
//   2. IT jobs on the phone, in place of the daily PDF sheets: he puts a job on a tech's list here, the tech reports on
//      the My work page (Done / Not done / Need manager help), and what is not finished carries over by itself.
//   3. PO requests: a tech asks from the phone, he approves here (two taps), and the number is issued.
// Owner only. Phone: one column, big buttons. Desk: two columns.
import {useCallback, useEffect, useRef, useState} from 'react';
import './workDesk.css';
import {answerDeskHelp, cancelDeskJob, closeDeskJob, reopenDeskJob, sendBackDeskJob, dayWords, decideDeskPo, jobProblem, jobsByTech, money, readDeskJobs, readDeskPos, saveDeskJob, type DeskJob, type DeskJobs, type DeskPo} from './workDesk';

type Tab = 'jobs' | 'pos';
type Form = {tech_id: string; title: string; unit: string; problem: string; do_today: string};
const blank: Form = {tech_id: '', title: '', unit: '', problem: '', do_today: ''};
const MAX = 1000;

function Box({label, value, set, rows = 4}: {label: string; value: string; set: (v: string) => void; rows?: number}) {
  return <label className='wd-box'><span>{label}</span><textarea rows={rows} maxLength={MAX} value={value} onChange={e => set(e.target.value)}/><small>{value.length} / {MAX}</small></label>;
}

export default function WorkDesk({owner}: {owner: boolean}) {
  const [tab, setTab] = useState<Tab>('jobs');
  const [jobs, setJobs] = useState<DeskJobs | null>(null);
  const [pos, setPos] = useState<DeskPo[] | null>(null);
  const [note, setNote] = useState<{text: string; bad?: boolean} | null>(null);
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [arm, setArm] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [backs, setBacks] = useState<Record<string, string>>({});
  const [reopening, setReopening] = useState('');
  const [declining, setDeclining] = useState('');
  const gen = useRef(0);

  const load = useCallback(async () => {
    const g = ++gen.current;
    const [j, p] = await Promise.all([readDeskJobs(), readDeskPos()]);
    if (g !== gen.current) return;
    if (j.ok) setJobs(j.data); else { setJobs(v => v ?? {today: '', role: '', jobs: [], techs: []}); setNote({text: j.error, bad: true}); }
    if (p.ok) setPos(p.data.pos); else { setPos(v => v ?? []); setNote({text: p.error, bad: true}); }
  }, []);
  useEffect(() => {
    if (!owner) return;
    void load();
    // A quiet re-read every two minutes, never while he is writing.
    const timer = window.setInterval(() => { const a = document.activeElement; if (document.visibilityState === 'visible' && !(a && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName))) void load(); }, 120000);
    return () => { gen.current++; window.clearInterval(timer); };
  }, [owner, load]);

  const act = async (key: string, run: () => Promise<{ok: boolean; error?: string}>, said: string) => {
    setBusy(key); setNote(null);
    const r = await run();
    setBusy(''); setArm('');
    if (!r.ok) { setNote({text: r.error || 'That did not save.', bad: true}); return false; }
    setNote({text: said}); await load(); return true;
  };
  // A button that changes something takes two taps: the first arms it, the second does it.
  const twoTap = (key: string, label: string, run: () => void, cls = 'secondary') =>
    <button type='button' className={cls + (arm === key ? ' wd-armed' : '')} disabled={busy !== ''} onClick={() => arm === key ? run() : setArm(key)}>{busy === key ? 'Saving…' : arm === key ? 'Tap again to confirm' : label}</button>;

  if (!owner) return <section className='wd' aria-label='Jobs and POs'><p className='wd-quiet' role='status'>Jobs and POs is for the owner sign-in. Techs use My work in Tech Check.</p></section>;

  const waiting = (pos ?? []).filter(p => p.status === 'asked'), decided = (pos ?? []).filter(p => p.status !== 'asked');
  const groups = jobsByTech(jobs?.jobs ?? []);
  const help = groups.reduce((n, g) => n + g.help, 0);
  const problem = form ? jobProblem(form) : null;

  const jobCard = (j: DeskJob) => {
    const tone = j.helpOpen || j.needs_owner_at ? 'help' : j.missed ? 'missed' : j.today ? 'sent' : '';
    const shown = j.today ?? j.last;
    return <li key={j.id} className={'wd-card wd-' + tone} data-job={j.id}>
      <div className='wd-tags'>
        {j.helpOpen && <span className='wd-tag wd-t-help'>Needs your help</span>}
        {j.needs_owner_at && <span className='wd-tag wd-t-help'>COS needs you</span>}
        {j.ready && !j.needs_owner_at && <span className='wd-tag wd-t-sent'>COS is checking</span>}
        {j.missed && <span className='wd-tag wd-t-missed'>No report last workday</span>}
        {j.today && <span className='wd-tag wd-t-sent'>Reported today</span>}
        {!j.today && j.carried && !j.missed && <span className='wd-tag'>Carried over</span>}
        {j.auto && <span className='wd-tag'>Opened by COS</span>}
        {j.unit && <span className='wd-tag'>{j.unit}</span>}
      </div>
      <h4>{j.title}</h4>
      <dl>
        {j.problem && <><dt>The problem</dt><dd>{j.problem}</dd></>}
        {j.auto_note && <><dt>mHelp</dt><dd>{j.auto_note}</dd></>}
        <dt>Do this today</dt><dd>{j.do_today}</dd>
        {shown ? <><dt>{j.today ? 'Today' : 'Last report'} · {dayWords(shown.day)}</dt><dd>{shown.found_text ? 'Wrong: ' + shown.found_text + '\n' : ''}{shown.did}{shown.left_text ? '\nLeft: ' + shown.left_text : ''}</dd></> : <><dt>Reports</dt><dd>None yet.</dd></>}
        {j.sent_back_note && <><dt>{j.sent_back_by_cos ? 'COS sent it back' : 'You sent it back'}</dt><dd>{j.sent_back_note}</dd></>}
        {shown?.help_answer && <><dt>You answered</dt><dd>{shown.help_answer}</dd></>}
      </dl>
      {j.helpOpen && <div className='wd-help'>
        <p><b>{j.tech} needs:</b> {j.helpOpen.need_text}</p>
        <label className='wd-box'><span>Your answer to {j.tech}</span><textarea rows={3} maxLength={MAX} value={answers[j.helpOpen.id] ?? ''} onChange={e => setAnswers(a => ({...a, [j.helpOpen!.id]: e.target.value}))}/></label>
        <button type='button' disabled={busy !== '' || (answers[j.helpOpen.id] ?? '').trim().length < 2} onClick={() => void act('help:' + j.helpOpen!.id, () => answerDeskHelp(j.helpOpen!.id, answers[j.helpOpen!.id] ?? ''), 'Answer sent. ' + j.tech + ' sees it on the job.')}>{busy === 'help:' + j.helpOpen.id ? 'Sending…' : 'Send my answer'}</button>
      </div>}
      {j.needs_owner_at && <div className='wd-help'>
        <p><b>{j.needs_owner_why}</b></p>
        {twoTap('close:' + j.id, 'Close this job', () => void act('close:' + j.id, () => closeDeskJob(j.id), 'Closed.'), 'wd-gold')}
        <label className='wd-box'><span>Or say what still has to be done</span><textarea rows={2} maxLength={MAX} value={backs[j.id] ?? ''} onChange={e => setBacks(b => ({...b, [j.id]: e.target.value}))}/></label>
        <button type='button' className='secondary' disabled={busy !== '' || (backs[j.id] ?? '').trim().length < 3} onClick={() => void act('back:' + j.id, () => sendBackDeskJob(j.id, backs[j.id] ?? ''), 'Sent back to ' + j.tech + '.')}>Send it back</button>
      </div>}
      {!j.needs_owner_at && twoTap('cancel:' + j.id, 'Take off the list', () => void act('cancel:' + j.id, () => cancelDeskJob(j.id), 'Taken off ' + j.tech + '\u2019s list.'))}
    </li>;
  };

  return <section className='wd' aria-label='Jobs and POs'>
    <nav className='wd-tabs' aria-label='Jobs and POs views'>
      <button type='button' className={tab === 'jobs' ? '' : 'secondary'} aria-pressed={tab === 'jobs'} onClick={() => setTab('jobs')}>IT jobs{help > 0 && <b>{help}</b>}</button>
      <button type='button' className={tab === 'pos' ? '' : 'secondary'} aria-pressed={tab === 'pos'} onClick={() => setTab('pos')}>PO requests{waiting.length > 0 && <b>{waiting.length}</b>}</button>
    </nav>
    {note && <p className={'wd-note' + (note.bad ? ' bad' : '')} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}

    {tab === 'jobs' && <div className='wd-pane'>
      {!form && <button type='button' className='wd-gold' onClick={() => { setForm({...blank, tech_id: jobs?.techs.length === 1 ? jobs.techs[0].id : ''}); setNote(null); }}>+ Add a job</button>}
      {form && <form className='wd-card wd-form' aria-label='Add a job' onSubmit={e => { e.preventDefault(); if (!problem) void act('save', () => saveDeskJob(form), 'Added. It is on the tech\u2019s phone now.').then(ok => { if (ok) setForm(null); }); }}>
        <h3>Add a job</h3>
        <label className='wd-box'><span>Tech</span><select value={form.tech_id} onChange={e => setForm({...form, tech_id: e.target.value})}><option value=''>Pick a tech</option>{(jobs?.techs ?? []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <label className='wd-box'><span>Job</span><input type='text' maxLength={120} value={form.title} onChange={e => setForm({...form, title: e.target.value})} placeholder='Spotter 123 camera 2 offline'/></label>
        <label className='wd-box'><span>Unit (if any)</span><input type='text' maxLength={80} value={form.unit} onChange={e => setForm({...form, unit: e.target.value})} placeholder='SPOTTER 123'/></label>
        <Box label='The problem' value={form.problem} set={v => setForm({...form, problem: v})} rows={3}/>
        <Box label='Do this today' value={form.do_today} set={v => setForm({...form, do_today: v})}/>
        {problem && <p className='wd-quiet'>{problem}</p>}
        <div className='wd-row'><button type='submit' className='wd-gold' disabled={!!problem || busy !== ''}>{busy === 'save' ? 'Saving…' : 'Put it on the list'}</button><button type='button' className='secondary' onClick={() => setForm(null)}>Cancel</button></div>
      </form>}
      {(jobs?.inMhelp?.length ?? 0) > 0 && <section className='wd-tech' aria-label='Down units with an mHelp ticket'>
        <h3>Already in mHelp<small>COS opened no job for these</small></h3>
        <ul className='wd-done'>{jobs!.inMhelp!.map(u => <li key={u.unit}><b>{u.unit}</b>{u.customer ? ' · ' + u.customer : ''} · ticket {u.ticket}</li>)}</ul></section>}
      {jobs === null ? <p className='wd-quiet' role='status'>Reading the job lists…</p> : !groups.length ? <p className='wd-quiet'>No jobs yet. Add one and it shows on the tech’s phone under My work.</p>
        : groups.map(g => <section key={g.tech} className='wd-tech' aria-label={g.tech + ' jobs'}>
          <h3>{g.tech}<small>{g.open.length} open{g.help ? ' · ' + g.help + ' need you' : ''}{g.missed ? ' · ' + g.missed + ' not reported' : ''}</small></h3>
          {g.open.length ? <ul className='wd-list'>{g.open.map(jobCard)}</ul> : <p className='wd-quiet'>Nothing open.</p>}
          {g.closed.length > 0 && <details className='wd-fold'><summary>Finished or taken off, last 14 days ({g.closed.length})</summary>
            <ul className='wd-done'>{g.closed.map(j => <li key={j.id}><b>{j.title}</b> · {j.status === 'done' ? 'Done' : 'Taken off'}{j.last ? ' · ' + (j.last.found_text ? j.last.found_text + '. ' : '') + j.last.did : ''}{j.review_note ? ' · ' + j.review_note : j.auto_note ? ' · ' + j.auto_note : ''}
              {j.status === 'done' && (reopening === j.id ? <div className='wd-help'><label className='wd-box'><span>What still has to be done</span><textarea rows={2} maxLength={MAX} value={backs[j.id] ?? ''} onChange={e => setBacks(b => ({...b, [j.id]: e.target.value}))}/></label>
                <button type='button' disabled={busy !== '' || (backs[j.id] ?? '').trim().length < 3} onClick={() => void act('open:' + j.id, () => reopenDeskJob(j.id, backs[j.id] ?? ''), 'Opened again. It is back on ' + j.tech + '\u2019s list.').then(ok => { if (ok) setReopening(''); })}>Put it back on the list</button></div>
                : <div className='wd-row'><button type='button' className='secondary' onClick={() => setReopening(j.id)}>Open again</button></div>)}</li>)}</ul></details>}
        </section>)}
    </div>}

    {tab === 'pos' && <div className='wd-pane'>
      {pos === null ? <p className='wd-quiet' role='status'>Reading PO requests…</p> : <>
        <h3 className='wd-h'>Waiting for you ({waiting.length})</h3>
        {!waiting.length ? <p className='wd-quiet'>No PO requests waiting.</p> : <ul className='wd-list'>{waiting.map(p => <li key={p.id} className='wd-card wd-help' data-po={p.id}>
          <div className='wd-tags'><span className='wd-tag wd-t-help'>Waiting</span>{p.unit && <span className='wd-tag'>{p.unit}</span>}</div>
          <h4>{p.who} · {p.vendor} · up to {money(p.amount_limit)}</h4>
          <dl><dt>What it is</dt><dd>{p.what}</dd></dl>
          {declining === p.id ? <div className='wd-help'>
            <label className='wd-box'><span>Why not (the tech sees this)</span><textarea rows={2} maxLength={300} value={reasons[p.id] ?? ''} onChange={e => setReasons(r => ({...r, [p.id]: e.target.value}))}/></label>
            <div className='wd-row'><button type='button' disabled={busy !== '' || (reasons[p.id] ?? '').trim().length < 3} onClick={() => void act('no:' + p.id, () => decideDeskPo(p.id, false, reasons[p.id] ?? ''), 'Declined. ' + p.who + ' sees why.').then(() => setDeclining(''))}>{busy === 'no:' + p.id ? 'Saving…' : 'Decline'}</button><button type='button' className='secondary' onClick={() => setDeclining('')}>Back</button></div>
          </div> : <div className='wd-row'>
            {twoTap('yes:' + p.id, 'Approve', () => void act('yes:' + p.id, () => decideDeskPo(p.id, true), 'Approved. The PO number is on ' + p.who + '\u2019s phone.'), 'wd-gold')}
            <button type='button' className='secondary' disabled={busy !== ''} onClick={() => { setDeclining(p.id); setArm(''); }}>Decline</button>
          </div>}
        </li>)}</ul>}
        <h3 className='wd-h'>Answered, last 45 days ({decided.length})</h3>
        {!decided.length ? <p className='wd-quiet'>Nothing yet.</p> : <ul className='wd-done'>{decided.map(p => <li key={p.id} data-po={p.id}>
          {p.status === 'approved' ? <><b>{p.line}</b><button type='button' className='secondary wd-copy' onClick={() => { void navigator.clipboard?.writeText(p.line).then(() => setNote({text: 'Copied.'}), () => setNote({text: 'Could not copy. Select the line instead.', bad: true})); }}>Copy</button></>
            : <><b>{p.who} · {p.vendor} · {money(p.amount_limit)}</b> · {p.status === 'declined' ? 'Declined' + (p.decision_note ? ': ' + p.decision_note : '') : 'Cancelled by the tech'}</>}
        </li>)}</ul>}
      </>}
    </div>}
  </section>;
}
