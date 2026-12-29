// @ts-nocheck
// The signed-in board observes durable firmware jobs. A card can check and submit one confirmed batch.
// Closing a card, changing views or losing a tab never drives, cancels or repeats a camera command.
import {firmwareOfferMode} from '../cameraFirmware';
import {resetQuestion} from './boardRestart';

export const FW_CSS = `
.fw .fw-body{display:flex;flex-direction:column;gap:12px}
.fw .fw-head{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid var(--cos-hair,rgba(255,255,255,.08))}
.fw .fw-dot{flex:0 0 12px;height:12px;border-radius:50%;margin-top:5px;background:rgba(255,255,255,.35)}
.fw .fw-head.ok .fw-dot{background:#2ecc71;box-shadow:0 0 0 4px rgba(46,204,113,.15)}
.fw .fw-head.warn .fw-dot{background:#f2c14e;box-shadow:0 0 0 4px rgba(242,193,78,.15)}
.fw .fw-head.warn{border-color:rgba(242,193,78,.4);background:rgba(242,193,78,.075)}
.fw .fw-head.err .fw-dot{background:#e74c3c;box-shadow:0 0 0 4px rgba(231,76,60,.15)}
.fw .fw-head.run .fw-dot{background:var(--cos-lux,#7fb0ff);animation:fwb 1.2s ease-in-out infinite alternate}
@keyframes fwb{from{opacity:.35}to{opacity:1}}
.fw .fw-head-t{font-size:16px;font-weight:700;line-height:1.35}
.fw .fw-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.fw .fw-chip{font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:rgba(255,255,255,.07)}
.fw .fw-chip.ok{color:#5fdc93}.fw .fw-chip.warn{color:#f2c14e}.fw .fw-chip.bad{color:#ff8a7d}.fw .fw-chip.run{color:var(--cos-lux,#7fb0ff)}
.fw .fw-actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.fw .fw-go{padding:13px 22px;border-radius:12px;border:0;background:var(--cos-gold-button,#7fb0ff);color:var(--cos-gold-button-ink,#ffffff);font:inherit;font-size:16px;font-weight:800;cursor:pointer;min-height:48px}
.fw .fw-alt{padding:11px 16px;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer;min-height:46px}
.fw .fw-link{padding:8px 4px;border:0;background:none;color:inherit;opacity:.75;font:inherit;font-size:13px;text-decoration:underline;cursor:pointer;min-height:40px}
.fw button:disabled{opacity:.5;cursor:default}
.fw .fw-sure{padding:12px 14px;border-radius:12px;border:1px solid rgba(242,193,78,.5);background:rgba(242,193,78,.08)}
.fw .fw-sure p{margin:0 0 10px;font-size:14px;line-height:1.45}
.fw .fw-sure .fw-actions{gap:8px}
.fw .fw-msg{padding:9px 12px;border-radius:10px;background:rgba(255,255,255,.05);font-size:14px;line-height:1.4;border-left:3px solid rgba(255,255,255,.2)}
.fw .fw-msg.err{border-left-color:#e74c3c}.fw .fw-msg.ok{border-left-color:#2ecc71}.fw .fw-msg.warn{border-left-color:#f2c14e}.fw .fw-msg.run{border-left-color:var(--cos-lux,#7fb0ff)}
.fw .fw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,280px),1fr));gap:10px}
.fw .fw-cam{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid var(--cos-hair,rgba(255,255,255,.08))}
.fw .fw-cam.update{border-color:rgba(242,193,78,.45)}.fw .fw-cam.run{border-color:rgba(74,134,255,.6)}.fw .fw-cam.bad{border-color:rgba(231,76,60,.4)}.fw .fw-cam.ok{border-color:rgba(46,204,113,.3)}
.fw .fw-cam-h{display:flex;justify-content:space-between;align-items:center;gap:8px}
.fw .fw-cam-h b{font-size:16px}
.fw .fw-tag{font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:rgba(255,255,255,.08);white-space:nowrap}
.fw .fw-tag.ok{background:rgba(46,204,113,.16);color:#5fdc93}.fw .fw-tag.bad{background:rgba(231,76,60,.16);color:#ff8a7d}.fw .fw-tag.warn{background:rgba(242,193,78,.16);color:#f2c14e}.fw .fw-tag.run{background:rgba(74,134,255,.16);color:var(--cos-lux,#7fb0ff)}
.fw .fw-vs{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;font-size:14px;margin:0}
.fw .fw-vs dt{opacity:.65}.fw .fw-vs dd{margin:0;font-weight:600}
.fw .fw-vs dd.new{color:#f2c14e}
.fw .fw-code{font-size:12px;opacity:.8;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;margin:-4px 0 0}
.fw .fw-steps{display:grid;grid-template-columns:repeat(5,1fr);gap:4px;margin:2px 0 0;padding:0;list-style:none}
.fw .fw-steps li{font-size:11px;text-align:center;opacity:.5;padding-top:8px;border-top:3px solid rgba(255,255,255,.12)}
.fw .fw-steps li.done{opacity:.85;border-top-color:#2ecc71}
.fw .fw-steps li.now{opacity:1;font-weight:700;border-top-color:var(--cos-lux,#7fb0ff)}
.fw .fw-bar{height:8px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden}
.fw .fw-bar>i{display:block;height:100%;background:var(--cos-lux,#7fb0ff);transition:width .6s}
.fw .fw-note{font-size:13px;opacity:.85;margin:0;line-height:1.4}
.fw .fw-cam .fw-alt,.fw .fw-cam .fw-go{width:100%}
.fw .fw-cam .fw-review{margin-top:auto;border-color:#7fb0ff;color:#f2dca8}
.fw .fw-last{font-size:12px;opacity:.6;margin:0}
.fw .fw-how{font-size:13px;opacity:.8}
.fw .fw-how summary{cursor:pointer;min-height:36px;display:flex;align-items:center}
.fw .fw-how p{margin:4px 0;line-height:1.45}
.fw .fw-units{display:grid;gap:10px}
.fw .fw-unit{display:flex;flex-direction:column;gap:10px;min-width:0;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid var(--cos-hair,rgba(255,255,255,.08))}
.fw .fw-unit.bad{border-color:rgba(231,76,60,.4)}
.fw .fw-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.08)}
.fw .fw-row>div{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}
.fw .fw-row p{margin:0}
.fw .fw-row .fw-sure{flex:1 1 100%}
@media (max-width:560px){ .fw .fw-row>button{flex:1 1 100%} .fw .fw-actions>button{flex:1 1 100%} .fw .fw-grid{grid-template-columns:1fr} .fw .fw-head-t{font-size:15px} }
.fw .fw-cam,.fw .fw-sure{min-width:0;overflow-wrap:anywhere}
.fw .fw-cam-h{flex-wrap:wrap}
.fw .fw-vs{grid-template-columns:auto minmax(0,1fr)}
.fw .fw-steps li{border:0;padding-top:0}
.fw .fw-steps li.now{color:var(--cos-lux,#7fb0ff)}
.fw .fw-cam.ok .fw-bar>i{background:#5fdc93}
.fw .fw-last{opacity:.8}
.fw .fw-requester{margin:0;font-size:14px;line-height:1.4;overflow-wrap:anywhere}
.fw .fw-requester span{opacity:.75}
.fw .fw-requester strong{color:var(--cos-lux,#7fb0ff)}
.fw .fw-queue-summary{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px 10px;overflow-wrap:anywhere}
.fw .fw-queue-summary span,.fw .fw-queue-position{font-size:13px;color:var(--cos-lux,#7fb0ff);font-weight:700}
.fw .fw-queue-position{margin:0}
.fw .fw-times{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 10px;margin:0;font-size:12px;line-height:1.4}
.fw .fw-times dt{opacity:.7}.fw .fw-times dd{margin:0}
#fwActivity{display:flex;align-items:center;justify-content:center;gap:6px;color:var(--cos-lux,#7fb0ff);border:1px solid var(--cos-lux-soft,rgba(74,134,255,.45));background:var(--s2);padding:8px 12px;font:inherit;font-weight:750;font-size:14px;line-height:1.3;border-radius:11px;min-height:40px;cursor:pointer;flex:none;white-space:nowrap}
#fwActivity span{font-size:12px;color:var(--tx2)}
#fwActivity.run span{color:#f2c14e}
#fwActivity.warn span{color:#ff998d}
#fwJobs{border:1px solid var(--cos-hair,#383f4b);border-radius:20px;background:var(--bg,#0a0e15);color:var(--tx,#fff);padding:0 18px 18px;width:min(710px,94vw);max-height:88dvh;overscroll-behavior:contain;box-shadow:0 18px 80px rgba(0,0,0,.55)}
#fwJobs::backdrop{background:rgba(2,5,10,.82)}
#fwJobs .fw-title{position:sticky;top:0;z-index:1;display:flex;gap:8px;align-items:center;background:var(--bg,#0a0e15);padding:12px 0}
#fwJobs .fw-title strong{flex:1;font-size:18px}
#fwJobs .fw-title button{padding:7px 11px;font-size:14px}
#fwJobs .fw-cam .fw-alt{margin-top:auto}
#fwJobs .fw-results{display:grid;gap:10px}
#fwJobs .fw-results>strong{margin-top:10px;font-size:16px}
#fwJobs .fw-views{display:flex;gap:4px;background:var(--s2,rgba(255,255,255,.04));border-radius:12px;padding:4px;margin-bottom:12px}
#fwJobs .fw-views button{flex:1;min-height:42px;padding:6px;border-color:transparent;font-size:14px}
#fwJobs .fw-views button[aria-pressed=true]{color:var(--cos-lux,#7fb0ff);background:rgba(74,134,255,.1);border-color:var(--cos-lux-soft,rgba(74,134,255,.45))}
#fwJobs .fw-details summary{cursor:pointer;min-height:36px;display:flex;align-items:center;gap:6px;font-size:13px;font-weight:650}
#fwJobs .fw-details summary::before{content:'+'}
#fwJobs .fw-details[open] summary::before{content:'−'}
#fwJobs .fw-details p{margin:4px 0}
@media(max-width:619px){
  #cosb:not(.tv):has(#fwActivity) .asof .wrap{min-height:102px}
  #cosb:not(.tv):has(#fwActivity) .topbtns{flex-direction:column-reverse;gap:6px;align-items:stretch}
  #fwActivity{padding:4px 6px;flex-direction:column;gap:0;font-size:13px}
  #fwActivity span{font-size:11px}
  #fwJobs{padding:0 12px 12px}
  #fwJobs .fw-title strong{font-size:16px}
}
@media(prefers-reduced-motion:reduce){.fw .fw-head.run .fw-dot{animation:none}.fw .fw-bar>i{transition:none}}
`;

const pending = new Set(['queued','checking','starting','downloading','installing','restarting','verifying','updating']);
const attention = new Set(['held','failed','timeout']);
export const fwBusy = c => pending.has(c?.state);
const queueOrder=(a,b)=>(a.state==='queued')-(b.state==='queued') ||
  (a.queue_position??Number.MAX_SAFE_INTEGER)-(b.queue_position??Number.MAX_SAFE_INTEGER);
const cellularRule='COS updates one camera at a time across the fleet. Field cameras share a cellular connection with video.';
export const fwCanUpdate = (c,live) => live===true && firmwareOfferMode(c)==='update';
export const fwCanReview = (c,live) => live===true && firmwareOfferMode(c)==='review_one';

export function fwWord(c){
  const pct = c.percent ?? c.progress?.percent;
  switch(c.state){
    case 'current': return {text:'Up to date',tone:'ok'};
    case 'update': return {text:'Update available',tone:'warn'};
    case 'review_one': return {text:'Review first',tone:'warn'};
    case 'queued': return {text:'Queued',tone:'run'};
    case 'checking': return {text:'Checking camera',tone:'run'};
    case 'starting': return {text:'Starting…',tone:'run'};
    case 'updating':
    case 'downloading': return {text:c.progress?.phase==='installing' ? 'Installing' : pct!=null ? 'Downloading '+pct+'%' : 'Downloading',tone:'run'};
    case 'installing': return {text:'Installing',tone:'run'};
    case 'restarting': return {text:'Restarting',tone:'run'};
    case 'verifying': return {text:'Verifying',tone:'run'};
    case 'done': return {text:'Updated',tone:'ok'};
    case 'failed': return {text:'Update failed',tone:'bad'};
    case 'held': return {text:'On hold',tone:'bad'};
    case 'timeout': return {text:'Not verified',tone:'bad'};
    case 'cloud_bad': return {text:'Build on hold',tone:'bad'};
    case 'blocked': return {text:'Blocked',tone:'bad'};
    case 'unsupported': return {text:'Unsupported',tone:''};
    case 'offline': return {text:'Not answering',tone:'bad'};
    case 'no_cloud': return {text:'Cloud unavailable',tone:'warn'};
    default: return {text:'Not checked',tone:''};
  }
}

const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export function fwBuild(v){
  const m = String(v||'').match(/\.(\d{2})(\d{2})(\d{2})$/);
  if(!m || +m[2]<1 || +m[2]>12 || +m[3]<1 || +m[3]>31) return v || 'Not read';
  return MON[+m[2]-1]+' '+(+m[3])+', 20'+m[1]+' build';
}
export function fwName(n){
  const s = String(n||'').trim();
  const a = s.match(/\/\s*(.+)$/); if(a) return a[1];
  const b = s.match(/_(\d+)$/); if(b) return 'Cam '+(+b[1]);
  return s || 'Camera';
}
const ct = new Intl.DateTimeFormat('en-US',{
  month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'
});
const stamp = v => v && Number.isFinite(Date.parse(v)) ? ct.format(new Date(v))+' CT' : '';

// A five-stage bar, not a timer. The camera only reports a numeric percentage for its download.
export function fwStage(c){
  if(c.state==='done') return 5;
  if(c.state==='verifying') return 4;
  if(c.state==='restarting') return 3;
  if(c.state==='installing' || c.progress?.phase==='installing') return 2;
  if(['updating','downloading','starting'].includes(c.state)) return 1;
  return fwBusy(c) ? 0 : -1;
}
export function fwProgress(c){
  const stage = fwStage(c);
  if(stage<0) return null;
  const part = stage===1 ? c.percent ?? c.progress?.percent ?? 0 : 0;
  return {stage, value:stage*20+Math.max(0,Math.min(100,part))/5};
}
export function fwSummary(cams){
  const n=cams.length, running=cams.filter(fwBusy).length;
  if(!n) return {text:'No cameras found for this unit.',tone:'warn'};
  if(running && !cams.some(c=>c.camera_id && fwBusy(c))) return {text:'A camera reports an update outside the COS queue. Check again for its latest status.',tone:'run'};
  if(running) return {text:running+' pending. You can leave this card and follow progress in Firmware activity.',tone:'run'};
  const stopped=cams.find(c=>attention.has(c.state));
  if(stopped) return {text:fwName(stopped.camera)+' · '+fwWord(stopped).text+'. Check again before updating another camera.',tone:'err'};
  const ready=cams.filter(c=>fwCanUpdate(c,true)).length;
  const review=cams.filter(c=>fwCanReview(c,true)).length;
  const other=cams.filter(c=>!['current','done'].includes(c.state) && !fwCanUpdate(c,true)).length;
  if(review) return {text:ready ? ready+' ready to update. Review flagged offers one camera at a time.' :
    'Another camera rejected this build. Choose one camera to review before updating.',tone:'warn'};
  if(ready) return {text:ready+' of '+n+(n===1?' camera has':' cameras have')+' newer firmware.'+(other?' Check the other results below.':''),tone:'warn'};
  if(other) return {text:other+' of '+n+(other===1?' needs':' need')+' review. See each camera below.',tone:'err'};
  return {text:n===1?'This camera is up to date.':'All '+n+' cameras are up to date.',tone:'ok'};
}
export function fwChips(cams){
  const out=[],add=(n,word,tone)=>{ if(n) out.push({text:n+' '+word,tone}); };
  add(cams.filter(c=>['current','done'].includes(c.state)).length,'up to date','ok');
  add(cams.filter(c=>fwCanUpdate(c,true)).length,'to update','warn');
  add(cams.filter(c=>fwCanReview(c,true)).length,'to review individually','warn');
  add(cams.filter(fwBusy).length,'pending','run');
  add(cams.filter(c=>c.state==='offline').length,'not answering','bad');
  add(cams.filter(c=>!fwBusy(c) && !['offline','current','done'].includes(c.state) && !firmwareOfferMode(c)).length,'need review','bad');
  return out;
}

export function makeFirmware(dep){
  const {h,boldPaint}=dep, api=dep.hooks.firmware, cards=new Map();
  let jobs=[], loaded=false, error='', stopped=false, reading=false, revision=0, timer=null;
  const allowed=()=>!stopped && dep.can()===true;
  const button=(label,click,attrs={})=>h('button',{type:'button',class:'fw-alt',onclick:click,...attrs},label);
  const message=(text,tone='')=>h('div',{class:'fw-msg '+tone,role:tone==='err'?'alert':'status',text});
  const badge=button('Firmware',show,{id:'fwActivity','aria-haspopup':'dialog','aria-controls':'fwJobs'});
  const results=h('div',{class:'fw-results'});
  let archive=false, generation=0, outcomes=[], more=false, loading=false, problem='';
  const refresh=button('Refresh',()=>archive?loadHistory(false):read(),{id:'fwRefresh'});
  const recentButton=button('Recent activity',()=>switchView(false),{id:'fwRecent'});
  const historyButton=button('Full history',()=>switchView(true),{id:'fwHistory'});
  const modal=h('dialog',{class:'fw',id:'fwJobs','aria-labelledby':'fwTitle',onkeydown:e=>{ if(e.key==='Escape') e.stopPropagation(); }},
    h('div',{class:'fw-title'},h('strong',{id:'fwTitle',text:'Firmware activity'}),refresh,button('Close',()=>modal.close(),{id:'fwClose'})),
    h('div',{class:'fw-views',role:'group','aria-label':'Firmware views'},recentButton,historyButton),results);
  dep.header.prepend(badge);
  dep.host.append(modal);

  function progress(c){
    const p=fwProgress(c); if(!p) return null;
    const words=['Check','Download','Install','Restart','Verify'];
    const label=p.stage===5 ? 'Verified · 100%' : fwWord(c).text;
    return [
      h('div',{class:'fw-bar',role:'progressbar','aria-label':fwName(c.camera)+' firmware','aria-valuemin':'0','aria-valuemax':'100',
        'aria-valuenow':String(p.value),'aria-valuetext':label},h('i',{style:'width:'+p.value+'%'})),
      h('ol',{class:'fw-steps','aria-label':'Update steps'},...words.map((word,i)=>h('li',{
        class:i<p.stage?'done':i===p.stage && c.state!=='queued'?'now':'',text:word,'aria-current':i===p.stage && c.state!=='queued'?'step':null}))),
      p.stage===5 ? h('b',{class:'fw-note',text:'100% · New version verified'}) : null
    ];
  }

  const requester=name=>h('p',{class:'fw-requester'},h('span',{text:'Requested by '}),h('strong',{text:name||'Account unavailable'}));
  function times(c){
    const rows=[['Queued',c.created_at],['Started',c.started_at],
      c.finished_at?[c.state==='done'?'Verified':'Finished',c.finished_at]:['Last status',c.updated_at]];
    return h('dl',{class:'fw-times'},...rows.filter(([,v])=>stamp(v)).map(([label,v])=>
      [h('dt',{text:label}),h('dd',null,h('time',{datetime:v,text:stamp(v)}))]));
  }
  function tile(c,action=null,activity=false){
    const word=fwWord(c), name=fwName(c.camera), isJob=!!c.camera_id;
    const pair=(key,val,cls='')=>[h('dt',{text:key}),h('dd',{class:cls,text:val||'Missing'})];
    const mismatch=(c.actualSerial && c.actualSerial!==c.serial) || (c.actualModel && c.actualModel!==c.model);
    const showTarget=c.latest && c.version!==c.latest;
    const last=!mismatch && !fwBusy(c) && c.last;
    const build=c.version || showTarget ? h('p',{class:'fw-code',text:[c.version,showTarget?'→ '+c.latest:''].filter(Boolean).join(' ')}) : null;
    const details=[h('dl',{class:'fw-vs'},...pair('Model',c.model),...pair('Serial',c.serial)),build,
      isJob && c.observed ? h('p',{class:'fw-note',text:'Last read · '+c.observed}) : null];
    return h('div',{class:'fw-cam '+(firmwareOfferMode(c)?'update':word.tone),'data-camera':c.camera_id||c.id,'data-job':isJob?c.id:null},
      h('div',{class:'fw-cam-h'},h('b',{text:activity?c.unit+' · '+name:name,title:c.camera}),h('span',{class:'fw-tag '+word.tone,text:word.text})),
      isJob ? requester(c.requested_by) : null,
      c.state==='queued' ? h('p',{class:'fw-queue-position',text:c.queue_position===1?'Next in line':
        c.queue_position?'Queue position '+c.queue_position:'Waiting for a place in line'}) : null,
      c.key ? null : progress(c),
      h('dl',{class:'fw-vs'},...pair(isJob?'Before':'Installed',fwBuild(c.version)),
        ...(showTarget?pair(isJob?(c.state==='done'?'Installed':'Target'):'Cloud',fwBuild(c.latest),c.state==='done'?'':'new'):[])),
      mismatch ? message('Camera reported '+(c.actualModel||'unknown model')+' · '+(c.actualSerial||'unknown serial')+'. Check the COS record.','err') : null,
      !isJob && c.verified ? h('span',{class:'fw-chip ok',text:'Model and serial verified'}) : null,
      isJob ? times(c) : null,
      c.note && (!activity || c.state!=='done') ? h('p',{class:'fw-note',text:c.note}) : null,
      activity ? h('details',{class:'fw-details'},h('summary',{text:'Camera and build details'}),
        c.key?.startsWith('log:') ? [h('p',{class:'fw-note',text:'This earlier record has no model or serial number.'}),build] : details,
        c.state==='done' && c.note ? h('p',{class:'fw-note',text:c.note}) : null) : details,
      last ? [h('p',{class:'fw-last',text:['Last COS result',fwWord({state:last.result}).text,stamp(last.at)].filter(Boolean).join(' · ')}),requester(last.by)] : null,
      action);
  }

  function show(){
    if(!allowed()) return;
    if(!modal.open) modal.showModal();
    switchView(false);
  }
  function switchView(history){
    if(!allowed()) return;
    generation++; archive=history; outcomes=[]; more=false; loading=false; problem='';
    recentButton.setAttribute('aria-pressed',String(!archive));
    historyButton.setAttribute('aria-pressed',String(archive));
    modal.scrollTop=0;
    if(archive) void loadHistory(false);
    else { refresh.disabled=reading; drawActivity(); void read(); }
  }
  async function loadHistory(append){
    if(!allowed() || !archive || loading) return;
    const id=++generation;
    loading=true; problem=''; refresh.disabled=true; drawHistory();
    try{
      const r=await api.history(append?outcomes.at(-1):undefined);
      if(id!==generation || !allowed()) return;
      if(!r.ok){ problem=r.error; return; }
      outcomes=append ? [...outcomes,...r.data.records] : r.data.records;
      more=r.data.more;
    }catch{ if(id===generation) problem='Could not load history. Try again.'; }
    finally{ if(id===generation && allowed()){ loading=false; refresh.disabled=false; drawHistory(); } }
  }
  const openUnit=j=>button('Open unit',()=>{modal.close();dep.open(j.unit);});
  function drawHistory(){
    if(!archive || !modal.open) return;
    const kids=[h('p',{class:'fw-note',text:'Finished requests, newest first. See Recent activity for pending updates.'})];
    if(problem) kids.push(message(problem+(outcomes.length?' Showing last known results.':''),'err'));
    if(!loading && !problem && !outcomes.length) kids.push(message('No finished requests yet.'));
    if(outcomes.length) kids.push(h('div',{class:'fw-grid'},...outcomes.map(r=>tile({...r,id:r.key,finished_at:r.at},openUnit(r),true))));
    if(loading) kids.push(message('Loading history…','run'));
    else if(more) kids.push(button('Load older updates',()=>loadHistory(true),{id:'fwMore'}));
    render(kids);
  }
  // Restart one camera from here. Two taps; the server checks the person, the serial, the wait and any update.
  const restarts=new Map();
  function restart(j){
    if(typeof dep.hooks.camRestart!=='function' || !j.camera_id) return null;
    const id=j.camera_id, got=restarts.get(id), name=j.unit+' '+fwName(j.camera);
    const set=next=>{ if(next) restarts.set(id,next); else restarts.delete(id); drawActivity(); };
    if(got?.step==='busy') return button('Sending…',null,{disabled:true});
    if(got?.step==='ask') return h('div',{class:'fw-sure',role:'group'},h('p',{text:resetQuestion(name)}),h('div',{class:'fw-actions'},
      button('Restart now',()=>{ set({step:'busy'});
        Promise.resolve(dep.hooks.camRestart(id,j.unit)).then(
          r=>set({step:'done',ok:!!r?.ok,msg:r?.message||'The restart was not sent.'}),
          ()=>set({step:'done',ok:false,msg:'The restart was not sent. Check your connection and try again.'})); },{class:'fw-go'}),
      button('Cancel',()=>set(null))));
    return [got?.step==='done' ? message(got.msg,got.ok?'ok':'err') : null,
      got?.ok ? null : button('Restart',()=>set({step:'ask'}),{'aria-label':'Restart '+name})];
  }
  const plural=(n,word)=>n+' '+word+(n===1?'':'s');
  // One row per unit, worst first, with its cameras underneath.
  function unitRows(list){
    const units=new Map();
    for(const j of list){ if(!units.has(j.unit)) units.set(j.unit,[]); units.get(j.unit).push(j); }
    return [...units].map(([unit,cams])=>{
      cams.sort((a,b)=>String(a.camera).localeCompare(String(b.camera)));
      const bad=cams.filter(j=>j.state!=='held').length, waiting=cams.length-bad;
      const text=[bad?plural(bad,'camera')+' did not update':'',waiting?plural(waiting,'camera')+' on hold':''].filter(Boolean).join(' · ');
      return {bad,el:h('div',{class:'fw-unit'+(bad?' bad':''),'data-unit':unit},
        h('div',{class:'fw-cam-h'},h('b',{text:unit}),h('span',{class:'fw-tag '+(bad?'bad':'warn'),text})),
        h('div',{class:'fw-actions'},button('Check and update',()=>{modal.close();dep.open(unit);},{class:'fw-go'})),
        ...cams.map(j=>h('div',{class:'fw-row','data-job':j.id},
          h('div',null,h('p',null,h('b',{text:fwName(j.camera)+' · '+fwWord(j).text})),j.note?h('p',{class:'fw-note',text:j.note}):null,
            h('p',{class:'fw-last',text:stamp(j.finished_at)}),requester(j.requested_by)),
          restart(j))))};
    }).sort((a,b)=>(b.bad>0)-(a.bad>0)).map(x=>x.el);
  }
  // Only the newest request per camera still needs anyone.
  function openIssues(){
    const newest=new Map();
    for(const j of jobs) if(!newest.has(j.camera_id)) newest.set(j.camera_id,j);
    return [...newest.values()].filter(j=>attention.has(j.state));
  }
  function drawActivity(){
    if(!allowed()) return;
    const active=jobs.filter(fwBusy).sort(queueOrder), issues=openIssues(), done=jobs.filter(j=>j.state==='done');
    const units=new Set(issues.map(j=>j.unit)).size;
    const status=error?'Check status':active.length?active.length+' pending':units?plural(units,'unit')+' to check':'';
    badge.className=error?'warn':active.length?'run':issues.length?'warn':'';
    badge.setAttribute('aria-label','Firmware activity'+(status?', '+status:''));
    badge.replaceChildren('Firmware',...(status?[h('span',{text:status})]:[]));
    if(!modal.open || archive) return;
    const kids=[];
    if(error) kids.push(message(error+(jobs.length?' Showing last known results.':''),'err'));
    if(!loaded && !error) kids.push(message('Loading activity…','run'));
    if(loaded && !jobs.length && !error) kids.push(message('No pending or recent updates.'));
    if(active.length){
      const current=active.find(j=>j.state!=='queued');
      const waiting=active.filter(j=>j.state==='queued').length;
      kids.push(h('div',{class:'fw-msg fw-queue-summary run',role:'status'},
        h('strong',{text:current ? current.unit+' · '+fwName(current.camera)+' · '+fwWord(current).text : 'Waiting to start'}),
        h('span',{text:waiting+' waiting'})));
    }
    kids.push(h('p',{class:'fw-note',text:cellularRule+' Updates continue when you leave COS.'}));
    if(issues.length || done.length) kids.push(h('p',{class:'fw-last',text:'Up to 100 results from the last 7 days. See Full history for older requests.'}));
    if(issues.length) kids.push(h('strong',{text:'Needs attention · '+plural(units,'unit')}),h('div',{class:'fw-units'},...unitRows(issues)));
    for(const [label,group] of [['Pending',active],['Completed',done]]){
      if(!group.length) continue;
      kids.push(h('strong',{text:label+' · '+group.length}),h('div',{class:'fw-grid'},...group.map(j=>tile(j,openUnit(j),true))));
    }
    render(kids);
  }
  function render(kids){
    const focus=modal.getRootNode().activeElement;
    const activeId=focus?.closest('[data-job]')?.dataset.job;
    const expanded=new Set([...results.querySelectorAll('.fw-details[open]')].map(el=>el.closest('[data-job]').dataset.job));
    results.replaceChildren(...kids);
    for(const el of results.querySelectorAll('[data-job]')){
      if(expanded.has(el.dataset.job)) el.querySelector('.fw-details').open=true;
      if(activeId===el.dataset.job) el.querySelector(focus.matches('summary')?'summary':'button')?.focus({preventScroll:true});
    }
  }
  function schedule(){
    clearTimeout(timer);
    if(!allowed() || document.hidden) return;
    timer=setTimeout(read,error?30000:jobs.some(fwBusy)?10000:modal.open?30000:120000);
  }
  function publish(next){
    const running=new Set(jobs.filter(fwBusy).map(j=>j.id));
    jobs=next.slice().sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
    drawActivity();
    for(const d of cards.values()){
      const recent=unitJobs(d);
      for(const j of recent) if(fwBusy(j)) d.follow.add(j.id);
      // Refresh an open card once after verification. Its previous scan may be from before the restart.
      if(recent.some(j=>j.state==='done' && running.has(j.id))){
        if(d.busy==='check') d.recheck=true;
        else if(d.el.isConnected && d.el.open) void check(d);
        else { d.cams=null; d.live=false; d.sure=null; }
      }
      if(d.el.isConnected) draw(d);
    }
    dep.onStatus?.();
  }
  async function read(){
    if(!allowed() || reading || document.hidden) return;
    const start=revision;
    reading=true; if(!archive) refresh.disabled=true;
    try{
      const r=await api.jobs();
      if(!allowed() || start!==revision) return;
      if(!r.ok){ error=r.error; drawActivity(); dep.onStatus?.(); return; }
      error=''; loaded=true; publish(r.data);
    }catch{ if(start===revision && allowed()){ error='Firmware activity is unavailable.'; drawActivity(); dep.onStatus?.(); } }
    finally{ reading=false; if(!archive) refresh.disabled=false; schedule(); }
  }
  function visibility(){ if(document.hidden) clearTimeout(timer); else void read(); }
  document.addEventListener('visibilitychange',visibility);
  void read();

  // Activity includes history. Only the newest request per camera belongs on the live card.
  function unitJobs(d){
    const newest=new Map();
    for(const j of jobs) if(j.unit===d.unit && !newest.has(j.camera_id)) newest.set(j.camera_id,j);
    return [...newest.values()].sort(queueOrder);
  }
  const sameDevice=(j,c)=>c.serial===j.serial && c.model===j.model &&
    (!c.actualSerial || c.actualSerial===j.serial) && (!c.actualModel || c.actualModel===j.model);
  const matchesResult=(j,c)=>c?.state==='current' && c.verified && sameDevice(j,c) && c.version===j.latest;
  function providerNote(v){
    if(!allowed() || error || v.u.s!=='v' || !v.u.t) return '';
    const d=cards.get(v.k);
    const recent=unitJobs({unit:v.k.trim().toUpperCase()});
    const active=recent.find(j=>fwBusy(j) && !['queued','checking'].includes(j.state) &&
      (!d?.cams || d.cams.some(c=>c.id===j.camera_id && sameDevice(j,c))));
    if(active) return fwName(active.camera)+' has a firmware update in progress. It may go offline during restart.';
    const done=recent.find(j=>j.state==='done' && Date.parse(j.updated_at)>v.u.t*1000 &&
      !d?.msg && (!d?.cams || matchesResult(j,d.cams.find(c=>c.id===j.camera_id))));
    return done ? 'COS verified firmware on '+fwName(done.camera)+' at '+stamp(done.updated_at)+'. Waiting for a newer Star4Live reading.' : '';
  }
  function box(v){
    if(dep.can()!==true || stopped || !v.u || v.mhOnly) return null;
    const unit=v.k.trim().toUpperCase();
    let d=cards.get(v.k);
    if(!d){
      const body=h('div',{class:'fw-body'}), sub=h('span',{class:'fl'});
      const sum=h('summary',null,h('span',{class:'ft',text:'Firmware'}),sub);
      const el=h('details',{class:'box fold desk fw',id:'cardFirmware'},sum,body);
      d={unit,body,sub,el,busy:'',live:false,cams:null,sure:null,msg:'',follow:new Set()};
      cards.set(v.k,d);
      el.addEventListener('toggle',()=>{
        if(!el.open){ d.sure=null; return; }
        if(!d.busy) void check(d);
      });
      boldPaint(el,'Firmware',sum);
    }
    draw(d);
    return d.el;
  }
  async function check(d){
    if(!allowed() || d.busy) return;
    d.sure=null; d.msg=''; d.busy='check'; d.live=false; d.cams=null;
    d.follow=new Set(unitJobs(d).filter(fwBusy).map(j=>j.id));
    draw(d);
    if(!reading) void read();
    try{
      const r=await api.check(d.unit);
      if(!r.ok){ d.msg=r.error; return; }
      if(r.data.unit!==d.unit){ d.msg='The check returned a different unit. Check again.'; return; }
      d.live=r.data.live; d.cams=r.data.cameras;
    }catch{ d.msg='The camera check did not finish. Try again.'; }
    finally{
      d.busy='';
      const again=d.recheck && d.el.isConnected && d.el.open;
      d.recheck=false;
      if(again) void check(d);
      else { draw(d); dep.onStatus?.(); }
    }
  }

  // A failed attempt can change eligibility for all offers of this build.
  function paused(d){
    return unitJobs(d).some(j=>fwBusy(j) || (d.follow.has(j.id) && attention.has(j.state)));
  }

  // Submit exactly the reviewed list. A confirmation from a closed or refreshed card is stale.
  async function submit(d,selected){
    if(!allowed() || !d.el.isConnected || !d.el.open || d.busy || !selected.length || paused(d) ||
      d.sure!==(selected.length>1?'all':selected[0].id) || d.cams?.some(fwBusy) ||
      selected.some(c=>!d.cams?.includes(c) || !(fwCanUpdate(c,d.live) || (selected.length===1 && fwCanReview(c,d.live))))) return;
    d.sure=null; d.msg=''; d.busy='enqueue'; d.live=false; draw(d);
    try{
      const r=await api.enqueue(d.unit,selected);
      if(!allowed()) return;
      if(!r.ok){ d.msg=r.error; d.cams=null; return; }
      d.live=true; revision++;
      for(const job of r.data) d.follow.add(job.id);
      publish([...r.data,...jobs.filter(j=>!d.follow.has(j.id))]);
    }catch{ d.cams=null; d.msg='Request unconfirmed. Check Firmware activity before trying again.'; }
    finally{ d.busy=''; draw(d); void read(); schedule(); }
  }
  function confirm(d,selected){
    const many=selected.length>1, review=fwCanReview(selected[0],d.live);
    return h('div',{class:'fw-sure',role:'group'},
      h('p',{text:many?'Update '+selected.length+' cameras one at a time?':'Update '+fwName(selected[0].camera)+'?'}),
      h('p',{text:cellularRule+' Requests wait in line. Unstarted approvals expire after two hours.'}),
      ...selected.map(c=>h('p',{class:'fw-code',text:fwName(c.camera)+' · '+c.model+' · '+c.serial+' → '+c.latest})),
      h('p',{text:review ?
        'Another camera rejected this exact build. Only this camera will try it. It will go offline during restart. COS must verify the installed version before reporting success. This cannot be undone.' :
        'Each camera goes offline during restart. This cannot be undone. COS rechecks the offer, then the camera downloads from its own cloud.'+
          (many?' The next camera waits for verification. A problem puts the rest of this batch on hold.':'')}),
      h('div',{class:'fw-actions'},button(many?'Update '+selected.length:review?'Update this camera':'Update now',()=>submit(d,selected),{class:'fw-go'}),
        button('Cancel',()=>{d.sure=null;draw(d);})));
  }

  function draw(d){
    if(!allowed()) return;
    const recent=unitJobs(d);
    const overlays=new Map();
    let changed=false;
    for(const j of recent){
      const cam=d.cams?.find(c=>c.id===j.camera_id);
      if(d.cams && (!cam || !sameDevice(j,cam))){
        if(fwBusy(j) || (attention.has(j.state) && d.follow.has(j.id))) changed=true;
        continue;
      }
      if(fwBusy(j) || (attention.has(j.state) && d.follow.has(j.id)) ||
        (j.state==='done' && matchesResult(j,cam))) overlays.set(j.camera_id,j);
    }
    const cams=[...overlays.values(),...(d.cams||[]).filter(c=>!overlays.has(c.id))];
    const busy=cams.some(fwBusy);
    const enabled=d.live && !busy && !d.busy && !paused(d);
    if(!enabled) d.sure=null;
    const eligible=cams.filter(c=>fwCanUpdate(c,enabled));
    const reviews=cams.filter(c=>fwCanReview(c,enabled));
    const sum=d.busy==='enqueue'?{text:'Saving the request…',tone:'run'}:
      d.busy==='check' && !busy ? {text:'Checking model, serial number and firmware…',tone:'run'}:
      d.cams || cams.length ? fwSummary(cams) : {text:'Check each camera against its cloud offer.',tone:''};
    d.sub.textContent=busy?'Update pending':eligible.length?eligible.length+' ready':reviews.length?'Review one camera':sum.tone==='ok'?'Up to date':'Check cameras and updates';
    const kids=[h('div',{class:'fw-head '+sum.tone,role:'status'},h('span',{class:'fw-dot','aria-hidden':'true'}),
      h('div',null,h('div',{class:'fw-head-t',text:sum.text}),cams.length?h('div',{class:'fw-chips'},...fwChips(cams).map(x=>h('span',{class:'fw-chip '+x.tone,text:x.text}))):null))];
    if(d.msg) kids.push(message(d.msg,'err'));
    if(!busy && (eligible.length || reviews.length) && jobs.some(fwBusy))
      kids.push(message('Other updates are pending. New requests will wait in the fleet queue.','run'));
    if(changed) kids.push(message('A request is for a different or unconfirmed camera. Check Firmware activity for the original serial number.','warn'));
    if(!d.msg && !d.busy && !d.live && cams.some(firmwareOfferMode)) kids.push(message('Updates are turned off for this unit.','warn'));
    if(d.sure==='all' && eligible.length>1 && eligible.length<=8) kids.push(confirm(d,eligible));
    else kids.push(h('div',{class:'fw-actions'},
      eligible.length>1 && eligible.length<=8 ? button(reviews.length?'Update '+eligible.length+' ready cameras':'Update all '+eligible.length,()=>{d.sure='all';draw(d);},{class:'fw-go'}) : null,
      button(d.busy==='check'?'Checking…':d.cams?'Check again':'Check firmware',()=>check(d),{disabled:!!d.busy}),
      button('Firmware activity',show,{class:'fw-link'})));
    function action(c){
      const review=reviews.includes(c);
      if(!review && !eligible.includes(c)) return null;
      if(d.sure===c.id) return confirm(d,[c]);
      return button((review?'Review ':'Update ')+fwName(c.camera),()=>{d.sure=c.id;draw(d);},{class:review?'fw-alt fw-review':'fw-go'});
    }
    if(cams.length) kids.push(h('div',{class:'fw-grid'},...cams.map(c=>tile(c,action(c)))));
    kids.push(h('details',{class:'fw-how'},h('summary',{text:'How updates work'}),
      h('p',{text:cellularRule+' A slow download or lost signal keeps other cameras waiting until COS can confirm the result.'}),
      h('p',{text:'COS checks the model, serial number and version before each update. The camera fetches the current cloud file. COS cannot lock that file to a version.'}),
      h('p',{text:'The bar tracks stages. Only the download shows a camera-reported percentage. COS checks the installed version before marking the update complete.'})));
    d.body.replaceChildren(...kids);
  }
  function destroy(){
    stopped=true; clearTimeout(timer); document.removeEventListener('visibilitychange',visibility);
    if(modal.open) modal.close();
    generation++; badge.remove(); modal.remove(); cards.clear(); jobs=[]; outcomes=[];
  }
  return {box,destroy,providerNote};
}
