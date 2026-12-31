import {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {active, attention, cancellable, CaseError, displayText, labels, readArchived, readCases, readSites, setArchived, type Command, type Investigation} from './client';
import {CustomerReport, customerCopy, period, when} from './Report';
import {Evidence, FootageSoFar} from './Evidence';
import {SaveFile, fileName} from './saveFile';
import {linkedCase,forgetLinkedCase} from './link';
import {cosTime} from '../cosTime';
import {caseSteps,compiledPoster,shortPeriod,centralParts,counts,elapsed,workingSince,filterCases,filters,formProblem,glance,groupGaps,matchSites,quickPick,quicks,requestsFor,sitesWindow,typedUnit,type Filter,type Site,type StartForm} from './caseTools';
import {investigationsCSS} from './style';

export type InvestigationHost={panel:HTMLElement;tab:HTMLButtonElement;leave:()=>void;notify:(message:string)=>void;
  /** The Investigate tab is shared with Footage and Motion: the board decides when it shows. */
  owner?:(isOwner:boolean)=>void;openCases?:()=>void};
const rank=(c:Investigation)=>attention(c.status)?0:active(c.status)?1:2;

function Stage({item}:{item:Investigation}){
  return <>
    <span className="iv-row"><span className={'iv-state '+item.status}>{labels[item.status]}</span>
      <time className="iv-quiet" dateTime={item.updated_at} title={when(item.updated_at)}>{cosTime(item.updated_at,'')}</time></span>
    {item.stage && item.stage!==labels[item.status] && item.status!=='approved' && <span>{displayText(item.stage)}</span>}
    {active(item.status) && <span className="iv-progress"><progress aria-label="Investigation progress" value={item.progress} max="100"/>{Math.round(item.progress)}%</span>}
    {active(item.status) && <span className="iv-quiet">Working for {elapsed(workingSince(item),Date.now()) || 'a moment'}</span>}
    {active(item.status) && /waiting for vision/i.test(item.stage||'') && !!item.evidence?.length &&
      <span className="iv-notice">All footage is saved. Only Vision's write-up is left, so you can watch and save the clips now.</span>}
  </>;
}

function Steps({item}:{item:Investigation}){
  const steps=caseSteps(item);
  if(!steps.length) return null;
  return <ol className="iv-steps" aria-label="Case progress">{steps.map((s,i)=>
    <li key={s.label} className={s.state} aria-current={s.state==='now'||s.state==='stopped'?'step':undefined}><i aria-hidden="true">{s.state==='done'?'✓':s.state==='stopped'?'!':i+1}</i><span>{s.label}</span></li>)}</ol>;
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
  const stopped=attention(item.status) && !ready;
  return <section className={'iv-card iv-review'+(stopped?' iv-answer':'')}>
    {stopped && <><h3>{item.status==='failed'?'This case stopped':'Vision needs your answer'}</h3>
      {item.question && <p className="iv-ask">{displayText(item.question)}</p>}</>}
    {ready && <><h3>Owner decision</h3>
      <p className="iv-quiet">Approval saves this version privately. Nothing is sent to customers.</p></>}
    {confirm ? <>
      <p role="status">{confirm==='approve'?'Approve this report with the coverage and gaps shown?':pending?'Stop background work on this case?':'Cancel this investigation? It stops here and cannot be resumed. You can still clear it out afterwards.'}</p>
      <div className="iv-row iv-actions">
        <button className="iv-btn" onClick={()=>setAsk(null)}>Go back</button>
        <button className={'iv-btn '+(confirm==='approve'?'primary':'alt')} disabled={disabled}
          onClick={()=>save({action:confirm,id:item.id,revision:item.revision})}>{confirm==='approve'?'Confirm approval':'Confirm cancellation'}</button>
      </div>
    </> : pending ? <>
      <p>You can leave COS. If this case stops and needs your answer, COS sends a notification to your phone.</p>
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
      {cancellable(item.status) && <button className="iv-btn alt iv-cancel" disabled={disabled} onClick={()=>setAsk({action:'cancel',revision:item.revision})}>Cancel investigation</button>}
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
    <div className="iv-eyebrow">Private · Owner and IT</div>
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
  const grouped=groupGaps(item.gaps||[]);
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
      <summary>{gaps.length?'Coverage & evidence gaps · '+gaps.length+(grouped.length>1?' on '+grouped.length+' cameras':''):'Recording coverage'}</summary>
      {r && <p>{displayText(r.coverage)}</p>}
      {!!grouped.length && <div className="iv-gaps">{grouped.map(g=><details key={g.camera} className="iv-gap">
        <summary>{displayText(g.camera)} · {g.count} {g.count===1?'gap':'gaps'}</summary>
        <ul>{g.reasons.map(x=><li key={x.text}>{displayText(x.text)}{x.count>1 && <span className="iv-quiet"> · {x.count} times</span>}</li>)}</ul>
      </details>)}</div>}
    </details>}
  </section>;
}

function Glance({item}:{item:Investigation}){
  const g=glance(item);
  const cells:[number,string][]=[[g.moments,g.moments===1?'key moment':'key moments'],[g.cameras,g.cameras===1?'camera':'cameras'],
    [g.pictures,g.pictures===1?'picture':'pictures'],[g.gapCameras,g.gapCameras===1?'camera with gaps':'cameras with gaps']];
  return <dl className="iv-glance" aria-label="At a glance">{cells.map(([n,l])=><div key={l} className={n?undefined:'zero'}><dt>{n}</dt><dd>{l}</dd></div>)}</dl>;
}

// The compiled report plays filling the screen. An iPhone only offers its own full-screen player.
function fillScreen(video:HTMLVideoElement){
  try{
    const doc=video.ownerDocument as Document & {webkitFullscreenElement?:Element};
    if(doc.fullscreenElement || doc.webkitFullscreenElement) return;
    const v=video as HTMLVideoElement & {webkitEnterFullscreen?:()=>void};
    if(v.requestFullscreen) void v.requestFullscreen().catch(()=>v.webkitEnterFullscreen?.());
    else v.webkitEnterFullscreen?.();
  }catch{/* stays in the page */}
}

function CompiledVideo({url,poster}:{url:string;poster?:string}){
  const video=useRef<HTMLVideoElement>(null);
  const [initial]=useState(url);
  const [failed,setFailed]=useState(false);
  return <section className="iv-card iv-compiled" aria-label="Compiled video report">
    <h3>Watch compiled report</h3>
    <p className="iv-quiet">Start here for the assembled evidence. Review the timeline below for individual clips, stills and any gaps.</p>
    <video ref={video} src={initial} poster={poster} controls playsInline preload="none" onError={()=>setFailed(true)} onPlay={e=>{const node=e.currentTarget;node.closest('.iv-body')?.querySelectorAll('video').forEach(other=>{if(other!==node)other.pause();});fillScreen(node);}} aria-label="Compiled report video"/>
    {failed && <p role="alert" className="iv-warning">Playback unavailable. Open the video file above or retry with the latest private link.</p>}
    <button type="button" className="iv-btn" onClick={()=>{const v=video.current;if(!v)return;if(v.src!==url||v.error)v.src=url;setFailed(false);v.play().catch(()=>setFailed(true));}}>Play compiled report</button>
  </section>;
}

const day=(iso:string)=>new Date(iso).toLocaleDateString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric'});

// Clear out (James, 31 Dec 2026): a case leaves the list, COS keeps it in Archived for 90 days,
// then deletes it and its footage for good. A running case is cancelled first.
function ClearOut({item,disabled,clear}:{item:Investigation;disabled:boolean;clear:(on:boolean)=>void}){
  const [ask,setAsk]=useState(false);
  if(item.archived) return <section className="iv-card iv-clear archived">
    <h3>In the archive</h3>
    <p>Cleared out {day(item.archived.at)}. COS deletes this case and its footage for good on <b>{day(item.archived.purgeAfter)}</b>.</p>
    <button className="iv-btn" disabled={disabled} onClick={()=>clear(false)}>Restore to my cases</button>
  </section>;
  if(active(item.status)) return <section className="iv-card iv-clear"><p className="iv-quiet">To clear this case out of your list, cancel it first.</p></section>;
  return <section className="iv-card iv-clear">
    {ask ? <>
      <p role="status">Clear this case out of your list? COS keeps it in Archived for 90 days, then deletes it and its footage for good.</p>
      <div className="iv-row iv-actions">
        <button className="iv-btn" onClick={()=>setAsk(false)}>Go back</button>
        <button className="iv-btn alt" disabled={disabled} onClick={()=>{setAsk(false);clear(true);}}>Clear it out</button>
      </div>
    </> : <>
      <h3>Done with this case?</h3>
      <p className="iv-quiet">Clearing it out takes it off your list. It stays in Archived for 90 days, where you can open or restore it.</p>
      <button className="iv-btn" disabled={disabled} onClick={()=>setAsk(true)}>Clear out</button>
    </>}
  </section>;
}

function CaseDetail(props:ReviewProps & {past:boolean;choose:(revision:number)=>void;clear:(on:boolean)=>void}){
  const {item,disabled,past,choose,clear}=props;
  const decision=useRef<HTMLDivElement>(null);
  const customer=useRef<HTMLDivElement>(null);
  const evidence=useRef<HTMLDivElement>(null);
  const records=[...item.history||[]].filter(h=>h.revision<item.revision).sort((a,b)=>b.revision-a.revision);
  const hasMedia=!!item.evidence?.length;
  const file=item.files;
  const working=active(item.status);
  const keyed=!!item.evidence?.some(e=>e.key || /^\s*Key view\s*·/i.test(e.caption||''));
  const soFar=hasMedia && (working || !keyed);
  const showCustomer=!!item.report && (past || item.status==='ready' || item.status==='approved');
  const day=item.begin?new Date(item.begin*1000).toLocaleDateString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric'}):'';
  const base=[displayText(item.shortSite||item.site?.split(' · ')[0]||item.title||'COS case'),day];
  return <div className="iv-body">
    <section className="iv-card iv-heading">
      <div className="iv-eyebrow">Case {item.id.slice(0,8)}{past?' · Previous review · Read only':''}</div>
      <h2>{displayText(item.title) || 'New investigation'}</h2>
      {item.site && item.site!==item.title && <strong>{displayText(item.site)}</strong>}
      {period(item) && <p className="iv-quiet iv-period" title={period(item)}>{shortPeriod(item) || period(item)}</p>}
      <Steps item={item}/>
      <div className="iv-list" role="status"><Stage item={item}/></div>
      {item.question && (past || !attention(item.status) || item.status==='ready') && <p className="iv-warning">{displayText(item.question)}</p>}
      {item.status==='approved' && <p className="iv-notice">Approved privately. Nothing was sent.</p>}
      {hasMedia && <Glance item={item}/>}
      {(hasMedia || showCustomer || (!past && item.status==='ready')) && <div className="iv-links">
        {hasMedia && <button className="iv-btn" onClick={()=>evidence.current?.scrollIntoView({block:'start'})}>{soFar?'Watch footage so far':'View case footage & timeline'}</button>}
        {showCustomer && <button className="iv-btn" onClick={()=>customer.current?.scrollIntoView({block:'start'})}>Customer report</button>}
        {!past && item.status==='ready' && <button className="iv-btn" onClick={()=>decision.current?.scrollIntoView({block:'start'})}>Review decision</button>}
      </div>}
      {(file?.pdf || file?.video) && <div className="iv-links iv-files">
        {file.pdf && <SaveFile primary url={file.pdf} kind="pdf" label="Report" name={fileName([...base,'report'],'pdf')}/>}
        {file.video && <SaveFile url={file.video} kind="video" label="Video" name={fileName([...base,'video'],'video')}/>}
        {file.pdf && <a className="iv-btn" href={file.pdf} target="_blank" rel="noopener noreferrer">Open report</a>}
        {file.video && <a className="iv-btn" href={file.video} target="_blank" rel="noopener noreferrer">Open video file</a>}
      </div>}
      {!past && !!records.length && <details className="iv-fold">
        <summary>Previous reviews · {records.length}</summary>
        <div className="iv-list">{records.map(h=><button className="iv-btn iv-history" key={h.revision} disabled={disabled}
          onClick={()=>choose(h.revision)}><span>Version {h.revision} · {displayText(h.status.replaceAll('_',' '))}</span>
          <time>{when(h.at)}</time></button>)}</div>
      </details>}
      {item.email && <details className="iv-fold"><summary>Private request & notes</summary><div className="iv-note">{displayText(item.email)}</div></details>}
    </section>
    {file?.video && <CompiledVideo url={file.video} poster={compiledPoster(item.evidence)}/>}
    {!past && item.status!=='ready' && <Review {...props}/>}
    <Findings item={item}/>
    {hasMedia && <div ref={evidence} className="iv-anchor">{soFar?<FootageSoFar item={item} working={working}/>:<Evidence item={item}/>}</div>}
    <Sources item={item}/>
    {showCustomer && <div ref={customer}><CustomerReport item={item}/></div>}
    {!past && item.status==='ready' && <div className="iv-anchor" ref={decision}><Review {...props}/></div>}
    {!past && <ClearOut item={item} disabled={disabled} clear={clear}/>}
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
  const blank:StartForm={site:'',first:'',last:'',from:'',to:'',focus:'',unit:''};
  const [form,setForm]=useState<StartForm>(blank);
  const [paste,setPaste]=useState(false);
  const [newOpen,setNewOpen]=useState(false);
  const intakeRef=useRef<HTMLElement>(null);
  const [sites,setSites]=useState<Site[]|null>(null);
  const [sitesOff,setSitesOff]=useState(false);
  const [multi,setMulti]=useState(false);
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState<Filter>('all');
  const [notice,setNotice]=useState('');
  const [archived,setArchivedList]=useState<Investigation[]|null>(null);
  const [archiveOpen,setArchiveOpen]=useState(false);
  const [archiveError,setArchiveError]=useState('');
  const batch=useRef<{key:string;ids:string[]}>({key:'',ids:[]});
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
    if(host.owner) host.owner(cases!==null); else host.tab.hidden=cases===null;
    if(count) host.tab.dataset.count=String(count); else delete host.tab.dataset.count;
    // A case that stopped on a question or failed is waiting on the Owner: the count turns red.
    if(cases?.some(c=>c.status==='needs_input'||c.status==='failed')) host.tab.dataset.urgent=''; else delete host.tab.dataset.urgent;
    host.tab.setAttribute('aria-label',count ? 'Investigations · '+count+' need review' : 'Investigations');
    if(cases && followLink.current){
      followLink.current=false;
      const id=linkedCase();
      // The list includes only recent cases. The detail endpoint also
      // checks ownership for an older case opened from its report.
      if(id){
        if(host.openCases) host.openCases(); else host.tab.click();
        setSelected(id);
        forgetLinkedCase();
      }
    }
  },[host,cases]);

  // The COS register for the chosen days, so the site can be picked rather than typed.
  const owner=cases!==null, formOpen=owner && open && !paste && !selected && !linkedCase();
  const sitesFor=sitesWindow(form.first, multi?form.last:'', Math.floor(Date.now()/3600000)*3600000);
  const sitesKey=sitesFor.begin+'-'+sitesFor.end;
  useEffect(()=>{
    if(!formOpen) return;
    let live=true;
    readSites(sitesFor.begin,sitesFor.end).then(list=>{ if(live){ setSites(list); setSitesOff(false); } })
      .catch(()=>{ if(live) setSitesOff(true); });
    return ()=>{ live=false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[formOpen,sitesKey]);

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
  async function loadArchive(){
    try{ setArchivedList(await ownerRead(()=>readArchived())); setArchiveError(''); }
    catch(e){ if(!deny(e)) setArchiveError(e instanceof Error?e.message:'Archived cases could not be read.'); }
  }
  async function clearOut(id:string,on:boolean){
    if(saving.current) return;
    saving.current=true; const marker=++generation.current;
    setBusy(true); setError('');
    try{
      const a=await setArchived(id,on);
      if(marker!==generation.current) return;
      if(on && a){
        setCases(current=>current && current.filter(c=>c.id!==id));
        previous.current=previous.current && previous.current.filter(c=>c.id!==id);
        select(''); setItem(null);
        setNotice('Case '+id.slice(0,8)+' cleared out. It stays in Archived until '+day(a.purgeAfter)+'.');
      } else {
        setArchivedList(list=>list && list.filter(c=>c.id!==id));
        setItem(current=>current && current.id===id ? {...current,archived:undefined} : current);
        setNotice('Case '+id.slice(0,8)+' is back in your cases.');
      }
      if(archiveOpen || !on) void loadArchive();
    }catch(e){
      if(!deny(e)) setError(e instanceof Error?e.message:'COS could not confirm this. Refresh and check the case.');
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
  // One case per day. Each text keeps its own request id, so pressing the button again after a lost
  // connection repeats the same requests and never starts a day twice.
  async function startForm(){
    const texts=requestsFor({...form,last:multi?form.last:''});
    if(!texts.length || saving.current || version!==null) return;
    const key=texts.join('\u0000');
    if(batch.current.key!==key) batch.current={key,ids:texts.map(()=>crypto.randomUUID())};
    saving.current=true; const marker=++generation.current;
    setBusy(true); setError(''); setNotice('');
    const made:Investigation[]=[];
    try{
      for(let i=0;i<texts.length;i++){
        const value=await readCases({action:'start',email:texts[i],requestId:batch.current.ids[i]});
        if(marker!==generation.current) return;
        made.push(value);
        setCases(current=>current && [value,...current.filter(c=>c.id!==value.id)]);
      }
      batch.current={key:'',ids:[]};
      setForm(blank); setMulti(false);
      if(made.length===1){ select(made[0].id); setItem(made[0]); }
      else setNotice('Started '+made.length+' cases, one for each day. Vision works on them in the background.');
    }catch(e){
      if(!deny(e)){
        const why=e instanceof Error?e.message:'Request unconfirmed. Refresh and check these cases.';
        setError((made.length?'Started '+made.length+' of '+texts.length+' cases. ':'')+why+(made.length?' Press Start again to finish the rest.':''));
      }
    }finally{
      saving.current=false; setBusy(false); refresh();
    }
  }
  const setField=(k:keyof StartForm)=>(e:{target:{value:string}})=>setForm(f=>({...f,[k]:e.target.value}));
  const pickSite=(s:Site)=>setForm(f=>({...f,site:s.site,picked:s.site,unit:typedUnit(s,f.site)||(f.unit&&s.units.includes(f.unit)?f.unit:'')}));
  const listRef=useRef<HTMLElement>(null);
  const pickedSite=form.picked ? sites?.find(s=>s.site===form.picked) : undefined;
  const suggestions=!form.picked && sites ? matchSites(sites,form.site) : [];
  const problem=formProblem({...form,last:multi?form.last:''});
  if(!cases) return null;
  const textLength=email.trim().length;
  const tally=counts(cases);
  const shown=filterCases(cases,query,filter);
  const past=version!==null;
  const stale=!!(!past && item && latest && item.revision<latest.revision);
  const disabled=busy || stale || !!detailError || !!readError;
  return createPortal(<>
    <style>{investigationsCSS}</style>
    <div className="iv-main">
      {selected ? <div className="iv-row iv-nav">
          <button className="iv-btn" disabled={busy} onClick={()=>select(past?selected:'')}>{past?'‹ Current case':'‹ All investigations'}</button>
          <button className="iv-btn" disabled={busy} onClick={()=>{setError('');setRenew(t=>t+1);refresh();}}>Refresh cases</button>
        </div>
        : <header className="iv-hero">
          <img className="iv-hero-mark" src={new URL('./resources/cos-wordmark.webp',document.baseURI).href} alt="Cameras Onsite" width={1451} height={506}/>
          <div className="iv-hero-text">
            <div className="iv-eyebrow">Owner and IT</div>
            <h2>Vision investigations</h2>
            <p className="iv-hero-line">Vision looks through the footage for you, in the background. You approve every report.</p>
          </div>
          <div className="iv-hero-side">
            <div className="iv-hero-stats" aria-label="Cases right now">
              <span className={'iv-hero-stat needs'+(tally.needs?' on':'')}><b>{tally.needs}</b>need you</span>
              <span className="iv-hero-stat working"><b>{tally.working}</b>working</span>
              <span className="iv-hero-stat done"><b>{tally.done}</b>done</span>
            </div>
            <button className="iv-btn" disabled={busy} onClick={()=>{setError('');setRenew(t=>t+1);refresh();}}>Refresh cases</button>
          </div>
        </header>}
      {(error || readError || detailError) && <div className="iv-warning" role="alert">{displayText(error || detailError || readError)}</div>}
      {busy && <p role="status">Saving your request…</p>}
      {selected ? item ?
        <CaseDetail key={item.id} item={item} busy={busy} disabled={disabled} save={save}
          note={notes[selected]||''} setNote={value=>setNotes(current=>({...current,[selected]:value}))}
          past={past} choose={v=>select(selected,v)} clear={on=>void clearOut(item.id,on)}/>
        : !detailError && <p role="status">Opening case…</p>
      : <div className="iv-layout">
        {cases.length>0 && !newOpen && <button type="button" className="iv-btn primary iv-new" disabled={busy}
          onClick={()=>{setNewOpen(true);requestAnimationFrame(()=>intakeRef.current?.scrollIntoView({block:'start'}));}}>+ New investigation</button>}
        <section ref={intakeRef} className={'iv-card iv-intake'+(cases.length>0&&!newOpen?' closed':'')}>
          <div className="iv-row"><h3>New investigation</h3>
            {cases.length>0 && <button type="button" className="iv-link iv-close" disabled={busy} onClick={()=>setNewOpen(false)}>Close</button>}
            <button type="button" className="iv-btn" disabled={busy} onClick={()=>setPaste(v=>!v)}>{paste?'Fill in the details':'Paste an email instead'}</button></div>
          {paste ? <>
            <label htmlFor="ivRequest">Paste an email or describe an incident</label>
            <p className="iv-quiet">Include the site, date, approximate time and what to look for. Use Central time or specify the time zone.</p>
            <textarea id="ivRequest" value={email} autoComplete="off" rows={7} disabled={busy} onChange={e=>setEmail(e.target.value)}
              placeholder="Paste the complete request, including the email date…"/>
            {textLength>20000 && <p className="iv-warning" role="alert">Shorten this request to 20,000 characters.</p>}
            <button className="iv-btn primary" disabled={busy || textLength<5 || textLength>20000} onClick={start}>Start investigation</button>
          </> : <>
            <label htmlFor="ivSite">Site, customer, street or unit</label>
            <input id="ivSite" className="iv-input" value={form.site} disabled={busy} autoComplete="off" maxLength={200}
              onChange={e=>setForm(f=>({...f,site:e.target.value,picked:undefined}))} placeholder="Inteplast, 7255 Neuhaus or Solar Spotter 007"
              aria-describedby="ivSiteHelp"/>
            {pickedSite ? <p id="ivSiteHelp" className="iv-picked" role="status"><span>✓ Found in COS · {pickedSite.units.length} unit{pickedSite.units.length===1?'':'s'}</span>
                <button type="button" className="iv-link" disabled={busy} onClick={()=>setForm(f=>({...f,picked:undefined,unit:''}))}>Change</button></p>
              : suggestions.length ? <div id="ivSiteHelp" className="iv-picks" role="listbox" aria-label="COS sites">{suggestions.map(s=>
                  <button key={s.site} type="button" role="option" aria-selected="false" className="iv-pick" disabled={busy} onClick={()=>pickSite(s)}>
                    <b>{s.site}</b><span>{s.units.join(' · ')}</span></button>)}</div>
              : <p id="ivSiteHelp" className="iv-quiet">{sitesOff ? 'COS sites could not be loaded. Type the site and Vision will look it up.'
                  : form.site.trim().length>=2 && sites ? 'No COS site matches. Vision will look it up from what you typed.'
                  : 'Pick the site from COS so the case starts without questions.'}</p>}
            <div className="iv-quicks" role="group" aria-label="Quick times">{quicks.map(q=>
              <button key={q.id} type="button" className="iv-btn" disabled={busy} onClick={()=>{setMulti(false);setForm(f=>({...f,...quickPick(q.id,Date.now())}));}}>{q.label}</button>)}</div>
            <div className="iv-fields">
              <label htmlFor="ivDay">{multi?'First day':'Day'}<input id="ivDay" className="iv-input" type="date" value={form.first} disabled={busy} max={centralParts(Date.now()).date} onChange={setField('first')}/></label>
              {multi && <label htmlFor="ivLast">Last day<input id="ivLast" className="iv-input" type="date" value={form.last} disabled={busy} min={form.first||undefined} max={centralParts(Date.now()).date} onChange={setField('last')}/></label>}
              <label htmlFor="ivFrom">From<input id="ivFrom" className="iv-input" type="time" value={form.from} disabled={busy} onChange={setField('from')}/></label>
              <label htmlFor="ivTo">To<input id="ivTo" className="iv-input" type="time" value={form.to} disabled={busy} onChange={setField('to')}/></label>
            </div>
            <button type="button" className="iv-link" disabled={busy} onClick={()=>setMulti(v=>!v)}>{multi?'Just one day':'Several days · one case per day'}</button>
            <label htmlFor="ivFocus">What to look for</label>
            <textarea id="ivFocus" rows={2} value={form.focus} disabled={busy} maxLength={400} autoComplete="off" onChange={setField('focus')} placeholder="Equipment leaving, a truck at the gate, a person near the fence…"/>
            <label htmlFor="ivUnit">Unit or camera <span className="iv-quiet">(optional)</span></label>
            {pickedSite ? <select id="ivUnit" className="iv-input" value={form.unit} disabled={busy} onChange={setField('unit')}>
                <option value="">Any unit at this site</option>{pickedSite.units.map(u=><option key={u} value={u}>{u}</option>)}</select>
              : <input id="ivUnit" className="iv-input" value={form.unit} disabled={busy} autoComplete="off" maxLength={120} onChange={setField('unit')} placeholder="Spotter 012"/>}
            {problem && (form.site||form.first||form.from||form.to) && <p className="iv-quiet" role="status">{problem}</p>}
            <button className="iv-btn primary" disabled={busy || !!problem} onClick={()=>void startForm()}>
              {multi && form.last && form.last!==form.first ? 'Start investigations' : 'Start investigation'}</button>
          </>}
          <p>Vision will investigate in the background. You can leave COS.</p>
          <p className="iv-quiet">Vision checks the queue hourly. COS will notify you when a draft is ready or needs your input. Only you can approve it.</p>
        </section>
        <section className="iv-list iv-cases" ref={listRef}>
          <h3>Cases</h3>
          {notice && <p className="iv-notice" role="status">{notice}</p>}
          {cases.length>0 && <>
            <input className="iv-input" type="search" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Find a case"
              placeholder="Find a case by site, customer or summary" autoComplete="off"/>
            <div className="iv-chips" role="group" aria-label="Show">{filters.map(f=>
              <button key={f.id} type="button" className={'iv-chip'+(filter===f.id?' on':'')} aria-pressed={filter===f.id} onClick={()=>setFilter(f.id)}>
                {f.label} <b>{tally[f.id]}</b></button>)}</div>
          </>}
          {cases.length===0 && <div className="iv-card"><strong>No cases yet</strong><p className="iv-quiet">Your first investigation will appear here.</p></div>}
          {cases.length>0 && shown.length===0 && <div className="iv-card"><strong>No case matches</strong><p className="iv-quiet">Try fewer words, or choose All.</p></div>}
          {[...shown].sort((a,b)=>rank(a)-rank(b)||Date.parse(b.updated_at)-Date.parse(a.updated_at)).map(c=>
            <button className={'iv-case '+c.status} disabled={busy} key={c.id} onClick={()=>select(c.id)}>
              <span className="iv-eyebrow">Case {c.id.slice(0,8)}</span>
              <strong>{displayText(c.title) || 'New investigation'}</strong><Stage item={c}/>
            </button>)}
          <details className="iv-fold iv-archive" open={archiveOpen}
            onToggle={e=>{const on=(e.currentTarget as HTMLDetailsElement).open;setArchiveOpen(on);if(on)void loadArchive();}}>
            <summary>Archived{archived?' · '+archived.length:''}</summary>
            <p className="iv-quiet">Cleared-out cases stay here for 90 days, then COS deletes them and their footage for good.</p>
            {archiveError && <p className="iv-warning" role="alert">{archiveError}</p>}
            {archiveOpen && !archived && !archiveError && <p role="status">Opening the archive…</p>}
            {archived?.length===0 && <p className="iv-quiet">Nothing cleared out.</p>}
            {archived?.map(c=><div className="iv-arch-row" key={c.id}>
              <button type="button" className={'iv-case '+c.status} disabled={busy} onClick={()=>select(c.id)}>
                <span className="iv-eyebrow">Case {c.id.slice(0,8)} · {labels[c.status]}</span>
                <strong>{displayText(c.title) || 'Investigation'}</strong>
                <span className="iv-quiet">Cleared {day(c.archived!.at)} · deleted {day(c.archived!.purgeAfter)}</span>
              </button>
              <button type="button" className="iv-btn" disabled={busy} onClick={()=>void clearOut(c.id,false)}>Restore</button>
            </div>)}
          </details>
        </section>
      </div>}
    </div>
  </>,host.panel);
}
