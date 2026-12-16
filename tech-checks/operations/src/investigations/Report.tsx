import {useEffect, useRef, useState} from 'react';
import {mediaLink, type Evidence, type Investigation} from './client';
import {printStyle, reportStyle} from './reportStyle';
import {cameraLabel,eventCaption,eventGroups} from './evidenceTools';

const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Chicago', month:'short', day:'numeric', year:'numeric',
  hour:'numeric', minute:'2-digit', second:'2-digit', timeZoneName:'short',
});
export const when = (value:string|number) => {
  const date = new Date(typeof value==='string' ? value : value*1000);
  return Number.isNaN(date.getTime()) ? 'Time unconfirmed' : dateFormat.format(date);
};
export const period = (item:Investigation) => item.begin && item.end ? when(item.begin)+' – '+when(item.end) : '';

// Stay fail-closed on public fields. A private response log never becomes a
// customer response timeline, even when a public timeline is unavailable.
const privateText = /watchful|becklar|\bstages\b|eyeforce|star4live|supabase|inhand|avigilon|reconeyez|gpt|openai|(?:https?|mailto|javascript|data|tel):|\bwww\.|@|(?:\d{1,3}\.){3}\d{1,3}|\b(?:token|apikey|api_key|password|signature)\s*[=:]|\bbearer\s+|\b(?:[a-z0-9-]+\.)+(?:com|co|net|io|org|app|dev)\b|(?:\+?1[. -]?)?\(?\d{3}\)?[. -]?\d{3}[. -]?\d{4}\b/i;
const unsafe = (text:string) => privateText.test(text.normalize('NFKC').replace(/[\p{Cf}]/gu,''));
const validClock = (e:Evidence) => e.clock && Number.isFinite(Date.parse(e.clock)) ? e.clock : undefined;
const frameTime = (e:Evidence) => validClock(e) || e.stillAt || e.at;
export function customerCopy(item:Investigation) {
  const r=item.report;
  if (!r?.customer.trim() || !r.coverage.trim()) return;
  const site=item.site || item.shortSite || '';
  const response=r.response?.trim() || '';
  const findings=r.findings?.trim() || '';
  if ([r.customer, r.coverage, site, response, findings].some(unsafe)) return;
  // The same explicit highlights and camera ordering as the on-screen review.
  // No unused slots get filled with unrelated photos from the private archive.
  const {groups}=eventGroups(item.evidence || []);
  const seen=new Set<string>();
  let missing=false;
  const images = groups.flatMap(([,angles],eventIndex)=>
    angles.flatMap((e,angleIndex)=>{
      const caption=eventCaption(e.caption);
      const headline=e.headline?.trim() || '';
      const label=cameraLabel(e.camera).trim();
      const still=mediaLink(e.still,item.id);
      if (!still || !caption || !label || [caption,label,headline].some(unsafe)) {
        missing=true;
        return [];
      }
      const path=new URL(still).pathname;
      const identity=label+'|'+frameTime(e)+'|'+caption;
      if (seen.has(path) || seen.has(identity)) return [];
      seen.add(path);
      seen.add(identity);
      const group=angles.length>1 ? 'Event '+(eventIndex+1)+' · View '+(angleIndex+1)+' · ' : '';
      return [{label:group+label,at:when(frameTime(e)),estimated:!validClock(e),caption,headline,still}];
    }));
  return {
    site,window:period(item),approved:item.status==='approved',text:r.customer.trim(),
    response,findings,coverage:r.coverage.trim(),images,missing,
  };
}

// Copy only displayed text and decoded pixels into a fresh print document.
// No signed image URL, playback token, case UUID or navigation controls cross
// into the copy. Drawing an existing image also works after its link expires.
function printNode(source:Node,doc:Document):Node {
  if (source.nodeType===Node.TEXT_NODE) return doc.createTextNode(source.textContent || '');
  if (source instanceof HTMLImageElement) {
    const canvas=doc.createElement('canvas');
    canvas.className=source.className;
    canvas.width=Math.min(1600,source.naturalWidth);
    canvas.height=Math.round(canvas.width*source.naturalHeight/source.naturalWidth);
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label',source.alt);
    const ctx=canvas.getContext('2d');
    if (!ctx) throw Error('Image unavailable');
    ctx.drawImage(source,0,0,canvas.width,canvas.height);
    return canvas;
  }
  if (!(source instanceof HTMLElement) ||
      !/^(article|header|div|b|small|strong|h3|h4|p|figure|time|figcaption|footer|span)$/.test(source.localName)) {
    return doc.createTextNode('');
  }
  const el=doc.createElement(source.localName);
  el.className=source.className;
  for (const child of source.childNodes) el.appendChild(printNode(child,doc));
  return el;
}

export function CustomerReport({item}:{item:Investigation}) {
  const paper=useRef<HTMLElement>(null);
  const [error,setError]=useState('');
  useEffect(()=>setError(''),[item.id,item.revision]);
  const copy=customerCopy(item);
  if (!copy) return <p className="iv-warning">The customer draft needs review. Check coverage and remove internal names, contact details and links.</p>;
  const caseLink=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(item.id)
    ? '/neon-oasis-game/tech-checks/?visionCase='+item.id : undefined;

  function print() {
    if (!paper.current) return;
    if ([...paper.current.querySelectorAll('img')].some(i=>!i.complete || !i.naturalWidth)) {
      setError('Some images could not load. Refresh the case and try again.'); return;
    }
    const pop=window.open('','_blank');
    if (!pop) { setError('Allow pop-ups in COS to open the print view.'); return; }
    setError('');
    pop.opener=null;
    const doc=pop.document;
    doc.documentElement.lang='en';
    doc.title='Cameras Onsite – Incident report';
    const viewport=doc.createElement('meta');
    viewport.name='viewport';
    viewport.content='width=device-width,initial-scale=1';
    const style=doc.createElement('style');
    style.textContent=printStyle(item.status==='approved');
    doc.head.append(viewport,style);
    const button=doc.createElement('button');
    button.textContent='Print or save PDF';
    button.onclick=()=>pop.print();
    try {
      doc.body.append(button,printNode(paper.current,doc));
      pop.requestAnimationFrame(()=>{if(!pop.closed) pop.print();});
    } catch {
      pop.close();
      setError('An image could not be prepared for print. Refresh the case and try again.');
    }
  }

  const paragraphs=copy.text.split(/\n\s*\n/).filter(Boolean);
  return <section className="iv-card">
    <style>{reportStyle}</style>
    <div className="iv-row">
      <h3>Customer {copy.approved?'report':'draft'}</h3>
      <button className="iv-btn" type="button" onClick={print}>Print or save PDF</button>
    </div>
    <p className="iv-quiet">The PDF includes selected stills. Playback and internal notes stay in COS.</p>
    {error && <p className="iv-warning" role="alert">{error}</p>}
    <article ref={paper} className="iv-paper" aria-label="Customer incident report">
      <header>
        <img className="iv-wordmark" alt="Cameras Onsite" src={new URL('./resources/company-logo-poster.webp',document.baseURI).href}/>
        <div className="iv-report-id"><strong>Incident report</strong>
          {copy.approved ? <small>Approved</small> : <b>Draft</b>}
        </div>
      </header>
      {(copy.site || copy.window) && <div className="iv-site">
        {copy.site && <h3>{copy.site}</h3>}
        {copy.window && <p>{copy.window}</p>}
      </div>}
      <h4>Executive summary</h4>
      <p>{paragraphs[0]}</p>
      {paragraphs.length>1 && <>
        <h4>Incident review</h4>
        {paragraphs.slice(1).map((text,i)=><p key={i}>{text}</p>)}
      </>}
      {copy.response && <>
        <h4>Response timeline</h4>
        <div className="iv-response">
          {copy.response.split(/\n+/).filter(Boolean).map((line,i)=><p key={i}>{line}</p>)}
        </div>
      </>}
      {copy.findings && <><h4>Final findings</h4><p>{copy.findings}</p></>}
      <h4>Recording coverage</h4>
      <p>{copy.coverage}</p>
      {copy.missing && <p>Some selected pictures are unavailable in this copy.</p>}
      {copy.images.length>0 && <h4>Chronological evidence</h4>}
      {copy.images.map((image,i)=><figure key={i}>
        <div className="iv-photo-meta">
          <strong>{image.label}</strong>
          <time>{image.estimated ? 'Approx. ' : ''}{image.at}</time>
        </div>
        <img className="iv-photo" src={image.still} referrerPolicy="no-referrer" alt={image.caption}/>
        <figcaption>
          {image.headline && image.headline!==image.caption && <strong>{image.headline}</strong>}
          {image.caption}
        </figcaption>
      </figure>)}
      <footer><strong>Cameras Onsite</strong><span>{copy.approved?'Incident report':'Draft for owner review'}</span></footer>
    </article>
    {caseLink && <div className="iv-row">
      <a className="iv-btn" target="_blank" rel="noopener noreferrer" href={caseLink}>Open latest case for playback</a>
      <span className="iv-quiet">Owner sign-in required</span>
    </div>}
  </section>;
}
