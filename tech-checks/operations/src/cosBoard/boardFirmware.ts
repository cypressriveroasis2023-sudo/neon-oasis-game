// @ts-nocheck
/* Firmware on the unit card (James, 14 Dec 2026: "create a tab in the camera card that will be pressed and update the
   camera to the lates firmware and update it by cloud on cos"; 15 Dec: "Fix the firmware button accross the board ...
   that whole camera tab on the card needs to be better looking and function better").

   Opening the tab asks each Alibi camera which firmware it has and the newest one its maker's cloud offers. Each camera is
   a tile: its build now and the new one, a tag, and an Update button. Updating asks once more (it cannot be undone); the
   camera then downloads and installs the file by itself and restarts, and the tile follows it step by step until the new
   version reads back. Update all does one camera at a time, so the unit never has every camera down together; a camera
   that rejects the cloud's file keeps working, so Update all goes on to the next one. A cloud file that has failed the
   camera's own file check twice anywhere in the fleet is marked on the tile, with Try anyway behind a second tap.
   Owner and IT only. This file draws only: every call goes through hooks.firmware, which carries it to Tech Check's
   cos-camera-firmware, where every rule is checked. */

export const FW_CSS = `
.fw .fw-body{display:flex;flex-direction:column;gap:12px}
.fw .fw-head{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid var(--cos-hair,rgba(255,255,255,.08))}
.fw .fw-dot{flex:0 0 12px;height:12px;border-radius:50%;margin-top:5px;background:rgba(255,255,255,.35)}
.fw .fw-head.ok .fw-dot{background:#2ecc71;box-shadow:0 0 0 4px rgba(46,204,113,.15)}
.fw .fw-head.warn .fw-dot{background:#f2c14e;box-shadow:0 0 0 4px rgba(242,193,78,.15)}
.fw .fw-head.err .fw-dot{background:#e74c3c;box-shadow:0 0 0 4px rgba(231,76,60,.15)}
.fw .fw-head.run .fw-dot{background:var(--cos-lux,#d8bf8a);animation:fwb 1.2s ease-in-out infinite alternate}
@keyframes fwb{from{opacity:.35}to{opacity:1}}
.fw .fw-head-t{font-size:16px;font-weight:700;line-height:1.35}
.fw .fw-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.fw .fw-chip{font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:rgba(255,255,255,.07)}
.fw .fw-chip.ok{color:#5fdc93}.fw .fw-chip.warn{color:#f2c14e}.fw .fw-chip.bad{color:#ff8a7d}.fw .fw-chip.run{color:var(--cos-lux,#d8bf8a)}
.fw .fw-actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.fw .fw-go{padding:13px 22px;border-radius:12px;border:0;background:var(--cos-gold-button,#d8bf8a);color:var(--cos-gold-button-ink,#1b1408);font:inherit;font-size:16px;font-weight:800;cursor:pointer;min-height:48px}
.fw .fw-alt{padding:11px 16px;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer;min-height:46px}
.fw .fw-link{padding:8px 4px;border:0;background:none;color:inherit;opacity:.75;font:inherit;font-size:13px;text-decoration:underline;cursor:pointer;min-height:40px}
.fw button:disabled{opacity:.5;cursor:default}
.fw .fw-sure{padding:12px 14px;border-radius:12px;border:1px solid rgba(242,193,78,.5);background:rgba(242,193,78,.08)}
.fw .fw-sure p{margin:0 0 10px;font-size:14px;line-height:1.45}
.fw .fw-sure .fw-actions{gap:8px}
.fw .fw-msg{padding:9px 12px;border-radius:10px;background:rgba(255,255,255,.05);font-size:14px;line-height:1.4;border-left:3px solid rgba(255,255,255,.2)}
.fw .fw-msg.err{border-left-color:#e74c3c}.fw .fw-msg.ok{border-left-color:#2ecc71}.fw .fw-msg.warn{border-left-color:#f2c14e}.fw .fw-msg.run{border-left-color:var(--cos-lux,#d8bf8a)}
.fw .fw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:10px}
.fw .fw-cam{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:14px;background:rgba(255,255,255,.035);border:1px solid var(--cos-hair,rgba(255,255,255,.08))}
.fw .fw-cam.update{border-color:rgba(242,193,78,.45)}.fw .fw-cam.run{border-color:rgba(216,191,138,.6)}.fw .fw-cam.bad{border-color:rgba(231,76,60,.4)}.fw .fw-cam.ok{border-color:rgba(46,204,113,.3)}
.fw .fw-cam-h{display:flex;justify-content:space-between;align-items:center;gap:8px}
.fw .fw-cam-h b{font-size:16px}
.fw .fw-tag{font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px;background:rgba(255,255,255,.08);white-space:nowrap}
.fw .fw-tag.ok{background:rgba(46,204,113,.16);color:#5fdc93}.fw .fw-tag.bad{background:rgba(231,76,60,.16);color:#ff8a7d}.fw .fw-tag.warn{background:rgba(242,193,78,.16);color:#f2c14e}.fw .fw-tag.run{background:rgba(216,191,138,.16);color:var(--cos-lux,#d8bf8a)}
.fw .fw-vs{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;font-size:14px;margin:0}
.fw .fw-vs dt{opacity:.65}.fw .fw-vs dd{margin:0;font-weight:600}
.fw .fw-vs dd.new{color:#f2c14e}
.fw .fw-code{font-size:11px;opacity:.55;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;margin:-4px 0 0}
.fw .fw-steps{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:2px 0 0;padding:0;list-style:none}
.fw .fw-steps li{font-size:11px;text-align:center;opacity:.5;padding-top:8px;border-top:3px solid rgba(255,255,255,.12)}
.fw .fw-steps li.done{opacity:.85;border-top-color:#2ecc71}
.fw .fw-steps li.now{opacity:1;font-weight:700;border-top-color:var(--cos-lux,#d8bf8a)}
.fw .fw-bar{height:8px;border-radius:999px;background:rgba(255,255,255,.08);overflow:hidden}
.fw .fw-bar>i{display:block;height:100%;background:var(--cos-lux,#d8bf8a);transition:width .6s}
.fw .fw-bar.pulse>i{width:35%;animation:fwp 1.4s ease-in-out infinite alternate}
@keyframes fwp{from{margin-left:0}to{margin-left:65%}}
.fw .fw-note{font-size:13px;opacity:.85;margin:0;line-height:1.4}
.fw .fw-cam .fw-alt,.fw .fw-cam .fw-go{width:100%}
.fw .fw-last{font-size:12px;opacity:.6;margin:0}
.fw .fw-how{font-size:13px;opacity:.8}
.fw .fw-how summary{cursor:pointer;min-height:36px;display:flex;align-items:center}
.fw .fw-how p{margin:4px 0;line-height:1.45}
@media (max-width:560px){ .fw .fw-actions>button{flex:1 1 100%} .fw .fw-grid{grid-template-columns:1fr} .fw .fw-head-t{font-size:15px} }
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
    case 'cloud_bad': return {text:'Cloud file rejected', tone:'bad'};
    case 'not_updated': return {text:'Not updated', tone:'bad'};
    case 'timeout': return {text:'Still not back', tone:'bad'};
    case 'offline': return {text:'Not answering', tone:'bad'};
    case 'no_cloud': return {text:'No cloud update', tone:''};
    default: return {text:'Not checked', tone:''};
  }
}
export const fwBusy = c => !!c && (c.state==='starting' || c.state==='updating' || c.state==='restarting');
export const fwCanUpdate = (c, live) => live===true && !!c && c.state==='update' && !!c.latest;
/* A cloud file the fleet has seen fail the camera's check; the tile still offers Try anyway. */
export const fwCanTry = (c, live) => live===true && !!c && c.state==='cloud_bad' && !!c.latest;

/* "GIPC-B6202.18.5.C00737.NB.261012" -> "Oct 12, 2026 build" (the date at the end orders the builds). */
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export function fwBuild(v){
  const m = String(v||'').match(/\.(\d{2})(\d{2})(\d{2})$/);
  if(!m || +m[2]<1 || +m[2]>12) return v ? String(v) : 'Not read';
  return MON[+m[2]-1]+' '+(+m[3])+', 20'+m[1]+' build';
}
/* "Helios 012 / Cam 001" -> "Cam 001", "SolarSpotter 029_4" -> "Cam 4" */
export function fwName(n){
  const s = String(n||'').trim();
  const a = s.match(/\/\s*(.+)$/); if(a) return a[1];
  const b = s.match(/_(\d+)$/); if(b) return 'Cam '+(+b[1]);
  return s || 'Camera';
}
/* Which of Download, Install, Restart, Done the camera is on (0-3), or -1 when it is not updating. */
export function fwStage(c){
  if(!c) return -1;
  if(c.state==='done') return 3;
  if(c.state==='restarting') return 2;
  if(c.state==='starting') return 0;
  if(c.state==='updating') return c.progress && c.progress.phase==='installing' ? 1 : 0;
  return -1;
}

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
  const rej = cams.filter(c=>c.state==='cloud_bad').length;
  const bad = cams.filter(c=>c.state==='failed' || c.state==='not_updated' || c.state==='timeout').length;
  if(run) return {text:'Updating. Keep this card open to follow it; the camera keeps going if you close it.', tone:'run'};
  if(bad) return {text:bad+' camera'+(bad===1?'':'s')+' did not update and '+(bad===1?'keeps':'keep')+' working on the old firmware. See below.', tone:'err'};
  if(up) return {text:up+' of '+n+' camera'+(n===1?' has':'s have')+' newer firmware.'+(rej?' '+rej+' cannot take the cloud\'s file.':'')+(off?' '+off+' did not answer.':''), tone:'warn'};
  if(rej) return {text:rej+' of '+n+' camera'+(n===1?'':'s')+' cannot take the cloud\'s file, so '+(rej===1?'it stays':'they stay')+' on the firmware they have.', tone:'err'};
  if(done) return {text:'Done. '+(done===1?'The camera has':'The cameras have')+' the newest firmware.', tone:'ok'};
  if(off) return {text:off+' of '+n+' camera'+(n===1?'':'s')+' did not answer. The rest are up to date.', tone:'warn'};
  return {text:'All '+n+' camera'+(n===1?' is':'s are')+' on the newest firmware.', tone:'ok'};
}
/* Counts under the sentence: [{text, tone}] */
export function fwChips(cams){
  const out = [], add = (n, word, tone) => { if(n) out.push({text:n+' '+word, tone}); };
  add(cams.filter(c=>c.state==='current' || c.state==='done').length, 'up to date', 'ok');
  add(cams.filter(c=>c.state==='update').length, 'to update', 'warn');
  add(cams.filter(fwBusy).length, 'updating', 'run');
  add(cams.filter(c=>c.state==='cloud_bad' || c.state==='failed' || c.state==='not_updated' || c.state==='timeout').length, 'not updated', 'bad');
  add(cams.filter(c=>c.state==='offline').length, 'not answering', 'bad');
  return out;
}

export function makeFirmware(dep){
  const {h, boldPaint} = dep;
  const ST = new Map();
  const state = v => { if(!ST.has(v.k)) ST.set(v.k,{busy:'', msg:null, live:false, cams:null, sure:null, el:null, body:null, sub:null}); return ST.get(v.k); };
  const hooks = () => dep.hooks && dep.hooks.firmware;
  const now = () => (dep.now ? dep.now() : Date.now());
  const wait = ms => new Promise(r=>setTimeout(r, ms));

  function box(v){
    const f = hooks();
    if(!f || dep.can()!==true || !v.u || v.u.s!=='v' || v.mhOnly) return null;
    const d = state(v);
    if(!d.el){
      d.body = h('div',{class:'fw-body'});
      d.sub = h('span',{class:'fl',text:'Update the cameras from the cloud'});
      const sum = h('summary',null,h('span',{class:'ft',text:'Firmware'}),d.sub);
      d.el = h('details',{class:'box fold desk fw',id:'cardFirmware'},sum,d.body);
      d.el.addEventListener('toggle',()=>{ if(d.el.open && !d.cams && !d.busy) check(v, d); });
      boldPaint(d.el, 'Firmware', sum);
    }
    draw(v, d);
    return d.el;
  }
  async function check(v, d){
    if(d.busy) return;
    d.busy = 'check'; d.sure = null; d.msg = {tone:'run', text:'Asking each camera which firmware it has and what the cloud offers…'}; draw(v, d);
    try{
      const r = await hooks().check(v.k);
      if(!r.ok){ d.msg = {tone:'err', text:r.error}; return; }
      const keep = new Map((d.cams||[]).filter(fwBusy).map(c=>[c.id,c]));
      d.live = r.data.live; d.cams = r.data.cameras.map(c=>keep.get(c.id) || c);
      d.msg = null;
    }catch(_){ d.msg = {tone:'err', text:'The check did not finish. Press Check again.'}; }
    finally{ d.busy = ''; draw(v, d); }
  }
  /* One camera: start, then follow it until the new version reads back. */
  async function run(v, d, c){
    const was = c.version, target = c.latest, at = now();
    c.state = 'starting'; c.note = null; c.progress = null; draw(v, d);
    const r = await hooks().start(c.id);
    if(!r.ok){ c.state = 'failed'; c.note = r.error; draw(v, d); return 'failed'; }
    if(r.data.state==='current'){ c.state = 'current'; c.version = r.data.version || c.version; c.note = r.data.note; draw(v, d); return 'done'; }
    c.state = 'updating'; c.latest = r.data.latest || target; c.progress = r.data.progress; c.note = r.data.note; draw(v, d);
    await wait(20000);
    for(;;){
      const s = await hooks().status(c.id, was, c.latest).catch(()=>null);
      if(s && s.ok) Object.assign(c, fwNext(c, s.data, at, now()));
      if(s && s.ok && s.data.version && c.state==='done') c.version = s.data.version;
      draw(v, d);
      if(!fwBusy(c)) return c.state;
      await wait(c.state==='restarting' ? 15000 : 8000);
    }
  }
  function ask(v, d, what){ if(d.busy) return; d.sure = what; draw(v, d); }
  async function one(v, d, c){
    if(d.busy) return;
    d.sure = null; d.busy = 'update'; d.msg = null; draw(v, d);
    try{ await run(v, d, c); }
    catch(_){ c.state = 'failed'; c.note = 'COS lost track of this camera. Press Check to see where it stands.'; }
    finally{ d.busy = ''; draw(v, d); }
  }
  /* One at a time. A camera that rejects the file keeps working, so the next one goes ahead; one that does not come back stops it. */
  async function all(v, d){
    if(d.busy) return;
    d.sure = null; d.busy = 'update'; d.msg = null; draw(v, d);
    const list = d.cams.filter(x=>fwCanUpdate(x, d.live)), skipped = [];
    try{
      for(const c of list){
        const end = await run(v, d, c);
        if(end==='timeout'){ d.msg = {tone:'err', text:fwName(c.camera)+' has not come back yet, so the rest were left as they are.'}; return; }
        if(end!=='done') skipped.push(fwName(c.camera));
      }
      const ok = list.length - skipped.length;
      d.msg = skipped.length ? {tone:'warn', text:'Updated '+ok+' of '+list.length+'. '+skipped.join(', ')+(skipped.length===1?' did':' did')+' not take the update and '+(skipped.length===1?'keeps':'keep')+' working on the old firmware.'} : null;
    }catch(_){ d.msg = {tone:'err', text:'COS lost track of the update. Press Check to see where each camera stands.'}; }
    finally{ d.busy = ''; draw(v, d); }
  }
  function sure(v, d, text, yes, go){
    return h('div',{class:'fw-sure',role:'group'},h('p',{text}),
      h('div',{class:'fw-actions'},h('button',{class:'fw-go',type:'button',onclick:go},yes),h('button',{class:'fw-alt',type:'button',onclick:()=>{ d.sure = null; draw(v, d); }},'Cancel')));
  }
  function camRow(v, d, c){
    const w = fwWord(c), name = fwName(c.camera), busy = fwBusy(c);
    const tone = busy ? 'run' : c.state==='update' ? 'update' : w.tone==='bad' ? 'bad' : w.tone==='ok' ? 'ok' : '';
    const kids = [h('div',{class:'fw-cam-h'},h('b',{text:name, title:c.camera||''}),h('span',{class:'fw-tag '+w.tone,text:w.text}))];
    const vs = [h('dt',{text:'Now'}),h('dd',{text:fwBuild(c.version)})];
    const showNew = c.latest && c.latest!==c.version && c.state!=='done';
    if(showNew) vs.push(h('dt',{text:'New'}),h('dd',{class:'new',text:fwBuild(c.latest)}));
    else if(c.state==='current' || c.state==='done') vs.push(h('dt',{text:'Cloud'}),h('dd',{text:'Nothing newer'}));
    kids.push(h('dl',{class:'fw-vs'},...vs));
    if(c.version || showNew) kids.push(h('p',{class:'fw-code',text:[c.version, showNew ? '→ '+c.latest : ''].filter(Boolean).join(' ')}));
    const st = fwStage(c);
    if(st>=0 && c.state!=='done'){
      kids.push(h('ol',{class:'fw-steps','aria-label':'Update steps'},...['Download','Install','Restart','Done'].map((t,i)=>h('li',{class:i<st?'done':i===st?'now':'',text:t}))));
      const p = c.progress, pct = st===0 && p && p.percent!==null && p.percent!==undefined ? p.percent : null;
      kids.push(h('div',{class:'fw-bar'+(pct===null?' pulse':''),role:'progressbar','aria-valuemin':'0','aria-valuemax':'100','aria-valuenow':pct===null?null:String(pct)},h('i',{style:pct===null?null:'width:'+pct+'%'})));
      kids.push(h('p',{class:'fw-note',text:p && p.text ? p.text : c.state==='restarting' ? 'Restarting to finish. It is offline for a few minutes.' : 'Waiting for the camera'}));
    }
    if(c.note) kids.push(h('p',{class:'fw-note',text:c.note}));
    if(fwCanUpdate(c, d.live)){
      if(d.sure===c.id) kids.push(sure(v, d, 'Update '+name+' to the '+fwBuild(c.latest)+'? It goes offline for a few minutes while it restarts. This cannot be undone.', 'Update now', ()=>one(v, d, c)));
      else kids.push(h('button',{class:'fw-go',type:'button',disabled:!!d.busy,onclick:()=>ask(v, d, c.id)},'Update '+name));
    } else if(fwCanTry(c, d.live)){
      if(d.sure===c.id) kids.push(sure(v, d, 'Try the cloud\'s file on '+name+' anyway? If the camera rejects it again, it keeps working on what it has.', 'Try it', ()=>one(v, d, c)));
      else kids.push(h('button',{class:'fw-link',type:'button',disabled:!!d.busy,onclick:()=>ask(v, d, c.id)},'Try anyway'));
    }
    if(c.last && !busy){
      const at = c.last.at ? new Date(c.last.at) : null;
      const when = at && !isNaN(at) ? at.toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'}) : '';
      const word = c.last.result==='done' ? 'updated'+(c.last.after?' to the '+fwBuild(c.last.after):'') : c.last.result==='started' ? (c.last.ok?'update started':'camera refused') : c.last.result.replace('_',' ');
      kids.push(h('p',{class:'fw-last',text:'Last from COS: '+[when, word, c.last.by ? 'by '+c.last.by : ''].filter(Boolean).join(' · ')}));
    }
    return h('div',{class:'fw-cam '+tone},...kids);
  }
  function draw(v, d){
    const cams = d.cams || [], kids = [];
    const sum = d.busy==='check' && !d.cams ? {tone:'run', text:'Checking each camera…'} : d.cams ? fwSummary(cams) : {tone:'', text:'Open to check each camera against the newest firmware its maker\'s cloud offers.'};
    const head = h('div',{class:'fw-head '+(sum.tone||''),role:'status'},h('span',{class:'fw-dot','aria-hidden':'true'}),
      h('div',null,h('div',{class:'fw-head-t',text:sum.text}),d.cams && cams.length ? h('div',{class:'fw-chips'},...fwChips(cams).map(x=>h('span',{class:'fw-chip '+x.tone,text:x.text}))) : null));
    kids.push(head);
    if(d.sub) d.sub.textContent = !d.cams ? 'Update the cameras from the cloud' : cams.some(fwBusy) ? 'Updating…' : (()=>{ const n = cams.filter(c=>fwCanUpdate(c, d.live)).length; return n ? n+' update'+(n===1?'':'s')+' ready' : sum.tone==='ok' ? 'All up to date' : 'See where each camera stands'; })();
    const can = cams.filter(c=>fwCanUpdate(c, d.live));
    if(d.sure==='all') kids.push(sure(v, d, 'Update '+can.length+' cameras, one at a time? Each goes offline for a few minutes while it restarts, and the next starts when it is back. This cannot be undone.', 'Update '+can.length, ()=>all(v, d)));
    else {
      const row = h('div',{class:'fw-actions'});
      if(can.length>1) row.append(h('button',{class:'fw-go',type:'button',disabled:!!d.busy,onclick:()=>ask(v, d, 'all')},'Update all '+can.length));
      row.append(h('button',{class:'fw-alt',type:'button',disabled:!!d.busy,onclick:()=>check(v, d)},d.busy==='check' ? 'Checking…' : d.cams ? 'Check again' : 'Check firmware'));
      kids.push(row);
    }
    if(d.msg && !(d.busy==='check' && !d.cams)) kids.push(h('div',{class:'fw-msg '+(d.msg.tone||''),role:d.msg.tone==='err'?'alert':'status',text:d.msg.text}));
    if(d.cams && !d.live && cams.some(c=>c.state==='update')) kids.push(h('div',{class:'fw-msg warn',text:'Firmware updates are switched off for now, so this unit shows what is offered without an Update button.'}));
    if(cams.length) kids.push(h('div',{class:'fw-grid'},...cams.map(c=>camRow(v, d, c))));
    kids.push(h('details',{class:'fw-how'},h('summary',{text:'How it works'}),
      h('p',{text:'Each camera asks its maker\'s cloud for the newest firmware, downloads it and checks it before it installs anything. It restarts to finish, so it is offline for a few minutes. An update cannot be undone.'}),
      h('p',{text:'If a camera rejects the file, it keeps working on what it has. COS sends the same request as the camera\'s own Cloud Upgrade button, so a file the camera rejects fails there too.'})));
    d.body.replaceChildren(...kids);
  }
  return {box};
}
