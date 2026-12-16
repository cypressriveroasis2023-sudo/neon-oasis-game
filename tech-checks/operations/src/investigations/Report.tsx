import {useEffect, useRef, useState} from 'react';
import type {Investigation} from './client';

const dateFormat = new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit',timeZoneName:'short'});
export const when = (value:string|number) => {
  const date = new Date(typeof value==='string' ? value : value*1000);
  return Number.isNaN(date.getTime()) ? 'Time unconfirmed' : dateFormat.format(date);
};
export const period = (item:Investigation) => item.begin && item.end ? when(item.begin)+' – '+when(item.end) : '';

// The printable view is a separate allowlist. No request, internal monitoring notes, URLs in
// captions, case title, original email, or private timeline entries are copied into the report.
const privateText = /\b(?:watchful|becklar|stages|eyeforce|star4live|supabase|inhand|avigilon|reconeyez)\b|https?:\/\/|\bwww\.|\S+@\S+|(?:\d{1,3}\.){3}\d{1,3}|[?&]token=/i;
export function customerCopy(item:Investigation){
  const report=item.report;
  if(!report?.customer.trim() || !report.coverage.trim() || [report.customer,report.coverage,item.site||''].some(text=>privateText.test(text))) return;
  const images=(item.evidence||[]).filter(e=>!!e.still && !!e.caption && !privateText.test(e.caption+' '+e.camera));
  return {site:item.site,window:period(item),approved:item.status==='approved',text:report.customer,coverage:report.coverage,
    images:images.slice(0,8).map(e=>({label:e.camera,at:when(e.stillAt||e.at),caption:e.caption,still:e.still}))};
}

const css = `
.iv-paper{padding:clamp(14px,3vw,32px);border-radius:12px;background:white;color:#1a202c;line-height:1.5;font:15px/1.5 Arial,sans-serif;overflow-wrap:anywhere}
.iv-paper header{display:flex;gap:10px;align-items:center;border-bottom:3px solid #bc162b;padding-bottom:14px}
.iv-paper header img{width:46px;height:46px}
.iv-paper header strong{font-size:18px;line-height:1.2;display:block}
.iv-paper header small,.iv-paper figcaption strong{display:block;color:#53596b}
.iv-paper header b{color:#a71928;margin-left:auto;text-transform:uppercase;font-size:12px;letter-spacing:.1em}
.iv-paper h3{margin:18px 0 5px;font-size:20px;line-height:1.25;break-after:avoid}
.iv-paper h4{margin:20px 0 6px;text-transform:uppercase;letter-spacing:.08em;font-size:12px;color:#a71928;break-after:avoid}
.iv-paper p{margin:6px 0;white-space:pre-wrap}
.iv-paper figure{margin:10px 0 16px;break-inside:avoid}
.iv-paper figure img{display:block;width:100%;max-height:280px;object-fit:contain;background:#0a0f1a;border-radius:6px}
.iv-paper figcaption,.iv-paper footer{font-size:13px;margin-top:8px}
.iv-paper footer{border-top:1px solid #bcc3cc;padding-top:12px;color:#53596b}
`;
export function CustomerReport({item}:{item:Investigation}){
  const paper=useRef<HTMLElement>(null);
  const [error,setError]=useState('');
  useEffect(()=>setError(''),[item]);
  const copy=customerCopy(item);
  if(!copy) return <p className="iv-warning">Customer copy needs revision. Check for missing coverage, contact details or monitoring company names.</p>;
  function print(){
    if(!paper.current) return;
    if([...paper.current.querySelectorAll('img')].some(i=>!i.complete || !i.naturalWidth)){
      setError('Some images have not loaded. Refresh the case to renew the private links and try again.'); return;
    }
    const pop=window.open('','_blank');
    if(!pop){ setError('Allow pop-ups in COS to open the print view.'); return; }
    setError('');
    pop.opener=null;
    const doc=pop.document;
    doc.title='Cameras Onsite – Incident report';
    const style=doc.createElement('style');
    style.textContent=css+'@page{size:letter;margin:0.55in}body{margin:auto;max-width:820px}button{margin:15px;padding:10px 18px}@media print{button{display:none}.iv-paper{padding:0}}';
    doc.head.append(style);
    const button=doc.createElement('button');
    button.textContent='Print or save PDF';
    button.onclick=()=>pop.print();
    doc.body.append(button,doc.importNode(paper.current,true));
    Promise.all([...doc.images].map(i=>i.decode())).then(()=>{if(!pop.closed) pop.print();}).catch(()=>{
      button.textContent='Image unavailable. Close this window and refresh the case.'; button.disabled=true;
    });
  }
  return <section className="iv-card">
    <style>{css}</style>
    <div className="iv-row"><h3>Customer {copy.approved?'report':'draft'}</h3>
      <button className="iv-btn" onClick={print}>Print or save PDF</button></div>
    <p className="iv-quiet">Includes up to eight stills. Private notes and playback links stay in COS.</p>
    {error && <p className="iv-warning" role="alert">{error}</p>}
    <article ref={paper} className="iv-paper">
      <header><img alt="" src={new URL('./resources/cameras-on-site-logo.webp',document.baseURI).href}/>
        <div><strong>Cameras Onsite</strong><small>Incident report</small></div>{!copy.approved && <b>Draft</b>}</header>
      {copy.site && <h3>{copy.site}</h3>}<p>{copy.window}</p>
      <h4>Findings</h4><p>{copy.text}</p>
      <h4>Recording coverage</h4><p>{copy.coverage}</p>
      {copy.images.length>0 && <h4>Camera stills</h4>}
      {copy.images.map((image,i)=><figure key={i}><img src={image.still} referrerPolicy="no-referrer" alt={image.caption}/>
        <figcaption><strong>{image.label} · {image.at}</strong>{image.caption}</figcaption></figure>)}
      <footer>Cameras Onsite · {copy.approved?'Incident report':'Draft for owner review'}</footer>
    </article>
  </section>;
}
