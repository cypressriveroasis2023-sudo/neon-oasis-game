'use strict';
(() => {
  const endpoint = 'https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-camera-access-intake';
  const token = location.hash.slice(1);
  // Fragments never travel with the HTTP request, and remove the private token from the displayed URL.
  if(location.hash) history.replaceState(null,'',location.pathname);
  const form = document.getElementById('intake');
  const status = document.getElementById('status');
  const error = document.getElementById('form-error');
  const complete = document.getElementById('complete');
  const alibi = document.getElementById('alibi-email');
  const account = form.elements.namedItem('alibiEmail');
  const send = form.querySelector('button[type=submit]');
  const unavailable = 'This private invitation is not available. Please contact Cameras Onsite for a new link.';
  const problem = (message) => {error.textContent=message;error.hidden=false;error.scrollIntoView({block:'nearest'});};
  const call = async (payload) => {
    const response = await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
    const data=await response.json().catch(()=>null);
    return {ok:response.ok&&data?.ok===true,status:response.status};
  };
  const check = async () => {
    if(!/^[a-f0-9]{64}$/.test(token)){status.textContent=unavailable;return;}
    try{
      const result=await call({action:'check',token});
      if(!result.ok){status.textContent=result.status===503?'We could not verify your invitation right now. Open the original link again later, or contact Cameras Onsite.':unavailable;return;}
      status.hidden=true;form.hidden=false;
    } catch{status.textContent='We could not verify your invitation right now. Open the original link again later, or contact Cameras Onsite.';}
  };
  form.addEventListener('change',()=>{
    const yes=new FormData(form).get('alibiStatus')==='yes';
    alibi.hidden=!yes;account.required=yes;account.disabled=!yes;
    if(!yes)account.value='';
  });
  account.disabled=true;
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(send.disabled||!form.reportValidity())return;
    const data=new FormData(form);
    const mobile=String(data.get('mobile')||'').trim();
    const digits=mobile.replace(/\D/g,'');
    const normalized=mobile.startsWith('+')?'+'+digits:digits.length===10?'+1'+digits:digits.length===11&&digits.startsWith('1')?'+'+digits:'';
    if(!/^\+?[\d(). -]+$/.test(mobile)||!/^\+[1-9]\d{7,14}$/.test(normalized)){problem('Please enter a valid mobile number, including country code if outside the U.S.');form.elements.namedItem('mobile').focus();return;}
    error.hidden=true;send.disabled=true;send.textContent='Submitting securely…';
    let uncertain=false;
    try{
      const result=await call({action:'submit',token,fullName:data.get('fullName'),company:data.get('company'),site:data.get('site'),email:data.get('email'),mobile:normalized,alibiStatus:data.get('alibiStatus'),alibiEmail:data.get('alibiEmail')||''});
      if(result.ok){form.reset();form.hidden=true;complete.hidden=false;complete.querySelector('h2').setAttribute('tabindex','-1');complete.querySelector('h2').focus();return;}
      if(result.status===409){form.reset();form.hidden=true;status.textContent=unavailable;status.hidden=false;return;}
      // A lost response is not proof of failure. No automatic second submit.
      uncertain=result.status!==400;
      problem(result.status===400?'Please verify the contact details and Alibi app selection.':'We could not confirm receipt. Please contact Cameras Onsite before resubmitting.');
    } catch{uncertain=true;problem('We could not confirm receipt. Please contact Cameras Onsite before resubmitting.');}
    finally{send.disabled=uncertain;send.textContent=uncertain?'Receipt not confirmed':'Submit access request →';}
  });
  if(window.top!==window.self){status.textContent='Open this private invitation directly in your browser.';return;}
  void check();
})();