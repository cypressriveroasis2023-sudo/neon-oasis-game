import {readParentAccessToken} from './cosPowerAlarms';
const URL='https://goqrnolcvqnirjmzaeyk.supabase.co/functions/v1/cos-service-request';
export async function serviceRequest(input:{action:'status'|'request';product:string;requestId?:string},fetcher:typeof fetch=fetch){
 const token=await readParentAccessToken();
 if(!token)throw Error('Owner sign-in required');
 const response=await fetcher(URL,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(input),cache:'no-store'});
 const r=await response.json().catch(()=>null);
 if(!response.ok||r?.ok!==true)throw Error('Service request unavailable');
 return r;
}
