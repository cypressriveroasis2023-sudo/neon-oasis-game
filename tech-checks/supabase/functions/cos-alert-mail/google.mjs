import {IT} from './mail.mjs';
export const client=env=>env('COS_VENDOR_GOOGLE_CLIENT_ID')||env('TECHCHECK_GOOGLE_CLIENT_ID')||'';
// A previously connected Google grant can only be used with verified Send As permission.
// A one-use Google code is the fallback. No grants are stored by this feature.
export async function itAuth(env,code,origin,request=fetch) {
  const prefix=code && env('COS_VENDOR_GOOGLE_CLIENT_ID')?'COS_VENDOR_GOOGLE_':'TECHCHECK_GOOGLE_';
  const client_id=env(prefix+'CLIENT_ID'),client_secret=env(prefix+'CLIENT_SECRET');
  const refresh_token=code?null:env('TECHCHECK_GOOGLE_REFRESH_TOKEN');
  if(!client_id||!client_secret||(!refresh_token&&!code)) return null;
  const body=new URLSearchParams({client_id,client_secret,...(code?
    {grant_type:'authorization_code',code,redirect_uri:origin}:{grant_type:'refresh_token',refresh_token})});
  const read=async(url,init)=>{
    const r=await request(url,{...init,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
    if(!r.ok) {await r.body?.cancel();return null;}
    return await r.json();
  };
  const t=await read('https://oauth2.googleapis.com/token',{method:'POST',body});
  if(!t?.access_token || !String(t.scope).split(' ').some(s=>/^https:\/\/(www\.googleapis\.com\/auth\/gmail\.(send|compose|modify)|mail\.google\.com\/?)$/.test(s)))return null;
  const headers={Authorization:'Bearer '+t.access_token};
  const me=await read('https://openidconnect.googleapis.com/v1/userinfo',{headers});
  if(me?.email_verified!==true || !/@camerasonsite\.com$/i.test(me.email))return null;
  if(me.email.toLowerCase()===IT.toLowerCase())return headers;
  const alias=await read('https://gmail.googleapis.com/gmail/v1/users/me/settings/sendAs/'+encodeURIComponent(IT.toLowerCase()),{headers});
  return alias?.verificationStatus==='accepted' && alias.sendAsEmail?.toLowerCase()===IT.toLowerCase()?headers:null;
}
export async function deliver(headers,payload,request=fetch) {
  // Never retry ambiguous replies. Keep the reservation until someone verifies Sent mail.
  try {
    const r=await request('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{
      method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(payload),
      redirect:'error',signal:AbortSignal.timeout(18000)});
    const result=await r.json().catch(()=>null);
    if(r.ok&&result?.id&&result.threadId)return {state:'sent',gmail:result.id,thread:result.threadId};
    if([400,401,403,404,429].includes(r.status))return {state:'failed'};
  }catch{}
  return {state:'unknown'};
}
