import type {AvPic, NvrCamera, ReconPic, WallCamera, readAvigs, readRecons, snapAvig, snapNvr, snapWall} from '../cameraWall';
import {makePictureViewer} from './pictureViewer';

type Unit = {id:string; k:string; mhOnly?:boolean; retired?:boolean; identityHold?:string;
  mh?:{rec?:{review?:boolean;flag?:string}}; u:{s:string; pid?:string; x?:boolean; n?:number}};
type Choice = {key:string; label:string; at:string; source:string; available:boolean} & (
  {kind:'v'; row:WallCamera & {recorder?:number; channel?:number}} | {kind:'a'; row:AvPic} | {kind:'r'; row:ReconPic}
);
type Frame = {src:string; at:string};
type Wall = {cams:WallCamera[]|null; nvrs?:NvrCamera[]|null; avigs?:AvPic[]; recons?:ReconPic[]; memo?:unknown;
  rpics?:Map<number,string>; apics?:Map<string,string>};
type Deps = {
  root:ShadowRoot; state:{vmap?:Record<string,Unit>; openId:string|null; view:string}; wall:Wall;
  api:{snap:(id:number,autoPid?:string)=>ReturnType<typeof snapWall>;
    nvrsnap?:(recorder:number,channel:number,autoPid?:string)=>ReturnType<typeof snapNvr>;
    avsnap:(device:number,port:number,autoPid?:string)=>ReturnType<typeof snapAvig>;
    avigs:typeof readAvigs; recons:typeof readRecons;
    picture:(url:string)=>Promise<Blob|null>; reconPic:(id:number)=>Promise<Blob|null>};
  h:(tag:string, attrs:Record<string,unknown>|null,...kids:unknown[])=>HTMLElement;
  squash:(s:string)=>string; riiNo:(s:string)=>string; when:(sec:number)=>string;
  get:(c:WallCamera)=>Promise<string|null>; fallback:(c:WallCamera)=>Promise<Frame|null>;
  slot:(kind:string, job:()=>Promise<Frame|null>, key:string)=>Promise<Frame|null>;
  reload:()=>Promise<void>; drawWall:()=>void; onCapture?:()=>void; onEvidence?:()=>void;
  canAuto:(v:Unit)=>boolean; idle:()=>boolean;
  recorder?:(v:Unit)=>{pics:{name:string;url:string;at:string}[]; busy:boolean; refresh:()=>void}|null;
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
  return c.kind!=='a' || !c.row.url || frame.src.startsWith('blob:') || frame.src===versioned(c.row.url,c.at);
}

const direct=(c:Choice)=>c.kind==='v' || c.kind==='a' && c.row.src==='direct';
const loginFailed=(c:Choice)=>c.kind==='v' ? !c.row.ok && /password|login|credentials/i.test(c.row.error||'')
  : c.kind==='a' && /login|password/i.test(c.row.skip||'');
const overdue=(at:string)=>!time(at) || Date.now()-time(at)>3*3600000 || time(at)>Date.now()+60000;
function statusFor(c:Choice,frame:Frame|undefined,failed:boolean) {
  if(failed || (c.kind==='a' && c.row.skip) ||
    (c.kind==='v' && !c.row.ok && (c.row.error || c.row.triedAt))) return 'Failed';
  if(!frame) return c.available ? 'Loading' : 'Missing';
  if(c.kind==='r' || c.kind==='a' && c.row.src==='watchful') return 'Saved';
  return overdue(frame.at) ? 'Overdue' : 'Current';
}

// A card can only select cameras returned by an authorized Wall read for this provider and unit.
// The device preference contains an identifier only. No image or signed link goes into localStorage.
export function makeUnitPictures(d:Deps) {
  const {root,state,wall,api,h,squash}=d;
  const choices=new Map<string,Choice[]>(), selected=new Map<string,string>();
  const shown=new Map<string,Frame>(), loading=new Map<string,Promise<Frame|null>>();
  const messages=new Map<string,string>(), busy=new Set<string>();
  const viewer=makePictureViewer(root,d.when);
  const before=new Map<string,Frame>(), owned=new Set<string>();
  const failed=new Map<string,number>(), unreadable=new Map<string,string>(), held=new Map<string,Choice['row']>();
  let openJob='', batch:{job:string;done:number;total:number;stopped:boolean}|null=null;
  let result='';
  function release(frame?:Frame){
    if(frame && owned.delete(frame.src)) URL.revokeObjectURL(frame.src);
  }
  function resetReview(){
    viewer.close();
    for(const frame of before.values()) release(frame);
    before.clear();
    result='';
    if(batch) batch.stopped=true;
  }
  let observer:IntersectionObserver|undefined, disposed=false, access=0;
  let autoTimer:number|undefined, autoId='', autoAsked='', autoPaused=false;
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
    // A recorder is one camera on the Wall (its camera 1). On its card the cameras behind it are listed as Camera 1 to 4.
    const nvrs=(wall.nvrs||[]).filter(n=>wall.cams?.some(c=>c.id===n.recorder && squash(c.unit)===squash(n.unit)));
    const recorders=new Set(nvrs.map(n=>n.recorder));
    for(const row of [...wall.cams,...nvrs]) if(positive(row.id)) add({kind:'v',row,key:'alibi:'+row.id,
      label:recorders.has(row.id)?'Camera 1':row.camera,
      source:'Video Wall',at:row.takenAt||'',available:!!(row.url||row.lastThumb)});
    for(const row of wall.avigs||[]) if(positive(row.device) && (row.src==='watchful' ? row.port===0 : positive(row.port))){
      add({kind:'a',row,key:avKey(row),label:row.camera,source:row.src==='watchful'?'Watchful alarm':'Video Wall',at:row.at,available:!!row.url});
    }
    for(const row of wall.recons||[]) if(row.device && positive(row.id)) add({kind:'r',row,key:'recon:'+row.device,
      label:row.name||row.device,source:row.kind==='alarm'?'Recon alarm':'Recon routine photo',at:row.at,available:true});
    for(const rows of choices.values()) rows.sort((a,b)=>names.compare(a.label,b.label));
    // A new authorized Wall read can reflect an IT correction. Until then a
    // denied Field claim must never fall back to a less specific manual request.
    for(const [key,row] of held){
      if(!wall.cams.some(p=>p===row) && !wall.nvrs?.some(p=>p===row) && !wall.avigs?.some(p=>p===row)) held.delete(key);
    }
  }
  const onlyRow=(id:number)=>[...(wall.cams||[]),...(wall.nvrs||[])].filter(p=>p.id===id).length===1;
  function current(v:Unit,rows:Choice[]) {
    const k=preference(v);
    if(!selected.has(k)){
      let value='';
      try{ value=localStorage.getItem(k)||''; }catch{}
      selected.set(k,value);
    }
    return rows.find(c=>c.key===selected.get(k)) ||
      rows.find(c=>c.available && !overdue(c.at) && !loginFailed(c)) || rows.find(c=>c.available) || rows[0];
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
        // Direct JPEGs are overwritten at the same URL. Keep immutable bytes for comparison.
        const url=versioned(p.url,p.at), epoch=access;
        const blob=await bounded(api.picture(url),18000);
        if(!blob || epoch!==access || disposed) return null;
        const src=URL.createObjectURL(blob);
        const loaded=await decode(src,p.at);
        if(!loaded || disposed || epoch!==access){ URL.revokeObjectURL(src); return null; }
        owned.add(src);
        (wall.apics??=new Map()).set(key,url);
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
      if(disposed || epoch!==access || !frame){ release(frame||undefined); return null; }
      const last=shown.get(id);
      if(last && time(last.at)>=time(frame.at)){
        if(last.src!==frame.src) release(frame);
        return last;
      }
      if(last && openJob===preference(v) && time(last.at) && time(frame.at)>time(last.at)){
        release(before.get(id));
        before.set(id,last);
      }else release(last);
      if(time(frame.at)>(failed.get(id)??Infinity)){
        failed.delete(id); messages.delete(id);
      }
      shown.set(id,frame);
      return frame;
    })().catch(()=>null).finally(()=>loading.delete(k));
    loading.set(k,task);
    return task;
  }
  /* James, 30 Dec 2026: the pictures glitched every time the board read again. A picture already on screen keeps its own
     decoded image element, moved into the redrawn card or row, so it never blinks blank while it is drawn again. */
  const imgs=new Map<string,HTMLImageElement>();
  function keptImg(src:string,alt:string,small:boolean){
    const key=(small?'s|':'b|')+src;
    let img=imgs.get(key);
    // Still on screen somewhere else (the same picture in a row and a card tile): that place keeps it, this one gets its own.
    if(img && !img.isConnected){ imgs.delete(key); imgs.set(key,img); img.alt=alt; return img; }
    if(img) return h('img',{src,alt,decoding:'async'}) as HTMLImageElement;
    img=h('img',{src,alt,decoding:'async'}) as HTMLImageElement;
    imgs.set(key,img);
    for(const k of imgs.keys()){ if(imgs.size<=600) break; imgs.delete(k); }
    return img;
  }
  function stamp(el:HTMLElement,at:string,small=false){
    el.dataset.capture=at;
    const isOld=!time(at)||Date.now()-time(at)>3*3600000;
    // An old picture is the age of the last saved still, not an alert: say so on the row so it is not read as down.
    el.textContent=(small && isOld && time(at) ? 'Last pic ' : '')+age(at)+(small||!time(at)?'':' · '+d.when(time(at)/1000));
    el.classList.toggle('old',isOld);
  }
  function paint(v:Unit,c:Choice,box:HTMLElement,clock:HTMLElement,small:boolean,badge?:HTMLElement){
    const id=frameKey(v,c), last=shown.get(id);
    const mark=(frame?:Frame,unreadable=false)=>{
      const label=statusFor(c,frame,unreadable || failed.has(id));
      box.dataset.health=label;
      if(badge){
        badge.dataset.health=label;
        badge.textContent=label;
        badge.dataset.capture=frame?.at||'';
      }
    };
    mark(last);
    const show=(f:Frame)=>{
      box.replaceChildren(keptImg(f.src,small?'':c.label+' on '+v.k,small));
      if(small && !badge) box.append(clock);
      mark(f);
      stamp(clock,f.at,small);
    };
    if(last){
      show(last);
      if(reusable(last,c)) return;
    }
    void obtain(v,c).then(frame=>{
      if(!box.isConnected) return;
      if(frame) { unreadable.delete(id); show(frame); }
      else {
        if(c.available) unreadable.set(id,c.at);
        mark(last,c.available);
        if(!last){
          if(small && !badge) box.remove();
          else { box.textContent=small?'—':c.available?'Picture unavailable':'No saved picture'; clock.textContent=''; }
        }
      }
      if(state.openId===v.id) d.onEvidence?.();
    });
  }
  function list(){
    observer?.disconnect();
    const show=(row:HTMLElement)=>{
      const v=state.vmap?.[row.dataset.unitId||''];
      if(!v || !eligible(v) || row.querySelector('.unit-thumb')) return;
      // James, 30 Dec 2026: the row showed the Video Wall's 3-day-old picture while the card had the recorder's current one.
      const rp=d.recorder?.(v)?.pics?.[0];
      if(rp){
        const clock=h('span',{class:'thumb-age'});
        const box=h('span',{class:'unit-thumb','aria-hidden':'true'},keptImg(rp.url,'',true),clock);
        row.querySelector('.side')?.prepend(box);
        stamp(clock,rp.at,true);
        return;
      }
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
    if(!c || c.kind==='r' || held.has(frameKey(v,c)) || loginFailed(c)) return;
    if(c.kind==='v'){
      if(c.row.placement!=='FIELD' || !onlyRow(c.row.id)) return;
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
    if(!target){ autoAsked=''; return; }
    // The first ask for a newly shown camera comes after 5 seconds, later ones every minute.
    // The server still answers with the saved picture when it is under 45 seconds old.
    const wait=autoAsked===target.id ? 60000 : 5000;
    autoAsked=target.id;
    autoId=target.id;
    autoTimer=window.setTimeout(()=>{
      const due=autoId;
      stopAuto();
      const next=autoChoice(), slot=root.getElementById('unitPicture');
      if(next?.id===due && slot && !slot.hidden && slot.getClientRects().length && !busy.size && !batch && !viewer.isOpen() && d.idle()){
        void refreshPicture(next.v,next.c,true);
      }
      syncAuto();
    },wait);
  }
  document.addEventListener('visibilitychange',syncAuto);
  function openPicture(v:Unit, c:Choice, rows:Choice[]){
    const job=preference(v), epoch=access;
    const item=(key:string)=>epoch===access && openJob===job && state.openId===v.id ?
      choices.get(unitKey(v))?.find(o=>o.key===key) : undefined;
    viewer.open({unit:v.k,items:rows.map(({key,label})=>({key,label})),key:c.key,
      select:key=>{ if(item(key)) choose(v,key); },
      read:async key=>{
        const choice=item(key);
        const empty={now:null,before:null};
        if(!choice) return empty;
        const id=frameKey(v,choice);
        const now=shown.get(id) || await obtain(v,choice);
        return item(key) ? {now,before:before.get(id)||null} : empty;
      }});
  }
  function tile(v:Unit,c:Choice,active:boolean){
    const thumb=h('span',{class:'pic-mini'},'…');
    const clock=h('span',{class:'pic-age'});
    const badge=h('span',{class:'pic-health'});
    const label=c.label.replace(/^.*?\s+\/\s+/,'').replace(/^camera\s+/i,'Cam ');
    const button=h('button',{type:'button',class:'pic-choice','aria-pressed':String(active),
      title:c.label,onclick:()=>choose(v,c.key)},thumb,h('span',{class:'pic-label',text:label}),
      badge,clock);
    if(label!==c.label) button.prepend(h('span',{class:'pic-full-name',text:c.label}));
    paint(v,c,thumb,clock,true,badge);
    return button;
  }
  function fieldChoices(v:Unit,rows:Choice[]){
    if(!d.canAuto(v) || !v.u.pid || autoPaused) return [];
    return rows.filter(c=>direct(c) && !loginFailed(c) && !held.has(frameKey(v,c)) &&
      (c.kind==='v' ? c.row.placement==='FIELD' && onlyRow(c.row.id) :
        c.kind==='a' && wall.avigs?.filter(p=>p.device===c.row.device && p.port===c.row.port).length===1));
  }
  function issue(v:Unit,c:Choice){
    const id=frameKey(v,c);
    if(loginFailed(c)) return 'Camera login failed. Have IT check the saved login before retrying.';
    // A local eligibility check (including mHelp review) is not evidence that the scheduled
    // picture rotation was held. Only an explicit server refusal sets `held`.
    if(held.has(id)) return 'Automatic picture request on hold: the server did not verify this Field camera. Verify the Field assignment and monitoring in COS.';
    if(c.kind==='v' && c.row.recorder && !c.row.ok && c.row.error)
      return c.label+' has no new picture: '+c.row.error+'.'+(c.at?' This is its last one.':'');
    if(c.kind==='v' && !c.row.ok && (c.row.error || c.row.triedAt) || c.kind==='a' && c.row.skip)
      return c.kind==='v' && /stopped sending video/i.test(c.row.error||'') ? 'Last picture request failed: the camera stopped sending video. Check live video before trying again.' : 'Last picture request failed. Check the connection before trying again.';
    if(direct(c) && overdue(c.at) && (v.identityHold || v.mh?.rec?.review || v.mh?.rec?.flag))
      return 'Last saved picture is overdue. Card auto-refresh needs a verified Field assignment. Scheduled capture status is unknown.';
    return '';
  }
  // A recent decoded still is separate from network reachability, recording and monitoring.
  // Count only the exact indexed Alibi camera choices. Missing sources never imply an outage.
  function summary(v:Unit){
    if(!eligible(v) || v.u.s!=='v' || !wall.cams) return null;
    const rows=(choices.get(unitKey(v))||[]).filter(c=>c.kind==='v');
    const total=Math.max(rows.length,Number.isSafeInteger(v.u.n) && (v.u.n||0)>0 ? v.u.n! : 0);
    if(!total) return null;
    let current=0, failedCount=0, old=0;
    for(const c of rows){
      const id=frameKey(v,c), frame=shown.get(id);
      const status=statusFor(c,frame,failed.has(id) || unreadable.get(id)===c.at);
      if(status==='Failed') failedCount++;
      else if(status==='Current') current++;
      else if(status==='Overdue' || overdue(c.at) && !!c.at) old++;
    }
    const missing=total-current-failedCount-old;
    return {total,current,failed:failedCount,old,missing,unverified:current<total,
      detail:[failedCount&&failedCount+' failed',old&&old+' overdue',missing&&missing+' without a confirmed current picture'].filter(Boolean).join(', ')};
  }
  /* Straight from the recorder over its COS certificate (Recorder video): the card's current picture when it has one. */
  let recPick='';
  function recorderPicture(v:Unit,rec:NonNullable<ReturnType<NonNullable<Deps['recorder']>>>){
    const p=rec.pics.find(x=>x.name===recPick) || rec.pics[0];
    const frame=h('div',{class:'pic-frame'},keptImg(p.url,p.name+' picture',false));
    return [h('div',{class:'pic-head'},h('span',{class:'pic-source',text:'Recorder'}),h('strong',{text:p.name})),frame,
      h('div',{class:'pic-tools'},h('span',{class:'pic-health','data-health':'Current','data-capture':p.at},'Current'),h('span',{class:'pic-time',text:age(p.at)})),
      h('p',{class:'note',text:'Straight from the recorder over its secured connection. Kept only on this device.'}),
      h('div',{class:'pic-choices'},rec.pics.length>1 ? rec.pics.map(x=>h('button',{type:'button',class:'pic-choice','aria-pressed':String(x===p),title:x.name,
        onclick:()=>{ recPick=x.name; panel(); }},h('span',{class:'pic-mini'},keptImg(x.url,'',true)),h('span',{class:'pic-label',text:x.name.replace(/^.*?\b(cam(era)?\s*\d+).*$/i,'$1')}))) : []),
      h('div',{class:'pic-actions'},h('button',{class:'pic-refresh',type:'button',disabled:rec.busy,onclick:()=>rec.refresh()},rec.busy?'Updating…':'Update picture'))];
  }
  function panel(){
    syncAuto();
    const slot=root.getElementById('unitPicture'), v=state.openId && state.vmap?.[state.openId];
    const active=v && wall.cams && eligible(v) ? preference(v):'';
    if(active!==openJob){ resetReview(); openJob=active; }
    if(!slot) return;
    slot.replaceChildren();
    slot.hidden=true;
    d.onEvidence?.();
    const rec=v ? d.recorder?.(v) : null;
    if(v && rec && rec.pics.length){ slot.hidden=false; slot.append(...recorderPicture(v,rec)); return; }
    if(!wall.cams || !v || !eligible(v)) return;
    const rows=choices.get(unitKey(v))||[], c=current(v,rows);
    const job=preference(v), running=busy.has(job), locked=busy.size>0 || !!batch;
    if(viewer.isOpen() && !c) viewer.close();
    if(!c){
      if(v.u.s==='v' || v.u.s==='r' && !wall.recons || v.u.s==='a' && !wall.avigs) return;
      slot.hidden=false;
      slot.append(h('div',{class:'pic-tools'},h('span',{class:'pic-health','data-health':'Missing'},'Missing'),h('span',{class:'pic-message',role:'status',text:running?'Checking Video Wall…':'No picture on the Video Wall yet.'}),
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
    const box=h('button',{class:'pic-frame',type:'button','aria-label':'Enlarge '+c.label+' and compare pictures',
      onclick:()=>openPicture(v,c,rows)},'Loading picture…');
    const clock=h('span',{class:'pic-time'});
    const badge=h('span',{class:'pic-health'});
    const backup=c.kind==='a' && c.row.src==='watchful';
    const id=frameKey(v,c);
    const msg=issue(v,c) || (backup?'Saved alarm image only, not a live camera check. Its age is not outage duration. Update checks cameras on this unit.':c.kind==='r'?'Latest saved event photo.':
      autoPaused?'Automatic pictures paused. Check your COS sign-in.':autoId===id?'Selected picture updates every 60 seconds.':'');
    const refresh=h('button',{class:'pic-refresh',type:'button',disabled:locked || held.has(id) || loginFailed(c),onclick:()=>void refreshPicture(v,c)},
      running && !batch?'Updating…':c.kind==='r'?'Check for new photo':'Update picture');
    const targets=fieldChoices(v,rows);
    const group=batch?.job===job ? batch : null;
    const all=group || targets.length>1 ? h('button',{class:'pic-refresh-all',type:'button',
      disabled:locked,onclick:()=>void refreshAll(v,targets)},group?'Updating '+(group.done+1)+' of '+group.total:'Refresh all') : null;
    const detail=messages.get(id) || msg;
    slot.hidden=false;
    slot.append(h('div',{class:'pic-head'},h('span',{class:'pic-source',text:c.source}),select),box,
      h('div',{class:'pic-tools'},badge,clock),
      ...(backup ? [h('p',{class:'note warn',text:'Historical alarm image — not live video or outage duration.'})] : c.kind==='a' ? [h('p',{class:'note',text:'Direct still image only — not proof of recording or all cameras.'})] : []),
      h('div',{class:'pic-choices'},rows.length>1 ? rows.map(o=>tile(v,o,c.key===o.key)):[]),
      h('div',{class:'pic-actions'},refresh,all),
      h('div',{class:'pic-message',role:'status',text:group?'Checking one camera at a time…':running?'Checking for a new picture…':
        result ? result+(messages.has(id) || issue(v,c)?' '+detail:'') : detail}));
    paint(v,c,box,clock,false,badge);
  }
  // Recheck the Field link on every step. The same server-side claim as the
  // minute refresh prevents a second viewer from re-requesting a recent shot.
  async function refreshAll(v:Unit,targets:Choice[]){
    if(batch || busy.size || targets.length<2) return;
    if(!d.idle()){ result='Finish the open tool before refreshing all cameras.'; panel(); return; }
    const job=preference(v), epoch=access;
    const run={job,done:0,total:targets.length,stopped:false};
    batch=run;
    result='';
    let updated=0;
    try{
      for(const target of targets){
        const active=state.vmap?.[v.id];
        if(run.stopped || !active || !eligible(active) || preference(active)!==job || job!==openJob ||
           access!==epoch || disposed || document.hidden || !d.idle()) break;
        const next=fieldChoices(active,choices.get(unitKey(active))||[]).find(o=>o.key===target.key);
        if(!next) break;
        const outcome=await refreshPicture(active,next,true,run);
        if(outcome==='stop' || autoPaused) break;
        if(outcome==='updated') updated++;
        run.done++;
      }
    }finally{
      if(batch===run){
        batch=null;
        if(!run.stopped && job===openJob && epoch===access){
          result=(run.done<run.total?'Refresh stopped. ':'')+updated+' of '+run.total+' updated.';
        }
        render();
      }
    }
  }
  async function refreshPicture(v:Unit,c:Choice,automatic=false,run:typeof batch=null){
    const job=preference(v), id=frameKey(v,c), epoch=access, started=Date.now();
    if(busy.size || batch!==run || !wall.cams || disposed || held.has(id) || loginFailed(c)) return 'stop';
    if(!run) result='';
    let uncertain=false;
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
        const r=await bounded(c.kind==='v' ? c.row.recorder && api.nvrsnap ? api.nvrsnap(c.row.recorder,c.row.channel!,pid) : api.snap(c.row.id,pid) : api.avsnap(c.row.device,c.row.port,pid));
        if(!live()) return;
        if(!r.ok){
          if(r.denied){ autoPaused=true; stopAuto(); messages.delete(id); return 'stop'; }
          if(automatic && r.skipped){
            if(r.unverified) held.set(id,c.row);
            messages.delete(id);
            return;
          }
          uncertain=!!r.uncertain;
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
      failed.delete(id); unreadable.delete(id);
      failed.delete(frameKey(v,next)); unreadable.delete(frameKey(v,next));
      messages.delete(id);
      messages.delete(frameKey(v,next));
      if(state.view==='wall') d.drawWall();
      if(next.kind==='v') d.onCapture?.();
      return 'updated';
    }catch(err){
      if(live()){
        failed.set(id,Date.now());
        messages.set(id,shown.has(id)?'Update failed. Kept the last picture. Try again.':'No picture came back. Try again.');
      }
      if(uncertain || (err instanceof Error && err.message==='Picture request timed out')) return 'stop';
    }finally{
      if(epoch===access){ busy.delete(job); render(); }
    }
  }
  function render(){
    if(disposed) return;
    index(); list(); panel();
  }
  function clear(){
    resetReview();
    for(const src of owned) URL.revokeObjectURL(src);
    owned.clear(); imgs.clear(); failed.clear(); unreadable.clear(); held.clear(); batch=null; openJob='';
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
    for(const node of root.querySelectorAll<HTMLElement>('#unitPicture .pic-time[data-capture], #unitPicture .pic-age[data-capture], #list .thumb-age[data-capture]')){
      stamp(node,node.dataset.capture||'',!node.classList.contains('pic-time'));
    }
    for(const node of root.querySelectorAll<HTMLElement>('#unitPicture .pic-health[data-health="Current"]')){
      if(overdue(node.dataset.capture||'')){node.dataset.health='Overdue';node.textContent='Overdue';}
    }
    d.onEvidence?.();
  },30000);
  return {render,panel,clear,useButton,summary,
    /** The cameras behind this unit's recorder, for the card's own camera list; empty for every other unit. */
    behind(v:Unit){
      const rows=choices.get(unitKey(v))||[];
      if(!rows.some(c=>c.kind==='v' && c.row.recorder)) return [];
      return rows.flatMap(c=>c.kind==='v' ? [{key:c.key,label:c.label,at:shown.get(frameKey(v,c))?.at||c.at,ok:c.row.ok,
        tried:!!c.row.triedAt,error:c.row.error||'',old:overdue(c.at)}] : []);
    },
    // The Wall relinquishes obsolete blob URLs after a minute. If an old frame
    // is still visible here, take responsibility for releasing it afterwards.
    retains(src:string){
      if(![...shown.values(),...before.values()].some(frame=>frame.src===src)) return false;
      owned.add(src);
      return true;
    },
    useDetector(v:Unit,row:ReconPic){ if(eligible(v)) choose(v,'recon:'+row.device); },
    destroy(){disposed=true; stopAuto(); document.removeEventListener('visibilitychange',syncAuto);
      clearInterval(timer); observer?.disconnect(); clear();}};
}
