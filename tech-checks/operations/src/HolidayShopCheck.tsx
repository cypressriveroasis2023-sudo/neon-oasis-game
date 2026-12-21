import {useEffect, useRef, useState} from 'react';
import {readCamSettings} from './cameraSettings';
import {SHOP_PILOT_DEVICES, SHOP_KEYS, SHOP_LABEL, shopCheck, type ShopRead, type ShopRow} from './holidayShopEvidence';

// Inspection only. The signed-in camera reader verifies the serial and
// each page. This control never calls a writer, creates a holiday or
// claims that an alarm or a video has been delivered.
const central = (v: string | null | undefined) => v
  ? new Intl.DateTimeFormat('en-US', {timeZone:'America/Chicago', month:'short', day:'numeric',
      hour:'numeric', minute:'2-digit', second:'2-digit', timeZoneName:'short'}).format(new Date(v))
  : 'No reading';

function CameraEvidence({row, stamp, error}: {row:ShopRow; stamp?:string|null; error?:string}) {
  const result = error || !row.complete ? 'Needs review' : row.comparison === 'same' ? 'Matches reference' :
    row.comparison === 'changed' ? 'Different from reference' : row.comparison === 'unknown' ? 'Comparison unverified' : 'Settings read';
  return <article className='hcal-shop-camera'>
    <header><strong>{row.name.replace('SolarSpotter 058 ', '')}</strong>
      <span className={'hcal-shop-pill ' + (!error && row.complete && (row.comparison === 'same' || row.comparison === 'none') ? 'ok' : '')}>{result}</span></header>
    <p className='hcal-quiet'>{stamp ? central(stamp) : 'Waiting for live read'} · {row.identity ? 'Serial verified' : 'Identity unverified'}</p>
    {error && <p className='hcal-note bad' role='alert'>{error}</p>}
    <dl>
      <dt>Motion</dt><dd>{row.motion}<small>{row.motionHours}</small><small>{row.grid}</small></dd>
      <dt>Intrusion</dt><dd>{row.intrusion}<small>{row.intrusionHours}</small><small>{row.areas}</small></dd>
      <dt>Sound warning</dt><dd>{row.sound}</dd>
      <dt>Light warning</dt><dd>{row.light}</dd>
      <dt>Disarm override</dt><dd>{row.override}</dd>
    </dl>
    {row.changes.length > 0 && <p className='hcal-quiet'>Changed settings — {row.changes.join(', ')}</p>}
    {row.issues.length > 0 && <ul className='hcal-shop-issues'>{row.issues.map(s => <li key={s}>{s}</li>)}</ul>}
  </article>;
}

export default function HolidayShopCheck() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState<ShopRead>({});
  const [before, setBefore] = useState<ShopRead>();
  const [errors, setErrors] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState('');
  const [completed, setCompleted] = useState(false);
  const [now, setNow] = useState(Date.now);
  const job = useRef<AbortController|null>(null);
  useEffect(() => () => {job.current?.abort();}, []);
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, [open]);
  const rows = shopCheck(current, before, now, 'working-pilot');
  const fresh = completed && !busy && rows.every(r => r.complete) && !Object.keys(errors).length;
  const count = rows.filter(r => r.complete).length;

  const read = async () => {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    const s: ShopRead = {};
    const failed: Record<number,string> = {};
    setCompleted(false); setCurrent({}); setErrors({});
    try {
      // A single reader at a time; no background polling of the cellular router.
      for (const camera of SHOP_PILOT_DEVICES) {
        if (controller.signal.aborted) break;
        setBusy(camera.name.replace('SolarSpotter 058 ', ''));
        const r = await readCamSettings(camera.id, fetch, undefined, {keys: [...SHOP_KEYS], signal:controller.signal});
        if (controller.signal.aborted) break;
        if (r.ok) s[camera.id] = r.data;
        else failed[camera.id] = r.error;
        setCurrent({...s}); setErrors({...failed}); setNow(Date.now());
      }
      if (!controller.signal.aborted) setCompleted(true);
    } catch {
      if (!controller.signal.aborted) setErrors(prev => ({...prev, [0]:'Read interrupted. Read the three selected cameras again.'}));
    } finally {
      if (job.current === controller) {job.current = null; setBusy(''); setNow(Date.now());}
    }
  };

  return <section className='hcal-card hcal-shop' aria-label={SHOP_LABEL + ' shop verification'}>
    <header className='hcal-shop-header'>
      <div><h3>{SHOP_LABEL} · Shop verification</h3><p className='hcal-quiet'>Inspect motion, intrusion, warnings and schedules on Cameras 2, 3 and 4. Camera 1 is excluded (unverified live video).</p></div>
      <button type='button' className='hcal-shop-button' aria-expanded={open} onClick={() => {setOpen(x => !x);setNow(Date.now());}}>
        {open ? 'Hide check' : 'Open check'}
      </button>
    </header>
    {open && <>
      <div className='hcal-shop-watchful'>
        <strong>Watchful and physical alarm test</strong>
        <p>Confirm the exact shop site, linked devices, Test Mode, a fresh event video and supported audible/visible warnings on each selected camera. Watchful Test Mode does not exercise the calendar; a site-level calendar cannot target just Cameras 2–4. This screen checks camera settings only; it does not verify Watchful, send an alarm or change any settings.</p>
        <a href='https://v2.watchful.co.nz/sites?name=Solar+Spotter+058' target='_blank' rel='noreferrer'>Open Solar Spotter 058 Test</a>
      </div>
      <div className='hcal-shop-actions'>
        <button type='button' className='hcal-gold' disabled={!!busy} onClick={() => void read()}>{before ? 'Read again and compare' : 'Read Cameras 2–4'}</button>
        {busy && <button type='button' className='hcal-shop-button' onClick={() => job.current?.abort()}>Cancel read</button>}
        {!before && <button type='button' className='hcal-shop-button' disabled={!fresh} onClick={() => {setBefore(structuredClone(current));setNow(Date.now());}}>Keep as reference</button>}
      </div>
      <p role='status' className='hcal-quiet'>{busy ? 'Reading ' + busy + ' · ' + count + '/' + SHOP_PILOT_DEVICES.length + ' complete' :
        !completed ? 'Read all three selected cameras to start.' : count + '/' + SHOP_PILOT_DEVICES.length + ' selected cameras complete, current readings (Camera 1 excluded).'}</p>
      {errors[0] && <p className='hcal-note bad' role='alert'>{errors[0]}</p>}
      {before && <p className='hcal-quiet'>Reference retained in this open screen. Read again to compare each setting. This is inspection evidence only, not the server’s saved restoration plan. Matching readings alone do not prove a holiday transition.</p>}
      <div className='hcal-shop-grid'>
        {rows.map(r => <CameraEvidence key={r.id} row={r} stamp={current[r.id]?.readAt} error={errors[r.id]}/>)}
      </div>
    </>}
  </section>;
}
