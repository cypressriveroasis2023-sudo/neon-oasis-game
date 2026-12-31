// The techs Tech Check has a phone for, at the top of Text customers (James Martin, 30 Dec 2026: "i dont see my staff there",
// looking at the older Staff reminders card). Same list and same send as the Text a tech sheet; a tap opens it.
import {useEffect, useState} from 'react';
import {openTechText, readTextPeople, textPersonRole, ownerCellNumber, enrollOwnerPhone, type TextPeople} from './techText';

export default function TechTextCard() {
  const [people, setPeople] = useState<TextPeople | null>(null);
  const [target,setTarget]=useState('');
  const [cell,setCell]=useState('');
  const [review,setReview]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const pending=people?.ok&&people.ownerText?people.ownersNeedingPhone||[]:[];
  const owner=pending.find(p=>p.id===target), normalized=ownerCellNumber(cell);
  const saveOwner=async()=>{
    if(busy||!review||!owner||!normalized)return;
    setBusy(true);
    const result=await enrollOwnerPhone(owner.id,normalized);
    setCell('');setReview(false);setTarget('');
    setNotice(result.ok ? 'Saved ' + owner.name + '’s number ending ' + result.last4 + '. No text was sent.' : result.message);
    setPeople(await readTextPeople());setBusy(false);
  };
  useEffect(() => { let live = true; void readTextPeople().then(r => { if (live) setPeople(r); }); return () => { live = false; }; }, []);
  return <section className='ord-card tech-text-card' aria-label='Text your techs'>
    <h3>{people?.ok&&people.ownerText?'Text your techs and Owners':'Text your techs'}</h3>
    <p className='ord-note'>{people?.ok&&people.ownerText?'From the office line to enrolled team phones, including other Owners. Tap a name, or text more than one at once.':"From the office line, to the techs’ own phones. Tap a name, or text more than one at once."}</p>
    {!people && <p className='ord-note'>Reading who can be texted…</p>}
    {people && !people.ok && <p className='ord-note' role='alert'>{people.message}</p>}
    {people?.ok && (people.people.length
      ? <div className='tech-text-people'>{people.people.map(p =>
          <button key={p.id} type='button' className='secondary' onClick={() => openTechText({to: [p.id], ...(p.role==='owner'?{title:'Text an Owner'}:{})})}>
            Text {p.name}<small> · {textPersonRole(p.role)} · ends {p.last4}</small></button>)}
          <button type='button' onClick={() => openTechText()}>{people.ownerText?'Text several people':'Text several techs'}</button></div>
      : <p className='ord-note'>{people.ownerText?'No eligible enrolled team phones yet.':'No tech has a phone on file yet.'}</p>)}
    {pending.length>0&&<div className='tech-owner-enrollment'>
      <h4>Enroll another Owner for texting</h4>
      <p className='ord-note'>Save a confirmed cell number for another active Owner only. No text is sent and no account access changes.</p>
      <label>Owner to enroll<select value={target} disabled={busy||review} onChange={e=>{setTarget(e.target.value);setCell('');setReview(false);setNotice('');}}>
        <option value=''>Choose an Owner</option>{pending.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {owner&&<label>Confirmed cell number<input type='tel' autoComplete='off' aria-label='Confirmed cell number' value={cell} disabled={busy||review}
        onChange={e=>{setCell(e.target.value);setNotice('');}} /></label>}
      {!review&&<button type='button' disabled={busy||!owner||!normalized} onClick={()=>setReview(true)}>Review enrollment</button>}
      {review&&owner&&normalized&&<div role='group' aria-label='Review Owner enrollment'>
        <p>Save the number ending {normalized.slice(-4)} for {owner.name}? This enables internal Owner-to-Owner texts.</p>
        <button type='button' disabled={busy} onClick={()=>void saveOwner()}>Confirm save number</button>
        <button type='button' className='secondary' disabled={busy} onClick={()=>setReview(false)}>Cancel review</button>
      </div>}
    </div>}
    {notice&&<p role='status' className='ord-note'>{notice}</p>}
  </section>;
}
