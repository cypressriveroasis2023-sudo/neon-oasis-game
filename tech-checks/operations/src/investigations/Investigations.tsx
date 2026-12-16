import {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {active, attention, CaseError, labels, readCases, type Command, type Investigation} from './client';
import {CustomerReport, customerCopy, period, when} from './Report';
import {investigationsCSS} from './style';

export type InvestigationHost={panel:HTMLElement;tab:HTMLButtonElement;leave:()=>void;notify:(message:string)=>void};
const rank=(c:Investigation)=>attention(c.status)?0:active(c.status)?1:2;

function Stage({item}:{item:Investigation}){
  return <>
    <span className="iv-row"><span className={'iv-state '+item.status}>{labels[item.status]}</span>
      <span className="iv-quiet">{when(item.updated_at)}</span></span>
    {item.stage && item.stage!==labels[item.status] && item.status!=='approved' && <span>{item.stage}</span>}
    {active(item.status) && <span className="iv-progress"><progress aria-label="Investigation progress" value={item.progress} max="100"/>{Math.round(item.progress)}%</span>}
  </>;
}

function Evidence({item}:{item:Investigation}){
  const [expired,setExpired]=useState(false);
  useEffect(()=>setExpired(false),[item]);
  if(!item.evidence?.length && !item.timeline?.length) return null;
  return <>
    {!!item.evidence?.length && <section className="iv-card">
      <h3>Camera evidence · {item.evidence.length}</h3>
      <p className="iv-quiet">Review each observation against the recording. GPT checks selected frames and can miss activity between them. Clip and still times are approximate.</p>
      {expired && <p role="alert" className="iv-warning">Some media could not open. Refresh the case to renew links or open the clip on a compatible device.</p>}
      <div className="iv-media">
        {item.evidence.map(e=><figure key={e.id}>
          {e.url ? <video controls playsInline preload="none" poster={e.still} src={e.url} aria-label={e.camera+' '+when(e.at)} onError={()=>setExpired(true)}/>
            : e.still ? <img src={e.still} alt={e.caption} referrerPolicy="no-referrer" onError={()=>setExpired(true)}/> : <p className="iv-warning">Preview unavailable</p>}
          <figcaption><strong>{e.camera}</strong><span className="iv-quiet">{when(e.at)}{e.seconds>0 && ' · '+e.seconds+' s'}</span>
            {e.stillAt && e.stillAt!==e.at && <span className="iv-quiet">Still · {when(e.stillAt)}</span>}
            {e.caption}<span className="iv-row">
              {e.url && <a href={e.url} target="_blank" rel="noopener noreferrer">Open clip</a>}
              {e.still && <a href={e.still} target="_blank" rel="noopener noreferrer">Open still</a>}
            </span></figcaption>
        </figure>)}
      </div>
    </section>}
    {!!item.timeline?.length && <details className="iv-card">
      <summary>Timeline · {item.timeline.length}</summary>
      <ol className="iv-line">{item.timeline.map((e,i)=><li key={i}>
        <time>{when(e.at)}</time> · <strong>{e.source}</strong>
        <div>{e.text}</div>{e.url && <a href={e.url} target="_blank" rel="noopener noreferrer">Open evidence</a>}
      </li>)}</ol>
    </details>}
  </>;
}

type Save = (body:Command)=>void;
function Review({item,save,disabled}:{item:Investigation;save:Save;disabled:boolean}){
  const [note,setNote]=useState('');
  const [confirm,setConfirm]=useState<'approve'|'cancel'|null>(null);
  const ready=item.status==='ready', pending=active(item.status);
  if(!ready && !pending && !attention(item.status)) return null;
  const approve=ready && !!customerCopy(item);
  return <div className="iv-card">
    {approve && <><h3>Owner decision</h3>
      <p className="iv-quiet">Approval saves this version privately. COS will not contact anyone or distribute evidence.</p></>}
    {confirm ? <>
      <p role="status">{confirm==='approve'?'Approve this report with the coverage and gaps shown?':'Stop background work on this case?'}</p>
      <div className="iv-row iv-actions">
        <button className="iv-btn" disabled={disabled} onClick={()=>setConfirm(null)}>Go back</button>
        <button className={'iv-btn '+(confirm==='approve'?'primary':'alt')} disabled={disabled}
          onClick={()=>save({action:confirm,id:item.id,revision:item.revision})}>{confirm==='approve'?'Confirm approval':'Confirm cancellation'}</button>
      </div>
    </> : pending ? <>
      <p>You can leave COS. The investigation continues in the background.</p>
      <button className="iv-btn alt" onClick={()=>setConfirm('cancel')} disabled={disabled}>Cancel investigation</button>
    </> : <>
      {approve && <button className="iv-btn primary" disabled={disabled || !!note.trim()} onClick={()=>setConfirm('approve')}>Approve report</button>}
      <div><label htmlFor="ivNote">{ready?'Request another review':item.status==='failed'?'Retry investigation':'Add missing details'}</label></div>
      <textarea id="ivNote" rows={3} value={note} onChange={e=>setNote(e.target.value)} disabled={disabled}
        placeholder={ready?'Describe what else to check…':'Provide the site, date, time or other detail needed…'}/>
      {note.trim().length>2000 && <p className="iv-warning">Shorten this note to 2,000 characters.</p>}
      <button className="iv-btn" disabled={disabled || (!note.trim() && item.status!=='failed') || note.trim().length>2000}
        onClick={()=>save({action:'revise',id:item.id,revision:item.revision,note:note.trim() || 'Retry the same investigation.'})}>
        {ready?'Investigate further':item.status==='failed'?'Try again':'Resume investigation'}</button>
    </>}
  </div>;
}

function CaseDetail({item,disabled,save}:{item:Investigation;disabled:boolean;save:Save}){
  const review=<Review item={item} save={save} disabled={disabled}/>;
  return <div className="iv-body">
    <section className="iv-card">
      <div className="iv-eyebrow">Case {item.id.slice(0,8)}</div>
      <h2>{item.title || 'New investigation'}</h2>
      <div className="iv-list" role="status"><Stage item={item}/></div>
      {item.site && <div>{item.site!==item.title && <strong>{item.site}</strong>}<p className="iv-quiet">{period(item)}</p></div>}
      {item.question && <p className="iv-warning">{item.question}</p>}
      {item.status==='approved' && <p className="iv-notice">Approved privately. Nothing was sent.</p>}
      {item.email && <details><summary>Original request</summary><div className="iv-note">{item.email}</div></details>}
    </section>
    {item.status!=='ready' && review}
    {item.report && <section className="iv-card">
      <div className="iv-eyebrow">Private · Owner only</div><h3>Investigation summary</h3><p>{item.report.summary}</p>
      <h3>Monitoring response</h3><p>{item.report.monitoring}</p><h3>Coverage</h3><p>{item.report.coverage}</p>
    </section>}
    {!!item.gaps?.length && <section className="iv-warning"><strong>Evidence gaps</strong>
      <ul>{item.gaps.map((g,i)=><li key={i}>{g}</li>)}</ul></section>}
    <Evidence item={item}/>
    {(item.status==='ready'||item.status==='approved') && <CustomerReport item={item}/>}
    {item.status==='ready' && review}
  </div>;
}

// The worker lives on the server. This view polls only private status summaries, and
// gets full details (including short-lived playback URLs) solely for the opened case.
export function Investigations({host,open}:{host:InvestigationHost;open:boolean}){
  const [cases,setCases]=useState<Investigation[]|null>(null);
  const [selected,setSelected]=useState('');
  const [item,setItem]=useState<Investigation|null>(null);
  const [email,setEmail]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [readError,setReadError]=useState('');
  const [detailError,setDetailError]=useState('');
  const [tick,setTick]=useState(0);
  const lastRequest=useRef({email:'',requestId:''});
  const previous=useRef<Investigation[]|null>(null);
  const saving=useRef(false);
  const generation=useRef(0);
  const refresh=()=>setTick(t=>t+1);
  const deny=useCallback((e:unknown)=>{
    if(!(e instanceof CaseError) || ![401,403].includes(e.status)) return false;
    generation.current++; previous.current=null; lastRequest.current={email:'',requestId:''};
    host.leave(); setCases(null); setSelected(''); setItem(null); setEmail('');
    setError(''); setDetailError(''); setReadError('');
    return true;
  },[host]);

  useEffect(()=>{
    const count=cases?.filter(c=>attention(c.status)).length || 0;
    host.tab.hidden=cases===null;
    if(count) host.tab.dataset.count=String(count); else delete host.tab.dataset.count;
    host.tab.setAttribute('aria-label',count ? 'Investigations · '+count+' need review' : 'Investigations');
  },[host,cases]);

  useEffect(()=>{
    let disposed=false, timeout=0;
    async function poll(){
      const marker=generation.current;
      let delay=45000;
      try{
        if(document.hidden || saving.current) return;
        const list=await readCases({action:'list'});
        if(disposed || marker!==generation.current) return;
        const old=previous.current;
        if(old){
          const changes=list.filter(c=>attention(c.status) && !old.some(o=>o.id===c.id && o.status===c.status));
          if(changes.length) host.notify(changes.length===1?'Investigations · '+labels[changes[0].status]:changes.length+' investigations need your review.');
        }
        previous.current=list;
        setCases(list); setReadError('');
        if(open || list.some(c=>active(c.status))) delay=15000;
      }catch(e){
        if(disposed || marker!==generation.current) return;
        if(!deny(e)) setReadError(e instanceof Error?e.message:'Cannot refresh investigations.');
        else if(e instanceof CaseError && e.status===403) delay=0;
      }finally{
        if(!disposed && delay) timeout=window.setTimeout(poll,delay);
      }
    }
    void poll();
    const wake=()=>{ if(!document.hidden) refresh(); };
    document.addEventListener('visibilitychange',wake);
    return ()=>{disposed=true;clearTimeout(timeout);document.removeEventListener('visibilitychange',wake);};
  },[host,open,tick,deny]);

  const latest=cases?.find(c=>c.id===selected);
  useEffect(()=>{
    if(!open || !selected || saving.current) return;
    let disposed=false;
    const marker=generation.current;
    setDetailError('');
    readCases({action:'detail',id:selected}).then(value=>{
      if(!disposed && marker===generation.current) setItem(old=>old && old.id===value.id && old.revision>value.revision ? old : value);
    },e=>{
      if(!disposed && marker===generation.current && !deny(e)) setDetailError(e.message);
    });
    return ()=>{disposed=true;};
  },[open,selected,latest?.revision,tick,deny]);

  useEffect(()=>{
    if(!open) host.panel.querySelectorAll('video').forEach(v=>v.pause());
  },[host,open]);

  function select(id:string){
    setSelected(id); setItem(null); setError(''); setDetailError('');
    host.panel.scrollTop=0;
    host.panel.scrollIntoView({block:'nearest'});
  }
  async function save(body:Command){
    if(saving.current) return;
    saving.current=true; generation.current++; setBusy(true); setError('');
    try {
      const value=await readCases(body);
      if(body.action==='start'){ setEmail(''); lastRequest.current={email:'',requestId:''}; }
      select(value.id);
      setItem(value);
      setCases(current=>current && [value,...current.filter(c=>c.id!==value.id)]);
    }catch(e){
      if(!deny(e)) setError(e instanceof Error?e.message:'Request unconfirmed. Refresh and check this case.');
    }finally{
      saving.current=false; setBusy(false); refresh();
    }
  }
  function start(){
    const text=email.trim();
    if(text.length<5 || text.length>20000) return;
    if(lastRequest.current.email!==text) lastRequest.current={email:text,requestId:crypto.randomUUID()};
    void save({action:'start',...lastRequest.current});
  }
  if(!cases) return null;
  const textLength=email.trim().length;
  const stale=!!(item && latest && item.revision<latest.revision);
  return createPortal(<>
    <style>{investigationsCSS}</style>
    <div className="iv-main">
      <div className="iv-row">
        {selected ? <button className="iv-btn" disabled={busy} onClick={()=>select('')}>‹ All investigations</button>
          : <div><div className="iv-eyebrow">Cameras Onsite · Owner only</div><h2>Investigations</h2></div>}
        <button className="iv-btn" disabled={busy} onClick={()=>{setError('');refresh();}}>Refresh cases</button>
      </div>
      {(error || readError || detailError) && <div className="iv-warning" role="alert">{error || detailError || readError}</div>}
      {busy && <p role="status">Saving your request…</p>}
      {selected ? item && !stale ?
        <CaseDetail key={item.id+'/'+item.revision} item={item} disabled={busy || !!detailError || !!readError} save={save}/>
        : !detailError && <p role="status">Opening case…</p>
      : <div className="iv-layout">
        <section className="iv-card iv-intake">
          <label htmlFor="ivRequest">Paste an email or describe an incident</label>
          <p className="iv-quiet">Include the site, date, approximate time and what to look for. Use Central time or specify the time zone.</p>
          <textarea id="ivRequest" value={email} autoComplete="off" rows={7} disabled={busy} onChange={e=>setEmail(e.target.value)}
            placeholder="Paste the complete request here, including any dates in the email header…"/>
          {textLength>20000 && <p className="iv-warning" role="alert">Shorten this request to 20,000 characters.</p>}
          <button className="iv-btn primary" disabled={busy || textLength<5 || textLength>20000} onClick={start}>Start investigation</button>
          <p className="iv-quiet">GPT reviews your text and selected camera images in the background. COS will notify you when the report is ready or it needs your input.</p>
          <p className="iv-quiet">Only you can review and approve. Nothing is sent to customers.</p>
        </section>
        <section className="iv-list">
          <h3>Recent cases</h3>
          {cases.length===0 && <div className="iv-card"><strong>No cases yet</strong><p className="iv-quiet">Your first investigation will appear here. You can leave COS and return to check progress.</p></div>}
          {[...cases].sort((a,b)=>rank(a)-rank(b)||Date.parse(b.updated_at)-Date.parse(a.updated_at)).map(c=>
            <button className="iv-case" disabled={busy} key={c.id} onClick={()=>select(c.id)}>
              <span className="iv-eyebrow">Case {c.id.slice(0,8)}</span>
              <strong>{c.title || 'New investigation'}</strong><Stage item={c}/>
            </button>)}
        </section>
      </div>}
    </div>
  </>,host.panel);
}
