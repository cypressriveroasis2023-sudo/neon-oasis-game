// Daily schedule (Jobs and POs, third tab). James Martin, 1 Jan 2027: "make sure the schedule is set for his day to day in
// cos. Should be easy to do ... Teddy to have the same thing but he can have work that we give him". One card per person:
// what he has crossed off today, what is on his list, and one short form to add a line. Owner only.
import {useCallback, useEffect, useRef, useState} from 'react';
import {readDayAll, removeDayTask, repeatWords, saveDayTask, type DayForm, type DayPerson} from './workDesk';

const WORKDAYS = [1, 2, 3, 4, 5], DAYS: [number, string][] = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']];
const central = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());

export default function DaySchedule() {
  const [people, setPeople] = useState<DayPerson[] | null | undefined>(undefined);
  const [read, setRead] = useState(false);
  const [form, setForm] = useState<DayForm | null>(null);
  const [note, setNote] = useState<{text: string; bad?: boolean} | null>(null);
  const [busy, setBusy] = useState(false);
  const [arm, setArm] = useState('');
  const gen = useRef(0);
  const load = useCallback(async () => { const g = ++gen.current, p = await readDayAll(); if (g === gen.current) { setPeople(p); setRead(true); } }, []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 120000);
    return () => { gen.current++; window.clearInterval(t); };
  }, [load]);
  const act = async (run: () => Promise<{ok: boolean; error?: string}>, said: string) => {
    setBusy(true); setNote(null);
    const r = await run();
    setBusy(false); setArm('');
    if (!r.ok) { setNote({text: r.error || 'That did not save.', bad: true}); return false; }
    setNote({text: said}); await load(); return true;
  };
  if (!read) return <p className='wd-quiet' role='status'>Reading the schedules…</p>;
  if (people === null) return <p className='wd-note bad' role='alert'>The schedules could not be read. Try again in a minute.</p>;
  if (people === undefined) return <p className='wd-quiet' role='status'>The daily schedule is not set up yet.</p>;
  const first = (n: string) => n.split(' ')[0];
  const add = (p: DayPerson) => { setNote(null); setForm({tech_id: p.id, title: '', detail: '', at_time: '', days: p.kind === 'shop' ? [] : WORKDAYS, on_day: p.kind === 'shop' ? central() : ''}); };
  const ready = !!form && form.title.trim().length >= 3 && (!!form.on_day || form.days.length > 0);
  return <div className='wd-pane wd-day'>
    {note && <p className={'wd-note' + (note.bad ? ' bad' : '')} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
    {[...people].sort((a, b) => Number(a.test) - Number(b.test) || Number(a.kind === 'shop') - Number(b.kind === 'shop')).map(p => {
      const done = p.lines.filter(l => l.done).length, state = new Map(p.lines.map(l => [l.id, l]));
      return <section key={p.id} className='wd-tech' aria-label={p.name + ' schedule'} data-person={p.id}>
        <h3>{p.name}<small>{p.kind === 'shop' ? 'Shop tech' : 'IT'} · {p.lines.length ? `${done} of ${p.lines.length} crossed off today` : 'nothing on today'}</small></h3>
        {p.tasks.length > 0 && <ul className='wd-plan'>{p.tasks.map(t => { const l = state.get(t.id); return <li key={t.id} data-task={t.id} className={l?.done ? 'wd-crossed' : l?.late ? 'wd-late' : ''}>
          <i aria-hidden='true'>{l?.done ? '✓' : ''}</i>
          <div><b>{t.title}</b><span>{[t.at, repeatWords(t), l?.done ? 'crossed off ' + l.doneAt : l?.late ? 'left over' : l ? '' : 'not today'].filter(Boolean).join(' · ')}</span>{t.detail && <span>{t.detail}</span>}</div>
          <button type='button' className={'secondary' + (arm === t.id ? ' wd-armed' : '')} disabled={busy} aria-label={(arm === t.id ? 'Tap again to take off: ' : 'Take off: ') + t.title}
            onClick={() => arm === t.id ? void act(() => removeDayTask(t.id), 'Taken off ' + first(p.name) + '’s schedule.') : setArm(t.id)}>{arm === t.id ? 'Sure?' : 'Take off'}</button>
        </li>; })}</ul>}
        {form?.tech_id === p.id ? <form className='wd-card wd-form' aria-label={'Add to ' + p.name + '’s schedule'} onSubmit={e => { e.preventDefault(); if (ready) void act(() => saveDayTask(form), 'Added. ' + first(p.name) + ' sees it on My day.').then(ok => { if (ok) setForm(null); }); }}>
          <label className='wd-box'><span>What {first(p.name)} has to do</span><input type='text' maxLength={120} autoFocus value={form.title} onChange={e => setForm({...form, title: e.target.value})}/></label>
          <div className='wd-row wd-pick' role='group' aria-label='When'>
            {([['Every workday', !form.on_day && form.days.join() === WORKDAYS.join(), () => setForm({...form, on_day: '', days: WORKDAYS})], ['Pick days', !form.on_day && form.days.join() !== WORKDAYS.join(), () => setForm({...form, on_day: '', days: []})],
              ['One time', !!form.on_day, () => setForm({...form, on_day: central()})]] as [string, boolean, () => void][]).map(([label, on, go]) => <button key={label} type='button' aria-pressed={on} className={on ? 'wd-gold' : 'secondary'} onClick={go}>{label}</button>)}
          </div>
          {form.on_day ? <label className='wd-box'><span>Day</span><input type='date' min={central()} value={form.on_day} onChange={e => setForm({...form, on_day: e.target.value || central()})}/></label>
            : form.days.join() !== WORKDAYS.join() && <div className='wd-row wd-pick wd-days' role='group' aria-label='Days'>{DAYS.map(([n, w]) => <button key={n} type='button' aria-pressed={form.days.includes(n)} className={form.days.includes(n) ? 'wd-gold' : 'secondary'}
              onClick={() => setForm({...form, days: form.days.includes(n) ? form.days.filter(x => x !== n) : [...form.days, n].sort()})}>{w}</button>)}</div>}
          <label className='wd-box'><span>Time (if it matters)</span><input type='time' value={form.at_time} onChange={e => setForm({...form, at_time: e.target.value})}/></label>
          <label className='wd-box'><span>Note (if any)</span><textarea rows={2} maxLength={500} value={form.detail} onChange={e => setForm({...form, detail: e.target.value})}/></label>
          <div className='wd-row'><button type='submit' className='wd-gold' disabled={!ready || busy}>{busy ? 'Saving…' : 'Add it'}</button><button type='button' className='secondary' onClick={() => setForm(null)}>Cancel</button></div>
        </form> : <button type='button' className='wd-gold' onClick={() => add(p)}>{p.kind === 'shop' ? '+ Give ' + first(p.name) + ' work' : '+ Add to ' + first(p.name) + '’s day'}</button>}
      </section>;
    })}
  </div>;
}
