// @ts-nocheck
/* "Match Watchful" on the unit card (James, 14 Dec 2026: "Make a thing where all I have to do is press a button on cos in
   the camera to fix the schedule to match with watchful including the lights and sounds").

   One gold button. One press reads the unit's Watchful site schedule, sets each Alibi camera's intrusion schedule and
   turns on supported light and voice warnings for the same times, reads every camera back, and shows per camera
   whether it now matches. A camera that did not read back right says so and stays flagged for a person. Undo puts back
   what the cameras had. Owner and IT only. This file draws only: the press goes through hooks.match, which carries it
   to Tech Check's cos-match-watchful, where every rule is checked. */

export const MATCH_CSS = `
.mw .mw-top{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;margin:2px 0 8px}
.mw .mw-go{padding:14px 22px;border-radius:12px;border:0;background:var(--cos-gold-button,#d8bf8a);color:var(--cos-gold-button-ink,#1b1408);font:inherit;font-size:16px;font-weight:800;cursor:pointer;min-height:48px}
.mw .mw-go:disabled{opacity:.55;cursor:default}
.mw .mw-alt{padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.22);background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer;min-height:44px}
.mw .mw-alt.sure{border-color:#f2c14e;color:#f2c14e}
.mw .mw-what{font-size:13px;opacity:.78;margin:0 0 8px;line-height:1.4}
.mw .mw-msg{margin:6px 0;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.05);font-size:14px}
.mw .mw-msg.err{border-left:3px solid #e74c3c}.mw .mw-msg.run{border-left:3px solid var(--cos-lux,#d8bf8a)}.mw .mw-msg.ok{border-left:3px solid #2ecc71}.mw .mw-msg.warn{border-left:3px solid #f2c14e}
.mw .mw-cam{border-top:1px solid var(--cos-hair,rgba(255,255,255,.07));padding:10px 0 6px}
.mw .mw-cam:first-of-type{border-top:0}
.mw .mw-cam h5{margin:0 0 4px;font-size:15px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.mw .mw-tag{font-size:12px;font-weight:700;padding:2px 9px;border-radius:999px;background:rgba(255,255,255,.08)}
.mw .mw-tag.ok{background:rgba(46,204,113,.16);color:#5fdc93}.mw .mw-tag.bad{background:rgba(231,76,60,.16);color:#ff8a7d}.mw .mw-tag.warn{background:rgba(242,193,78,.16);color:#f2c14e}
.mw .mw-cam ul{list-style:none;margin:0;padding:0;font-size:14px}
.mw .mw-cam li{padding:2px 0}.mw .mw-cam li.note{opacity:.8;font-size:13px}
.mw .mw-week{margin:8px 0 2px;font-size:13px;opacity:.85}
.mw .mw-week>summary{cursor:pointer}
.mw .mw-week ul{list-style:none;margin:6px 0 0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:2px 12px;font-variant-numeric:tabular-nums}
.mw .mw-last{font-size:12px;opacity:.7;margin:6px 0 0}
.mw .mw-compare{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 14px;margin:8px 0;padding:10px;border:1px solid rgba(216,191,138,.25);border-radius:10px;overflow-wrap:anywhere}
.mw .mw-compare ul{font-size:13px}.mw .mw-compare b{display:block;color:#e5cf9f;margin-bottom:4px}
@media (max-width:560px){ .mw .mw-go{width:100%} .mw .mw-alt{flex:1} }
`;

/* What one camera's result means, in plain words. tone: ok / warn / bad / "" */
export function mwWord(result){
  switch(result){
    case 'matched': return {text:'Matches Watchful now', tone:'ok'};
    case 'matches': return {text:'Already matches Watchful', tone:'ok'};
    case 'would_change': return {text:'Would change', tone:'warn'};
    case 'unverified': return {text:'Not verified', tone:'warn'};
    case 'intrusion_only': return {text:'Intrusion matches Watchful', tone:'ok'};
    case 'undone': return {text:'Put back', tone:'ok'};
    case 'needs_a_person': return {text:'Did not match. Someone needs to look', tone:'bad'};
    case 'partly': return {text:'Partly matched', tone:'warn'};
    case 'failed': return {text:'Could not be reached', tone:'bad'};
    default: return {text:'Not checked', tone:''};
  }
}
const PAGE_WORD = {
  matched:'matches Watchful now', matches:'already matched', would_change:'would change', held:'not changed',
  not_supported:'not supported on this camera', unverified:'not verified',
  not_read:'could not be read', not_confirmed:'did not read back right', undone:'put back', left:'left as it is',
  nothing_to_undo:'nothing to put back', undo_not_confirmed:'undo did not read back right',
};
const matched = r => r==='matched' || r==='matches';
// A response from an older matcher can report matching times with warnings still switched off.
function warningResult(op){
  if(!matched(op?.result)) return op?.result;
  return op.acts?.length && op.acts.every(a=>a.on && a.followsWeek && a.now?.length===7 && a.want?.length===7 && a.now.every((line,i)=>line && line===a.want[i]))
    ? op.result : 'unverified';
}
function cameraResult(c){
  if(!matched(c.result)) return c.result;
  if(!matched(c.pages?.intrusion?.result)) return 'unverified';
  const warnings=warningResult(c.pages?.outputs);
  if(warnings==='not_supported') return 'intrusion_only';
  return matched(warnings) ? c.result : 'unverified';
}
/* The lines under one camera: intrusion, lights and sound, then any note. */
export function mwLines(c){
  const out = [];
  const ip = c.pages && c.pages.intrusion, op = c.pages && c.pages.outputs;
  if(ip) out.push({text:'Intrusion schedule: '+(PAGE_WORD[ip.result]||ip.result)});
  if(op){
    const acts = op.result==='not_supported' ? [] : op.acts || [];
    const label = acts.length===1 ? (acts[0].act==='light'?'Light warning schedule':'Sound warning schedule')
      : acts.length===2 ? 'Lights and sound schedule' : 'Warning schedule';
    const parts = acts.map(a=>a.act+' '+(a.on?'on':'off'));
    const status = warningResult(op);
    out.push({text:label+': '+(PAGE_WORD[status]||status)+(parts.length?' ('+parts.join(', ')+')':'')});
  }
  for(const p of [ip, op]) if(p && p.note) out.push({text:p.note, note:true});
  if(c.note) out.push({text:c.note, note:true});
  if(c.disarmNote) out.push({text:c.disarmNote, note:true});
  return out;
}
/* One sentence for the whole press. */
export function mwSummary(run){
  const l = run.cameras || [], n = l.length;
  const results = l.map(cameraResult);
  const intrusionOnly = results.filter(r=>r==='intrusion_only').length;
  const good = results.filter(matched).length + intrusionOnly;
  const proposed = results.filter(r=>r==='would_change').length;
  const bad = n-good-proposed;
  if(!n) return {text:'No cameras were checked.', tone:'warn'};
  if(run.action==='undo'){
    const back = l.filter(c=>c.result==='undone').length;
    return back===n ? {text:'Put back what the cameras had before.', tone:'ok'} : {text:back+' of '+n+' cameras put back. The rest were changed since or did not answer.', tone:'warn'};
  }
  const singleWarning = l.some((c, i) => matched(results[i]) && c.pages?.outputs?.acts?.length === 1);
  const scope = intrusionOnly || singleWarning ? ' for supported schedules only' : '';
  if(good===n) return {text:(n===1?'One camera matches':'All '+n+' cameras match')+' Watchful'+scope+(run.site&&run.site.name?' ('+run.site.name+')':'')+'.', tone:'ok'};
  if(run.action==='preview' && proposed && !bad) return {text:(n===1?'This camera':proposed+' of '+n+' cameras')+' would change. No settings changed.', tone:'warn'};
  return {text:good+' of '+n+' cameras match Watchful'+scope+'.'+(proposed?' '+proposed+' would change.':'')+(bad?' '+bad+' need'+(bad===1?'s':'')+' a person to look.':''), tone:bad?'err':'warn'};
}
/* Undo is offered only when this press changed something. */
export const mwCanUndo = run => !!run && run.action==='apply' && run.runId!==null && (run.cameras||[]).some(c=>Object.values(c.pages||{}).some(p=>p && (p.result==='matched' || p.result==='not_confirmed')));

export function makeMatch(dep){
  const {h, boldPaint} = dep;
  const ST = new Map();
  const state = v => { if(!ST.has(v.k)) ST.set(v.k,{busy:'', msg:null, run:null, undoRun:null, last:null, lastRead:false, sure:false, el:null, body:null}); return ST.get(v.k); };
  const hooks = () => dep.hooks && dep.hooks.match;

  function box(v){
    const m = hooks();
    if(!m || dep.can()!==true || !v.u || v.u.s!=='v' || v.mhOnly) return null;
    const d = state(v);
    if(!d.el){
      d.body = h('div',{class:'mw-body'});
      const sum = h('summary',null,h('span',{class:'ft',text:'Match Watchful'}),h('span',{class:'fl',text:'Intrusion schedule and warning switches'}));
      d.el = h('details',{class:'box fold desk mw',id:'cardMatch',open:true},sum,d.body);
      boldPaint(d.el, 'Match Watchful', sum);
    }
    if(!d.lastRead){ d.lastRead = true; readLast(v, d); }
    draw(v, d);
    return d.el;
  }
  async function readLast(v, d){
    try{ const r = await hooks().last(v.k); if(r && r.ok) { d.last = r.data.last; if(d.last && 'undoId' in d.last)d.undoId=d.last.undoId;draw(v, d); } }catch(_){ /* the card works without it */ }
  }
  async function go(v, d, label, job){
    if(d.busy) return;
    if(dep.isLocked?.(v)){d.msg={tone:'warn',text:'A camera settings operation is still running. Wait for its result before checking or matching schedules.'};draw(v,d);return;}
    d.busy = label; d.msg = {tone:'run', text:label}; d.sure = false; draw(v, d);
    try{ await job(); }
    catch(_){ d.msg = {tone:'err', text:'The outcome could not be confirmed. Use Verify now to read the current schedules.'}; }
    finally{ d.busy = ''; if(d.msg && d.msg.tone==='run') d.msg = null; draw(v, d); if(dep.onIdle)dep.onIdle(v); }
  }
  function press(v, d){
    return go(v, d, 'Reading Watchful and setting each camera. This takes about a minute; keep this card open.', async ()=>{
      const r = await hooks().apply(v.k);
      if(!r.ok){ d.run=null;d.msg = {tone:r.unlinked?'warn':'err', text:r.error}; if(dep.onChecked)await dep.onChecked(v,{compareRefreshed:false,compareNote:'The Match action was not verified. Use Verify now before another change.'});return; }
      d.run = r.data; d.msg = mwSummary(r.data);
      if(mwCanUndo(r.data)) d.undoRun=r.data;
      if(dep.onChecked) await dep.onChecked(v,r.data);
      readLast(v, d);
    });
  }
  function verify(v,d=state(v)){
    if(!hooks()?.preview) return;
    if(d.el) d.el.open=true;
    return go(v,d,'Reading Watchful and each camera. No camera settings are changed.',async()=>{
      const r=await hooks().preview(v.k);
      if(!r.ok){d.run=null;d.msg={tone:r.unlinked?'warn':'err',text:r.error};return;}
      d.run=r.data;d.msg=mwSummary(r.data);
      if(dep.onChecked) await dep.onChecked(v,r.data);
    });
  }
  function undo(v, d){
    if(!d.sure){ d.sure = true; draw(v, d); return; }
    const id = d.undoRun?.runId || d.undoId; if(id===null || id===undefined) return;
    return go(v, d, 'Putting back what the cameras had…', async ()=>{
      const r = await hooks().undo(id);
      if(!r.ok){ d.run=null;d.msg = {tone:'err', text:r.error};if(dep.onChecked)await dep.onChecked(v,{compareRefreshed:false,compareNote:'Undo was not verified. Use Verify now to read the camera.'}); return; }
      d.run = r.data; d.msg = mwSummary(r.data);
      if(r.data.cameras.length && r.data.cameras.every(c=>c.result==='undone')) {d.undoRun=null;d.undoId=null;}
      if(dep.onChecked) await dep.onChecked(v,r.data);
      readLast(v, d);
    });
  }
  function camRow(c){
    const w = mwWord(cameraResult(c));
    const compare=(title,now,want)=>h('div',{class:'mw-compare'},
      h('div',null,h('b',null,title+' · camera'),h('ul',null,...(now?.length?now:['Not read']).map(t=>h('li',{text:t})))),
      h('div',null,h('b',null,'Watchful armed times'),h('ul',null,...(want?.length?want:['Not read']).map(t=>h('li',{text:t})))));
    const ip=c.pages?.intrusion,op=c.pages?.outputs;
    const plans=[];
    if(ip) plans.push(compare('Intrusion',ip.now,ip.want));
    for(const a of op?.acts||[]) plans.push(h('div',null,h('p',{class:'note',text:(a.act==='light'?'Light':'Sound')+' warning is '+(a.on?'on':'off')+'. '+(a.followsWeek?'Weekly plan is selected.':'Weekly mode has not been verified.')}),compare(a.act==='light'?'Light warning schedule':'Sound warning schedule',a.now,a.want)));
    return h('div',{class:'mw-cam'},
      h('h5',null,c.camera||'Camera',h('span',{class:'mw-tag '+w.tone,text:w.text})),
      h('ul',null,...mwLines(c).map(x=>h('li',{class:x.note?'note':null,text:x.text}))),
      plans.length?h('details',{class:'mw-week'},h('summary',null,'Review camera and Watchful times'),...plans):null);
  }
  function draw(v, d){
    const kids = [];
    kids.push(h('p',{class:'mw-what',text:'Match Watchful sets intrusion to this site’s regular weekly Watchful schedule and turns on supported light and voice warnings for the same armed hours. COS checks each camera afterward. Verify now only checks. Undo restores the previous schedules and switches.'}));
    const top = h('div',{class:'mw-top'});
    if(hooks()?.preview) top.append(h('button',{class:'mw-alt',type:'button',disabled:!!d.busy,onclick:()=>verify(v,d)},'Verify now'));
    top.append(h('button',{class:'mw-go',type:'button',disabled:!!d.busy,onclick:()=>press(v, d)},d.busy && /setting each/.test(d.busy) ? 'Matching…' : 'Match Watchful'));
    if(dep.adjust) top.append(h('button',{class:'mw-alt',type:'button',disabled:!!d.busy,onclick:()=>dep.adjust(v)},'Adjust camera settings'));
    if(mwCanUndo(d.undoRun) || d.undoId>0) top.append(h('button',{class:'mw-alt'+(d.sure?' sure':''),type:'button',disabled:!!d.busy,onclick:()=>undo(v, d)},d.sure ? 'Tap again to undo' : 'Undo'));
    kids.push(top);
    if(d.msg) kids.push(h('div',{class:'mw-msg '+(d.msg.tone||''),role:d.msg.tone==='err'?'alert':'status',text:d.msg.text}));
    if(d.run){
      if(d.run.checkedAt) kids.push(h('p',{class:'mw-last',text:'Check completed: '+new Date(d.run.checkedAt).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'})+' Central'}));
      if(!d.run.compareRefreshed) kids.push(h('p',{class:'mw-msg warn',text:d.run.compareNote||'The saved Schedule vs Watchful comparison has not been refreshed. Use these camera readings for this check.'}));
      for(const c of d.run.cameras) kids.push(camRow(c));
      if(d.run.site && d.run.site.week && d.run.site.week.length){
        kids.push(h('details',{class:'mw-week'},h('summary',null,'Watchful armed times'+(d.run.site.name?' · '+d.run.site.name:'')),h('ul',null,...d.run.site.week.map(t=>h('li',{text:t})))));
      }
    }
    if(d.last && !d.busy){
      const l = d.last, word = l.undone ? 'undone' : l.status==='matched' ? 'matched' : l.status==='needs_a_person' ? 'needs a person' : l.status || 'run';
      const at = l.at ? new Date(l.at) : null;
      const when = at && !isNaN(at) ? at.toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'}) : '';
      kids.push(h('p',{class:'mw-last',text:'Last press: '+[when, word, l.by ? 'by '+l.by : ''].filter(Boolean).join(' · ')}));
    }
    d.body.replaceChildren(...kids);
  }
  function invalidate(v){const d=ST.get(v.k);if(d){d.run=null;d.msg={tone:'warn',text:'Camera settings changed. Use Verify now to check the current schedules.'};draw(v,d);}}
  return {box,verify,invalidate,busy:v=>!!ST.get(v.k)?.busy};
}
