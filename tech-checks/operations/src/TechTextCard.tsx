// The techs Tech Check has a phone for, at the top of Text customers (James Martin, 30 Dec 2026: "i dont see my staff there",
// looking at the older Staff reminders card). Same list and same send as the Text a tech sheet; a tap opens it.
import {useEffect, useState} from 'react';
import {openTechText, readTextPeople, type TextPeople} from './techText';

export default function TechTextCard() {
  const [people, setPeople] = useState<TextPeople | null>(null);
  useEffect(() => { let live = true; void readTextPeople().then(r => { if (live) setPeople(r); }); return () => { live = false; }; }, []);
  return <section className='ord-card tech-text-card' aria-label='Text your techs'>
    <h3>Text your techs</h3>
    <p className='ord-note'>From the office line, to the techs' own phones. Tap a name, or text more than one at once.</p>
    {!people && <p className='ord-note'>Reading who can be texted…</p>}
    {people && !people.ok && <p className='ord-note' role='alert'>{people.message}</p>}
    {people?.ok && (people.people.length
      ? <div className='tech-text-people'>{people.people.map(p =>
          <button key={p.id} type='button' className='secondary' onClick={() => openTechText({to: [p.id]})}>
            Text {p.name}<small> · {p.role === 'it' ? 'IT' : 'Service'} · ends {p.last4}</small></button>)}
          <button type='button' onClick={() => openTechText()}>Text several techs</button></div>
      : <p className='ord-note'>No tech has a phone on file yet.</p>)}
  </section>;
}
