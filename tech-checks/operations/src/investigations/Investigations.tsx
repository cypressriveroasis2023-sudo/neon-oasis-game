import {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {active, attention, CaseError, displayText, labels, readCases, type Command, type Investigation} from './client';
import {CustomerReport, customerCopy, period, when} from './Report';
import {Evidence} from './Evidence';
import {linkedCase,forgetLinkedCase} from './link';
import {investigationsCSS} from './style';

export type InvestigationHost={panel:HTMLElement;tab:HTMLButtonElement;leave:()=>void;notify:(message:string)=>void};
const rank=(c:Investigation)=>attention(c.status)?0:active(c.status)?1:2;

function Stage({item}:{item:Investigation}){
  return <>
    <span className="iv-row"><span className={'iv-state '+item.status}>{labels[item.status]}</span>
      <span className="iv-quiet">{when(item.updated_at)}</span></span>
    {item.stage && item.stage!==labels[item.status] && item.status!=='approved' && <span>{displayText(item.stage)}</span>}
    {active(item.status) && <span className="iv-progress"><progress aria-label="Investigation progress" value={item.progress} max="100"/>{Math.round(item.progress)}%</span>}
  </>;
}

type Save = (body:Command)=>void;
type ReviewProps = {item:Investigation;save:Save;busy:boolean;disabled:boolean;note:string;setNote:(v:string)=>void};
function Review({item,save,busy,disabled,note,setNote}:ReviewProps){
  const [ask,setAsk]=useState<{action:'approve'|'cancel';revision:number}|null>(null);
  const ready=item.status==='ready', pending=active(item.status);
  if(!ready && !pending && !attention(item.status)) return null;
  const approve=ready && !!customerCopy(item);
  // A confirmation is for one exact version. Never transfer it to a new draft.
  const confirm=ask?.revision===item.revision ? ask.action : null;
  const text=note.trim();
  return <section className="iv-card iv-review">
    {ready && <><h3>Owner decision</h3>
      <p className="iv-quiet">Approval saves this version privately. Nothing is sent to customers.</p></>}
    {confirm ? <>
      <p role="status">{confirm==='approve'?'Approve this report with the coverage and gaps shown?':'Stop background work on this case?'}</p>
      <div className="iv-row iv-actions">
        <button className="iv-btn" onClick={()=>setAsk(null)}>Go back</button>
        <button className={'iv-btn '+(confirm==='approve'?'primary':'alt')} disabled={disabled}
          onClick={()=>save({action:confirm,id:item.id,revision:item.revision})}>{confirm==='approve'?'Confirm approval':'Confirm cancellation'}</button>
      </div>
    </> : pending ? <>
      <p>You can leave COS. Vision will notify you when the review is ready or needs your input.</p>
      <button className="iv-btn alt" onClick={()=>setAsk({action:'cancel',revision:item.revision})} disabled={disabled}>Cancel investigation</button>
    </> : <>
      {approve && <button className="iv-btn primary" disabled={disabled || !!text} onClick={()=>setAsk({action:'approve',revision:item.revision})}>Approve report</button>}
      <label htmlFor="ivNote">{ready?'Request another review':item.status==='failed'?'Retry investigation':'Add missing details'}</label>
      <textarea id="ivNote" rows={3} value={note} readOnly={busy} onChange={e=>setNote(e.target.value)} autoComplete="off"
        placeholder={ready?'Describe another time, camera angle or item to check…':'Provide the site, date, time or other detail needed…'}/>
      {text.length>2000 && <p className="iv-warning">Shorten this note to 2,000 characters.</p>}
      {text && approve && <p className="iv-quiet">Clear your note to approve this version, or request another review.</p>}
      <button className="iv-btn" disabled={disabled || (!text && item.status!=='failed') || text.length>2000}
        onClick={()=>save({action:'revise',id:item.id,revision:item.revision,note:text || 'Retry the same investigation.'})}>
        {ready?'Investigate further':item.status==='failed'?'Try again':'Resume investigation'}</button>
    </>}
  </section>;
}

function Findings({item}:{item:Investigation}){
  const r=item.report;
  if(!r) return null;
  const [lead,...rest]=displayText(r.summary).trim().split(/\n\s*\n/);
  const sections=[
    ['Confirmed',r.confirmed,'fact'],['Possible',r.possible,'lead'],['Unanswered',r.questions,'open']
  ].filter(([,value])=>!!value?.trim());
  return <section className="iv-card iv-findings">
    <div className="iv-eyebrow">Private · Owner only</div>
    <h3>Vision findings</h3>
    <p className="iv-lead">{lead}</p>
    {!!sections.length && <div className="iv-sections">{sections.map(([label,value,tone])=>
      <div className={'iv-finding '+tone} key={tone}><h4>{label}</h4><p>{displayText(value!)}</p></div>)}</div>}
    {rest.length>0 && <details><summary>Review the full findings</summary><p>{rest.join('\n\n')}</p></details>}
    {r.findings && r.findings!==r.summary && <p>{displayText(r.findings)}</p>}
  </section>;
}

function Sources({item}:{item:Investigation}){
  const r=item.report;
  const gaps=[...new Set((item.gaps||[]).map(displayText))];
  const timeline=[...item.timeline||[]].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  if(!r && !gaps.length && !timeline.length) return null;
  return <section className="iv-card iv-sources">
    {r && <><h3>Central Station response</h3>
      <p>{displayText(r.response || r.monitoring)}</p>
      {r.response && r.response!==r.monitoring && <details><summary>Response notes</summary><p>{displayText(r.monitoring)}</p></details>}
    </>}
    {!!timeline.length && <details className="iv-fold">
      <summary>Private activity log · {timeline.length}</summary>
      <ol className="iv-line">{timeline.map((e,i)=><li key={i}>
        <time>{when(e.at)}</time> · <strong>{displayText(e.source)}</strong>
        <div>{displayText(e.text)}</div>{e.url && <a href={e.url} target="_blank" rel="noopener noreferrer">Open source record</a>}
      </li>)}</ol>
    </details>}
    {(!!gaps.length || r) && <details className={'iv-fold'+(gaps.length?' iv-limit':'')}>
      <summary>{gaps.length?'Coverage & evidence gaps · '+gaps.length:'Recording coverage'}</summary>
      {r && <p>{displayText(r.coverage)}</p>}
      {!!gaps.length && <ul>{gaps.map(g=><li key={g}>{g}</li>)}</ul>}
    </details>}
  </section>;
}

function CaseDetail(props:ReviewProps & {past:boolean;choose:(revision:number)=>void}){
  const {item,disabled,past,choose}=props;
  const decision=useRef<HTMLDivElement>(null);
  const evidence=useRef<HTMLDivElement>(null);
  const records=[...item.history||[]].filter(h=>h.revision<item.revision).sort((a,b)=>b.revision-a.revision);
  const hasMedia=!!item.evidence?.length;
  const file=item.files;
  return <div className="iv-body">
    <section className="iv-card iv-heading">
      <div className="iv-eyebrow">Case {item.id.slice(0,8)}{past?' · Previous review · Read only':''}</div>
      <h2>{displayText(item.title) || 'New investigation'}</h2>
      {item.site && item.site!==item.title && <strong>{displayText(item.site)}</strong>}
      {period(item) && <p className="iv-quiet">{period(item)}</p>}
      <div className="iv-list" role="status"><Stage item={item}/></div>
      {item.question && <p className="iv-warning">{displayText(item.question)}</p>}
      {item.status==='approved' && <p className="iv-notice">Approved privately. Nothing was sent.</p>}
      {(hasMedia || (!past && item.status==='ready')) && <div className="iv-links">
        {hasMedia && <button className="iv-btn" onClick={()=>evidence.current?.scrollIntoView({block:'start'})}>View evidence</button>}
        {!past && item.status==='ready' && <button className="iv-btn" onClick={()=>decision.current?.scrollIntoView({block:'start'})}>Review decision</button>}
      </div>}
      {(file?.pdf || file?.video) && <div className="iv-links">
        {file.pdf && <a className="iv-btn" href={file.pdf} target="_blank" rel="noopener noreferrer">Open private PDF</a>}
        {file.video && <a className="iv-btn" href={file.video} target="_blank" rel="noopener noreferrer">Play compiled video</a>}
      </div>}
      {!past && !!records.length && <details className="iv-fold">
        <summary>Previous reviews · {records.length}</summary>
        <div className="iv-list">{records.map(h=><button className="iv-btn iv-history" key={h.revision} disabled={disabled}
          onClick={()=>choose(h.revision)}><span>Version {h.revision} · {displayText(h.status.replaceAll('_',' '))}</span>
          <time>{when(h.at)}</time></button>)}</div>
      </details>}
      {item.email && <details className="iv-fold"><summary>Private request & notes</summary><div className="iv-note">{displayText(item.email)}</div></details>}
    </section>
    {!past && item.status!=='ready' && <Review {...props}/>}
    <Findings item={item}/>
    {hasMedia && <div ref={evidence} className="iv-anchor"><Evidence item={item}/></div>}
    <Sources item={item}/>
    {item.report && (past || item.status==='ready'||item.status==='approved') && <CustomerReport item={item}/>}
    {!past && item.status==='ready' && <div className="iv-anchor" ref={decision}><Review {...props}/></div>}
  </div>;
}

// The server continues working when the owner closes this view. A transient
// absence of the parent login can occur during renewal. Retry reads once only.
async function ownerRead<T>(read:()=>Promise<T>){
  try{return await read();}
  catch(err){
    if(!(err instanceof CaseError && err.status===401)) throw err;
    return read();
  }
}

const linkRenewalMs=12*60_000;
export function Investigations({host,open}:{host:InvestigationHost;open:boolean}){
  const [cases,setCases]=useState<Investigation[]|null>(null);
  const [selected,setSelected]=useState('');
  const [version,setVersion]=useState<number|null>(null);
  const [item,setItem]=useState<Investigation|null>(null);
  const [email,setEmail]=useState('');
  const [notes,setNotes]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [readError,setReadError]=useState('');
  const [detailError,setDetailError]=useState('');
  const [tick,setTick]=useState(0);
  const [renew,setRenew]=useState(0);
  const lastRequest=useRef({email:'',requestId:''});
  const previous=useRef<Investigation[]|null>(null);
  const saving=useRef(false);
  const generation=useRef(0);
  const renewalAt=useRef(0);
  const followLink=useRef(true);
  const refresh=()=>setTick(t=>t+1);
  const deny=useCallback((e:unknown)=>{
    if(!(e instanceof CaseError) || ![401,403].includes(e.status)) return false;
    generation.current++; previous.current=null; lastRequest.current={email:'',requestId:''};
    host.leave(); setCases(null); setSelected(''); setItem(null); setEmail('');
    setVersion(null); setNotes({}); renewalAt.current=0;
    setError(''); setDetailError(''); setReadError('');
    return true;
  },[host]);

  useEffect(()=>{
    const count=cases?.filter(c=>attention(c.status)).length || 0;
    host.tab.hidden=cases===null;
    if(count) host.tab.dataset.count=String(count); else delete host.tab.dataset.count;
    host.tab.setAttribute('aria-label',count ? 'Investigations · '+count+' need review' : 'Investigations');
    if(cases && followLink.current){
      followLink.current=false;
      const id=linkedCase();
      // The list includes only recent cases. The detail endpoint also
      // checks ownership for an older case opened from its report.
      if(id){
        host.tab.click();
        setSelected(id);
        forgetLinkedCase();
      }
    }
  },[host,cases]);

  useEffect(()=>{
    let disposed=false, timeout=0;
    async function poll(){
      const marker=generation.current;
      let delay=45000;
      try{
        if(document.hidden || saving.current) return;
        const list=await ownerRead(()=>readCases({action:'list'}));
        if(disposed || marker!==generation.current) return;
        const old=previous.current;
        if(old){
          const changes=list.filter(c=>attention(c.status) && !old.some(o=>o.id===c.id && o.status===c.status));
          if(changes.length) host.notify(changes.length===1?'Vision · '+labels[changes[0].status]:changes.length+' investigations need your review.');
        }
        previous.current=list;
        setCases(list); setReadError('');
        if(open || list.some(c=>active(c.status))) delay=15000;
        if(open && renewalAt.current && Date.now()>=renewalAt.current){
          renewalAt.current=0;
          setRenew(value=>value+1);
        }
      }catch(e){
        if(disposed || marker!==generation.current) return;
        if(!deny(e)) setReadError(e instanceof Error?e.message:'Cannot refresh investigations.');
        else if(e instanceof CaseError && e.status===403) delay=0;
      }finally{
        if(!disposed && delay) timeout=window.setTimeout(poll,delay);
      }
    }
    void poll();
    // Resuming a phone app requests only a status check. A previously signed
    // video keeps its URL, element and position through unrelated status changes.
    const wake=()=>{if(!document.hidden) refresh();};
    document.addEventListener('visibilitychange',wake);
    return ()=>{disposed=true;clearTimeout(timeout);document.removeEventListener('visibilitychange',wake);};
  },[host,open,tick,deny]);

  const latest=cases?.find(c=>c.id===selected);
  const revision=version ?? latest?.revision;
  useEffect(()=>{
    if(!open || !selected || saving.current) return;
    let disposed=false,timer=0;
    const marker=generation.current;
    const current=()=>!disposed && marker===generation.current;
    const apply=(value:Investigation)=>{
      if(!current()) return;
      if(Array.from(host.panel.querySelectorAll('video')).some(v=>(!v.paused && !v.ended) || v.seeking)){
        timer=window.setTimeout(()=>apply(value),500);
        return;
      }
      setDetailError('');
      setItem(old=>old && old.id===value.id && old.revision>value.revision ? old : value);
    };
    const detail=version===null ? {action:'detail' as const,id:selected} : {action:'history' as const,id:selected,revision:version};
    ownerRead(()=>readCases(detail)).then(value=>{
      if(!current()) return;
      renewalAt.current=Date.now()+linkRenewalMs;
      apply(value);
    },e=>{
      if(!current() || deny(e)) return;
      setDetailError(e instanceof Error ? e.message : 'Could not open this review.');
      renewalAt.current=Date.now()+30000;
    });
    return ()=>{disposed=true;clearTimeout(timer);};
  },[open,host,selected,version,revision,renew,deny]);

  useEffect(()=>{
    if(!open) host.panel.querySelectorAll('video').forEach(v=>v.pause());
  },[host,open]);

  // Only explicit navigation replaces a case view. Polls never clear the
  // current case, collapse its panels, reset its notes or scroll to the top.
  function select(id:string,past:number|null=null){
    setSelected(id); setVersion(past); setItem(null); setError(''); setDetailError('');
    renewalAt.current=0;
    host.panel.scrollIntoView({block:'start'});
  }
  async function save(body:Command){
    if(saving.current || version!==null) return;
    saving.current=true; const marker=++generation.current;
    setBusy(true); setError('');
    try {
      const value=await readCases(body);
      if(marker!==generation.current) return;
      if(body.action==='start'){ setEmail(''); lastRequest.current={email:'',requestId:''}; }
      if('id' in body) setNotes(current=>{const next={...current};delete next[body.id];return next;});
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
  const past=version!==null;
  const stale=!!(!past && item && latest && item.revision<latest.revision);
  const disabled=busy || stale || !!detailError || !!readError;
  return createPortal(<>
    <style>{investigationsCSS}</style>
    <div className="iv-main">
      <div className="iv-row iv-nav">
        {selected ? <button className="iv-btn" disabled={busy} onClick={()=>select(past?selected:'')}>{past?'‹ Current case':'‹ All investigations'}</button>
          : <div className="iv-brand">
              <img src={new URL('./resources/company-logo-poster.webp',document.baseURI).href} alt="Cameras Onsite"/>
              <div><div className="iv-eyebrow">Owner only</div><h2>Vision investigations</h2></div>
            </div>}
        <button className="iv-btn" disabled={busy} onClick={()=>{setError('');setRenew(t=>t+1);refresh();}}>Refresh cases</button>
      </div>
      {(error || readError || detailError) && <div className="iv-warning" role="alert">{displayText(error || detailError || readError)}</div>}
      {busy && <p role="status">Saving your request…</p>}
      {selected ? item ?
        <CaseDetail key={item.id} item={item} busy={busy} disabled={disabled} save={save}
          note={notes[selected]||''} setNote={value=>setNotes(current=>({...current,[selected]:value}))}
          past={past} choose={v=>select(selected,v)}/>
        : !detailError && <p role="status">Opening case…</p>
      : <div className="iv-layout">
        <section className="iv-card iv-intake">
          <label htmlFor="ivRequest">Paste an email or describe an incident</label>
          <p className="iv-quiet">Include the site, date, approximate time and what to look for. Use Central time or specify the time zone.</p>
          <textarea id="ivRequest" value={email} autoComplete="off" rows={7} disabled={busy} onChange={e=>setEmail(e.target.value)}
            placeholder="Paste the complete request, including the email date…"/>
          {textLength>20000 && <p className="iv-warning" role="alert">Shorten this request to 20,000 characters.</p>}
          <button className="iv-btn primary" disabled={busy || textLength<5 || textLength>20000} onClick={start}>Start investigation</button>
          <p>Vision will investigate in the background. You can leave COS.</p>
          <p className="iv-quiet">Vision checks the queue hourly. COS will notify you when a draft is ready or needs your input. Only you can approve it.</p>
        </section>
        <section className="iv-list">
          <h3>Recent cases</h3>
          {cases.length===0 && <div className="iv-card"><strong>No cases yet</strong><p className="iv-quiet">Your first investigation will appear here.</p></div>}
          {[...cases].sort((a,b)=>rank(a)-rank(b)||Date.parse(b.updated_at)-Date.parse(a.updated_at)).map(c=>
            <button className="iv-case" disabled={busy} key={c.id} onClick={()=>select(c.id)}>
              <span className="iv-eyebrow">Case {c.id.slice(0,8)}</span>
              <strong>{displayText(c.title) || 'New investigation'}</strong><Stage item={c}/>
            </button>)}
        </section>
      </div>}
    </div>
  </>,host.panel);
}
