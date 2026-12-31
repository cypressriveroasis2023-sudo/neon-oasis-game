// One temporary viewer for the open unit. The card supplies saved frames and owns
// all authorization, camera selection and image lifetimes.
export type ViewerFrame = {src:string; at:string};
export type ViewerItem = {key:string; label:string};
type Pair = {now:ViewerFrame|null; before:ViewerFrame|null};
type View = {
  unit:string; items:ViewerItem[]; key:string;
  read:(key:string)=>Promise<Pair>;
  select:(key:string)=>void;
};

export const PICTURE_VIEWER_CSS = `
#pictureViewer[open]{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;
  margin:0;padding:0;border:0;overflow:hidden;overscroll-behavior:contain;background:#060606;color:#fcfaf6;
  display:grid;grid-template-rows:auto minmax(0,1fr) auto;font:600 15px/1.3 var(--body,system-ui)}
#pictureViewer::backdrop{background:#060606}
#pictureViewer [hidden]{display:none!important}
#pictureViewer .pv-head,#pictureViewer .pv-tools{display:flex;align-items:center;gap:8px;
  padding:10px max(12px,env(safe-area-inset-right)) 10px max(12px,env(safe-area-inset-left));
  background:linear-gradient(115deg,#181715,#0c0b0b)}
#pictureViewer .pv-head{justify-content:space-between;border-bottom:1px solid #443d2b;padding-top:max(10px,env(safe-area-inset-top))}
#pictureViewer .pv-head div{min-width:0}
#pictureViewer .pv-unit,#pictureViewer .pv-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pictureViewer .pv-unit{font-size:13px;color:#eee7d3}
#pictureViewer .pv-title{font:800 21px/1.24 var(--display,system-ui);margin:1px 0 0}
#pictureViewer .pv-stage{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);
  gap:2px;background:#21201e;touch-action:none;user-select:none;-webkit-user-select:none}
#pictureViewer figure{display:grid;grid-template-rows:minmax(0,1fr) auto;min-width:0;margin:0;background:#040403}
#pictureViewer .pv-crop{overflow:hidden;display:grid;place-items:center;grid-template:minmax(0,1fr) / minmax(0,1fr);color:#d8d4cb}
#pictureViewer .pv-zoom .pv-crop{cursor:grab}
#pictureViewer .pv-zoom .pv-crop:active{cursor:grabbing}
#pictureViewer .pv-crop img{display:block;width:100%;height:100%;object-fit:contain;pointer-events:none}
#pictureViewer figcaption{text-align:center;padding:9px 4px;color:#dddad3;font-size:14px;font-variant-numeric:tabular-nums}
#pictureViewer figcaption b{color:#eee7d3}
#pictureViewer .pv-before b{color:#efd49e}
#pictureViewer .pv-tools{justify-content:center;border-top:1px solid #443d2b;padding-bottom:max(10px,env(safe-area-inset-bottom))}
#pictureViewer button{height:46px;min-width:46px;padding:0 10px;border:1px solid #554d36;border-radius:13px;
  background:#1d1c1a;color:white;font:750 15px/1 var(--body,system-ui);touch-action:manipulation;cursor:pointer}
#pictureViewer button:disabled{opacity:.48;cursor:default}
#pictureViewer button:focus-visible{outline:3px solid #eee7d3;outline-offset:2px}
#pictureViewer button:enabled:active{background:#564e37}
#pictureViewer .pv-close{border-color:#786944;color:#ffeac1;background:#111110;padding:0 16px}
#pictureViewer .pv-compare:enabled{color:var(--cos-gold-button-ink,#fff);background:var(--cos-gold-button,linear-gradient(180deg,#f2d680,#d4af37 55%,#a88420)) #d4af37;border-color:rgba(238,231,211,.5)}
#pictureViewer .pv-compare[aria-pressed=true]{background:#f0ead8;border-color:#eee7d3}
#pictureViewer .pv-fit{font-size:13px;width:54px;padding:0;font-variant-numeric:tabular-nums}
#pictureViewer :is(.pv-prev,.pv-next,.pv-minus,.pv-plus){font:500 26px/1 system-ui;padding:0}
#pictureViewer .pv-prev{margin-right:clamp(0px,6vw - 25px,70px)}
#pictureViewer .pv-next{margin-left:clamp(0px,6vw - 25px,70px)}
@media(orientation:portrait){
  #pictureViewer .pv-stage{grid-auto-flow:row;grid-template-columns:minmax(0,1fr);grid-template-rows:none;grid-auto-rows:minmax(0,1fr)}
}
@media(max-width:410px){
  #pictureViewer .pv-tools{gap:5px;padding-inline:5px}
  #pictureViewer .pv-tools button{min-width:44px;padding-inline:5px;font-size:14px}
  #pictureViewer .pv-tools :is(.pv-prev,.pv-next,.pv-minus,.pv-plus){font-size:24px}
  #pictureViewer .pv-tools .pv-fit{width:49px;font-size:13px;padding:0}
}
@media(max-width:349px){
  #pictureViewer .pv-tools{flex-wrap:wrap}
  #pictureViewer .pv-compare{order:1;flex-basis:100%}
}
@media(max-height:480px){
  #pictureViewer .pv-head,#pictureViewer .pv-tools{padding-block:3px}
  #pictureViewer .pv-title{font-size:17px}
  #pictureViewer figcaption{padding:3px;font-size:13px}
}
`;

function element<K extends keyof HTMLElementTagNameMap>(tag:K,name:string,text=''){
  const el=document.createElement(tag);
  el.className='pv-'+name;
  el.textContent=text;
  return el;
}

export function makePictureViewer(root:ShadowRoot,when:(sec:number)=>string){
  let dismiss:(()=>void)|undefined;
  const close=()=>dismiss?.();
  function open(view:View){
    close();
    const {items}=view;
    let index=items.findIndex(item=>item.key===view.key);
    if(index<0) return;
    const dialog=element('dialog','viewer'), header=element('div','head'), heading=element('div','heading');
    dialog.id='pictureViewer';
    dialog.setAttribute('aria-label',view.unit+' camera pictures');
    const unit=element('div','unit'), title=element('h2','title');
    heading.setAttribute('aria-live','polite');
    heading.append(unit,title);
    const stage=element('div','stage'), tools=element('div','tools');
    stage.setAttribute('aria-live','polite');
    function button(name:string,text:string,label:string,click:()=>void){
      const b=element('button',name,text);
      b.type='button';
      b.setAttribute('aria-label',label);
      b.title=label;
      b.onclick=click;
      return b;
    }
    const exit=button('close','Close','Close picture',close);
    const prev=button('prev','‹','Previous camera',()=>step(-1));
    const next=button('next','›','Next camera',()=>step(1));
    const minus=button('minus','−','Zoom out',()=>zoomBy(1/1.5));
    const fit=button('fit','Fit','Fit picture to screen',reset);
    const plus=button('plus','+','Zoom in',()=>zoomBy(1.5));
    const compare=button('compare','Compare','Compare before and after',()=>{
      comparing=!comparing;
      render();
    });
    prev.hidden=next.hidden=items.length<2;
    tools.append(prev,minus,fit,plus,compare,next);
    header.append(heading,exit);
    dialog.append(header,stage,tools);
    root.append(dialog);

    let seq=0, pair:Pair|null=null, comparing=false, zoom=1, x=0, y=0;
    const points=new Map<number,{x:number;y:number}>();
    let swipe:{x:number;y:number}|null=null;
    const resize=new ResizeObserver(()=>paint());
    resize.observe(stage);
    dismiss=()=>{
      dismiss=undefined;
      seq++;
      resize.disconnect();
      if(dialog.open) dialog.close();
      dialog.remove();
    };
    dialog.oncancel=e=>{e.preventDefault();close();};
    dialog.onkeydown=e=>{
      if(e.altKey || e.metaKey || e.ctrlKey) return;
      if(e.key==='Escape') close();
      else if(e.key==='ArrowLeft') step(-1);
      else if(e.key==='ArrowRight') step(1);
      else if(e.key==='+' || e.key==='=') plus.click();
      else if(e.key==='-') minus.click();
      else if(e.key==='0') reset();
      else return;
      e.stopPropagation();
      e.preventDefault();
    };

    function step(direction:number){
      if(items.length<2) return;
      index=(index+direction+items.length)%items.length;
      view.select(items[index].key);
      if(dialog.open) void load();
    }
    async function load(){
      const token=++seq, item=items[index];
      title.textContent=item.label;
      unit.textContent=view.unit+(items.length>1?' · '+(index+1)+' of '+items.length:'');
      comparing=false;
      pair=null;
      render();
      let result:Pair;
      try{ result=await view.read(item.key); }catch{ result={now:null,before:null}; }
      if(token!==seq || !dialog.open) return;
      const {now,before}=result;
      pair={now,before:now && before && Date.parse(before.at)<Date.parse(now.at) ? before : null};
      render();
    }
    function figure(label:string,frame:ViewerFrame|null,old=false){
      const fig=element('figure',old?'before':'now'), crop=element('div','crop');
      fig.append(crop);
      if(!frame){
        crop.textContent=pair?'No saved picture':'Loading picture…';
        return fig;
      }
      const img=element('img','image');
      img.alt=items[index].label+' · '+label;
      img.draggable=false;
      img.onload=()=>{ if(img.isConnected) paint(); };
      img.onerror=()=>{
        if(!img.isConnected) return;
        crop.textContent='Picture unavailable';
        fig.querySelector('figcaption')?.remove();
      };
      img.src=frame.src;
      const caption=element('figcaption','time'), at=Date.parse(frame.at);
      // Two manual captures can share the same minute.
      const stamp=Number.isFinite(at) ? when(at/1000).replace(/:\d\d(?=\s*[AP]M)/i,m=>m+':'+String(new Date(at).getUTCSeconds()).padStart(2,'0'))+' CT' : 'Time unknown';
      caption.append(element('b','label',label),' · '+stamp);
      crop.append(img);
      fig.append(caption);
      return fig;
    }
    function render(){
      points.clear();
      swipe=null;
      stage.replaceChildren();
      if(comparing) stage.append(figure('Before',pair?.before||null,true));
      stage.append(figure(comparing?'After':'Latest',pair?.now||null));
      stage.setAttribute('aria-busy',String(!pair));
      compare.disabled=!pair?.before;
      compare.setAttribute('aria-pressed',String(comparing));
      compare.textContent=comparing?'Single':'Compare';
      compare.title=compare.disabled?'Update the card picture to compare two views':comparing?'Show only the latest picture':'Compare before and after';
      reset();
    }

    function reset(){ zoom=1; x=y=0; paint(); }
    function paint(){
      const img=stage.querySelector<HTMLImageElement>('.pv-now img');
      if(img?.naturalWidth){
        const w=img.clientWidth, h=img.clientHeight;
        const scale=Math.min(w/img.naturalWidth,h/img.naturalHeight)*zoom;
        const clamp=(v:number,range:number)=>Math.sign(v)*Math.min(Math.abs(v),Math.max(0,range/2));
        x=clamp(x,img.naturalWidth*scale-w);
        y=clamp(y,img.naturalHeight*scale-h);
      }
      for(const image of stage.querySelectorAll('img')) image.style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')';
      stage.classList.toggle('pv-zoom',zoom>1);
      stage.dataset.zoom=String(zoom);
      minus.disabled=fit.disabled=!img || zoom<=1;
      plus.disabled=!img || zoom>=6;
      fit.textContent=zoom===1?'Fit':Math.round(zoom*100)+'%';
    }
    function zoomBy(factor:number,ox=0,oy=0,dx=0,dy=0){
      const target=Math.min(6,Math.max(1,zoom*factor));
      x=(x-ox)*target/zoom+ox+dx;
      y=(y-oy)*target/zoom+oy+dy;
      zoom=target;
      paint();
    }

    // At fit, swipe between cameras. A pinch switches to pan until the user fits again.
    stage.onpointerdown=e=>{
      if(e.button!==0 || points.size>=2) return;
      const point={x:e.clientX,y:e.clientY};
      points.set(e.pointerId,point);
      swipe=points.size===1 && zoom===1 ? point : null;
      if(stage.hasPointerCapture(e.pointerId) || e.isTrusted) stage.setPointerCapture(e.pointerId);
    };
    stage.onpointermove=e=>{
      const p=points.get(e.pointerId);
      if(!p) return;
      const q={x:e.clientX,y:e.clientY}, dx=q.x-p.x, dy=q.y-p.y;
      points.set(e.pointerId,q);
      if(points.size===1){
        if(zoom>1) zoomBy(1,0,0,dx,dy);
        return;
      }
      const other=[...points.values()].find(pt=>pt!==q)!;
      const span=Math.hypot(p.x-other.x,p.y-other.y);
      if(span<1 || !pair?.now) return;
      const mx=(p.x+other.x)/2, my=(p.y+other.y)/2;
      const box=Array.from(stage.querySelectorAll('.pv-crop'),el=>el.getBoundingClientRect())
        .find(b=>mx>=b.left && mx<=b.right && my>=b.top && my<=b.bottom);
      if(box) zoomBy(Math.hypot(q.x-other.x,q.y-other.y)/span,mx-box.left-box.width/2,my-box.top-box.height/2,dx/2,dy/2);
    };
    stage.onpointerup=e=>{
      if(!points.delete(e.pointerId) || !swipe) return;
      const dx=e.clientX-swipe.x, dy=e.clientY-swipe.y;
      swipe=null;
      if(Math.abs(dx)>=45 && Math.abs(dx)>Math.abs(dy)*1.35) step(dx<0?1:-1);
    };
    stage.onpointercancel=stage.onlostpointercapture=(e:PointerEvent)=>{
      if(points.delete(e.pointerId)) swipe=null;
    };
    dialog.showModal();
    void load();
  }
  return {open,close,isOpen:()=>!!dismiss};
}
