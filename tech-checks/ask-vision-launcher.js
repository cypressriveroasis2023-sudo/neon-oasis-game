// COS's workplace assistant lives above both the native IT handoff and the
// Operations iframe. The server, not the launcher, grants access or answers.
const $=id=>document.getElementById(id);
const API='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-ask-vision';
const eye='./ask-vision-robot.png?v=robot-20261217';
const launch=document.createElement('button');
launch.id='cosAskVisionEye';launch.type='button';launch.hidden=true;
launch.setAttribute('aria-label','Open Ask Vision');launch.setAttribute('aria-haspopup','dialog');launch.setAttribute('aria-expanded','false');
const mark=document.createElement('span');mark.className='cos-vision-orb';const logo=document.createElement('img');logo.src=eye;logo.alt='';mark.append(logo);
const label=document.createElement('span');label.className='cos-vision-label';label.textContent='Ask Vision';launch.append(mark,label);
const dialog=document.createElement('dialog');dialog.id='cosAskVisionDock';dialog.setAttribute('aria-label','Ask Vision assistant');
const bar=document.createElement('div');bar.className='cos-vision-dockbar';
const brand=document.createElement('div');brand.className='cos-vision-dockbrand';
const mini=document.createElement('img');mini.src=eye;mini.alt='';
const words=document.createElement('div'),title=document.createElement('strong'),sub=document.createElement('small');title.textContent='Vision';sub.textContent='CAMERAS ONSITE';words.append(title,sub);brand.append(mini,words);
const actions=document.createElement('div');actions.className='cos-vision-dockactions';
const full=document.createElement('a');full.className='cos-vision-expand';full.href='./ask-vision.html';full.setAttribute('aria-label','Open full Ask Vision workspace');full.textContent='Full';full.title='Full workspace';
const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Minimize Ask Vision');close.title='Minimize';
actions.append(full,close);bar.append(brand,actions);dialog.append(bar);
// Orb retired 18 Dec 2026 (James: "center of COS"): Ask Vision now lives in the bottom nav (ApprovedCosNavigation),
// so the floating orb is no longer mounted and the status polling below does not run. The elements stay built but
// detached, and the module keeps its handlers inert, so nothing floats over the unit card any more.
let frame=null,verified=null,scopeKey='',generation=0,lastCheck=0,checking=false,observed=false,authSubject,restoreFocus=null;
const scope=()=>{
 const context=window.TechCheckContext,session=context?.getSession(),profile=context?.getProfile(),role=context?.getRole(),effective=context?.getEffectiveRole();
 if(!session?.user?.id||!session.access_token||!profile||profile.user_id!==session.user.id||profile.active!==true||profile.archived_at||profile.must_change_password||!['owner','it'].includes(role)||role!==effective||document.body.classList.contains('owner-test-role-preview')||!$('appView')||$('appView').classList.contains('hidden')||(authSubject!==undefined&&authSubject!==session.user.id))return null;
 return {id:session.user.id,role,token:session.access_token,key:session.user.id+':'+role};
};
const wallDisplay=()=>Boolean(document.fullscreenElement||['cosOperationsFrame','cosITDailyFrame'].some(id=>$(id)?.style.position==='fixed'));
// Keep the orb hidden while COS is still loading: the robot intro splash, the launch-hold cover, or the pre-sign-in loader.
const loading=()=>{const sp=$('cos-splash');return Boolean($('sessionLoading')||$('cosLaunchHold')||(sp&&!sp.classList.contains('out')));};
function minimize(){if(dialog.open)dialog.close();dialog.classList.remove('cos-vision-full');launch.setAttribute('aria-expanded','false');}
function clear(){generation++;verified=null;lastCheck=0;checking=false;launch.hidden=true;minimize();frame?.remove();frame=null;fullFrame?.remove();fullFrame=null;dialog.classList.remove('cos-vision-full');}
function updateVisibility(){const s=scope();const visible=!!verified&&s?.key===verified.key&&!wallDisplay()&&!loading();launch.hidden=!visible;if(!visible&&dialog.open)minimize();}
async function sync(){
 const context=window.TechCheckContext;
 if(!observed&&context?.db?.auth?.onAuthStateChange){observed=true;context.db.auth.onAuthStateChange((_event,session)=>{authSubject=session?.user?.id||null;setTimeout(sync,0);});}
 const s=scope(),key=s?.key||'';
 if(key!==scopeKey){clear();scopeKey=key;}
 if(!s){updateVisibility();return;}
 updateVisibility();
 if(checking||Date.now()-lastCheck<60000)return;
 const revision=generation;checking=true;lastCheck=Date.now();
 try{
  const response=await fetch(API,{method:'POST',headers:{Authorization:'Bearer '+s.token,'Content-Type':'application/json'},body:JSON.stringify({action:'status'}),cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  if(generation!==revision||scope()?.key!==key)return;
  if(!response.ok||data.actor?.id!==s.id||data.actor.role!==s.role){clear();lastCheck=Date.now();return;}
  verified={key,role:s.role};
 }catch{if(generation===revision){clear();lastCheck=Date.now();}}
 finally{if(generation===revision){checking=false;updateVisibility();}}
}
function open(){
 const s=scope();
 if(!verified||verified.key!==s?.key||wallDisplay())return false;
 if(!frame){frame=document.createElement('iframe');frame.title='Ask Vision';frame.referrerPolicy='no-referrer';frame.src='./ask-vision.html?panel=1&v=eye-20261217';dialog.append(frame);}
 if(!dialog.open){restoreFocus=document.activeElement;dialog.showModal();launch.setAttribute('aria-expanded','true');close.focus();}
 return true;
}
launch.addEventListener('click',open);
close.addEventListener('click',minimize);
dialog.addEventListener('close',()=>{
 if(dialog.open)return;
 launch.setAttribute('aria-expanded','false');
 // The full-screen handoff must return keyboard focus to the Vision button
 // inside COS, not to the detached legacy orb. Never restore across a sign-out
 // or account/role change.
 if(fullReturn){
  const {key,source,element}=fullReturn;fullReturn=null;
  const returnFocus=()=>{
   if(dialog.open||scope()?.key!==key||!appFrame(source)||!element?.isConnected)return;
   try{
    if(element.ownerDocument!==source.document)return;
    // Do not pull focus away if the user already selected another control.
    const active=document.activeElement;let inside=source.document.activeElement;
    while(inside?.shadowRoot?.activeElement)inside=inside.shadowRoot.activeElement;
    if(active&&active!==document.body&&active!==document.documentElement&&active!==fullFrame&&active.contentWindow!==source)return;
    if(active?.contentWindow===source&&inside===element)return;
    if(active?.contentWindow===source&&inside&&inside!==source.document.body&&!inside.contains(element))return;
    source.frameElement?.focus({preventScroll:true});element.focus({preventScroll:true});
   }catch{}
  };
  // Closing a modal that contains an iframe can finish browser focus
  // bookkeeping after the close event (especially in mobile Chromium).
  // Return once the modal is gone, without overriding any new user focus.
  returnFocus();
  requestAnimationFrame(returnFocus);
  setTimeout(returnFocus,50);
 }else if(!launch.hidden&&scope()?.key===verified?.key)(restoreFocus?.isConnected&&restoreFocus!==document.body?restoreFocus:launch).focus();
 restoreFocus=null;
});
dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)minimize();}});
window.addEventListener('message',e=>{
 if(e.origin!==location.origin)return;
 if(e.data?.type==='COS_ASK_VISION_CLOSE'&&(e.source===frame?.contentWindow||e.source===fullFrame?.contentWindow)){minimize();return;}
 // 18 Dec 2026: the Vision button in the COS app asks for Vision here, so COS stays loaded underneath and coming back is instant.
 if(e.data?.type==='COS_ASK_VISION_OPEN'&&appFrame(e.source)){const ok=openFull(e.source);e.source.postMessage({type:'COS_ASK_VISION_OPENED',ok},location.origin);}
});
// Only the COS app's own frame on this page may ask.
function appFrame(source){return !!source&&[...document.querySelectorAll('iframe')].some(f=>f.contentWindow===source&&/operations\/dist\/index\.html/.test(f.getAttribute('src')||''));}
// The full Ask Vision page, full screen over COS. It is kept after closing, so the next open is instant and the chat is where it was left.
let fullFrame=null,fullReturn=null;
function openFull(source){
 const s=scope();if(!s||wallDisplay())return false;
 // Capture focus in the requesting frame before inserting or showing Vision.
 if(!dialog.open){
  let element=null;
  try{
   element=source.document.activeElement;
   while(element?.shadowRoot?.activeElement)element=element.shadowRoot.activeElement;
  }catch{}
  fullReturn={key:s.key,source,element};
 }
 if(!fullFrame){fullFrame=document.createElement('iframe');fullFrame.title='Ask Vision';fullFrame.referrerPolicy='no-referrer';fullFrame.src='./ask-vision.html?v=over-cos-20261218';}
 if(frame&&frame.isConnected)frame.hidden=true;
 if(fullFrame.parentNode!==dialog)dialog.append(fullFrame);
 fullFrame.hidden=false;dialog.classList.add('cos-vision-full');
 if(!document.body.contains(dialog))document.body.append(dialog);
 if(!dialog.open)dialog.showModal();
 try{fullFrame.focus();}catch{}
 return true;
}
window.addEventListener('techcheck:view-changed',sync);window.addEventListener('techcheck:data-refreshed',sync);
// A sign-out or account change closes and drops the full-screen Vision too.
window.addEventListener('techcheck:view-changed',()=>{if(fullFrame&&!scope())clear();});
document.addEventListener('fullscreenchange',sync);
window.addEventListener('pagehide',clear);
window.addEventListener('pageshow',sync);
// Orb retired: do not start the visibility/status loop. (Kept: the definitions above, for an easy revert.)
