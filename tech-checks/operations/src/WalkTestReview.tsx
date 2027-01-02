// The Owner's look at one camera walk test: what each camera did, its live picture, and the alarm. A dialog on document.body.
import {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import './fieldJobs.css';
import {lookedWalkTest, walkLine, walkOk, walkPhoto, walkTest, type WalkTest} from './walkTests';

export default function WalkTestReview({id, onClose, onChanged}: {id: string; onClose: () => void; onChanged?: () => void}) {
  const [t, setT] = useState<WalkTest | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pics, setPics] = useState<Record<string, string | null>>({});
  const live = useRef(true);
  useEffect(() => { live.current = true; void walkTest(id).then(a => { if (!live.current) return; if (a.ok) setT(a.data.test); else setError(a.error); }); return () => { live.current = false; }; }, [id]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [onClose]);
  const want = t ? t.cams.map(c => c.photo).filter(p => p && !(p in pics)) : [];
  useEffect(() => {   // two at a time, each asked for once
    if (!want.length) return;
    let on = true;
    void Promise.all(want.slice(0, 2).map(async p => [p, await walkPhoto(id, p)] as const)).then(got => { if (on) setPics(m => ({...m, ...Object.fromEntries(got)})); });
    return () => { on = false; };
  }, [id, want.join(',')]);
  const looked = async () => { setBusy(true); setError(''); const a = await lookedWalkTest(id); setBusy(false); if (!a.ok) return setError(a.error); onChanged?.(); onClose(); };
  return createPortal(<div className='fjr-veil' onMouseDown={ev => { if (ev.target === ev.currentTarget) onClose(); }}>
    <section className='fjr' role='dialog' aria-modal='true' aria-label='Camera test result'>
      <header className='fjr-head'><div>
        <span className='fjr-eye'>Camera test{t ? ' \u00b7 ' + t.day : ''}</span><h2>{t ? t.unit : 'Reading the test\u2026'}</h2>
        {t && <span className='fjr-sub'>{[t.customer, t.tech, t.finished && `${t.started} to ${t.finished}`].filter(Boolean).join(' \u00b7 ')}</span>}
      </div><button type='button' className='fjr-x' aria-label='Close' onClick={onClose}>{'\u00d7'}</button></header>
      {!t && <div className='fjr-body'><p className={error ? 'fjr-msg' : 'fjr-quiet'} role='status'>{error || 'Reading\u2026'}</p></div>}
      {t && <div className='fjr-body'>
        <div className='fjr-col'>
          <div className={'fjr-verdict' + (walkOk(t) ? '' : ' fjr-look')} role='status'><b className='fjr-big'>{walkLine(t)}</b><p>{t.site ? 'Watchful site: ' + t.site : 'COS has no Watchful site for this unit, so no alarm was tested.'}</p></div>
          <ol className='fjr-rows'>{t.cams.map(c => <li key={c.key} className={c.tone === 'good' ? '' : 'fjr-bad'}><i aria-hidden='true'>{c.tone === 'good' ? '\u2713' : '!'}</i><b>{c.name}</b><time>{c.state === 'good' ? 'good' : c.state === 'skipped' ? 'not tested' : 'not good'}</time>
            <small>{c.said}</small>{c.alarm && <small className={c.alarmState === 'none' ? 'fjr-flag' : ''}>{c.alarm}</small>}{c.note && <small>{t.tech.split(' ')[0]} wrote: {c.note}</small>}</li>)}</ol>
          {t.note && <div><h3>{t.tech.split(' ')[0]}{'\u2019'}s note</h3><div className='fjr-box fjr-note'>{t.note}</div></div>}
        </div>
        <div className='fjr-col'>
          <div><h3>Live pictures from the test</h3>{t.cams.some(c => c.photo) ? <div className='fjr-pics' style={{gridTemplateColumns: 'repeat(auto-fill,minmax(min(100%,240px),1fr))'}}>{t.cams.filter(c => c.photo).map(c => <figure className='fjr-pic' key={c.key}>
            {pics[c.photo] ? <img src={pics[c.photo]!} alt={'Live picture from ' + c.name}/> : <span>{c.photo in pics ? 'Could not load' : 'Loading\u2026'}</span>}<figcaption>{c.name}</figcaption></figure>)}</div> : <p className='fjr-quiet'>No picture came in.</p>}
            {t.folder && <a className='fjr-plain' href={t.folder} target='_blank' rel='noopener noreferrer'>Open the pictures in Drive</a>}</div>
          {error && <p className='fjr-msg' role='alert'>{error}</p>}
          {t.status === 'sent' ? <button type='button' className='fjr-gold' disabled={busy} onClick={() => void looked()}>{busy ? 'Saving\u2026' : 'I looked at it'}</button> : <p className='fjr-quiet'>You looked at this one.</p>}
        </div>
      </div>}
    </section>
  </div>, document.body);
}
