import {useEffect, useMemo, useRef, useState} from 'react';
import {itDailyCameraUrl} from '../../it-feature-availability';
import {unitCardPath} from './cameraCardActions';
import {INHAND_URL, VCC_URL} from './cosBoard/boardFix';
import {cosTime} from './cosTime';
import {fieldChecks, type RouterDiagnosis} from './routerCheck';
import {saveRouterCheck, validateRouterSave, type RouterSave} from './routerCheckSave';
import type {RouterDetails, RouterInventory} from './routerDetails';

type Props = {
  details: RouterDetails; now: number; loading: boolean; warning: boolean;
  focus: {productId:string}|null; nextFix: (id:string)=>void; clearFocus: () => void; check: () => Promise<RouterDetails>; accept:(details:RouterDetails) => void;
};
type Result = RouterDiagnosis & {item:RouterInventory};
const order = ['name','product','address','serial','installation','held','review','reading'];
const pending = (r: Result) => order.includes(r.kind);
const labels: Record<string,string> = {name:'Confirm name',product:'Add A#',address:'IP conflict',serial:'Modem',installation:'Installation',held:'On hold',review:'Review',reading:'Reading'};

export function RouterCheckPanel({details, now, loading, focus, clearFocus, nextFix, warning, check, accept}: Props) {
  const results = useMemo(()=>fieldChecks(details,now),[details,now]);
  const queue = results.filter(pending).sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind) || a.item.label.localeCompare(b.item.label));
  const elsewhere = results.filter(r=>r.kind==='external');
  const [panel, setPanel] = useState<{id:string; time:number}|null>(null);
  const [busy, setBusy] = useState<''|'checking'|'saving'>('');
  const [notice, setNotice] = useState(''), [failed,setFailed] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const tokenFor = (r:Result) => r.item.productId + '/' + r.kind;
  const section = useRef<HTMLElement>(null), seen = useRef<Props['focus']>(null);
  const selected = panel && results.find(r=>r.item.productId===panel.id);
  const index = queue.findIndex(r=>r.item.productId===panel?.id);
  const disabled = !!busy || loading;
  // A matched serial can still be offline. Only show success for the current
  // selection after a complete check or a confirmed save and readback.
  const reading = !disabled && !warning && !failed && selected?.kind==='matched' &&
    (!focus || focus.productId===selected.item.productId) ? selected.reading : undefined;
  const online = reading?.status==='online';
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => {
    if (busy==='saving') return;
    dialog.current?.close();
    setPanel(null); setNotice(''); setFailed(false); clearFocus();
  };
  const choose = (id:string) => {
    setPanel({id,time:panel?.time || Date.now()}); setNotice(''); setFailed(false);
  };
  const run = async (id='') => {
    if (disabled) return;
    if (dialog.current) dialog.current.scrollTop = 0;
    setBusy('checking'); setFailed(false); setNotice(''); setPanel(null);
    try {
      const fresh = await check(), time = Date.now();
      if (id && !dialog.current?.open) return;
      const all = fieldChecks(fresh,time);
      const first = all.filter(pending).sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind) || a.item.label.localeCompare(b.item.label))[0];
      const refreshed = all.filter(r=>r.kind==='matched' && queue.some(q=>q.item.productId===r.item.productId));
      if (id && !all.some(r=>r.item.productId===id)) throw Error('This A# is no longer in the field list. Check its placement in mHelp.');
      if (!id && refreshed.length) setNotice('Confirmed on recheck · ' + refreshed.map(r=>r.item.label).join(', '));
      setSent([]);
      setPanel({id:id || first?.item.productId || '', time});
    } catch (e) {
      if (id && !dialog.current?.open) return;
      setFailed(true); setNotice(e instanceof Error ? e.message : 'Check incomplete. Try again.');
    } finally { setBusy(''); }
  };
  useEffect(()=>{
    if (!focus || seen.current===focus || busy==='saving') return;
    if (!dialog.current?.open) dialog.current?.showModal();
    if (disabled) return;
    seen.current=focus; void run(focus.productId);
  },[focus,disabled,busy]);
  const save = async (row:Result, action:RouterSave) => {
    if (disabled || failed || warning) return;
    setBusy('saving'); setNotice('');
    try {
      const result = await saveRouterCheck(row.item, details, action, ()=>!!section.current?.isConnected);
      if (!section.current) return;
      if (result.confirmed && result.updated.inventory) {
        accept(result.updated);
        setPanel({id:row.item.productId,time:Date.now()});
        if (dialog.current) dialog.current.scrollTop=0;
      } else setFailed(true);
      setNotice(result.message);
      setSent(prior=>[...prior,tokenFor(row)]);
    } catch (e) {
      setFailed(true); setNotice(e instanceof Error ? e.message : 'Save unconfirmed. Check again.');
    } finally { setBusy(''); }
  };
  const waiting = queue.filter(r=>r.kind==='reading').length;
  const count = queue.length - waiting;
  const checkLabel = busy==='checking'?'Checking…':panel?'Check again':'Check & Fix';
  const next = queue.length ? queue[(index+1)%queue.length] : null;
  const result = <>
    {notice && <p className="rc-notice" role={failed?'alert':'status'}>{notice}</p>}
    {busy==='checking' && <p role="status">Checking Product IDs, camera IPs and router serials…</p>}
    {panel && (!focus || panel.id===focus.productId) && <>
      <small role="status">Checked COS · {cosTime(panel.time)} CT</small>
      {!focus && !!queue.length && <div className="rc-pick">
        <select aria-label="Choose field unit to fix" value={index<0?'':panel.id} disabled={disabled}
          onChange={e=>choose(e.target.value)}>
          {index<0 && <option disabled value="">Choose another unit</option>}
          {queue.map(r=><option key={r.item.productId} value={r.item.productId}>{r.item.label} · {labels[r.kind]} · A#{r.item.productId}</option>)}
        </select>
        {queue.length>1 && <button type="button" className="secondary" disabled={disabled}
          onClick={()=>choose(queue[(index+1)%queue.length].item.productId)}>Next unit →</button>}
      </div>}
      {selected ? <article className="router-check-current" key={selected.item.productId}>
        <small>A#{selected.item.productId} {index>=0 && ' · '+(index+1)+' of '+queue.length}</small>
        <h3>{selected.item.label}</h3>
        {reading ? <div className={'rc-outcome '+(online?'rc-success':'rc-offline')} role="status">
          <svg aria-hidden="true" viewBox="0 0 32 32" width="32" height="32">
            <circle cx="16" cy="16" r="15" fill="currentColor"/>
            <path d={online?'M9 16l5 5 9-10':'M16 9v8m0 5v.2'} stroke="#071411" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          <div><strong>{selected.title}</strong><small>InHand · {cosTime(reading.at)} CT</small></div>
        </div> : selected.kind!=='matched' && <b>{selected.title}</b>}
        {(reading || selected.kind!=='matched') && <>
          {selected.evidence && <p>{selected.evidence}</p>}
          <p className="rc-step">{selected.step}</p>
        </>}
        {warning && <p role="alert">The saved record may have changed. Check again before confirming.</p>}
        {busy==='saving' ? <p role="status">Checking the record, saving and verifying…</p> :
          !warning && !failed && !sent.includes(tokenFor(selected)) &&
            <Action key={JSON.stringify(selected.item)} row={selected} details={details} now={now} disabled={disabled} save={save}/>}
        {sent.includes(tokenFor(selected)) && pending(selected) && !notice && <small>Save requested. Check the current record again before repeating any change.</small>}
        {selected.kind==='external' && selected.item.checks?.provider==='Reconeyez' &&
          <a href="https://na.reconeyez.com" target="_blank" rel="noopener noreferrer">Open Reconeyez</a>}
      </article> : panel.id ? <p>This A# left the current field list. Check its mHelp placement.</p>
        : <p>No open field link issues. Offline routers still need a separate connection check.</p>}
      {!focus && queue.length>1 && <CopySteps text={queue.map(noteFor).join('\n\n')} label={'Copy all '+queue.length+' steps for IT'}/>}
      {!focus && <button type="button" className="secondary" disabled={disabled} onClick={close}>Close results</button>}
    </>}
  </>;
  return <section ref={section} className="router-check" aria-label="Check and fix field links">
    <button className="rc-primary rc-start" type="button" disabled={disabled} aria-label={checkLabel} onClick={()=>void run()}>
      <span><strong>{checkLabel}</strong>
        <small>{count ? count+(count===1?' link needs attention':' links need attention') : 'Check all field links'}</small>
      </span>
      <span aria-hidden="true">→</span>
    </button>
    <div className="rc-summary">
      <span>{results.length - queue.length - elsewhere.length} linked{waiting>0 && ' · '+waiting+' awaiting InHand'}</span>
      {!!elsewhere.length && <details><summary>{elsewhere.length} outside InHand</summary>
        {elsewhere.map(r=><p key={r.item.productId}>{r.item.label} · {r.title}</p>)}
        {elsewhere.some(r=>r.item.checks?.provider==='Reconeyez') && <a href="https://na.reconeyez.com" target="_blank" rel="noopener noreferrer">Open Reconeyez ↗</a>}
      </details>}
    </div>
    {focus ? <dialog className="router-repair" aria-label={'Fix router for A#'+focus.productId} ref={dialog}
      onCancel={event=>{event.preventDefault(); close();}}>
      <div className="rc-dialog-head"><strong>{reading?'Router status':'Fix router'} · A#{focus.productId}</strong>
        <button type="button" className="secondary" disabled={busy==='saving'} onClick={close}>Close</button>
      </div>
      {loading && !busy && <p role="status">Loading router information…</p>}
      {result}
      {!busy && <div className="rc-footer">
        <button type="button" className="secondary" disabled={disabled}
          onClick={()=>void run(focus.productId)}>{failed?'Retry this unit':'Check again'}</button>
        {next && next.item.productId!==focus.productId && !failed && <button type="button" className={online?'rc-primary':'secondary'} disabled={disabled}
          onClick={()=>nextFix(next.item.productId)}>Next issue →</button>}
      </div>}
    </dialog> : result}
  </section>;
}

const noteFor = (row:Result) => [row.item.label+' · A#'+row.item.productId,row.title,row.evidence,row.step].filter(Boolean).join('\n');
function CopySteps({text,label}:{text:string;label:string}) {
  const [copied,setCopied]=useState(''), [manual,setManual]=useState(false);
  useEffect(()=>{setCopied('');setManual(false);},[text]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied('Copied'); }
    catch { setManual(true); }
  };
  return <>
    <button type="button" className="secondary" onClick={()=>void copy()}>{copied || label}</button>
    {manual && <label>Copy this text for IT<textarea readOnly onFocus={e=>e.target.select()} value={text}/></label>}
  </>;
}

function Action({row,details,now,disabled,save}: {
  row:Result;details:RouterDetails;now:number;disabled:boolean;save:(row:Result,action:RouterSave)=>Promise<void>;
}) {
  const [serial,setSerial]=useState('');
  const c=row.item.checks;
  const action: RouterSave|null = row.kind==='name' && c?.hold==='name' ? {type:'name'} :
    row.kind==='product' && c?.allowProduct ? {type:'product',serial} : row.kind==='serial' && c?.serialEntry ? {type:'serial',serial} : null;
  const check=action && validateRouterSave(row.item,details,action,now);
  if (!pending(row)) return null;
  return <>
    {action && action.type!=='name' && <label>Installed InHand serial
      <input type="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={40} value={serial}
        onChange={e=>setSerial(e.target.value.toUpperCase())} disabled={disabled} placeholder="Full serial on the router"/>
    </label>}
    {check && (serial || !check.allowed && action?.type==='name') && <p role="status">{check.message}</p>}
    {action && <button type="button" disabled={disabled || !check?.allowed} className="rc-primary" onClick={()=>void save(row,action)}>
      {action.type==='name'?'Confirm name for A#'+row.item.productId:action.type==='product'?'Confirm & link A#'+row.item.productId:'Confirm & link router'}
    </button>}
    {row.kind==='serial' && c?.cameraId && c.serialEntry && <a target="_blank" rel="noopener noreferrer"
       href={itDailyCameraUrl('../../camera-detail.html?id='+c.cameraId+'#routerInfo')}>Open Router / network for another provider</a>}
    {row.kind==='address' && <a href={VCC_URL} target="_blank" rel="noopener noreferrer">Compare camera IPs in VCC ↗</a>}
    {row.kind==='address' && c?.cameraId && <a target="_blank" rel="noopener noreferrer"
      href={itDailyCameraUrl('../../camera-detail.html?id='+c.cameraId+'&action=edit-ip')}>Review saved camera IP ↗</a>}
    {row.item.unit && ['address','held','installation','review'].includes(row.kind) &&
      <a href={unitCardPath(row.item.unit)} target="_blank" rel="noopener noreferrer">Open {row.item.unit} in COS ↗</a>}
    {row.kind==='installation' && row.item.unit && <a href={unitCardPath(row.item.unit,'edit-field')}
      target="_blank" rel="noopener noreferrer">Review field address ↗</a>}
    {row.kind!=='name' && <a href={INHAND_URL} target="_blank" rel="noopener noreferrer">Find router in InHand ↗</a>}
    <CopySteps text={noteFor(row)} label="Copy steps for IT"/>
  </>;
}
