// DRAFT / DO NOT DEPLOY: scoped read-only endpoint. No write, SMS or number allocation.
import * as jose from 'npm:jose@6.2.12';
import {parseSheetsAccount,readSheetsJson} from '../cos-operations-pages/googleSheets.ts';
import {createPoPreflightHandler,inspectPoTracker,EXPECTED_ACCOUNT} from './preflight.mjs';
import {PO_PREFLIGHT_CONFIG} from './commissioning-config.ts';
const TOKEN='https://oauth2.googleapis.com/token';
const READ_SCOPE='https://www.googleapis.com/auth/spreadsheets.readonly';
const URL_=Deno.env.get('SUPABASE_URL')??'',SERVICE=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'',ANON=Deno.env.get('SUPABASE_ANON_KEY')??'';
const WORKBOOK=PO_PREFLIGHT_CONFIG.workbookId;
const OWNER_EDITOR=PO_PREFLIGHT_CONFIG.ownerEditorEmail; // reviewed exact fixed values from private bundle, never supplied by request.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const get=(url:string,headers:Record<string,string>,signal:AbortSignal)=>fetch(url,{headers,signal,redirect:'error',cache:'no-store'});
async function authenticate(token:string){
 if(!URL_||!SERVICE||!ANON)throw Error('auth_configuration_missing');
 const response=await get(URL_+'/auth/v1/user',{apikey:ANON,Authorization:'Bearer '+token},AbortSignal.timeout(10000));
 if(!response.ok)return null;const u=await response.json();
 if(!u||!UUID.test(u.id))return null;
 const pr=await get(URL_+'/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.'+u.id+'&limit=1',
  {apikey:SERVICE,Authorization:'Bearer '+SERVICE},AbortSignal.timeout(10000));
 if(!pr.ok)throw Error('profile_unverified');
 const p=(await pr.json())?.[0];
 return p?.user_id===u.id?{role:p.role,active:p.active===true,archived:p.archived_at!==null}:null;
}
async function getGoogleToken(signal:AbortSignal){
 // Existing server-held credential and shared parser; never return or log account/key/assertion/token.
 const a=parseSheetsAccount(Deno.env.get('COS_GOOGLE_SERVICE_ACCOUNT_JSON'));
 if(!a||a.client_email!==EXPECTED_ACCOUNT)throw Error('google_identity_unverified');
 const issuedAt=Math.floor(Date.now()/1000);
 const key=await jose.importPKCS8(a.private_key,'RS256');
 const assertion=await new jose.SignJWT({iss:a.client_email,aud:TOKEN,iat:issuedAt,exp:issuedAt+3600,scope:READ_SCOPE})
  .setProtectedHeader({alg:'RS256',typ:'JWT',kid:a.private_key_id}).sign(key);
 const r=await fetch(TOKEN,{method:'POST',signal,redirect:'error',cache:'no-store',
  headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},
  body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion}).toString()});
 if(!r.ok)throw Error('google_auth_unverified');
 const v=await readSheetsJson(r,65536,signal);
 if(typeof v.access_token!=='string'||!v.access_token||v.access_token.length>16384||/\s/.test(v.access_token)||
   v.token_type!=='Bearer'||!Number.isInteger(v.expires_in)||v.expires_in<60||v.expires_in>3600)throw Error('google_token_unverified');
 return v.access_token;
}
async function inspect(){
 if(!/^[A-Za-z0-9_-]{20,120}$/.test(WORKBOOK))throw Error('workbook_setup_required');
 const signal=AbortSignal.timeout(30000);
 const token=await getGoogleToken(signal),base='/v4/spreadsheets/'+WORKBOOK+'?';
 return inspectPoTracker({workbook:WORKBOOK,ownerEditor:OWNER_EDITOR,
  googleGet:async (path:string)=>{
   if(!path.startsWith(base)||path.includes('#')||path.length>8192)throw Error('fixed_workbook_only');
   const r=await get('https://sheets.googleapis.com'+path,{Authorization:'Bearer '+token,Accept:'application/json'},signal);
   if(!r.ok)throw Error('google_read_unverified');
   return readSheetsJson(r,3145728,signal);
  },
  readCounter:async ()=>{
   const r=await get(URL_+'/rest/v1/cos_po_counter?select=next_number&one=eq.true&limit=1',
    {apikey:SERVICE,Authorization:'Bearer '+SERVICE,Accept:'application/vnd.pgrst.object+json'},signal);
   if(!r.ok)throw Error('counter_unverified');
   const v=await readSheetsJson(r,4096,signal);
   return Number.isSafeInteger(v.next_number)?v.next_number:null;
  }
 });
}
const handler=createPoPreflightHandler({authenticate,inspect});
const ALLOWED_ORIGIN=PO_PREFLIGHT_CONFIG.allowedOrigin;
Deno.serve(async req=>{
 const origin=req.headers.get('origin');
 if(origin&&(origin!==ALLOWED_ORIGIN||!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?$/.test(ALLOWED_ORIGIN)))return new Response(null,{status:403,headers:{'Cache-Control':'no-store'}});
 const cors:Record<string,string>=origin?{'Access-Control-Allow-Origin':origin,'Vary':'Origin',
  'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info'}:{};
 if(req.method==='OPTIONS')return new Response(null,{status:origin?204:405,headers:{...cors,'Cache-Control':'no-store'}});
 const result=await handler(req);
 const h=new Headers(result.headers);for(const [k,v] of Object.entries(cors))h.set(k,v);
 return new Response(result.body,{status:result.status,headers:h});
});
