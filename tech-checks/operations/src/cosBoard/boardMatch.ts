// @ts-nocheck
/* "Match Watchful" on the unit card (James, 14 Dec 2026: "Make a thing where all I have to do is press a button on cos in
   the camera to fix the schedule to match with watchful including the lights and sounds").

   One gold button. One press reads the unit's Watchful site schedule, sets each Alibi camera's intrusion schedule and its
   white light and voice warning schedules to Watchful's armed time, reads every camera back, and shows per camera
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
@media (max-width:560px){ .mw .mw-go{width:100%} .mw .mw-alt{flex:1} }
`;

/* What one camera's result means, in plain words. tone: ok / warn / bad / "" */
export function mwWord(result){
  switch(result){
    case 'matched': return {text:'Matches Watchful now', tone:'ok'};
    case 'matches': return {text:'Already matches Watchful', tone:'ok'};
    case 'would_change': return {text:'Does not match yet', tone:'warn'};
    case 'undone': return {text:'Put back', tone:'ok'};
    case 'needs_a_person': return {text:'Did not match. Someone needs to look', tone:'bad'};
    case 'partly': return {text:'Partly matched', tone:'warn'};
    case 'failed': return {text:'Could not be reached', tone:'bad'};
    default: return {text:'Not checked', tone:''};
  }
}
const PAGE_WORD = {
  matched:'matches Watchful now', matches:'already matched', would_change:'would change', held:'not changed',
  not_read:'could not be read', not_confirmed:'did not read back right', undone:'put back', left:'left as it is',
  nothing_to_undo:'nothing to put back', undo_not_confirmed:'undo did not read back right',
};
/* The lines under one camera: intrusion, lights and sound, then any note. */
export function mwLines(c){
  const out = [];
  const ip = c.pages && c.pages.intrusion, op = c.pages && c.pages.outputs;
  if(ip) out.push({text:'Intrusion schedule: '+(PAGE_WORD[ip.result]||ip.result)});
  if(op){
    const parts = [];
    if(c.light!==null && c.light!==undefined) parts.push('light '+(c.light?'on':'off'));
    if(c.sound!==null && c.sound!==undefined) parts.push('sound '+(c.sound?'on':'off'));
    out.push({text:'Lights and sound schedule: '+(PAGE_WORD[op.result]||op.result)+(parts.length?' ('+parts.join(', ')+')':'')});
  }
  for(const p of [ip, op]) if(p && p.note) out.push({text:p.note, note:true});
  if(c.note) out.push({text:c.note, note:true});
  if(c.disarmNote) out.push({text:c.disarmNote, note:true});
  return out;
}
/* One sentence for the whole press. */
export function mwSummary(run){
  const l = run.cameras || [], n = l.length;
  const good = l.filter(c=>c.result==='matched' || c.result==='matches').length;
  const bad = l.filter(c=>c.result==='needs_a_person' || c.result==='failed' || c.result==='partly').length;
  if(run.action==='undo'){
    const back = l.filter(c=>c.result==='undone').length;
    return back===n ? {text:'Put back what the cameras had before.', tone:'ok'} : {text:back+' of '+n+' cameras put back. The rest were changed since or did not answer.', tone:'warn'};
  }
  if(!n) return {text:'No cameras were checked.', tone:'warn'};
  if(good===n) return {text:'All '+n+' camera'+(n===1?'':'s')+' match Watchful'+(run.site&&run.site.name?' ('+run.site.name+')':'')+'.', tone:'ok'};
  return {text:good+' of '+n+' cameras match Watchful. '+(bad?bad+' need'+(bad===1?'s':'')+' a person to look.':''), tone:bad?'err':'warn'};
}
/* Undo is offered only when this press changed something. */
export const mwCanUndo = run => !!run && run.action==='apply' && run.runId!==null && (run.cameras||[]).some(c=>Object.values(c.pages||{}).some(p=>p && (p.result==='matched' || p.result==='not_confirmed')));

export function makeMatch(dep){
  const {h, boldPaint} = dep;
  const ST = new Map();
  const state = v => { if(!ST.has(v.k)) ST.set(v.k,{busy:'', msg:null, run:null, last:null, lastRead:false, sure:false, el:null, body:null}); return ST.get(v.k); };
  const hooks = () => dep.hooks && dep.hooks.match;

  function box(v){
    const m = hooks();
    if(!m || dep.can()!==true || !v.u || v.u.s!=='v' || v.mhOnly) return null;
    const d = state(v);
    if(!d.el){
      d.body = h('div',{class:'mw-body'});
      const sum = h('summary',null,h('span',{class:'ft',text:'Match Watchful'}),h('span',{class:'fl',text:'Intrusion, lights and sound follow Watchful'}));
      d.el = h('details',{class:'box fold desk mw',id:'cardMatch',open:true},sum,d.body);
      boldPaint(d.el, 'Match Watchful', sum);
    }
    if(!d.lastRead){ d.lastRead = true; readLast(v, d); }
    draw(v, d);
    return d.el;
  }
  async function readLast(v, d){
    try{ const r = await hooks().last(v.k); if(r && r.ok) { d.last = r.data.last; draw(v, d); } }catch(_){ /* the card works without it */ }
  }
  async function go(v, d, label, job){
    if(d.busy) return;
    d.busy = label; d.msg = {tone:'run', text:label}; d.sure = false; draw(v, d);
    try{ await job(); }
    catch(_){ d.msg = {tone:'err', text:'Something went wrong. Press again to check: it only changes what does not match.'}; }
    finally{ d.busy = ''; if(d.msg && d.msg.tone==='run') d.msg = null; draw(v, d); }
  }
  function press(v, d){
    return go(v, d, 'Reading Watchful and setting each camera. This takes about a minute; keep this card open.', async ()=>{
      const r = await hooks().apply(v.k);
      if(!r.ok){ d.msg = {tone:r.unlinked?'warn':'err', text:r.error}; return; }
      d.run = r.data; d.msg = mwSummary(r.data);
      readLast(v, d);
      if(dep.after) dep.after(v);
    });
  }
  function undo(v, d){
    if(!d.sure){ d.sure = true; draw(v, d); return; }
    const id = d.run && d.run.runId; if(id===null || id===undefined) return;
    return go(v, d, 'Putting back what the cameras had…', async ()=>{
      const r = await hooks().undo(id);
      if(!r.ok){ d.msg = {tone:'err', text:r.error}; return; }
      d.run = r.data; d.msg = mwSummary(r.data);
      readLast(v, d);
      if(dep.after) dep.after(v);
    });
  }
  function camRow(c){
    const w = mwWord(c.result);
    return h('div',{class:'mw-cam'},
      h('h5',null,c.camera||'Camera',h('span',{class:'mw-tag '+w.tone,text:w.text})),
      h('ul',null,...mwLines(c).map(x=>h('li',{class:x.note?'note':null,text:x.text}))));
  }
  function draw(v, d){
    const kids = [];
    kids.push(h('p',{class:'mw-what',text:'One press sets every camera on this unit to the Watchful site\'s armed times: the intrusion schedule and the light and sound warning schedules. Each camera is read back after. Lights and sound stay switched on or off as they are.'}));
    const top = h('div',{class:'mw-top'});
    top.append(h('button',{class:'mw-go',type:'button',disabled:!!d.busy,onclick:()=>press(v, d)},d.busy && !/Putting/.test(d.busy) ? 'Matching…' : 'Match Watchful'));
    if(mwCanUndo(d.run)) top.append(h('button',{class:'mw-alt'+(d.sure?' sure':''),type:'button',disabled:!!d.busy,onclick:()=>undo(v, d)},d.sure ? 'Tap again to undo' : 'Undo'));
    kids.push(top);
    if(d.msg) kids.push(h('div',{class:'mw-msg '+(d.msg.tone||''),role:d.msg.tone==='err'?'alert':'status',text:d.msg.text}));
    if(d.run){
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
  return {box};
}
