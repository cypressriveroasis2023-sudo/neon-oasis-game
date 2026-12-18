import type {AvPic, ReconPic, WallCamera, readAvigs, readRecons, snapAvig, snapWall} from '../cameraWall';

type Unit = {id:string; k:string; mhOnly?:boolean; retired?:boolean; u:{s:string; pid?:string; x?:boolean}};
type Choice = {key:string; label:string; at:string; source:string; available:boolean} & (
  {kind:'v'; row:WallCamera} | {kind:'a'; row:AvPic} | {kind:'r'; row:ReconPic}
);
type Frame = {src:string; at:string};
type Wall = {cams:WallCamera[]|null; avigs?:AvPic[]; recons?:ReconPic[]; memo?:unknown;
  rpics?:Map<number,string>; apics?:Map<string,string>};
type Deps = {
  root:ShadowRoot; state:{vmap?:Record<string,Unit>; openId:string|null; view:string}; wall:Wall;
  api:{snap:(id:number,autoPid?:string)=>ReturnType<typeof snapWall>;
    avsnap:(device:number,port:number,autoPid?:string)=>ReturnType<typeof snapAvig>;
    avigs:typeof readAvigs; recons:typeof readRecons;
    reconPic:(id:number)=>Promise<Blob|null>};
  h:(tag:string, attrs:Record<string,unknown>|null,...kids:unknown[])=>HTMLElement;
  squash:(s:string)=>string; riiNo:(s:string)=>string; when:(sec:number)=>string;
  get:(c:WallCamera)=>Promise<string|null>; fallback:(c:WallCamera)=>Promise<Frame|null>;
  slot:(kind:string, job:()=>Promise<Frame|null>, key:string)=>Promise<Frame|null>;
  reload:()=>Promise<void>; drawWall:()=>void; onCapture?:()=>void;
  canAuto:(v:Unit)=>boolean; idle:()=>boolean;
};

const names=new Intl.Collator('en',{numeric:true,sensitivity:'base'});
const time=(s:string)=>Date.parse(s)||0;
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0;
async function bounded<T>(request:Promise<T>,ms=40000) {
  let timer:number|undefined;
  try{
    return await Promise.race([request,new Promise<never>((_,reject)=>{
      timer=window.setTimeout(()=>reject(new Error('Picture request timed out')),ms);
    })]);
  }finally{ window.clearTimeout(timer); }
}
function age(at:string) {
  const t=time(at), delta=Date.now()-t;
  if(!t || delta < -60000) return 'Time unknown';
  if(delta<60000) return 'Just now';
  const m=Math.floor(delta/60000);
  return m<60 ? m+' min ago' : m<1440 ? Math.floor(m/60)+' hr ago' : Math.floor(m/1440)+' d ago';
}
function versioned(url:string,at:string) {
  const u=new URL(url);
  u.searchParams.set('cacheNonce',String(time(at)));
  return u.href;
}
function avKey(p:AvPic) {
  return p.src==='watchful' ? 'alarm:'+p.device+':'+p.camera : 'camera:'+p.device+':'+p.port;
}
function reusable(frame:Frame,c:Choice) {
  // Signed JPEG links expire even if an offline camera still has the same saved picture.
  if(time(frame.at)!==time(c.at)) return time(frame.at)>time(c.at);
  return c.kind!=='a' || !c.row.url || frame.src===versioned(c.row.url,c.at);
}

// A card can only select cameras returned by an authorized Wall read for this provider and unit.
// The device preference contains an identifier only. No image or signed link goes into localStorage.
export function makeUnitPictures(d:Deps) {
  const {root,state,wall,api,h,squash}=d;
  const choices=new Map<string,Choice[]>(), selected=new Map<string,string>();
  const shown=new Map<string,Frame>(), loading=new Map<string,Promise<Frame|null>>();
  const messages=new Map<string,string>(), busy=new Set<string>();
  let observer:IntersectionObserver|undefined, disposed=false, access=0;
  let autoTimer:number|undefined, autoId='', autoPaused=false;
  // Recon event labels include site text that can differ from Fleet. Match the full RII
  // number like the Wall, and exclude ambiguous numbers or units without a usable key.
  const keyFor=(kind:string,unit:string)=>{
    const id=kind==='r' ? d.riiNo(unit) : squash(unit);
    return id ? kind+':'+id : '';
  };
  const unitKey=(v:Unit)=>keyFor(v.u.s,v.k);
  const preference=(v:Unit)=>'cos.card.camera.'+unitKey(v)+':'+(v.u.pid||'');
  const frameKey=(v:Unit,c:Choice)=>preference(v)+'/'+c.key;
  const eligible=(v:Unit)=>v && !v.mhOnly && !v.retired && !v.u.x && ['a','v','r'].includes(v.u.s);
  function index() {
    choices.clear();
    if(!wall.cams) return;
    const units=new Map<string,Unit|null>();
    for(const v of Object.values(state.vmap||{})) if(eligible(v)){
      const k=unitKey(v);
      units.set(k,units.has(k)?null:v);
    }
    const add=(c:Choice)=>{
      const unit=keyFor(c.kind,c.row.unit);
      if(!unit || !units.get(unit)) return;
      const rows=choices.get(unit)||[];
      const i=rows.findIndex(o=>o.key===c.key);
      if(i<0) rows.push(c);
      else if(time(c.at)>time(rows[i].at)) rows[i]=c;
      choices.set(unit,rows);
    };
    for(const row of wall.cams) if(positive(row.id)) add({kind:'v',row,key:'alibi:'+row.id,label:row.camera,
      source:'Video Wall',at:row.takenAt||'',available:!!(row.url||row.lastThumb)});
    for(const row of wall.avigs||[]) if(positive(row.device) && (row.src==='watchful' ? row.port===0 : positive(row.port))){
      add({kind:'a',row,key:avKey(row),label:row.camera,source:row.src==='watchful'?'Watchful alarm':'Video Wall',at:row.at,available:!!row.url});
    }
    for(const row of wall.recons||[]) if(row.device && positive(row.id)) add({kind:'r',row,key:'recon:'+row.device,
      label:row.name||row.device,source:row.kind==='alarm'?'Recon alarm':'Recon routine photo',at:row.at,available:true});
    for(const rows of choices.values()) rows.sort((a,b)=>names.compare(a.label,b.label));
  }
  function current(v:Unit,rows:Choice[]) {
    const k=preference(v);
    if(!selected.has(k)){
      let value='';
      try{ value=localStorage.getItem(k)||''; }catch{}
      selected.set(k,value);
    }
    return rows.find(c=>c.key===selected.get(k)) || rows.find(c=>c.available) || rows[0];
  }
  function choose(v:Unit,key:string) {
    if(!choices.get(unitKey(v))?.some(c=>c.key===key)) return;
    selected.set(preference(v),key);
    try{ localStorage.setItem(preference(v),key); }catch{}
    render();
  }
  async function decode(src:string,at:string):Promise<Frame|null>{
    const img=new Image();
    img.src=src;
    try{ await bounded(img.decode(),18000); return img.naturalWidth ? {src,at} : null; }
    catch{ img.removeAttribute('src'); return null; }
  }
  async function read(c:Choice):Promise<Frame|null>{
    if(c.kind==='v'){
      const p=c.row;
      const src=p.url && await d.get({...p,url:versioned(p.url,c.at)});
      return src ? decode(src,c.at) : null;
    }
    return d.slot('fetch',async()=>{
      if(c.kind==='a'){
        const p=c.row;
        if(!p.url) return null;
        const key=p.device+'-'+p.port+'-'+p.camera+'@'+p.at;
        const loaded=await decode(versioned(p.url,p.at),p.at);
        if(loaded) (wall.apics??=new Map()).set(key,loaded.src);
        return loaded;
      }
      const p=c.row, cache=wall.rpics??=new Map();
      let src=cache.get(p.id);
      if(!src){
        const blob=await bounded(api.reconPic(p.id),18000);
        if(!blob) return null;
        src=URL.createObjectURL(blob);
        cache.set(p.id,src);
      }
      return decode(src,p.at);
    },c.key);
  }
  function obtain(v:Unit,c:Choice){
    const id=frameKey(v,c), k=id+'@'+c.at, previous=shown.get(id), epoch=access;
    if(previous && reusable(previous,c)) return Promise.resolve(previous);
    const pending=loading.get(k);
    if(pending) return pending;
    const task=(async()=>{
      let frame=await bounded(read(c)).catch(()=>null);
      if(!frame && c.kind==='v' && !previous){
        const older=await bounded(d.fallback(c.row),15000);
        if(older) frame=await decode(older.src,older.at);
      }
      if(disposed || epoch!==access || !frame) return null;
      const last=shown.get(id);
      if(last && time(last.at)>time(frame.at)) return last;
      shown.set(id,frame);
      return frame;
    })().catch(()=>null).finally(()=>loading.delete(k));
    loading.set(k,task);
    return task;
  }
  function stamp(el:HTMLElement,at:string,small=false){
    el.dataset.capture=at;
    el.textContent=age(at)+(small||!time(at)?'':' · '+d.when(time(at)/1000));
    el.classList.toggle('old',!time(at)||Date.now()-time(at)>3*3600000);
  }
  function paint(v:Unit,c:Choice,box:HTMLElement,clock:HTMLElement,small:boolean){
    const id=frameKey(v,c), last=shown.get(id);
    const show=(f:Frame)=>{
      box.replaceChildren(h('img',{src:f.src,alt:small?'':c.label+' on '+v.k,decoding:'async'}));
      if(small) box.append(clock);
      stamp(clock,f.at,small);
    };
    if(last){
      show(last);
      if(reusable(last,c)) return;
    }
    void obtain(v,c).then(frame=>{
      if(!box.isConnected) return;
      if(frame) show(frame);
      else if(!last){
        if(small) box.remove();
        else { box.textContent='No saved picture'; clock.textContent=''; }
      }
    });
  }
  function list(){
    observer?.disconnect();
    const show=(row:HTMLElement)=>{
      const v=state.vmap?.[row.dataset.unitId||''];
      if(!v || !eligible(v) || row.querySelector('.unit-thumb')) return;
      const c=current(v,choices.get(unitKey(v))||[]);
      if(!c || (!c.available && !shown.has(frameKey(v,c)))) return;
      const box=h('span',{class:'unit-thumb','aria-hidden':'true'});
      row.querySelector('.side')?.prepend(box);
      paint(v,c,box,h('span',{class:'thumb-age'}),true);
    };
    if(!observer && typeof IntersectionObserver!=='undefined') observer=new IntersectionObserver(entries=>{
      for(const e of entries) if(e.isIntersecting && e.target.isConnected){
        observer?.unobserve(e.target);
        show(e.target as HTMLElement);
      }
    },{rootMargin:'120px 0px'});
    for(const row of root.querySelectorAll<HTMLElement>('#list .row[data-unit-id]')){
      row.querySelector('.unit-thumb')?.remove();
      if(!wall.cams) continue;
      if(observer) observer.observe(row); else show(row);
    }
  }
  // Re-resolve the open card and its exact camera on every tick. A board redraw can
  // replace both objects without changing the selection or its next due time.
  function autoChoice(){
    if(disposed || autoPaused || !wall.cams || !state.openId || document.visibilityState!=='visible' ||
      !root.getElementById('sheet')?.classList.contains('open')) return;
    const v=state.vmap?.[state.openId];
    if(!v || !eligible(v) || !v.u.pid || !d.canAuto(v)) return;
    const c=current(v,choices.get(unitKey(v))||[]);
    if(!c || c.kind==='r') return;
    if(c.kind==='v'){
      if(c.row.placement!=='FIELD' || wall.cams.filter(p=>p.id===c.row.id).length!==1) return;
    }else if(c.row.src!=='direct' || !positive(c.row.port) ||
      wall.avigs?.filter(p=>p.device===c.row.device && p.port===c.row.port).length!==1) return;
    return {v,c,id:frameKey(v,c)};
  }
  function stopAuto(){
    window.clearTimeout(autoTimer);
    autoTimer=undefined;
    autoId='';
  }
  function syncAuto(){
    const target=autoChoice();
    if(target && target.id===autoId && autoTimer!==undefined) return;
    stopAuto();
    if(!target) return;
    autoId=target.id;
    autoTimer=window.setTimeout(()=>{
      const due=autoId;
      stopAuto();
      const next=autoChoice(), slot=root.getElementById('unitPicture');
      if(next?.id===due && slot && !slot.hidden && slot.getClientRects().length && !busy.size && d.idle()){
        void refreshPicture(next.v,next.c,true);
      }
      syncAuto();
    },60000);
  }
  document.addEventListener('visibilitychange',syncAuto);
  function panel(){
    syncAuto();
    const slot=root.getElementById('unitPicture'), v=state.openId && state.vmap?.[state.openId];
    if(!slot) return;
    slot.replaceChildren();
    slot.hidden=true;
    if(!wall.cams || !v || !eligible(v)) return;
    const rows=choices.get(unitKey(v))||[], c=current(v,rows);
    const job=preference(v), running=busy.has(job);
    if(!c){
      if(v.u.s==='v' || v.u.s==='r' && !wall.recons || v.u.s==='a' && !wall.avigs) return;
      slot.hidden=false;
      slot.append(h('div',{class:'pic-tools'},h('span',{class:'pic-message',role:'status',text:running?'Checking Video Wall…':'No picture on the Video Wall yet.'}),
        h('button',{type:'button',class:'pic-check',disabled:running,onclick:async()=>{
          if(busy.has(job)) return;
          busy.add(job); panel();
          try{ await bounded(d.reload()); }catch{ /* The check can be retried. */ }
          finally{ busy.delete(job); render(); }
        }},'Check again')));
      return;
    }
    const select=rows.length>1 ? h('select',{'aria-label':'Card camera',disabled:running,onchange:(ev:Event)=>{
      choose(v,(ev.target as HTMLSelectElement).value);
    }},rows.map(o=>h('option',{value:o.key,selected:o.key===c.key},o.label))) : h('strong',{text:c.label});
    const box=h('div',{class:'pic-frame'},'Loading picture…');
    const clock=h('span',{class:'pic-time'});
    const backup=c.kind==='a' && c.row.src==='watchful';
    const id=frameKey(v,c);
    const msg=backup?'Update checks all cameras on this unit.':c.kind==='r'?'Latest saved event photo.':
      autoPaused?'Automatic pictures paused. Check your COS sign-in.':autoId===id?'Updates every 60 seconds while this card is open.':'';
    const refresh=h('button',{class:'pic-refresh',type:'button',disabled:running,onclick:()=>void refreshPicture(v,c)},
      running?'Updating…':c.kind==='r'?'Check for new photo':'Update picture');
    slot.hidden=false;
    slot.append(h('div',{class:'pic-head'},h('span',{class:'pic-source',text:c.source}),select),box,
      h('div',{class:'pic-tools'},clock,refresh),
      h('div',{class:'pic-message',role:'status',text:running?'Checking for a new picture…':messages.get(id)||msg}));
    paint(v,c,box,clock,false);
  }
  async function refreshPicture(v:Unit,c:Choice,automatic=false){
    const job=preference(v), id=frameKey(v,c), epoch=access, started=Date.now();
    if(busy.has(job) || !wall.cams || disposed) return;
    stopAuto();
    busy.add(job);
    const live=()=>!disposed && access===epoch && wall.cams && state.vmap?.[v.id] && eligible(state.vmap[v.id]) && preference(state.vmap[v.id])===job;
    panel();
    try{
      let next:Choice, alarmList:AvPic[]|undefined;
      if(c.kind==='r'){
        const r=await bounded(api.recons());
        if(!live() || !r.ok) throw Error();
        const row=r.data.find(p=>p.device===c.row.device && keyFor('r',p.unit)===unitKey(v));
        if(!row || time(row.at)<=time(c.at)){ messages.set(id,'No newer event photo.'); return; }
        next={...c,row,at:row.at,source:row.kind==='alarm'?'Recon alarm':'Recon routine photo'};
      } else {
        const pid=automatic?v.u.pid:undefined;
        const r=await bounded(c.kind==='v' ? api.snap(c.row.id,pid) : api.avsnap(c.row.device,c.row.port,pid));
        if(!live()) return;
        if(!r.ok){
          if(r.denied){ autoPaused=true; stopAuto(); messages.delete(id); return; }
          if(automatic && r.skipped){ messages.delete(id); return; }
          throw Error();
        }
        // Concurrent viewers may be served a cached picture, even after a newer wall read.
        const latest=choices.get(unitKey(v))?.find(o=>o.key===c.key);
        if(automatic && time(r.takenAt)<=Math.max(time(c.at),time(latest?.at||''),time(shown.get(id)?.at||''))){
          messages.delete(id);
          return;
        }
        if(time(r.takenAt)<started-60000 || time(r.takenAt)>Date.now()+60000 || time(r.takenAt)<=time(c.at)) throw Error();
        if(c.kind==='v'){
          next={...c,at:r.takenAt,available:true,row:{...c.row,url:r.url,takenAt:r.takenAt,thumb:null,ok:true,error:null}};
        }else if(c.row.src==='watchful'){
          // An alarm has no direct port. Resolve the camera the server actually captured.
          const result=await bounded(api.avigs());
          if(!live() || !result.ok) throw Error();
          const row=result.data.find(p=>p.device===c.row.device && p.src==='direct' && squash(p.unit)===squash(v.k)
            && p.url && new URL(p.url).pathname===new URL(r.url).pathname && time(p.at)>=started-60000);
          if(!row || time(row.at)<=time(c.at) || time(row.at)>Date.now()+60000) throw Error();
          alarmList=result.data;
          next={...c,key:avKey(row),label:row.camera,at:row.at,source:'Video Wall',row};
        }else{
          next={...c,at:r.takenAt,available:true,row:{...c.row,url:r.url,at:r.takenAt,skip:null}};
        }
      }
      // Only publish a fully decoded image. Recheck the assignment after each asynchronous capture.
      const frame=await obtain(v,next);
      if(automatic && frame && time(frame.at)>time(next.at)) return;
      if(!live() || !frame || frame.at!==next.at) throw Error();
      const now=choices.get(unitKey(v))?.find(o=>o.key===c.key);
      if(!now || time(now.at)>time(next.at)) return;
      if(alarmList && c.kind==='a'){
        const device=c.row.device;
        wall.avigs=[...(wall.avigs||[]).filter(p=>p.device!==device),...alarmList.filter(p=>p.device===device)];
        if(current(v,choices.get(unitKey(v))||[])?.key===c.key){
          selected.set(job,next.key);
          try{ localStorage.setItem(job,next.key); }catch{}
        }
      }else {
        if(c.kind==='a') wall.apics?.delete(c.row.device+'-'+c.row.port+'-'+c.row.camera+'@'+c.at);
        Object.assign(now.row,next.row);
      }
      wall.memo=null;
      messages.delete(id);
      messages.delete(frameKey(v,next));
      if(state.view==='wall') d.drawWall();
      if(next.kind==='v') d.onCapture?.();
    }catch{
      if(live()) messages.set(id,shown.has(id)?'Update failed. Kept the last picture. Try again.':'No picture came back. Try again.');
    }finally{
      busy.delete(job);
      if(live()) render();
    }
  }
  function render(){
    if(disposed) return;
    index(); list(); panel();
  }
  function clear(){
    access++; shown.clear(); loading.clear(); messages.clear(); busy.clear(); selected.clear();
    render();
  }
  function useButton(v:Unit|undefined,row:WallCamera|AvPic,open:()=>void){
    if(!v || !eligible(v)) return null;
    // A Wall read may replace row objects while the larger picture is still open.
    const key='port' in row ? avKey(row) : 'alibi:'+row.id;
    if(!choices.get(unitKey(v))?.some(c=>c.key===key)) return null;
    return h('button',{type:'button',class:'dk-go alt',onclick:()=>{ choose(v,key); open(); }},'Use on card');
  }
  const timer=setInterval(()=>{
    for(const node of root.querySelectorAll<HTMLElement>('#unitPicture .pic-time[data-capture], #list .thumb-age[data-capture]')){
      stamp(node,node.dataset.capture||'',node.classList.contains('thumb-age'));
    }
  },30000);
  return {render,panel,clear,useButton,
    retains:(src:string)=>Array.from(shown.values()).some(frame=>frame.src===src),
    useDetector(v:Unit,row:ReconPic){ if(eligible(v)) choose(v,'recon:'+row.device); },
    destroy(){disposed=true; stopAuto(); document.removeEventListener('visibilitychange',syncAuto);
      clearInterval(timer); observer?.disconnect(); clear();}};
}
