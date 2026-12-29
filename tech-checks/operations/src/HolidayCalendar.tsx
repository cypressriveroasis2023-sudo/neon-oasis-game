// Holiday calendar (More > Holiday calendar). James Martin, 20 Dec 2026: "I want to build an area with a calendar where
// we can set holidays through out the year". He chose: in the COS calendar, the full Christmas process for every
// holiday, form email 3 weeks before with a reminder 1 week before, and customer emails only after his OK.
// Desk: the month on the left, the holiday on the right. Phone: the month, then the holiday below it.
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import './holidayCalendar.css';
import {approveHoliday, cancelHoliday, checkHolidayNow, holidayDetail, listHolidays, practiceStep, prepareHoliday, putBackSite, saveHoliday, setHolidayCameras, startPractice, testHoliday} from './holidayCal';
import {addDays, byText, canPutBack, choiceWords, dayWords, defaultsFor, formProblem, lateAdd, centralWords, checkWords, monthGrid, monthWords, moveMonth, nextHoliday, phaseOf, practiceRows, timeWords, usHolidays, windowDays, COVER_GROUPS, coverRows, coverWhy, type CoverGroup, type Holiday, type HolidayDetail, type HolidayCoverage} from './holidayCalModel';

type Props = {owner: boolean};
function CoverageSite({c}:{c:HolidayCoverage}) {
  const verified=c.targets.filter(t=>t.state==='verified').length;
  const restored=c.targets.filter(t=>t.state==='restored').length;
  const good=c.complete && c.targets.length>0 && verified===c.targets.length && !c.unknown.length && !c.manual.length;
  const back=c.complete && c.targets.length>0 && restored===c.targets.length && !c.unknown.length && !c.manual.length;
  return <div className={'hcal-evidence '+(good||back?'good':'warn')}>
    <strong>{good?'✓ CAMERAS CHANGED & VERIFIED':back?'✓ NORMAL SCHEDULE RESTORED':c.phase==='future'?'SCHEDULED · NOT STARTED':'VERIFICATION INCOMPLETE'}</strong>
    <b>{verified} of {c.targets.length} known channels verified matching</b>
    {c.window && <span>Approved window: {timeWords(c.window.start)} to {timeWords(c.window.end)} CT</span>}
    <strong>{c.watchful.matched?'✓ MATCHES WATCHFUL HOLIDAY WINDOW':'WATCHFUL MATCH NOT VERIFIED'}</strong>
    <span>{c.watchful.at?'Watchful read: '+centralWords(c.watchful.at):c.watchful.reason}</span>
    {!c.complete&&<span>Some evidence sources did not answer; completion cannot be confirmed.</span>}
    {c.targets.map(t=><div className="hcal-target" key={t.key}><b>{t.name}</b><span>{t.state==='verified'?'✓ Verified matching':t.state==='restored'?'✓ Restored':t.state==='pending'?'Pending':'Needs attention'} · {t.reason}</span>{t.verified_at&&<small>Camera readback: {centralWords(t.verified_at)} CT</small>}{t.restored_at&&<small>Restoration readback: {centralWords(t.restored_at)} CT</small>}</div>)}
    {c.unknown.map((u,i)=><div className="hcal-target" key={u.unit+i}><b>{u.unit}</b><span>{u.reason}</span></div>)}
    {c.manual.map(u=><div className="hcal-target" key={u}><b>{u}</b><span>IT sets by hand. Camera-side readback not verified here.</span></div>)}
    <small>Saved schedule readback only, not a live video or playback check.</small>
  </div>;
}
/** Five count tiles; each opens every camera in that group across all sites. Problems open first. */
function CoverTiles({sites,totals}:{sites:import('./holidayCalModel').HolidaySite[]; totals:import('./holidayCalModel').HolidayCoverageTotals}) {
  const rows=useMemo(()=>coverRows(sites),[sites]);
  const [open,setOpen]=useState<CoverGroup|null>(()=>rows.attention.length?'attention':null);
  const [all,setAll]=useState(false);
  const count=(k:CoverGroup)=>k==='hand'?rows.hand.length:k==='attention'?totals.attention:k==='verified'?totals.verified:k==='pending'?totals.pending:totals.restored;
  const list=open?rows[open]:[];
  const label=open?COVER_GROUPS.find(g=>g.key===open)!.label:'';
  return <>
    <div className="hcal-tiles hcal-cover-tiles" role="group" aria-label="Schedule counts">
      {COVER_GROUPS.map(g=><button type="button" key={g.key} className={g.key==='attention'&&count(g.key)?'gold':''} aria-pressed={open===g.key}
        onClick={()=>{setOpen(open===g.key?null:g.key);setAll(false);}}><b>{count(g.key)}</b><span>{g.label}</span></button>)}
    </div>
    {open ? <div className="hcal-cover-list">
      <b>{label} · {list.length} {list.length===1?'camera':'cameras'}</b>
      {list.length ? <ul aria-label={label}>{(all?list:list.slice(0,40)).map(r=><li key={r.key}>
        <strong>{r.name}</strong><span>{r.site}</span><small>{r.reason}{r.at?' · '+centralWords(r.at)+' CT':''}</small></li>)}</ul>
        : <span>No cameras in this group.</span>}
      {!all && list.length>40 && <button type="button" className="hcal-cover-more" onClick={()=>setAll(true)}>Show all {list.length}</button>}
    </div> : <small>Tap a count to see every camera in it.</small>}
  </>;
}
type Form = {label?: string; name: string; holiday_date: string; start_local: string; end_local: string; send_on: string; reminder_on: string; answer_by: string; channel: 'text' | 'email'};
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const local16 = (v: string) => v.slice(0, 16);

const clockWords = (ms: number) => Number.isFinite(ms) && ms > 0 ? new Date(ms).toLocaleTimeString('en-US', {timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', second: '2-digit'}) : '';
export default function HolidayCalendar({owner}: Props) {
  const [list, setList] = useState<Holiday[] | null>(null);
  const [today, setToday] = useState(() => new Date().toISOString().slice(0, 10));
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [picked, setPicked] = useState<string | null>(null);
  const [detail, setDetail] = useState<HolidayDetail | null>(null);
  const [poll, setPoll] = useState(0);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{text: string; bad?: boolean} | null>(null);
  const [arm, setArm] = useState('');
  const [find, setFind] = useState('');
  const gen = useRef(0);
  const cardBox = useRef<HTMLDivElement | null>(null);
  /** On a phone the holiday sits below the month: bring it into view when a practice is opened. */
  const showCard = () => setTimeout(() => cardBox.current?.scrollIntoView({behavior: 'smooth', block: 'start'}), 60);
  // Practice progress, shown right under the practice buttons (James, 24 Dec 2026: "there is no pending bar or anything
  // i can see if its working"): what the last press did, and a moving bar while COS waits for Watchful and the cameras.
  const [pstat, setPstat] = useState<{text: string; bad?: boolean; at: number} | null>(null);
  const [watchTill, setWatchTill] = useState(0);
  const [readAt, setReadAt] = useState(0);
  const said = useRef('');   // what the server said about an approve (texts waiting for 8 AM, the rest going with the next run)

  const load = useCallback(async (keep?: string | null) => {
    const g = ++gen.current;
    const r = await listHolidays();
    if (g !== gen.current) return;
    if (!r.ok) { setNote({text: r.error, bad: true}); setList(l => l ?? []); return; }
    setList(r.data.holidays); setToday(r.data.today);
    const want = keep ?? picked;
    const next = want && r.data.holidays.some(h => h.label === want) ? want : r.data.holidays.find(h => h.holiday_date >= r.data.today && h.status !== 'cancelled')?.label ?? null;
    setPicked(next);
  }, [picked]);
  useEffect(() => { void load(); /* first read only */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!picked) { setDetail(null); return; }
    let live = true;
    void holidayDetail(picked).then(r => { if (live) { setDetail(r.ok ? r.data : null); if (r.ok) setReadAt(Date.now()); } });
    return () => { live = false; };
  }, [picked, list, poll]);
  // While a check or a put-back runs, read the results again every 8 seconds.
  const checking = !!detail?.check?.pending || Object.values(detail?.putbacks ?? {}).some(p => p.pending);
  useEffect(() => {
    if (!checking) return;
    const t = setTimeout(() => setPoll(n => n + 1), 8000);
    return () => clearTimeout(t);
  }, [checking, poll]);

  const holidays = list ?? [];
  // A practice is not a holiday: it never blocks a date and is not drawn on the month.
  const real = useMemo(() => holidays.filter(h => !h.practice), [holidays]);
  const problem = form ? formProblem(form, real, today) : null;
  const sel = holidays.find(h => h.label === picked) ?? null;
  const practising = !!sel?.practice && sel.status === 'approved';
  useEffect(() => {
    if (!practising) return;
    // Right after a press the answers are seconds away: read every 5 seconds for a minute and a half, then every 15.
    const t = setTimeout(() => { void load(picked); setPoll(n => n + 1); }, Date.now() < watchTill ? 5000 : 15000);
    return () => clearTimeout(t);
  }, [practising, poll, list, picked, load, watchTill]);
  const watching = practising && Date.now() < watchTill;
  const pressed = async (key: 'approve' | 'step', call: () => Promise<{ok: boolean; error?: string; data?: {note?: unknown; already?: unknown}}>, fallback: string) => {
    setPstat(null);
    await run(key, async () => {
      const r = await call();
      const words = r.ok && typeof r.data?.note === 'string' ? r.data.note : '';
      said.current = words;
      setPstat(r.ok ? {text: words || fallback, at: Date.now()} : {text: r.error ?? 'That did not work.', bad: true, at: Date.now()});
      if (r.ok) { setWatchTill(r.data?.already === true ? 0 : Date.now() + 90000); setPoll(n => n + 1); }
      return r;
    }, () => said.current || fallback);
  };
  const byDay = useMemo(() => {
    const m = new Map<string, {h: Holiday; main: boolean}[]>();
    for (const h of real) if (h.status !== 'cancelled') for (const d of windowDays(h)) m.set(d, [...(m.get(d) ?? []), {h, main: d === h.holiday_date}]);
    return m;
  }, [real]);
  const upcoming = holidays.filter(h => h.end_local.slice(0, 10) >= today && h.status !== 'cancelled' && !(h.practice && h.status === 'done'));
  const openPractice = holidays.find(h => h.practice && h.status !== 'cancelled' && h.status !== 'done') ?? null;
  // A US holiday is offered only when it could be saved: far enough out and not on another holiday's days.
  const canAdd = (s: {name: string; date: string}) => formProblem({name: s.name, holiday_date: s.date, ...defaultsFor(s.date, today)}, real, today) === null;
  const suggestions = usHolidays(+today.slice(0, 4)).concat(usHolidays(+today.slice(0, 4) + 1))
    .filter(s => s.date <= addDays(today, 400) && canAdd(s)).slice(0, 4);

  const run = async (key: string, f: () => Promise<{ok: boolean; error?: string}>, done: string | (() => string)) => {
    setBusy(key); setNote(null); setArm('');
    const r = await f();
    setBusy('');
    setNote(r.ok ? {text: typeof done === 'string' ? done : done()} : {text: r.error ?? 'That did not work.', bad: true});
    await load(picked);
  };
  const beginPractice = async () => {
    if (openPractice) { setForm(null); setPicked(openPractice.label); setNote(null); showCard(); return; }
    setBusy('practice'); setNote(null); setArm(''); setForm(null);
    const r = await startPractice();
    setBusy('');
    if (!r.ok) { setNote({text: r.error, bad: true}); await load(picked); return; }
    setNote({text: 'The practice is ready. Nothing has been sent. Press Start the practice when you want the text.'});
    await load(r.data.label);
    showCard();
  };
  const openNew = (date?: string, name?: string) => {
    const day = date ?? nextHoliday('Memorial Day', today) ?? addDays(today, 30);
    const d = defaultsFor(day, today);
    setForm({name: name ?? '', holiday_date: day, ...d, channel: 'text'}); setNote(null);   // James, 23 Dec 2026: text blasts instead of emails for the holidays
  };
  const openEdit = (h: Holiday) => setForm({label: h.label, name: h.name, holiday_date: h.holiday_date, start_local: h.start_local, end_local: h.end_local, send_on: h.send_on, reminder_on: h.reminder_on, answer_by: h.answer_by, channel: byText(h) ? 'text' : 'email'});
  const setDay = (day: string) => setForm(f => f && {...f, holiday_date: day, ...(/^\d{4}-\d{2}-\d{2}$/.test(day) ? defaultsFor(day, today) : {})});
  const save = async () => {
    if (!form) return;
    setBusy('save'); setNote(null);
    const r = await saveHoliday({...form, start_local: local16(form.start_local) + ':00', end_local: local16(form.end_local) + ':00'});
    setBusy('');
    if (!r.ok) { setNote({text: r.error, bad: true}); return; }
    setForm(null); setNote({text: form.label ? 'Saved.' : `${form.name} is on the calendar. COS builds its ${form.channel === 'text' ? 'site' : 'email'} list ${dayWords(addDays(form.send_on, -2))} and asks for your OK.`});
    setMonth(form.holiday_date.slice(0, 7));
    await load(r.data.label);
  };

  const phase = sel ? phaseOf(sel, today) : null;
  const sites = (detail?.holiday.label === sel?.label ? detail?.sites : null) ?? [];
  const cams = detail?.holiday.label === sel?.label ? detail?.cameras : undefined;
  const coverage = detail?.holiday.label === sel?.label ? detail?.coverage : undefined;
  const check = detail?.holiday.label === sel?.label ? detail?.check ?? null : null;
  const problems = check && !check.pending ? sites.filter(s => check.sites[s.site]?.mark === 'bad' || check.sites[s.site]?.mark === 'warn') : [];
  const live = sel && sel.status !== 'cancelled' && sel.status !== 'done';
  // Christmas / New Year with its camera jobs off still needs James: say so on the card.
  const shownPhase = sel?.legacy && cams && !cams.on ? {word: 'Needs your OK', tone: 'gold' as const, next: 'Camera changes are off. Press Check now, then Turn on camera changes.'} : phase;
  const checkNow = () => void run('check', async () => { const r = await checkHolidayNow(sel!.label); if (r.ok) setPoll(n => n + 1); return r; }, 'Checking now. Results show below in a minute or two. Nothing is changed.');
  const putbacks = detail?.holiday.label === sel?.label ? detail?.putbacks ?? {} : {};
  /** The newer of the site's Check now reading and its put-back decides its dot. */
  const markOf = (site: string) => { const p = putbacks[site], c = check && !check.pending ? check.sites[site] : undefined;
    return p && (!c || !check || p.at >= check.at) ? (p.pending ? undefined : p.mark) : c?.mark; };
  const putBack = (site: string) => void run('pb', async () => { const r = await putBackSite(sel!.label, site); if (r.ok) setPoll(n => n + 1); return r; },
    `${site} is going back to normal now. What the cameras and Watchful answer shows on the site in a minute.`);
  const shown = sites.filter(s => !find.trim() || (s.site + ' ' + s.units.join(' ') + ' ' + s.contacts.join(' ')).toLowerCase().includes(find.trim().toLowerCase()));

  return <section className='hcal' aria-label='Holiday calendar'>
    <div className='hcal-top'>
      <div className='hcal-month-nav'>
        <button type='button' aria-label='Previous month' onClick={() => setMonth(m => moveMonth(m, -1))}>‹</button>
        <strong>{monthWords(month)}</strong>
        <button type='button' aria-label='Next month' onClick={() => setMonth(m => moveMonth(m, 1))}>›</button>
        <button type='button' className='hcal-today' onClick={() => setMonth(today.slice(0, 7))}>Today</button>
      </div>
      {owner && <div className='hcal-top-actions'>
        <button type='button' className='hcal-try' disabled={!!busy} onClick={() => void beginPractice()}>{busy === 'practice' ? 'Setting up…' : openPractice ? 'Open the practice' : 'Run a practice'}</button>
        <button type='button' className='hcal-gold' onClick={() => openNew()}>+ Add a holiday</button>
      </div>}
    </div>
    {note && <p className={'hcal-note' + (note.bad ? ' bad' : '')} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}

    <div className='hcal-body'>
      <div className='hcal-left'>
        <div className='hcal-grid' role='grid' aria-label={monthWords(month)}>
          {DOW.map((d, i) => <span key={'h' + i} className='hcal-dow' aria-hidden='true'>{d}</span>)}
          {monthGrid(month).map(day => {
            const on = byDay.get(day) ?? [];
            const main = on.find(x => x.main);
            return <button type='button' role='gridcell' key={day} aria-label={dayWords(day) + (on.length ? ' · ' + on.map(x => x.h.name).join(', ') : '')}
              className={'hcal-day' + (day.slice(0, 7) !== month ? ' out' : '') + (day === today ? ' now' : '') + (on.length ? ' win' : '') + (main ? ' main' : '') + (on.some(x => x.h.label === picked) ? ' sel' : '')}
              onClick={() => { if (on.length) setPicked(on[0].h.label); else if (owner && day > today) openNew(day); }}>
              <b>{+day.slice(8, 10)}</b>{main && <i>{main.h.name}</i>}
            </button>;
          })}
        </div>
        <h3 className='hcal-h3'>Coming up</h3>
        {list === null ? <p className='hcal-quiet' role='status'>Loading holidays…</p> : !upcoming.length ? <p className='hcal-quiet'>No holidays on the calendar yet.</p> :
          <ul className='hcal-list'>{upcoming.map(h => { const p = phaseOf(h, today); return <li key={h.label}>
            <button type='button' className={h.label === picked ? 'on' : ''} onClick={() => { setPicked(h.label); setMonth(h.holiday_date.slice(0, 7)); }}>
              <span className='hcal-date'><b>{+h.holiday_date.slice(8, 10)}</b><small>{monthWords(h.holiday_date).slice(0, 3)}</small></span>
              <span className='hcal-what'><strong>{h.name}</strong><small>{p.next}</small></span>
              <span className={'hcal-chip ' + p.tone}>{p.word}</span>
            </button></li>; })}</ul>}
        {owner && suggestions.length > 0 && <div className='hcal-suggest'><span>Add next:</span>{suggestions.map(s => <button type='button' key={s.name + s.date} onClick={() => openNew(s.date, s.name)}>{s.name} · {dayWords(s.date)}</button>)}</div>}
      </div>

      <div className='hcal-right' ref={cardBox}>
        {form ? <form className='hcal-card hcal-form' aria-label={form.label ? 'Change holiday' : 'Add a holiday'} onSubmit={e => { e.preventDefault(); void save(); }}>
          <h3>{form.label ? 'Change ' + form.name : 'Add a holiday'}</h3>
          <label><span>Holiday</span><input value={form.name} maxLength={60} placeholder='Memorial Day' onChange={e => setForm({...form, name: e.target.value})} required/></label>
          {!form.label && <div className='hcal-picks'>{usHolidays(+today.slice(0, 4)).concat(usHolidays(+today.slice(0, 4) + 1)).filter(s => s.date > today && canAdd(s)).map(s =>
            <button type='button' key={s.name + s.date} className={form.name === s.name && form.holiday_date === s.date ? 'on' : ''} onClick={() => setForm({...form, name: s.name, holiday_date: s.date, ...defaultsFor(s.date, today)})}>{s.name}<small>{dayWords(s.date)}</small></button>)}</div>}
          <label><span>Date</span><input type='date' value={form.holiday_date} min={today} onChange={e => setDay(e.target.value)} required/></label>
          <fieldset className='hcal-times'><legend>If a site is closed, monitoring runs 24 hours</legend>
            <label><span>From</span><input type='datetime-local' value={local16(form.start_local)} onChange={e => setForm({...form, start_local: e.target.value})} required/></label>
            <label><span>Until</span><input type='datetime-local' value={local16(form.end_local)} onChange={e => setForm({...form, end_local: e.target.value})} required/></label>
          </fieldset>
          <fieldset className='hcal-channel'><legend>Ask customers by</legend>
            <label><input type='radio' name='hcal-channel' checked={form.channel === 'text'} onChange={() => setForm({...form, channel: 'text'})}/><span>Text message</span></label>
            <label><input type='radio' name='hcal-channel' checked={form.channel === 'email'} onChange={() => setForm({...form, channel: 'email'})}/><span>Email</span></label>
            <p className='hcal-quiet'>{form.channel === 'text' ? 'Each site’s cell numbers on file (Watchful and the Stages call list) get a text with the site’s own link. A site with no cell number gets the email instead. Texts go out 8 AM to 9 PM Central.' : 'Each site’s contacts get the form by email, as before.'}</p>
          </fieldset>
          <fieldset><legend>{form.channel === 'text' ? 'Customer texts (only after you approve)' : 'Customer emails (only after you approve)'}</legend>
            <label><span>{form.channel === 'text' ? 'Form text' : 'Form email'}</span><input type='date' value={form.send_on} min={today} onChange={e => setForm({...form, send_on: e.target.value})} required/></label>
            <label><span>Reminder</span><input type='date' value={form.reminder_on} min={form.send_on} onChange={e => setForm({...form, reminder_on: e.target.value})} required/></label>
            <label><span>Last day to answer</span><input type='date' value={form.answer_by} min={form.reminder_on} onChange={e => setForm({...form, answer_by: e.target.value})} required/></label>
          </fieldset>
          <p className='hcal-quiet'>Customers can pick No change, Closed for these hours, or their own closing and back-to-work times. Every answer is set in Watchful and on the cameras by itself.</p>
          {problem ? <p className='hcal-warn' role='alert'>{problem}</p> : lateAdd(form, today) ? <p className='hcal-warn soft'>This is less than 3 weeks away, so the form {form.channel === 'text' ? 'text' : 'email'} goes the day you approve.</p> : null}
          <div className='hcal-actions'><button type='submit' className='hcal-gold' disabled={busy === 'save' || !!problem}>{busy === 'save' ? 'Saving…' : 'Save'}</button><button type='button' onClick={() => setForm(null)}>Cancel</button></div>
        </form>

        : !sel ? <div className='hcal-card hcal-empty'><h3>Holidays through the year</h3><p>Pick a holiday on the calendar{owner ? ', or press Add a holiday' : ''}. For each one COS texts or emails your customers, sets each answer in Watchful and switches the cameras on and back by itself.</p></div>

        : <div className='hcal-card' aria-label={sel.name}>
          <div className='hcal-head'>
            <div><small>{dayWords(sel.holiday_date)}</small><h3>{sel.name}</h3></div>
            <span className={'hcal-chip ' + shownPhase!.tone}>{shownPhase!.word}</span>
          </div>
          <p className='hcal-next'>{shownPhase!.next}</p>
          {sel.practice && <div className='hcal-practice' role='note' aria-label='Practice run'>
            <b>Practice run</b>
            <span>Site: {sites[0]?.site ?? 'the Cameras Onsite test site'}{sites[0]?.units.length ? ` · Unit: ${sites[0].units.join(', ')}` : ''}</span>
            <span>The text goes to your phone only and every email to you only. The Watchful entry and the camera changes are real, on the lab unit and its test site. No customer is contacted.</span>
            <span>While it runs the lab unit is armed, so movement in front of it alarms to the operators like any armed hour.</span>
          </div>}
          {sel.practice ? <ol className='hcal-plist' aria-label='Practice steps'>{practiceRows(sel, sites[0] ?? null).map(r =>
            <li key={r.what} className={r.state}><i aria-hidden='true'/><div><b>{r.what}</b><span>{r.note}</span></div><em>{r.state === 'done' ? 'Done' : r.state === 'now' ? 'Now' : 'Next'}</em></li>)}</ol>
          : <ol className='hcal-steps'>
            <li className={sel.sent_at ? 'done' : ''}><b>{byText(sel) ? 'Form text' : 'Form email'}</b><span>{dayWords(sel.send_on)}{sel.sent_at ? ' · sent' : ''}</span></li>
            <li className={sel.reminded_at ? 'done' : ''}><b>Reminder</b><span>{dayWords(sel.reminder_on)}{sel.reminded_at ? ' · sent' : ''}</span></li>
            <li className={today > sel.answer_by ? 'done' : ''}><b>Last day to answer</b><span>{dayWords(sel.answer_by)}</span></li>
            <li className={sel.apply_report_at ? 'done' : ''}><b>24-hour monitoring</b><span>{timeWords(sel.start_local)} to {timeWords(sel.end_local)}</span></li>
          </ol>}
          {owner && sel.practice && sel.status !== 'done' && sel.status !== 'cancelled' && <div className='hcal-actions'>
            {sel.status !== 'approved' && <button type='button' className='hcal-gold' disabled={!!busy}
              onClick={() => arm === 'approve' ? void pressed('approve', () => approveHoliday(sel.label), 'The practice has started.') : setArm('approve')}>
              {busy === 'approve' ? 'Starting…' : arm === 'approve' ? 'Tap again to text my phone' : 'Start the practice'}</button>}
            {sel.status === 'approved' && <button type='button' className='hcal-gold' disabled={!!busy}
              onClick={() => void pressed('step', () => practiceStep(sel.label), 'Done.')}>
              {busy === 'step' ? 'Running…' : 'Run the next step now'}</button>}
            {sel.status !== 'approved' && <button type='button' className='hcal-danger' disabled={!!busy}
              onClick={() => arm === 'cancel' ? void run('cancel', () => cancelHoliday(sel.label), 'The practice is cancelled. Nothing was sent.') : setArm('cancel')}>{arm === 'cancel' ? 'Tap again to cancel it' : 'Cancel practice'}</button>}
            {sel.status === 'approved' && <p className='hcal-quiet'>COS also runs these steps by itself every 15 minutes. The cameras switch only when their time comes, whatever you press.</p>}
          </div>}
          {owner && sel.practice && sel.status !== 'cancelled' && (busy === 'step' || busy === 'approve' || pstat || practising) && <div className='hcal-prog' role='status' aria-live='polite' aria-label='Practice progress'
            data-state={busy === 'step' || busy === 'approve' ? 'running' : watching ? 'waiting' : pstat?.bad ? 'bad' : 'idle'}>
            {(busy === 'step' || busy === 'approve' || watching) && <span className='hcal-bar' aria-hidden='true'><i/></span>}
            {busy === 'step' ? <b>Running the step now. This can take up to 20 seconds.</b>
              : busy === 'approve' ? <b>Starting the practice and texting your phone.</b>
              : pstat ? <b>{pstat.text}</b> : null}
            {!busy && watching && <span>Waiting for Watchful and the cameras to answer. This screen reads again every 5 seconds.</span>}
            {!busy && pstat && !pstat.bad && !watching && practising && <span>No answer is being waited for. The list above is current.</span>}
            <small>{pstat && !busy ? `You pressed at ${clockWords(pstat.at)}. ` : ''}{sel.last_tick_at ? `COS last ran its steps at ${clockWords(Date.parse(sel.last_tick_at))}. ` : ''}{readAt ? `Screen last read at ${clockWords(readAt)}.` : ''}</small>
          </div>}
          {owner && !sel.legacy && !sel.practice && <div className='hcal-actions'>
            {(sel.status === 'planned' || sel.status === 'ready') && <button type='button' className='hcal-gold' disabled={!!busy}
              onClick={() => arm === 'approve' ? void run('approve', async () => { const r = await approveHoliday(sel.label); said.current = r.ok && typeof r.data.note === 'string' ? r.data.note : ''; return r; },
                () => said.current ? `Approved. ${said.current}` : today >= sel.send_on ? `Approved. The form ${byText(sel) ? 'texts' : 'emails'} are going out now.` : `Approved. The form ${byText(sel) ? 'texts' : 'emails'} go out ${dayWords(sel.send_on)}.`) : setArm('approve')}>
              {busy === 'approve' ? 'Sending…' : arm === 'approve' ? (today >= sel.send_on ? `Tap again to ${byText(sel) ? 'text' : 'email'} ${sel.counts?.sites || 'the'} sites now` : `Tap again to approve for ${dayWords(sel.send_on)}`) : 'Approve and send'}</button>}
            {(sel.status === 'planned' || sel.status === 'ready') && !sel.prepared_at && <button type='button' disabled={!!busy} onClick={() => void run('prepare', () => prepareHoliday(sel.label), 'Site list built from the last holiday.')}>{busy === 'prepare' ? 'Building…' : byText(sel) ? 'Build the site list now' : 'Build the email list now'}</button>}
            {sel.status !== 'done' && sel.status !== 'cancelled' && <button type='button' disabled={!!busy} onClick={() => void run('test', () => testHoliday(sel.label), byText(sel) ? 'A test text is on its way to your phone. Its link saves nothing.' : 'A test email is in your inbox.')}>{busy === 'test' ? 'Sending…' : byText(sel) ? 'Send me a test text' : 'Send me a test email'}</button>}
            {(sel.status === 'planned' || sel.status === 'ready') && <button type='button' disabled={!!busy} onClick={() => openEdit(sel)}>Change dates</button>}
            {(sel.status === 'planned' || sel.status === 'ready') && <button type='button' className='hcal-danger' disabled={!!busy}
              onClick={() => arm === 'cancel' ? void run('cancel', () => cancelHoliday(sel.label), `${sel.name} is cancelled. Nothing was sent.`) : setArm('cancel')}>{arm === 'cancel' ? 'Tap again to cancel it' : 'Cancel holiday'}</button>}
          </div>}
          {live && cams && <div className={'hcal-cams' + (cams.on ? ' on' : '')} aria-label='Camera changes'>
            <div className='hcal-cams-head'>
              <div><h4>Camera changes</h4>
                <p>{cams.on ? 'On: COS switches each site at the times below and puts it back by itself.' : cams.some ? 'Partly on. Turn it on again, or stop it.' : 'Off: nothing on the cameras will change until this is on.'}</p></div>
              <span className={'hcal-chip ' + (cams.on ? 'green' : cams.some ? 'gold' : 'grey')}>{cams.on ? 'On' : cams.some ? 'Partly on' : 'Off'}</span>
            </div>
            <ul className='hcal-switches'>{cams.switches.map(w => <li key={w.what}><b>{w.what}</b><span>{w.when}</span><small>{w.retry}</small></li>)}</ul>
            <div className='hcal-actions'>
              <button type='button' className='hcal-gold' disabled={!!busy || checking} onClick={checkNow}>{busy === 'check' || checking ? 'Checking…' : 'Check now'}</button>
              {owner && !cams.on && <button type='button' className='hcal-go' disabled={!!busy}
                onClick={() => arm === 'cams-on' ? void run('cams', () => setHolidayCameras(sel.label, true), 'Camera changes are on. COS switches each site at its time and puts it back by itself.') : setArm('cams-on')}>
                {busy === 'cams' ? 'Turning on…' : arm === 'cams-on' ? 'Tap again to turn on' : 'Turn on camera changes'}</button>}
              {owner && cams.some && <button type='button' className='hcal-danger' disabled={!!busy}
                onClick={() => arm === 'cams-off' ? void run('cams', () => setHolidayCameras(sel.label, false), 'Camera changes are off. Nothing more will switch.') : setArm('cams-off')}>
                {busy === 'cams' ? 'Stopping…' : arm === 'cams-off' ? 'Tap again to stop' : 'Stop camera changes'}</button>}
            </div>
            <p className='hcal-quiet'>Check now reads every camera and Watchful site without changing anything{check ? '' : ', then shows each site below'}. Watchful entries for answered sites are kept up to date every 15 minutes.</p>
          </div>}
          {live && check && <div className={'hcal-check' + (check.pending ? ' pending' : problems.length ? ' bad' : ' ok')} role='status' aria-label='Check results'>
            <b>{check.pending ? 'Checking…' : `Checked ${centralWords(check.at)}`}</b>
            <span>{checkWords(check)}</span>
            {!check.pending && problems.length > 0 && <ul className='hcal-problems'>{problems.map(s => <li key={s.site}><strong>{s.site}</strong>
              {check.sites[s.site].lines.filter(l => !l.startsWith('✅')).map(l => <span key={l}>{l}</span>)}</li>)}</ul>}
            {!check.pending && check.other.length > 0 && <ul className='hcal-problems'><li><strong>Not on any site's list</strong>{check.other.map(l => <span key={l}>{l}</span>)}</li></ul>}
          </div>}
          {coverage ? <div className="hcal-evidence hcal-coverage">
            <strong>HOLIDAY SCHEDULE VERIFICATION</strong>
            <b>{coverage.verified} of {coverage.expected} known target channels verified matching</b>
            <CoverTiles key={sel.label} sites={sites} totals={coverage}/>
            <small>{coverage.verified} + {coverage.attention} + {coverage.pending} + {coverage.restored} = {coverage.expected} known channels. Restoration is separate from active matching.</small>
            <span>{coverage.sitesComplete} sites complete · {coverage.sitesNotComplete} sites not confirmed complete</span>
            {!!(coverage.unknownUnits||coverage.manualUnits||!coverage.source_complete)&&<b className="hcal-evidence-warn">{coverage.unknownUnits} units with unknown/held roster · {coverage.manualUnits} manual units. {coverage.source_complete?'Full coverage not yet confirmed.':'Read incomplete; totals may be partial.'}</b>}
            {sites.filter(s=>s.coverage && (!s.coverage.complete || s.coverage.unknown.length || s.coverage.manual.length || s.coverage.targets.some(t=>t.state==='attention'))).map(s=>{const why=coverWhy(s.coverage!);return <button type="button" className={'hcal-cover-link'+(why.red?' red':'')} key={s.site} onClick={()=>{setFind(s.site);requestAnimationFrame(()=>{const e=document.getElementById('hcal-site-'+sites.indexOf(s));if(e instanceof HTMLDetailsElement){e.open=true;e.scrollIntoView({block:'nearest'});}});}}>{s.site} · {why.words}</button>;})}
            <small>These are saved schedule confirmations, not live video or recording health.</small>
          </div> : live && <div className="hcal-evidence warn"><strong>HOLIDAY SCHEDULE VERIFICATION NOT AVAILABLE</strong><span>Current response has no exact channel evidence; aggregate counts alone cannot confirm completion.</span></div>}
          {sel.counts && <div className='hcal-tiles'>
            <div><b>{sel.counts.sites}</b><span>Sites</span></div>
            <div><b>{sel.counts.answered}</b><span>Answered</span></div>
            <div className='red'><b>{sel.counts.closed}</b><span>Closed</span></div>
            <div><b>{sel.counts.normal}</b><span>No change</span></div>
            <div><b>{sel.counts.own_times}</b><span>Own times</span></div>
            <div className={sel.counts.waiting ? 'gold' : ''}><b>{sel.counts.waiting}</b><span>Waiting</span></div>
          </div>}
          {sites.length > 0 && <>
            <div className='hcal-sites-head'><h4>Sites</h4><input type='search' placeholder='Find a site, unit or contact' value={find} onChange={e => setFind(e.target.value)} aria-label='Find a site'/></div>
            <ul className='hcal-sites'>{shown.map(s => <li key={s.site} className={'st-' + choiceWords(s).toLowerCase().replace(/\s+/g, '-')}>
              <details id={'hcal-site-'+sites.indexOf(s)}><summary>{(() => { const c=s.coverage; const m=c ? (c.complete && c.targets.length>0 && !c.unknown.length && !c.manual.length && c.targets.every(t=>t.state==='verified'||t.state==='restored') ? 'ok' : c.phase==='future' ? 'later' : 'warn') : markOf(s.site); return m && <i className={'hcal-mark ' + m} aria-label={m === 'bad' ? 'Problem' : m === 'warn' ? 'Watch' : m === 'ok' ? 'Good' : m === 'later' ? 'At its own time or by hand' : 'Nothing to do'}/>; })()}<strong>{s.site}</strong><span className='hcal-ans'>{putbacks[s.site] ? 'Put back' : choiceWords(s)}</span></summary>
                <div className='hcal-site-more'>
                  {s.answer && <p><b>Answer:</b> {s.answer.text}{s.answer.by ? ` · ${s.answer.by}` : ''}</p>}
                  {s.own?.start && <p><b>Their times:</b> {timeWords(s.own.start)} to {timeWords(s.own.end!)}</p>}
                  {s.units.length > 0 && <p><b>Units:</b> {s.units.join(', ')}</p>}
                  {typeof s.texted === 'number' && s.texted > 0 && <p><b>Texted:</b> {s.texted} {s.texted === 1 ? 'person' : 'people'} on this site{'\u2019'}s phone list</p>}
                  {s.contacts.length > 0 && <p><b>Emails:</b> {s.contacts.join(', ')}</p>}
                  {s.watchful && <p><b>Watchful:</b> {s.watchful.action.replace(/_/g, ' ')}</p>}
                  {s.coverage ? <CoverageSite c={s.coverage}/> : s.cameras && <p><b>Saved plan rows:</b> {s.cameras.on} of {s.cameras.total} marked applied · {s.cameras.back} marked restored (exact window match unverified)</p>}
                  {s.note && <p className='hcal-quiet'>{s.note}</p>}
                  {check && !check.pending && check.sites[s.site] && <div className='hcal-site-check'><b>Check {centralWords(check.at)}</b>{check.sites[s.site].lines.map(l => <span key={l}>{l}</span>)}</div>}
                  {putbacks[s.site] && <div className='hcal-site-check hcal-putback' role='status'><b>Put back to normal {centralWords(putbacks[s.site].at)} · {putbacks[s.site].by}</b>
                    {putbacks[s.site].pending ? <span>Putting the cameras and Watchful back to normal…</span> : putbacks[s.site].lines.map(l => <span key={l}>{l}</span>)}</div>}
                  {sel.status !== 'cancelled' && (canPutBack(s, sel, today) || (putbacks[s.site] && !putbacks[s.site].pending && (putbacks[s.site].mark === 'warn' || putbacks[s.site].mark === 'bad') && today <= sel.end_local.slice(0, 10))) && <div className='hcal-actions'>
                    <button type='button' className='hcal-danger' disabled={!!busy}
                      onClick={() => arm === 'pb:' + s.site ? putBack(s.site) : setArm('pb:' + s.site)}>
                      {busy === 'pb' ? 'Putting back…' : arm === 'pb:' + s.site ? 'Tap again to put it back now' : putbacks[s.site] ? 'Put back again' : 'Put back to normal now'}</button>
                    {arm === 'pb:' + s.site && <p className='hcal-warn soft'>For a customer who is open after all: this site's cameras go back to their normal schedule now and its Watchful holiday event is removed, for the rest of this holiday.</p>}
                  </div>}
                </div></details></li>)}</ul>
          </>}
          {sites.length === 0 && !sel.legacy && <p className='hcal-quiet'>{sel.prepared_at ? 'No sites on the list.' : `The site list is built from the last holiday's sites ${dayWords(addDays(sel.send_on, -2))}, leaving out anyone who asked off.`}</p>}
        </div>}
      </div>
    </div>
  </section>;
}
