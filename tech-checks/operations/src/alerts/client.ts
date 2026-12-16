import {readParentAccessToken} from '../cosPowerAlarms';

const endpoint='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-alert-mail';

async function api(body: Record<string,unknown>){
  const token=await readParentAccessToken();
  if(!token)throw Error('Sign in to COS again.');
  let res:Response;
  try {
    res=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(body),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(55000)});
  }catch{
    throw Error(body.action==='send'?'Delivery unconfirmed. Check Sent mail before trying again.':'Could not reach Alerts. Try again.');
  }
  const result=await res.json().catch(()=>null);
  if(!res.ok || !result)throw Error(result?.error||'Refresh Alerts and check mail history.');
  return result;
}

let googleReady: Promise<void>|null=null;
const oauth=()=>(window as any).google?.accounts?.oauth2;
function loadGoogle() {
  if(oauth())return Promise.resolve();
  if(!googleReady)googleReady=new Promise<void>((resolve,reject)=>{
    const el=document.createElement('script');
    el.src='https://accounts.google.com/gsi/client';
    el.onload=()=>resolve();
    el.onerror=()=>{googleReady=null;el.remove();reject(Error('Allow Google sign-in to verify the IT mailbox.'));};
    document.head.append(el);
  });
  return googleReady;
}
function codeFor(client_id:string) {
  return new Promise<string>((resolve,reject)=>{
    const cancel=()=>reject(Error('Google sign-in did not finish. Nothing was sent.'));
    // IT is a Google Group. Send alone cannot verify an accepted Send As address.
    // The server reads only that address and never changes settings or retains the code.
    const auth=oauth().initCodeClient({client_id,scope:'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.settings.basic',
      ux_mode:'popup',select_account:true,error_callback:cancel,
      callback:(r:{code?:string})=>r.code?resolve(r.code):cancel()});
    auth.requestCode();
  });
}

export const alertMail={api,loadGoogle,codeFor};
