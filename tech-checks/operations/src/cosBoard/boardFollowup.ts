// Follow-up is deliberately not a camera-health field. The server owns identity,
// episode boundaries, the actor, optimistic revision checking and verified closure.
import {FOLLOWUP_STATUSES,centralClock,centralInput,type Followup,type FollowupDetail,type FollowupSnapshot} from '../serviceFollowup';
export const FOLLOWUP_CSS = `
.sf{grid-column:1/-1;display:grid;gap:6px;border-top:1px solid rgba(216,191,138,.24);padding-top:9px;margin-top:6px;text-align:left;min-width:0;white-space:normal;overflow-wrap:anywhere;cursor:default}
.sf-head,.sf-actions{display:flex;justify-content:space-between;gap:8px;align-items:center;flex-wrap:wrap}
.sf-head strong{font-size:14px;color:#e6d8b8}.sf-status{font-size:12px;font-weight:800;color:#f3d88e;border:1px solid #796438;border-radius:999px;padding:4px 9px;background:rgba(216,191,138,.10)}
.sf-meta{font-size:13px;line-height:1.45;color:#b4c0d0}.sf-note{font-size:14px;color:#e4e8ee}.sf-update{min-height:40px;padding:8px 14px;border-radius:9px;background:var(--cos-gold-button,#d8bf8a);color:var(--cos-gold-button-ink,#19150d);border:0;font:inherit;font-size:14px;font-weight:800;cursor:pointer}
.sf-update:disabled{opacity:.55;cursor:not-allowed}.sf-open{background:none;border:none;color:inherit;font:inherit;font-weight:inherit;text-align:left;padding:0;cursor:pointer;min-width:0}
.sf dialog,.sf-dialog{width:min(520px,calc(100% - 24px));max-height:85dvh;overflow:auto;box-sizing:border-box;background:#121722;color:#f0f2f5;border:1px solid #a18b5d;border-radius:16px;padding:18px}
.sf-dialog::backdrop{background:#000b}.sf-dialog h2{margin:0 0 12px;font-size:21px;color:#f7edda}.sf-dialog form{display:grid;gap:12px}.sf-dialog label{display:grid;gap:5px;font-size:14px;color:#e5d7b6}.sf-dialog input,.sf-dialog select,.sf-dialog textarea{width:100%;box-sizing:border-box;min-height:44px;padding:9px 10px;background:#0b1019;border:1px solid #465164;color:#fff;border-radius:9px;font:inherit;color-scheme:dark}.sf-dialog textarea{min-height:70px;resize:vertical}.sf-dialog details{margin:10px 0}.sf-dialog summary{color:#d8bf8a;cursor:pointer}.sf-history{display:grid;gap:8px;padding:0;list-style:none}.sf-history li{border-bottom:1px solid #393e48;padding:8px 0;font-size:13px;color:#c6ccd5}.sf-error{color:#ff9aa6;margin:0}.sf-cancel{min-height:40px;padding:8px 14px;background:none;border:1px solid #676c76;border-radius:9px;color:inherit;font:inherit;cursor:pointer}
.cosb.wide:not(.roomy):not(.tv) #list .row .name,.cosb.wide:not(.roomy):not(.tv) #list .row .sub{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere}.sf-snapshot{grid-column:1/-1;display:block;color:#aab7c8;font-size:12px;line-height:1.35;white-space:normal}.sf-pic-button{display:block;position:relative;border:0;padding:0;background:transparent;color:inherit;cursor:zoom-in}.sf-picture{max-width:100%;max-height:65vh;object-fit:contain;display:block;margin:8px auto}
`;
type Deps={root:ShadowRoot;h:any;api?:{read:()=>Promise<FollowupSnapshot>;detail:(pid:string,key:string)=>Promise<FollowupDetail>;save:(data:any)=>Promise<FollowupSnapshot>};changed:()=>void};
export function makeFollowup({root,h,api,changed}:Deps){
  let records:Followup[]=[], canEdit=false, ready=false, reading=false, epoch=0, destroyed=false, dialog:HTMLDialogElement|null=null;
  const active=(pid:string,key:string)=>records.filter(r=>r.product_id===pid&&r.unit_key===key&&!r.closed_at);
  const known=(pid:string,key:string)=>records.some(r=>r.product_id===pid&&r.unit_key===key);
  async function load(){
    if(!api||reading||destroyed)return;
    reading=true; const requestEpoch=epoch;
    try{const answer=await api.read();if(requestEpoch!==epoch||destroyed)return;const differs=!ready||canEdit!==answer.canEdit||JSON.stringify(records)!==JSON.stringify(answer.records);records=answer.records;canEdit=answer.canEdit;ready=true;if(differs)changed();}
    catch{if(requestEpoch!==epoch||destroyed)return;canEdit=false;ready=false;changed();}
    finally{reading=false;}
  }
  function section(v:any, allowed:boolean){
    if(!api||!v?.u||v.mhOnly||v.retired||v.u.x)return null;
    const pid=String(v.u.pid||''), key=String(v.k||'');
    const rows=ready?active(pid,key):[], down=v.place==='field'&&['down','issues'].includes(v.status);
    if(!down&&!rows.length&&!known(pid,key))return null;
    const view=h('section',{class:'sf','aria-label':'Service Follow-up',onclick:(e:Event)=>e.stopPropagation()});
    const btn=h('button',{class:'sf-update',type:'button',disabled:!ready||!canEdit||!allowed||!pid,onclick:()=>void open(v)},down||rows.length?'Update follow-up':'View follow-up history');
    view.append(h('div',{class:'sf-head'},h('strong',{text:'Service Follow-up'}),h('span',{class:'sf-status',text:!ready?'Not confirmed':rows.length?rows.length===1?rows[0].status:rows.length+' active':down?'Needs action':'No active follow-up'})));
    for(const r of rows) view.append(h('div',{class:'sf-meta',text:[r.scope==='camera'?r.camera_label||'Specific camera':'Whole unit',r.owner?'Next: '+r.owner:'Unassigned',r.ticket?'mHelp #'+r.ticket:'',r.appointment_at?'Appointment: '+centralClock(r.appointment_at):''].filter(Boolean).join(' · ')}),h('div',{class:'sf-note',text:r.note||''}),h('div',{class:'sf-meta',text:'Updated '+centralClock(r.updated_at)+' by '+r.updated_by}));
    if(!pid)view.append(h('div',{class:'sf-meta',text:'Exact A# link required before saving.'}));
    else if(!ready)view.append(h('div',{class:'sf-meta',text:'Follow-up could not be confirmed.'}));
    else if(!rows.length&&down)view.append(h('div',{class:'sf-meta',text:'Next step not assigned.'}));
    view.append(h('div',{class:'sf-actions'},btn));
    return view;
  }
  async function open(v:any,selected?:string){
    if(!api||!ready||!canEdit||dialog)return;
    const id=String(v.u.pid||''),key=String(v.k||'');const requestEpoch=epoch;
    if(!id)return;
    const close=()=>{dialog?.remove();dialog=null;};
    const d=h('dialog',{class:'sf-dialog','aria-label':'Update follow-up',onclose:close,onclick:(e:Event)=>e.stopPropagation()}) as HTMLDialogElement;
    dialog=d;root.append(d);
    d.append(h('h2',{text:'Service Follow-up · '+v.name}),h('p',{text:'Reading saved follow-up…'}),h('button',{class:'sf-cancel',type:'button',onclick:()=>d.close()},'Close'));d.showModal();
    try{
      const detail=await api.detail(id,key);
      if(dialog!==d||requestEpoch!==epoch)return;
      const ongoing=detail.records.filter(r=>!r.closed_at);const existing=ongoing.find(r=>r.id===selected)||ongoing[0];
      const field=h('select',{'aria-label':'Affected equipment'},h('option',{value:'unit'},'Whole unit'),...detail.cameras.map(c=>h('option',{value:String(c.id)},c.label)));
      field.value=existing?.scope==='camera'?String(existing.camera_id):'unit';field.disabled=!!existing;
      const status=h('select',{'aria-label':'Follow-up status'},...FOLLOWUP_STATUSES.map(s=>h('option',{value:s},s)));status.value=existing?.status||'Needs action';
      const owner=h('input',{type:'text',maxlength:120,value:existing?.owner||'',placeholder:'Who handles the next step?'});
      const ticket=h('input',{type:'text',maxlength:100,value:existing?.ticket||'',placeholder:'Existing mHelp ticket number'});
      const note=h('textarea',{maxlength:600,rows:3});note.value=existing?.note||'';
      const appointment=h('input',{type:'datetime-local',value:centralInput(existing?.appointment_at||null)});appointment.required=status.value==='Scheduled';
      const label=(title:string,element:any)=>h('label',null,title,element);
      const ap=label('Appointment (Central time)',appointment);ap.hidden=status.value!=='Scheduled';status.addEventListener('change',()=>{ap.hidden=status.value!=='Scheduled';appointment.required=!ap.hidden;});
      const error=h('p',{class:'sf-error',role:'alert'}),save=h('button',{type:'submit',class:'sf-update'},'Save follow-up');
      const list=h('ul',{class:'sf-history'},...detail.records.flatMap(r=>[...(r.history||[]),r].map(x=>h('li',null,h('b',{text:x.status+(x.closed_at?' · '+x.close_reason:'')}),h('div',{text:[x.owner,x.note,x.ticket?'mHelp #'+x.ticket:'',x.appointment_at?centralClock(x.appointment_at):''].filter(Boolean).join(' · ')}),h('small',{text:centralClock(x.updated_at)+' · '+x.updated_by})))));
      const history=h('details',null,h('summary',{text:'Follow-up history'}),list.childNodes.length?list:h('p',{text:'No previous follow-ups.'}));
      d.replaceChildren(h('h2',{text:'Service Follow-up · '+v.name}));
      if(ongoing.length>1)d.append(h('div',{class:'sf-actions'},...ongoing.map(r=>h('button',{class:'sf-cancel',type:'button',onclick:()=>{d.close();void open(v,r.id);}},r.scope==='unit'?'Whole unit':r.camera_label||'Camera'))));
      if(v.place==='field'&&(existing||['down','issues'].includes(v.status))){
        d.append(h('form',{onsubmit:async(e:Event)=>{e.preventDefault();save.disabled=true;error.textContent='';try{
          const data=await api.save({productId:id,unitKey:key,expectedCameraCount:Math.max(0,Number(v.u.n)||0),episodeId:existing?.id||null,revision:existing?.revision||0,scope:field.value==='unit'?'unit':'camera',cameraId:field.value==='unit'?null:Number(field.value),status:status.value,owner:owner.value.trim(),ticket:ticket.value.trim(),note:note.value.trim(),appointment:status.value==='Scheduled'?appointment.value:null});
          if(requestEpoch!==epoch)return;records=data.records;canEdit=data.canEdit;d.close();changed();
        }catch(ex){error.textContent=ex instanceof Error?ex.message:'Save not confirmed.';save.disabled=false;}}},label('Affected equipment',field),label('Status',status),label('Next step owner',owner),label('Short note',note),label('Existing mHelp ticket',ticket),ap,error,h('div',{class:'sf-actions'},save,h('button',{class:'sf-cancel',type:'button',onclick:()=>d.close()},'Cancel'))));
      }else d.append(h('p',{text:'No active field follow-up.'}),h('button',{class:'sf-cancel',type:'button',onclick:()=>d.close()},'Close'));
      d.append(history);
    }catch(ex){if(dialog===d)d.replaceChildren(h('h2',{text:'Follow-up unavailable'}),h('p',{class:'sf-error',text:ex instanceof Error?ex.message:'Read not confirmed.'}),h('button',{class:'sf-cancel',type:'button',onclick:()=>d.close()},'Close'));}
  }
  function clear(){epoch++;records=[];ready=false;canEdit=false;dialog?.close();dialog=null;changed();}
  return {section,load,clear,verifiedShop(v:any){return ready&&records.some(r=>r.product_id===v.u.pid&&r.unit_key===v.k&&r.closed_at&&r.close_reason==='Moved out of field · Shop (mHelp verified)');},destroy(){destroyed=true;epoch++;records=[];dialog?.close();dialog=null;}};
}
