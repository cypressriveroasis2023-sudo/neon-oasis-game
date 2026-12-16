import css from './panel.css?inline';
const when=v=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',
  hour:'numeric',minute:'2-digit'}).format(new Date(v))+' CT';
const draw={
  offline:'M4 4l16 16M8 5a10 10 0 0 1 13 3M3 8l1-1M6 12q2-2 3-2m5 0q2 0 4 2M9 16q3-3 6 0M12 20h.01',
  mail:'M3 5h18v14H3zM3 6l9 7 9-7',
  reply:'M9 5l-6 6 6 6M4 11h9q8 0 8 8',
  sent:'M4 12l5 5L20 6',review:'M12 3L2 20h20ZM12 9v4m0 3v.1',
  clock:'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18M12 7v5l4 2',
  refresh:'M20 10a8 8 0 1 0-1 7M20 4v6h-6'
};
const stage=r=>r.hold||!r.envelope.to.length?'review':r.sameDay?'sent':r.last?'reply':'mail';
const labels={offline:'All offline',mail:'First notice',reply:'Follow-up due',sent:'Sent today',review:'Needs review'};
export function mountAlerts(board,{api,loadGoogle,codeFor},openUnit){
  const doc=board.host.ownerDocument, view=board.getElementById('viewDown'), tab=board.getElementById('tabDown');
  const legacy=board.getElementById('dnBody');
  function el(tag,cls,...kids){
    const n=doc.createElement(tag);if(cls)n.className=cls;
    n.append(...kids.filter(k=>k!=null));return n;
  }
  function icon(kind) {
    const wrap=el('span','am-icon am-'+kind);
    wrap.setAttribute('aria-hidden','true');
    const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),p=doc.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');p.setAttribute('d',draw[kind]);svg.append(p);wrap.append(svg);return wrap;
  }
  function button(cls,label,fn,kind){
    const n=el('button','am-btn '+cls,kind?icon(kind):null,label);
    n.type='button';n.onclick=fn;return n;
  }
  const style=el('style',null,css);
  const node=el('section','am'); node.setAttribute('aria-label','Customer alerts');
  const diagnostics=el('details','dnfold am-diag',el('summary',null,'Connection checks, repeat drops & test emails'),
    el('p','note','The automatic watch sends tests to valarm@ only. Customer messages appear in Sent history above.'));
  view.prepend(style,node,diagnostics);diagnostics.append(legacy);
  const msg=el('div','am-msg');msg.setAttribute('role','status');
  const content=el('div','am-content');
  const reload=button('am-quiet','Refresh',()=>refresh(),'refresh');
  const title=el('h2','dnh','Offline units');
  const header=el('div','dnhead am-top',title,reload);
  node.append(header,msg,content);
  let gone=false,seq=0,active=null,data=null,filter='offline',query='',working=false;
  function note(text,err=false){msg.textContent=text;msg.classList.toggle('am-error',err);}
  function badge(){
    if(!data||gone)return;
    const count=data.alerts.length+data.held.length;
    const name='Alerts'+(count?' '+count:'');
    if(tab.textContent!==name)tab.textContent=name;
    tab.classList.toggle('alert',count>0);
  }
  function card(r){
    const k=stage(r);
    const name=button('am-link',r.unit,()=>openUnit(r.unit));
    name.setAttribute('aria-label','Open '+r.unit+' on the board');
    const stamp=(r.started?'Offline since ':'Offline as of ')+when(r.asOf);
    const text=r.hold || (r.sameDay?'Next follow-up tomorrow':r.last?'Last email '+when(r.last):
      r.envelope.to.length?'No email sent from Alerts':'Add a contract email');
    const action=r.hold?'Review':r.sameDay?'Force follow-up':r.last?'Review follow-up':r.envelope.to.length?'Review email':'Add keyholder';
    const go=button('am-go '+(r.sameDay||r.hold?'am-quiet':'am-primary'),action,()=>compose(r));
    go.setAttribute('aria-label',action+' for '+r.unit);
    return el('article','am-row',
      el('div','am-main',icon('offline'),el('div',null,el('h3',null,name),el('small',null,stamp))),
      el('div','am-site',el('strong',null,r.customer),el('small',null,r.site)),
      el('div','am-next',el('strong','am-'+k,labels[k]),el('small',null,text),
        r.warning?el('small','am-review',r.warning):null),go);
  }
  function show(){
    active=null;reload.hidden=false;title.textContent='Offline units';
    if(!data)return;
    const rows=data.alerts;
    const list=el('div','am-list'), bar=el('div','am-stats');
    const search=el('input','am-search');search.type='search';search.placeholder='Find a unit, customer or site';
    search.setAttribute('aria-label',search.placeholder);search.value=query;
    const count=el('small','am-count');
    const types=['offline','mail','reply','sent','review'];
    const render=()=>{
      const found=rows.filter(r=>(filter==='offline'||stage(r)===filter) &&
        [r.unit,r.customer,r.site,r.product].join(' ').toLowerCase().includes(query.toLowerCase().trim()));
      const holds=filter==='offline'||filter==='review'?data.held.filter(name=>name.toLowerCase().includes(query.toLowerCase().trim())):[];
      count.textContent=(found.length+holds.length)+' shown · Central time';
      list.replaceChildren(...found.map(card),...holds.map(u=>el('div','am-row am-review',u+' · Check the current mHelp assignment before emailing.')));
      if(!list.children.length)list.append(el('p','am-empty',rows.length||data.held.length?'No matches. Choose All offline or clear the search.':'No confirmed offline units eligible for customer email. See connection checks below.'));
    };
    for(const kind of types){
      const n=rows.filter(r=>kind==='offline'||stage(r)===kind).length+(['offline','review'].includes(kind)?data.held.length:0);
      const b=button('am-stat',el('span',null,el('b',null,String(n)),el('small',null,labels[kind])),()=>{
        filter=kind;for(const item of bar.children)item.setAttribute('aria-pressed',String(item===b));render();
      },kind);
      b.setAttribute('aria-pressed',String(kind===filter));bar.append(b);
    }
    search.oninput=()=>{query=search.value;render();};
    const history=el('details','dnfold am-log',el('summary',null,'Sent history & attempts · 7 days',el('b',null,String(data.history.length))));
    for(const e of data.history)history.append(el('div','am-record',el('b',null,e.unit_label+' · '+(e.follow?'Follow-up':'First notice')+(e.forced?' · Forced':'')),
      el('span',null,when(e.at)+' · '+e.state),el('small',null,[...e.recipients,...e.copies].join(', '))));
    if(!data.history.length)history.append(el('p','note','No customer sends recorded in Alerts this week.'));
    render();
    content.replaceChildren(bar,el('div','am-tools',search,count),list,history);
  }
  function compose(r,flash=''){
    seq++;active=r;reload.hidden=true;title.textContent=r.last?'Review follow-up':'Review offline notice';
    note(flash);const mail=r.envelope;
    const close=button('am-quiet','Back to alerts',()=>{if(!working){show();refresh();}});
    const box=el('div','am-compose');
    const to=el('dd'),cc=el('dd');
    const fields=el('dl','am-fields',el('dt',null,'From / Reply to'),el('dd',null,mail.from),el('dt',null,'To'),to,el('dt',null,'Cc'),cc,
      el('dt',null,'Subject'),el('dd',null,mail.subject));
    const holder=el('input','am-address');holder.type='email';holder.maxLength=254;holder.value=r.keyholder;
    holder.placeholder='Email from the original contract';holder.autocomplete='off';holder.spellcheck=false;
    const save=button('am-quiet','Save keyholder',()=>saveContact());
    const group=el('div','am-edit',el('label',null,'Contract keyholder',holder),save);
    const check=el('input');check.type='checkbox';
    const ack=el('label','am-check',check,r.sameDay?'I reviewed the recipients'+(r.warning?' and the service ticket':'')+' and want another email sent today.':
      'I reviewed the recipients'+(r.warning?' and the service ticket':'')+'. Send this email to the customer.');
    const submit=button('am-primary',r.sameDay?'Force send now':r.last?'Send follow-up':'Send customer email',()=>send());
    const setup=el('details','am-setup',el('summary',null,'How to send as IT'),
      el('p',null,'Choose your company Google account. Google may ask for Gmail settings permission so COS can verify your Send mail as address. COS only reads that setting.'),
      el('p',null,'If IT is missing in Gmail, add IT@camerasonsite.com under Accounts → Send mail as and complete Google’s verification before sending.'));
    const link=el('a',null,'Open Gmail account settings');
    link.href='https://mail.google.com/mail/u/0/#settings/accounts';link.target='_blank';link.rel='noopener noreferrer';setup.append(link);setup.hidden=true;
    const status=el('p','am-status');status.setAttribute('role','status');
    const info=el('div','am-info',el('div','am-main',icon(r.last?'reply':'mail'),el('div',null,el('h3',null,r.unit),el('small',null,r.customer))),
      el('div',null,r.site),el('small',null,'A# '+r.product+' · Checked '+when(r.checked)),
      r.last?el('strong',null,'Previous email · '+when(r.last)):null,
      r.sameDay?el('div','am-review','Already sent today. The next follow-up is due tomorrow.'):null,
      r.warning?el('div','am-review',r.warning):null,
      r.restricted?el('p','note','AT&T uses its designated contact only.'):group,
      r.restricted?null:el('small',null,'Saved for this unit at this site. Clear the address and save to remove it.'));
    const preview=el('div','am-preview',fields,el('div','am-body',mail.body),r.hold?null:ack,
      status,setup,el('div','am-actions',close,r.hold?null:submit));
    box.append(info,preview);content.replaceChildren(box);view.scrollTop=0;
    header.scrollIntoView?.({block:'nearest'});
    let connection=null,problem='';
    const address=()=>holder.value.trim().toLowerCase();
    function update(){
      const key=address(),changed=key!==r.keyholder;
      const extra=key&&!r.primary.includes(key)?[key]:[];
      to.textContent=(r.primary.length?r.primary:extra).join(', ')||'Add a keyholder';
      cc.textContent=(r.primary.length?extra:[]).join(', ')||'None';
      holder.disabled=check.disabled=close.disabled=working;
      save.disabled=working||!changed||!!(key&&!holder.validity.valid);
      submit.disabled=working||!!r.hold||!connection||!check.checked||changed||!mail.to.length;
      const hint=r.hold||(changed?(key&&!holder.validity.valid?'Enter a valid email.':'Save the keyholder to confirm this change.'):
        !mail.to.length?'A customer email is required.':!connection?'Checking the IT mailbox…':connection.connected?'':'Use your company Google account with IT@camerasonsite.com verified under Send mail as.');
      status.textContent=problem||hint;status.classList.toggle('am-error',!!(problem||r.hold));
    }
    holder.oninput=()=>{problem='';check.checked=false;update();};check.onchange=update;
    const ref={incident:r.incident,product:r.product,review:r.review};
    async function saveContact(){
      if(save.disabled||active!==r)return;
      working=true;problem='Saving…';update();
      try{
        const response=await api({...ref,action:'save',keyholder:address()});
        if(active!==r||gone)return;
        const saved=response.alert;
        data.alerts=data.alerts.map(a=>a===r?saved:a);working=false;
        compose(saved,'Recipients updated. Review the email before sending.');
      }catch(e){problem=e.message;}finally{working=false;if(active===r)update();}
    }
    async function send(){
      if(submit.disabled||active!==r)return;
      working=true;problem='';update();status.textContent='Verifying recipients and sending…';
      try {
        const code=connection.connected?undefined:await codeFor(connection.client);
        if(gone||active!==r||view.hidden)return;
        const result=await api({...ref,action:'send',confirm:true,reviewedTicket:check.checked,force:r.sameDay,code});
        if(!result.sent)throw Error('Check Sent history to verify delivery.');
        if(gone)return;
        active=null;working=false;data=null;content.replaceChildren();reload.hidden=false;filter='offline';
        await refresh('Sent from '+mail.from+' · '+r.unit+' · '+[...mail.to,...mail.cc].join(', '));
      }catch(e){problem=e.message;check.checked=false;}
      finally{working=false;if(active===r)update();}
    }
    update();
    if(!r.hold)api({action:'mailbox'}).then(async c=>{
      if(active!==r||gone)return;
      if(!c.connected){if(!c.client)throw Error('Connect the IT Google mailbox before sending.');await loadGoogle();}
      connection=c;setup.hidden=!!c.connected;update();
    }).catch(e=>{problem=e.message;update();});
  }
  async function refresh(flash=''){
    if(gone||active||working)return;
    const ticket=++seq;reload.disabled=true;
    if(!data)note(flash||'Checking offline units and email history…');
    try{
      const fresh=await api({action:'list'});
      if(gone||ticket!==seq)return;
      data=fresh;badge();note(flash);show();
    }catch(e){
      if(gone||ticket!==seq)return;
      data=null;content.replaceChildren();note([flash,e.message].filter(Boolean).join(' · '),true);
    }finally{if(ticket===seq||active)reload.disabled=false;}
  }
  const visible=()=>{
    if(view.hidden){if(!working && active){active=null;show();}return;}
    refresh();
  };
  const watcher=new MutationObserver(visible);watcher.observe(view,{attributes:true,attributeFilter:['hidden']});

  const timer=setInterval(()=>{if(!doc.hidden&&!node.contains(board.activeElement))refresh();},120000);
  refresh();
  return {node,badge,dispose(){
    gone=true;active=null;seq++;clearInterval(timer);watcher.disconnect();
    if(legacy.parentNode===diagnostics)diagnostics.before(legacy);
    diagnostics.remove();style.remove();node.remove();
  }};
}
