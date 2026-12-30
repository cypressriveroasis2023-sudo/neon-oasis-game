(()=>{
'use strict';
const panel=new URLSearchParams(location.search).get('panel')==='1'&&window.parent!==window;
if(panel){document.documentElement.classList.add('vision-panel');const all=document.getElementById('all'),knowledge=document.getElementById('knowledge');all.setAttribute('aria-label','Employee activity');all.textContent='Activity';knowledge.setAttribute('aria-label','Shared knowledge');knowledge.textContent='Knowledge';}
const eye='./cos-intro/robot.jpg';
const $=id=>document.getElementById(id), URL='https://goqrnolcvqnirjmzaeyk.supabase.co';
const client=window.supabase?.createClient(URL,'sb_publishable__URX6fCOr6KVvGsUsGS7wA_a1AmU7Rw');
const el=(name,text,cls)=>{const n=document.createElement(name);if(text!=null)n.textContent=String(text);if(cls)n.className=cls;return n};
let actor=null,subject=null,epoch=0,threadId=null,view='my',turns=[],olderRows=[],selected=null,entries=[],sending=false,pendingId=null,pendingPrompt='',image=null,timer=null,tick=0,reading=false,refreshRevision=0,modelOk=true;
const text=(id,t)=>$(id).textContent=t;
const time=at=>new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Chicago'}).format(new Date(at))+' CT';
function lock(note){setHistory(false);$('search').value='';epoch++;refreshRevision++;actor=null;subject=null;threadId=null;turns=[];olderRows=[];selected=null;entries=[];pendingId=null;image=null;sending=false;reading=false;clearInterval(timer);$('workspace').hidden=true;$('tabs').hidden=true;$('gate').hidden=false;text('gate',note);$('list').replaceChildren();$('thread').replaceChildren();$('audit').replaceChildren();$('prompt').value='';$('prompt').style.height='';$('image').value='';text('filename','');}
async function api(body,expected=epoch){
  const {data}=await client.auth.getSession();if(expected!==epoch)throw Error('Session changed.');
  const session=data?.session;if(!session||subject&&session.user.id!==subject)throw Error('Sign in again to COS.');
  const res=await fetch(URL+'/functions/v1/cos-ask-vision',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store',signal:AbortSignal.timeout(25000)});
  const d=await res.json();if(expected!==epoch)throw Error('Session changed.');
  if(res.status===401||res.status===403){lock('Your COS access could not be verified. Return to COS and sign in again.');throw Error('Verified access required.');}
  if(!res.ok)throw Error(d.error||'Vision could not verify the request.');return d;
}
function groups(){const out=new Map();for(const r of [...turns,...olderRows])if(!out.has(r.thread_id))out.set(r.thread_id,r);return [...out.values()];}
// A keyboard on a desk: Enter sends (James, 29 Dec 2026). On a phone the return key stays a new line and Send is by the thumb.
const keyboard=()=>window.matchMedia('(any-hover:hover) and (any-pointer:fine)').matches;
const dayKey=d=>central({year:'numeric',month:'2-digit',day:'2-digit'}).format(d);
function dayGroup(at){const k=dayKey(new Date(at)),now=Date.now();return k===dayKey(new Date(now))?'Today':k===dayKey(new Date(now-864e5))?'Yesterday':'Earlier';}
const shortTime=at=>central(dayGroup(at)==='Earlier'?{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}:{hour:'numeric',minute:'2-digit'}).format(new Date(at));
const waited=at=>Math.max(0,Math.round((Date.now()-Date.parse(at))/1000));
const waitText=at=>{const s=waited(at);return s<90?s+' s':Math.round(s/60)+' min';};
const inProgress=()=>turns.some(r=>r.actor_id===actor?.id&&['queued','running'].includes(r.status));
function setHistory(open){$('workspace').classList.toggle('history-open',open);$('history').setAttribute('aria-expanded',String(open));}
// 23 Dec 2026 (James: "so generic"): a new chat opens on Vision himself. Everything shown is real: whether the AI model is
// connected (from the sign-in check), Central time from this device's clock, and the signed-in person's first name.
const central=(opts)=>new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',...opts});
function clockText(){const p=Object.fromEntries(central({weekday:'short',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return p.weekday+' '+p.day+' '+p.month+', '+p.hour+':'+p.minute+' '+p.dayPeriod+' CT';}
function hello(){const h=Number(central({hour:'numeric',hourCycle:'h23'}).format(new Date())),first=String(actor?.name||'').trim().split(/\s+/)[0];return (h<12?'Good morning':h<17?'Good afternoon':'Good evening')+(first?', '+first:'');}
function welcome(){
 const hero=el('div',null,'welcome'),face=el('div',null,'hero-face'),logo=el('img'),bar=el('div',null,'hero-bar'),live=el('span',null,'hero-live'+(modelOk?'':' off')),clock=el('span',clockText(),'hero-clock'),copy=el('div',null,'hero-copy');
 logo.src=eye;logo.alt='';clock.id='heroClock';live.append(el('i'),modelOk?'Vision online':'AI model not connected');bar.append(live,clock);face.append(logo,bar);
 copy.append(el('div',hello(),'eyebrow'),el('h2','What do you need eyes on?'),el('p','Ask about a unit, a camera, a router or a battery. Vision reads COS and answers.'));
 hero.append(face,copy);return hero;
}
// The question box grows with what is typed, up to its CSS limit.
function fit(){const t=$('prompt');t.style.height='auto';t.style.height=Math.min(t.scrollHeight,140)+'px';}
function modeUI(){
  for(const name of ['my','all','knowledge'])$(name).setAttribute('aria-pressed',String(view===name));
  $('compose').hidden=view!=='my';$('prompts').hidden=view!=='my'||!!threadId;
  $('new').hidden=view!=='my';$('content').classList.toggle('fresh',view==='my'&&!threadId);$('send').disabled=sending||inProgress();
  text('listTitle',view==='all'?'Employee conversations':view==='knowledge'?'Approved knowledge':'Conversations');
  $('search').hidden=view==='knowledge';
}
// Vision answers with a bottom line, then short sections of "- unit, site: detail" lines. Same words, set out to be read.
function bodyNodes(raw){
 const out=[],lines=raw.split('\n').map(l=>l.trim()),bullet=l=>/^[-–•]\s+/.test(l||'');let list=null,first=true;
 lines.forEach((line,i)=>{
  if(!line){list=null;return;}
  if(bullet(line)){
   if(!list){list=el('ul');out.push(list);}
   const t=line.replace(/^[-–•]\s+/,''),m=/^([A-Z][A-Za-z ]{1,22}\d[\d ]{0,8}[A-Z]?(?:\.\d)?)(?=\s*[,:–(-])/.exec(t),li=el('li');
   if(m)li.append(el('strong',m[1]),document.createTextNode(t.slice(m[1].length)));else li.textContent=t;
   list.append(li);first=false;return;
  }
  list=null;
  if(first&&line.length<=240){out.push(el('p',line,'lead'));first=false;return;}
  first=false;
  if(bullet(lines[i+1])){
   const cut=/^(.{3,60}?)(?=\.\s|\s\(|:)/.exec(line),h=el('p',null,'part');
   if(cut)h.append(el('strong',cut[1]),document.createTextNode(line.slice(cut[1].length)));else h.append(el('strong',line));
   out.push(h);return;
  }
  out.push(el('p',line));
 });
 return out;
}
function answerNode(value){
 const n=el('div',null,'answer'), raw=String(value??''), marker='\n\nVerified public references:\n', ix=raw.lastIndexOf(marker);
 if(ix<0){n.append(...bodyNodes(raw));return n;}
 const domains=['openai.com','developers.openai.com','anthropic.com','docs.anthropic.com','platform.claude.com','ai.google.dev','deepmind.google','cloud.google.com','learn.microsoft.com','nvidia.com','nist.gov','cisa.gov','owasp.org','ietf.org','rfc-editor.org','cisco.com','onvif.org','itu.int'];
 n.append(...bodyNodes(raw.slice(0,ix)),el('strong','Verified public references','reference-heading'));
 for(const line of raw.slice(ix+marker.length).split('\n').slice(0,8)){
  try{const u=new window.URL(line);if(u.protocol!=='https:'||u.username||u.password||u.port||!domains.some(d=>u.hostname===d||u.hostname.endsWith('.'+d)))continue;const a=el('a',u.href,'reference-link');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';n.append(a);}
  catch{/* Only approved HTTPS reference links may become clickable. */}
 }
 return n;
}
function render(){
  if(!actor)return;
  modeUI();const list=$('list'),thread=$('thread');list.replaceChildren();thread.replaceChildren();
  $('audit').hidden=true;$('audit').replaceChildren();
  if(view==='knowledge'){
    $('older').hidden=true;
    list.append(el('p','Only rules explicitly shared here are available to employee Vision.','empty'));
    thread.append(el('h2','Shared company knowledge'));
    if(!entries.length)thread.append(el('p','There are no approved entries to share yet.','empty'));
    for(const item of entries){const row=el('div',null,'knowledge-row');row.append(el('span',item.title));const btn=el('button',item.it_visible?'Unshare':'Share');btn.className='secondary';btn.onclick=async()=>{if(!confirm((item.it_visible?'Remove employee access to ':'Share with all authorized IT users: ')+item.title+'?'))return;try{await api({action:'share_knowledge',id:item.id,visible:!item.it_visible});await load();}catch(e){text('message',e.message);}};row.append(btn);thread.append(row);}
    return;
  }
  $('older').hidden=turns.length<100;
  const query=$('search').value.trim().toLowerCase();
  const visible=groups().filter(r=>(view!=='all'||r.actor_role==='it')&&(!query||(r.actor_name+' '+r.prompt+' '+r.status).toLowerCase().includes(query)));
  let day='';
  for(const r of visible){const group=dayGroup(r.created_at);if(group!==day){day=group;list.append(el('h3',group));}
    const btn=el('button',null,'conversation-item'),line=String(r.answer||'').split('\n').find(l=>l.trim())||'',note=r.status==='failed'?'Did not finish':r.status==='completed'?line.trim().slice(0,110):'Working on it';
    btn.type='button';btn.setAttribute('aria-current',String(threadId===r.thread_id));btn.append(el('span',(view==='all'?r.actor_name+' · ':'')+r.prompt.slice(0,96),'ci-title'),el('small',shortTime(r.created_at),'ci-time'));if(note)btn.append(el('small',note,'ci-note '+r.status));btn.onclick=()=>{threadId=r.thread_id;selected=null;setHistory(false);render();$('conversationScroll').scrollTop=$('conversationScroll').scrollHeight;};list.append(btn);}
  if(!visible.length)list.append(el('p','No conversations yet.','empty'));
  const records=[...turns,...olderRows].filter(r=>r.thread_id===threadId&&(view!=='all'||r.actor_role==='it')).sort((a,b)=>a.created_at.localeCompare(b.created_at));
  if(!records.length)thread.append(view==='all'?el('h2','Select an employee conversation'):welcome());
  for(const r of records){
    const turn=el('article',null,'turn'),busy=['queued','running'].includes(r.status);
    turn.append(el('div',(view==='all'?r.actor_name+' · ':'')+time(r.created_at),'meta'),el('div',r.prompt,'question'));
    const reply=el('div',null,'reply-head'),logo=el('img');logo.src=eye;logo.alt='';reply.append(logo,el('strong','Vision'));
    if(r.status!=='completed'){const s=el('span',busy?'Working · '+waitText(r.created_at):'Did not finish','status '+r.status);if(busy)s.dataset.since=r.created_at;reply.append(s);}
    turn.append(reply);
    if(r.answer)turn.append(answerNode(r.answer));if(r.failure)turn.append(el('p',r.failure,'answer'));
    if(busy)turn.append(el('div',null,'scan'),el('p','Reading COS now. This usually takes about 20 seconds. You can leave and come back.','empty'));
    const acts=el('div',null,'acts'),act=(label,run)=>{const b=el('button',label,'secondary');b.type='button';b.onclick=()=>run(b);acts.append(b);return b;};
    if(r.answer)act('Copy',async b=>{try{await navigator.clipboard.writeText(r.answer);b.textContent='Copied';}catch{b.textContent='Could not copy';}setTimeout(()=>{b.textContent='Copy';},1800);});
    if(view==='my'&&!busy)act('Ask again',()=>{fresh();void ask(r.prompt);});
    const details=act('Details',()=>showDetail(r.id));details.setAttribute('aria-label','View activity and attachments');
    turn.append(acts);thread.append(turn);
  }
  if(selected)void showDetail(selected);
}
async function showDetail(id){
  const current=epoch, picked=threadId,rev=refreshRevision;selected=id;
  try{const d=await api({action:'detail',id},current);if(current!==epoch||picked!==threadId||selected!==id||rev!==refreshRevision)return;
    const a=$('audit');a.hidden=false;const scroll=!a.childNodes.length;a.replaceChildren(el('h2','Vision activity'));
    if(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(d.turn.image_data||'')){const img=el('img');img.className='evidence';img.alt='Submitted screenshot';img.src=d.turn.image_data;a.append(img);}
    for(const e of d.events){const detail=el('details');const label=({submitted:'Question submitted',started:'Vision started',tool_call:'Source requested',tool_result:'Source checked · tool result',completed:'Answer completed',failed:'Request failed'}[e.kind]||e.kind.replaceAll('_',' '));detail.append(el('summary',label+' · '+time(e.created_at)));if(e.detail?.tool)detail.append(el('p','Source: '+String(e.detail.tool).replaceAll('_',' '),'event-description'));detail.append(el('pre',JSON.stringify(e.detail,null,2)));a.append(detail);}if(scroll)a.scrollIntoView({block:'nearest'});
  }catch(e){if(current===epoch)text('message',e.message);}
}
async function load(older=false){
  if(!actor||reading)return;reading=true;let done=false;const current=epoch,rev=++refreshRevision,mode=view;
  try{if(mode==='knowledge'){const d=await api({action:'knowledge'},current);if(current===epoch&&rev===refreshRevision&&view===mode){entries=d.entries;render();}return;}
    const before=older?(olderRows.at(-1)||turns.at(-1))?.created_at:null;
    const d=await api({action:'list',mine:mode==='my',...(before?{before}:{})},current);
    if(current!==epoch||rev!==refreshRevision||mode!==view)return;
    const unique=new Map();if(older){for(const r of [...olderRows,...d.turns])unique.set(r.id,r);olderRows=[...unique.values()];}else {if(JSON.stringify(turns)===JSON.stringify(d.turns)&&$('list').childNodes.length)return;const was=inProgress();turns=d.turns;if(was&&!inProgress()&&mode==='my'&&threadId&&turns[0]?.thread_id===threadId)done=true;}
    if(!threadId&&mode==='all')threadId=groups().find(r=>r.actor_role==='it')?.thread_id||null;
    render();
    if(done){const last=[...document.querySelectorAll('.turn')].at(-1);if(last)$('conversationScroll').scrollTop+=last.getBoundingClientRect().top-$('conversationScroll').getBoundingClientRect().top-8;}
  }catch(e){if(current===epoch)text('message',e.message);}finally{if(current===epoch)reading=false;}
}
async function begin(){
  lock('Verifying your COS account…');const current=epoch;
  try{if(!client)throw Error('COS connection unavailable.');const d=await api({action:'status'},current);if(current!==epoch)return;actor=d.actor;subject=actor.id;$('gate').hidden=true;$('workspace').hidden=false;$('tabs').hidden=false;text('role',actor.role==='owner'?'Owner oversight':'IT assistant');text('greeting','Ask Vision');$('all').hidden=actor.role!=='owner';$('knowledge').hidden=actor.role!=='owner';view='my';modelOk=!!d.modelConfigured;if(!d.modelConfigured)text('message','AI model connection is not configured. No AI answer can be generated yet.');else text('message','');await load();if(current===epoch&&keyboard())$('prompt').focus({preventScroll:true});if(current===epoch)timer=setInterval(()=>{if(document.visibilityState!=='visible'||view==='knowledge')return;tick++;{const c=$('heroClock');if(c&&tick%10===0)c.textContent=clockText();}for(const s of document.querySelectorAll('.status[data-since]'))s.textContent='Working · '+waitText(s.dataset.since);/* 18 Dec 2026 (James: why so long): while an answer is being worked on, check every 1.5 s; otherwise every 12 s as before. */if(inProgress()||tick%8===0)void load();},1500);
  }catch(e){if(current===epoch)lock(e.message+' Return to COS to sign in.');}
}
function switchView(name){if(!actor||name!=='my'&&actor.role!=='owner')return;view=name;setHistory(name==='all');$('search').value='';threadId=null;selected=null;turns=[];olderRows=[];entries=[];refreshRevision++;reading=false;render();void load();}
$('history').onclick=()=>setHistory(!$('workspace').classList.contains('history-open'));$('search').oninput=()=>render();
$('my').onclick=()=>switchView('my');$('all').onclick=()=>switchView('all');$('knowledge').onclick=()=>switchView('knowledge');$('refresh').onclick=()=>actor?load():begin();$('older').onclick=()=>load(true);$('prompt').addEventListener('input',fit);
function fresh(){setHistory(false);threadId=null;selected=null;$('prompt').value='';$('prompt').style.height='';$('image').value='';image=null;pendingId=null;text('filename','');text('message','');render();}
$('new').onclick=()=>{fresh();$('prompt').focus();};
// A starter with a full question sends it in one tap; one that needs a unit number starts the sentence and waits for it.
for(const b of document.querySelectorAll('[data-prompt]'))b.onclick=()=>void ask(b.dataset.prompt);
for(const b of document.querySelectorAll('[data-start]'))b.onclick=()=>{const t=$('prompt');t.value=b.dataset.start;fit();t.focus();t.setSelectionRange(t.value.length,t.value.length);};
$('prompt').addEventListener('keydown',e=>{if(e.key!=='Enter'||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.keyCode===229||!keyboard())return;e.preventDefault();if(!e.repeat)void ask();});
$('image').onchange=async()=>{const f=$('image').files[0],current=epoch;image=null;if(!f){text('filename','');return;}if(f.size>2000000||!['image/png','image/jpeg','image/webp'].includes(f.type)){$('image').value='';text('filename','Choose a PNG, JPEG or WebP under 2 MB.');return;}const reader=new FileReader();reader.onload=()=>{if(epoch===current&&$('image').files[0]===f){image=String(reader.result);text('filename',f.name);}};reader.readAsDataURL(f);};
$('compose').onsubmit=event=>{event.preventDefault();void ask();};
async function ask(ready){
  if(!actor||view!=='my'||sending)return;
  if(ready){$('prompt').value=ready;fit();}
  const prompt=$('prompt').value.trim();if(!prompt)return;
  if(inProgress()){text('message','Vision is still working on your last question. This one is kept in the box; send it when that answer is in.');return;}
  if($('image').files.length&&!image){text('message','Wait for the screenshot to load.');return;}
  threadId=threadId||crypto.randomUUID();if(prompt!==pendingPrompt)pendingId=null;const requestId=pendingId||crypto.randomUUID();pendingId=requestId;pendingPrompt=prompt;const current=epoch;const submittedThread=threadId;sending=true;$('send').disabled=true;text('message','Sending…');
  try{const d=await api({action:'submit',requestId,threadId:submittedThread,prompt,image},current);if(current!==epoch)return;pendingId=null;refreshRevision++;$('prompt').value='';$('prompt').style.height='';$('image').value='';image=null;text('filename','');turns=[d.turn,...turns.filter(r=>r.id!==d.turn.id)];text('message','');if(view==='my'&&threadId===submittedThread){render();$('conversationScroll').scrollTop=$('conversationScroll').scrollHeight;}}
  catch(e){if(current===epoch){text('message',e.message+' Refresh to check whether your request was saved.');await load();}}
  finally{if(current===epoch){sending=false;modeUI();}}
};
if(client){client.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'||subject&&session?.user?.id!==subject)lock('Your COS session changed. Return to COS to sign in.');});}
if(panel)window.addEventListener('keydown',e=>{if(e.key==='Escape'){window.parent.postMessage({type:'COS_ASK_VISION_CLOSE'},location.origin);}});
// Shown full screen over COS (18 Dec 2026, James's recording: going back from Vision loaded all of COS again, intro
// included): "‹ COS" and Escape hand back to the COS underneath, which never left. Opened on its own, the link works as before.
if(!panel&&window.parent!==window){const back=document.querySelector('.back');const leave=()=>window.parent.postMessage({type:'COS_ASK_VISION_CLOSE'},location.origin);back?.addEventListener('click',e=>{e.preventDefault();leave();});window.addEventListener('keydown',e=>{if(e.key==='Escape')leave();});}
window.addEventListener('pagehide',()=>lock('Return to COS to reopen Vision.'));
window.addEventListener('pageshow',e=>{if(e.persisted)void begin();});
void begin();
})();
