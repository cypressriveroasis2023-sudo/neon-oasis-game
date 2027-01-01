// The Owner's review of one field job (James Martin, 1 Jan 2027: "Just make this super simple to do and understand
// and be accurate so I can be accurate"). One sentence on top that only says what was saved, what to look at in red,
// every piece of equipment, what came in and when, then Approve and close or Send back. A dialog on document.body.
import {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import './fieldJobs.css';
import {answerFieldAsk, approveFieldJob, fieldJobDetail, fieldJobPhoto, firstName, sendBackFieldJob, type FieldJob} from './fieldJobs';

export default function FieldJobReview({id, onClose, onChanged}: {id: string; onClose: () => void; onChanged?: () => void}) {
  const [job, setJob] = useState<FieldJob | null>(null);
  const [copy, setCopy] = useState('');
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState<string | null>(null);
  const [pics, setPics] = useState<Record<string, string | null>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const gen = useRef(0);

  const load = useCallback(async () => {
    const g = ++gen.current;
    const a = await fieldJobDetail(id);
    if (g !== gen.current) return;
    if (!a.ok) { setError(a.error); return; }
    setJob(a.data.job); setCopy(a.data.copy || ''); setError('');
  }, [id]);
  useEffect(() => { void load(); return () => { gen.current++; }; }, [load]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [onClose]);
  // The photos, two at a time, each asked for once.
  const photoIds = job ? job.steps.flatMap(s => s.photos.map(p => p.id)) : [];
  useEffect(() => {
    let live = true;
    const want = photoIds.filter(p => !(p in pics)).slice(0, 2);
    if (!want.length) return;
    void Promise.all(want.map(async p => [p, await fieldJobPhoto(id, p)] as const)).then(got => { if (live) setPics(m => ({...m, ...Object.fromEntries(got)})); });
    return () => { live = false; };
  }, [id, photoIds.join(','), Object.keys(pics).length]);

  const decide = async (what: 'approve' | 'back') => {
    if (busy || !job) return;
    setBusy(true); setError(''); setSaid('');
    const a = what === 'approve' ? await approveFieldJob(job.id) : await sendBackFieldJob(job.id, back || '');
    setBusy(false);
    if (!a.ok) { setError(a.error); return; }
    setJob(a.data.job); setBack(null);
    if (what === 'approve') { setCopy((a.data as {copy?: string}).copy || ''); setSaid('Approved and closed in COS.'); }
    else setSaid('Sent back to ' + firstName(a.data.job.tech) + '. It is on My jobs with your note.');
    onChanged?.();
  };
  const answer = async (ask: string) => {
    if (busy || !job) return;
    setBusy(true); setError(''); setSaid('');
    const a = await answerFieldAsk(job.id, ask, answers[ask] || '');
    setBusy(false);
    if (!a.ok) { setError(a.error); return; }
    setJob(a.data.job); setSaid('Answer sent. ' + firstName(a.data.job.tech) + ' sees it on the job.');
    onChanged?.();
  };
  const copyNote = async () => { try { await navigator.clipboard.writeText(copy); setSaid('Copied. Paste it into ticket #' + job?.ticket + ' in mHelp.'); } catch { setSaid('Could not copy. Select the text below and copy it.'); } };

  const e = job?.equipment, look = !!job && (job.flags.length > 0 || job.tally.left > 0);
  const who = job ? firstName(job.tech) : '';
  return createPortal(<div className='fjr-veil' onMouseDown={ev => { if (ev.target === ev.currentTarget) onClose(); }}>
    <section className='fjr' role='dialog' aria-modal='true' aria-label='Review this job'>
      <header className='fjr-head'>
        <div>
          <span className='fjr-eye'>{job ? `${job.status === 'review' ? 'Review' : job.statusWord} \u00b7 Ticket #${job.ticket} \u00b7 ${job.kindWord}` : 'Job'}</span>
          <h2>{job ? job.site : 'Reading the job\u2026'}</h2>
          {job && <span className='fjr-sub'>{[job.tech, job.arrived ? `on site ${job.arrived}${job.finished ? ' to ' + job.finished : ''}` : 'not there yet', job.address].filter(Boolean).join(' \u00b7 ')}</span>}
        </div>
        <button type='button' className='fjr-x' aria-label='Close' onClick={onClose}>{'\u00d7'}</button>
      </header>
      {!job && <div className='fjr-body'><p className={error ? 'fjr-msg' : 'fjr-quiet'} role='status'>{error || 'Reading\u2026'}</p></div>}
      {job && e && <div className='fjr-body'>
        <div className='fjr-col'>
          <div className={'fjr-verdict' + (look ? ' fjr-look' : '')} role='status'>
            <b className='fjr-big'>{job.verdict}</b>
            {job.flags.length ? <><p>Look at {job.flags.length === 1 ? 'this' : 'these ' + job.flags.length} before you approve:</p><ul>{job.flags.map((f, i) => <li key={i}>{f}</li>)}</ul></>
              : <p>{job.tally.left ? who + ' is still working on this job.' : 'Nothing was skipped, and every number matches what COS expected.'}</p>}
          </div>
          <div>
            <h3>Every piece of equipment</h3>
            <div className='fjr-box fjr-gear'>
              <div><span>Taken</span><b>{e.took.join(', ') || 'Nothing yet'}</b></div>
              {e.left.length > 0 && <div className='fjr-red'><span>Left on site</span><b>{e.left.join(', ')}</b></div>}
              {e.missing.length > 0 && <div className='fjr-red'><span>Not found</span><b>{e.missing.join(', ')}</b></div>}
              {e.unknown.length > 0 && <div className='fjr-red'><span>Not documented</span><b>{e.unknown.join(', ')}</b></div>}
            </div>
            <p className='fjr-quiet'>COS expected {job.gear.length ? job.gear.join(', ') : 'no named unit (the ticket names none)'} at this address, from the ticket and mHelp.</p>
          </div>
          <div>
            <h3>What came in, and when</h3>
            <ol className='fjr-rows'>{job.steps.map(s => <li key={s.key} className={s.state === 'skipped' || s.flag ? 'fjr-bad' : s.state === 'done' ? '' : 'fjr-wait'}>
              <i aria-hidden='true'>{s.state === 'done' ? (s.flag ? '!' : '\u2713') : s.state === 'skipped' ? '!' : '\u2022'}</i>
              <b>{s.short}</b><time>{s.state === 'skipped' ? 'skipped' : s.time || 'not done'}</time>
              {s.said && <small>{s.said}{s.photos.length && s.kind !== 'photo' ? ` \u00b7 ${s.photos.length} ${s.photos.length === 1 ? 'photo' : 'photos'}` : ''}</small>}
              {s.flag && <small className='fjr-flag'>{s.flag}</small>}
              {!s.flag && s.note && <small>Note: {s.note}</small>}
            </li>)}</ol>
          </div>
        </div>
        <div className='fjr-col'>
          <div>
            <h3>Photos {'\u00b7'} {job.tally.photos}</h3>
            {job.tally.photos ? <div className='fjr-pics'>{job.steps.flatMap(s => s.photos.map((p, i) => <figure className='fjr-pic' key={p.id}>
              {pics[p.id] ? <img src={pics[p.id]!} alt={`${s.short}, photo ${i + 1}`}/> : <span>{p.id in pics ? 'Could not load' : 'Loading\u2026'}</span>}
              <figcaption>{s.short}{s.photos.length > 1 ? ' ' + (i + 1) : ''}</figcaption></figure>))}</div> : <p className='fjr-quiet'>No photo has been saved yet.</p>}
            {job.folder && <a className='fjr-plain' href={job.folder} target='_blank' rel='noopener noreferrer'>Open the photos in Drive</a>}
          </div>
          {(job.asks ?? []).length > 0 && <div>
            <h3>{who} asked</h3>
            {(job.asks ?? []).map(a => <div className='fjr-box fjr-ask' key={a.id}>
              <span className='fjr-eye'>{a.kindWord} {'\u00b7'} {a.time}</span>
              <p className='fjr-note'>{a.text}</p>
              {a.answer ? <p className='fjr-quiet'>You answered{a.answered ? ' ' + a.answered : ''}: {a.answer}</p> : <>
                <textarea aria-label={'Answer ' + who} maxLength={1000} value={answers[a.id] || ''} onChange={ev => setAnswers(m => ({...m, [a.id]: ev.target.value}))} placeholder={'Your answer to ' + who}/>
                <button type='button' className='fjr-gold' style={{marginTop: 10}} disabled={busy} onClick={() => void answer(a.id)}>Send answer</button>
              </>}
            </div>)}
          </div>}
          {job.techNote && <div><h3>{who}{'\u2019'}s note</h3><div className='fjr-box fjr-note'>{job.techNote}</div></div>}
          <div>
            <h3>COS does not check this</h3>
            <div className='fjr-box'>Whether the equipment is back at the shop. Victor checks it in on Tech Check.{job.steps.some(s => s.kind === 'tick' && s.state === 'done') ? ` The monitoring step is ${who}\u2019s word that Victor confirmed.` : ''}</div>
          </div>
          <div>
            {error && <p className='fjr-msg' role='alert'>{error}</p>}
            {said && <p className='fjr-msg fjr-okmsg' role='status'>{said}</p>}
            {job.status === 'review' && back === null && <>
              <button type='button' className='fjr-gold' disabled={busy} onClick={() => void decide('approve')}>{busy ? 'Saving\u2026' : 'Approve and close'}</button>
              <button type='button' className='fjr-plain' disabled={busy} onClick={() => setBack('')}>Send back to {who}</button>
            </>}
            {job.status === 'review' && back !== null && <>
              <h3>What does {who} have to fix?</h3>
              <textarea aria-label={'What does ' + who + ' have to fix?'} maxLength={300} value={back} onChange={ev => setBack(ev.target.value)} placeholder='Retake the plate photo. Go back for the stand.'/>
              <button type='button' className='fjr-gold' style={{marginTop: 10}} disabled={busy} onClick={() => void decide('back')}>{busy ? 'Sending\u2026' : 'Send it back'}</button>
              <button type='button' className='fjr-plain' disabled={busy} onClick={() => setBack(null)}>Never mind</button>
            </>}
            {job.status === 'approved' && <>
              <h3>For the mHelp ticket</h3>
              <div className='fjr-box'><pre>{copy}</pre></div>
              <button type='button' className='fjr-gold' style={{marginTop: 10}} onClick={() => void copyNote()}>Copy for mHelp</button>
              <p className='fjr-quiet'>COS does not write to mHelp. Paste this into ticket #{job.ticket} and close it there.</p>
            </>}
            {job.status === 'sent_back' && <p className='fjr-quiet'>You sent this back{job.decided ? ' at ' + job.decided : ''}: "{job.backNote}". It comes back here when {who} sends it again.</p>}
            {(job.status === 'assigned' || job.status === 'on_site') && <p className='fjr-quiet'>{who} has not sent this job yet. You can approve it once it is sent.</p>}
          </div>
        </div>
      </div>}
    </section>
  </div>, document.body);
}
