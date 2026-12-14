// @ts-nocheck
/* Firmware on the unit card (James, 14 Dec 2026: "create a tab in the camera card that will be pressed and update the
   camera to the lates firmware and update it by cloud on cos").

   Opening the tab asks each Alibi camera which firmware it has and the newest one its maker's cloud offers. A camera with
   a newer one gets an Update button (two taps, because it cannot be undone); the camera then downloads and installs it
   by itself and restarts, and the tab follows it until the new version reads back. Update all does one camera at a time,
   so the unit never has every camera down together. Owner and IT only. This file draws only: every call goes through
   hooks.firmware, which carries it to Tech Check's cos-camera-firmware, where every rule is checked. */

export const FW_CSS = `
.fw .fw-what{font-size:13px;opacity:.78;margin:0 0 8px;line-height:1.4}
.fw .fw-top{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;margin:2px 0 8px}
.fw .fw-go{padding:14px 22px;border-radius:12px;border:0;background:var(--cos-gold-button,#d8bf8a);color:var(--cos-gold-button-ink,#1b1408);font:inherit;font-size:16px;font-weight:800;cursor:pointer;min-height:48px}
.fw .fw-go.sure{background:#f2c14e}
.fw .fw-go:disabled,.fw .fw-alt:disabled{opacity:.55;cursor:default}
.fw .fw-alt{padding:10px 14px;border-radius:10px;border:1px solid rgba(255,255,255,.22);background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer;min-height:44px}
.fw .fw-alt.sure{border-color:#f2c14e;color:#f2c14e}
.fw .fw-msg{margin:6px 0;padding:8px 10px;border-radius:8px;background:rgba(255,255,255,.05);font-size:14px}
.fw .fw-msg.err{border-left:3px solid #e74c3c}.fw .fw-msg.run{border-left:3px solid var(--cos-lux,#d8bf8a)}.fw .fw-msg.ok{border-left:3px solid #2ecc71}.fw .fw-msg.warn{border-left:3px solid #f2c14e}
.fw .fw-cam{border-top:1px solid var(--cos-hair,rgba(255,255,255,.07));padding:10px 0 8px}
.fw .fw-cam:first-of-type{border-top:0}
.fw .fw-cam h5{margin:0 0 6px;font-size:15px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.fw .fw-tag{font-size:12px;font-weight:700;padding:2px 9px;border-radius:999px;background:rgba(255,255,255,.08)}
.fw .fw-tag.ok{background:rgba(46,204,113,.16);color:#5fdc93}.fw .fw-tag.bad{background:rgba(231,76,60,.16);color:#ff8a7d}.fw .fw-tag.warn{background:rgba(242,193,78,.16);color:#f2c14e}.fw .fw-tag.run{background:rgba(216,191,138,.16);color:var(--cos-lux,#d8bf8a)}
.fw .fw-vs{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;font-size:14px;margin:0 0 6px}
.fw .fw-vs dt{opacity:.7}.fw .fw-vs dd{margin:0;font-variant-numeric:tabular-nums;word-break:break-all}
.fw .fw-vs dd.new{color:#f2c14e;font-weight:700}
.fw .fw-bar{height:8px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden;margin:6px 0 4px}
.fw .fw-bar>i{display:block;height:100%;background:var(--cos-lux,#d8bf8a);transition:width .6s}
.fw .fw-bar.pulse>i{width:35%;animation:fwp 1.4s ease-in-out infinite alternate}
@keyframes fwp{from{margin-left:0}to{margin-left:65%}}
.fw .fw-note{font-size:13px;opacity:.8;margin:2px 0}
.fw .fw-last{font-size:12px;opacity:.7;margin:4px 0 0}
@media (max-width:560px){ .fw .fw-go{width:100%} .fw .fw-cam .fw-alt{width:100%} .fw .fw-vs{grid-template-columns:1fr} .fw .fw-vs dt{margin-top:4px} }
`;

/* The tag on one camera. tone: ok / warn / bad / run / "" */
export function fwWord(c){
  const p = c && c.progress;
  switch(c && c.state){
    case 'current': return {text:'Up to date', tone:'ok'};
    case 'update': return {text:'Update available', tone:'warn'};
    case 'starting': return {text:'Starting…', tone:'run'};
    case 'updating': return {text:p && p.percent!==null && p.percent!==undefined ? 'Downloading '+p.percent+'%' : p && p.phase==='installing' ? 'Installing' : 'Updating', tone:'run'};
    case 'restarting': return {text:'Restarting', tone:'run'};
    case 'done': return {text:'Updated', tone:'ok'};
    case 'failed': return {text:'Update failed', tone:'bad'};
    case 'not_updated': return {text:'Not updated', tone:'bad'};
    case 'timeout': return {text:'Still not back', tone:'bad'};
    case 'offline': return {text:'Not answering', tone:'bad'};
    case 'no_cloud': return {text:'No cloud update', tone:''};
    default: return {text:'Not checked', tone:''};
  }
}
export const fwBusy = c => !!c && (c.state==='starting' || c.state==='updating' || c.state==='restarting');
export const fwCanUpdate = (c, live) => live===true && !!c && c.state==='update' && !!c.latest;

/* Where one update stands after a status answer. Before 3 minutes an unchanged, idle camera is still starting. */
export function fwNext(c, ans, startedAt, now){
  const age = now - startedAt;
  const s = ans.state;
  if(s==='done') return {state:'done', version:ans.version || c.latest, progress:null, note:null};
  if(s==='failed') return {state:'failed', progress:null, note:ans.note};
  if(s==='updating' || s==='restarting') return {state:s, progress:ans.progress || null, note:s==='restarting' ? 'The camera restarts to finish. This takes a few minutes.' : null};
  if(age > 25*60*1000) return {state:'timeout', progress:null, note:'The camera has not come back with the new firmware after 25 minutes. Press Check again, or look at it on site.'};
  if(s==='not_updated' && age > 3*60*1000) return {state:'not_updated', progress:null, note:ans.note || 'The camera is answering with its old firmware.'};
  return {state:'updating', progress:c.progress || null, note:null};
}
/* One sentence for the whole unit. */
export function fwSummary(cams){
  const n = cams.length;
  if(!n) return {text:'This unit has no Alibi cameras to update.', tone:'warn'};
  const up = cams.filter(c=>c.state==='update').length, off = cams.filter(c=>c.state==='offline').length;
  const run = cams.filter(fwBusy).length, done = cams.filter(c=>c.state==='done').length;
  const bad = cams.filter(c=>c.state==='failed' || c.state==='not_updated' || c.state==='timeout').length;
  if(run) return {text:'Updating. Keep this card open to follow it; the camera keeps going if you close it.', tone:'run'};
  if(bad) return {text:bad+' camera'+(bad===1?'':'s')+' did not update. See below.', tone:'err'};
  if(up) return {text:up+' of '+n+' camera'+(n===1?' has':'s have')+' newer firmware.'+(off?' '+off+' did not answer.':''), tone:'warn'};
  if(done) return {text:'Done. '+(done===1?'The camera has':'The cameras have')+' the newest firmware.', tone:'ok'};
  if(off) return {text:off+' of '+n+' camera'+(n===1?'':'s')+' did not answer. The rest are up to date.', tone:'warn'};
  return {text:'All '+n+' camera'+(n===1?' is':'s are')+' on the newest firmware.', tone:'ok'};
}

export function makeFirmware(dep){
  const {h, boldPaint} = dep;
  const ST = new Map();
  const state = v => { if(!ST.has(v.k)) ST.set(v.k,{busy:'', msg:null, live:false, cams:null, sure:null, all:false, el:null, body:null}); return ST.get(v.k); };
  const hooks = () => dep.hooks && dep.hooks.firmware;
  const now = () => (dep.now ? dep.now() : Date.now());
  const wait = ms => new Promise(r=>setTimeout(r, ms));

  function box(v){
    const f = hooks();
    if(!f || dep.can()!==true || !v.u || v.u.s!=='v' || v.mhOnly) return null;
    const d = state(v);
    if(!d.el){
      d.body = h('div',{class:'fw-body'});
      const sum = h('summary',null,h('span',{class:'ft',text:'Firmware'}),h('span',{class:'fl',text:'Update the cameras from the cloud'}));
      d.el = h('details',{class:'box fold desk fw',id:'cardFirmware'},sum,d.body);
      d.el.addEventListener('toggle',()=>{ if(d.el.open && !d.cams && !d.busy) check(v, d); });
      boldPaint(d.el, 'Firmware', sum);
    }
    draw(v, d);
    return d.el;
  }
  async function check(v, d){
    if(d.busy) return;
    d.busy = 'check'; d.msg = {tone:'run', text:'Asking each camera which firmware it has and what the cloud offers…'}; draw(v, d);
    try{
      const r = await hooks().check(v.k);
      if(!r.ok){ d.msg = {tone:'err', text:r.error}; return; }
      const keep = new Map((d.cams||[]).filter(fwBusy).map(c=>[c.id,c]));
      d.live = r.data.live; d.cams = r.data.cameras.map(c=>keep.get(c.id) || c);
      d.msg = fwSummary(d.cams);
    }catch(_){ d.msg = {tone:'err', text:'The check did not finish. Press Check again.'}; }
    finally{ d.busy = ''; draw(v, d); }
  }
  /* One camera: start, then follow it until the new version reads back. */
  async function run(v, d, c){
    const was = c.version, target = c.latest, at = now();
    c.state = 'starting'; c.note = null; c.progress = null; d.msg = fwSummary(d.cams); draw(v, d);
    const r = await hooks().start(c.id);
    if(!r.ok){ c.state = 'failed'; c.note = r.error; draw(v, d); return false; }
    if(r.data.state==='current'){ c.state = 'current'; c.version = r.data.version || c.version; c.note = r.data.note; draw(v, d); return true; }
    c.state = 'updating'; c.latest = r.data.latest || target; c.progress = r.data.progress; c.note = r.data.note; draw(v, d);
    await wait(20000);
    for(;;){
      const s = await hooks().status(c.id, was, c.latest).catch(()=>null);
      if(s && s.ok) Object.assign(c, fwNext(c, s.data, at, now()));
      if(s && s.ok && s.data.version && c.state==='done') c.version = s.data.version;
      draw(v, d);
      if(!fwBusy(c)) return c.state==='done';
      await wait(c.state==='restarting' ? 15000 : 8000);
    }
  }
  async function one(v, d, c){
    if(d.busy) return;
    if(d.sure!==c.id){ d.sure = c.id; d.all = false; draw(v, d); return; }
    d.sure = null; d.busy = 'update'; draw(v, d);
    try{ await run(v, d, c); }
    catch(_){ c.state = 'failed'; c.note = 'COS lost track of this camera. Press Check to see where it stands.'; }
    finally{ d.busy = ''; d.msg = fwSummary(d.cams); draw(v, d); }
  }
  async function all(v, d){
    if(d.busy) return;
    if(!d.all){ d.all = true; d.sure = null; draw(v, d); return; }
    d.all = false; d.busy = 'update'; draw(v, d);
    try{
      for(const c of d.cams.filter(x=>fwCanUpdate(x, d.live))){
        const ok = await run(v, d, c);
        if(!ok){ d.msg = {tone:'err', text:c.camera+' did not update, so the rest were left as they are.'}; return; }
      }
      d.msg = fwSummary(d.cams);
    }catch(_){ d.msg = {tone:'err', text:'COS lost track of the update. Press Check to see where each camera stands.'}; }
    finally{ d.busy = ''; draw(v, d); }
  }
  function camRow(v, d, c){
    const w = fwWord(c);
    const kids = [h('h5',null,c.camera||'Camera',h('span',{class:'fw-tag '+w.tone,text:w.text}))];
    const vs = [h('dt',{text:'Now'}),h('dd',{text:c.version||'Not read'})];
    if(c.latest && c.latest!==c.version && c.state!=='done') vs.push(h('dt',{text:'Newest'}),h('dd',{class:'new',text:c.latest}));
    else if(c.state==='current' || c.state==='done') vs.push(h('dt',{text:'Newest'}),h('dd',{text:'This is the newest'}));
    kids.push(h('dl',{class:'fw-vs'},...vs));
    if(fwBusy(c)){
      const p = c.progress, pct = p && p.percent!==null && p.percent!==undefined ? p.percent : null;
      const bar = h('div',{class:'fw-bar'+(pct===null?' pulse':''),role:'progressbar','aria-valuemin':'0','aria-valuemax':'100','aria-valuenow':pct===null?null:String(pct)},h('i',{style:pct===null?null:'width:'+pct+'%'}));
      kids.push(bar, h('p',{class:'fw-note',text:p && p.text ? p.text : c.state==='restarting' ? 'Restarting to finish' : 'Waiting for the camera'}));
    }
    if(c.note) kids.push(h('p',{class:'fw-note',text:c.note}));
    if(fwCanUpdate(c, d.live)) kids.push(h('button',{class:'fw-alt'+(d.sure===c.id?' sure':''),type:'button',disabled:!!d.busy,onclick:()=>one(v, d, c)},d.sure===c.id ? 'Tap again to update '+(c.camera||'this camera') : 'Update '+(c.camera||'this camera')));
    if(c.last && !fwBusy(c)){
      const at = c.last.at ? new Date(c.last.at) : null;
      const when = at && !isNaN(at) ? at.toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'}) : '';
      const word = c.last.result==='done' ? 'updated'+(c.last.after?' to '+c.last.after:'') : c.last.result==='started' ? (c.last.ok?'update started':'camera refused') : c.last.result.replace('_',' ');
      kids.push(h('p',{class:'fw-last',text:'Last from COS: '+[when, word, c.last.by ? 'by '+c.last.by : ''].filter(Boolean).join(' · ')}));
    }
    return h('div',{class:'fw-cam'},...kids);
  }
  function draw(v, d){
    const kids = [h('p',{class:'fw-what',text:'Each camera asks its maker\'s cloud for the newest firmware, downloads it and installs it by itself. It restarts to finish, so it is offline for a few minutes. An update cannot be undone.'})];
    const top = h('div',{class:'fw-top'});
    const can = (d.cams||[]).filter(c=>fwCanUpdate(c, d.live));
    if(can.length) top.append(h('button',{class:'fw-go'+(d.all?' sure':''),type:'button',disabled:!!d.busy,onclick:()=>all(v, d)},
      d.all ? 'Tap again to update '+(can.length===1?'it':'all '+can.length) : can.length===1 ? 'Update firmware' : 'Update all '+can.length+' cameras'));
    top.append(h('button',{class:'fw-alt',type:'button',disabled:!!d.busy,onclick:()=>check(v, d)},d.busy==='check' ? 'Checking…' : d.cams ? 'Check again' : 'Check firmware'));
    kids.push(top);
    if(d.msg) kids.push(h('div',{class:'fw-msg '+(d.msg.tone||''),role:d.msg.tone==='err'?'alert':'status',text:d.msg.text}));
    if(d.cams && !d.live && d.cams.some(c=>c.state==='update')) kids.push(h('div',{class:'fw-msg warn',text:'Updating is being tested on the lab unit first, so it is not switched on for this unit yet.'}));
    if(d.all || d.sure!==null) kids.push(h('div',{class:'fw-msg warn',text:'The camera goes offline while it restarts. Update all does one camera at a time.'}));
    for(const c of d.cams||[]) kids.push(camRow(v, d, c));
    d.body.replaceChildren(...kids);
  }
  return {box};
}
