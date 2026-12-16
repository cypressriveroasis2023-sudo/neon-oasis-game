// Private rendering transport. No user session, browser, mail or camera credentials.
// The DB signs only case-owned object paths. An output cannot replace an original.
import {createClient} from 'npm:@supabase/supabase-js@2.120.1';
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  {auth:{persistSession:false,autoRefreshToken:false}});
const bucket=db.storage.from('cos-investigations');
const deny=(status=403)=>new Response(null,{status});
Deno.serve(async req=>{
  if (req.method!=='POST'||req.headers.has('origin')) return deny();
  try {
    const grant=req.headers.get('x-vision-grant')||'';
    const proof=req.headers.get('x-vision-proof')||'';
    if(!/^[a-f0-9]{64}$/.test(proof)||grant.length>480||!grant) return deny();
    const {data:ok,error}=await db.rpc('cos_vision_authorized',{grant_text:grant,proof});
    if(error||ok!==true)return deny();
    const [op, ,path]=grant.split('|');
    if(!/^[a-f0-9-]{36}\/[a-zA-Z0-9_.\/-]+$/.test(path)||path.includes('..'))return deny();
    const reply=(payload:unknown)=>Response.json(payload,{headers:{'cache-control':'no-store'}});
    if(op==='read'){
      const {data,error}=await bucket.createSignedUrl(path,90);
      return !error&&data?.signedUrl?reply({url:data.signedUrl}):deny(404);
    }
    if(op!=='write'||!/\/vision\/\d+\/[a-f0-9]{64}\.(jpg|mp4|pdf)$/.test(path))return deny();
    const length=Number(req.headers.get('content-length'));
    if(!Number.isInteger(length)||length<4||length>33554432)return deny(413);
    const body=await req.arrayBuffer();
    if(body.byteLength!==length)return deny(400);
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',body)),x=>x.toString(16).padStart(2,'0')).join('');
    if(!path.includes('/'+digest+'.'))return deny(422);
    const kind=path.endsWith('.jpg')?'image/jpeg':path.endsWith('.mp4')?'video/mp4':'application/pdf';
    const prefix=new Uint8Array(body,0,Math.min(length,12));
    if(kind==='image/jpeg'?prefix[0]!==255||prefix[1]!==216:
      kind==='video/mp4'?String.fromCharCode(...prefix.slice(4,8))!=='ftyp':String.fromCharCode(...prefix.slice(0,5))!=='%PDF-')return deny(422);
    const {error:saveError}=await bucket.upload(path,body,{contentType:kind,upsert:false});
    if(saveError && String((saveError as {statusCode?:string}).statusCode)!=='409')return deny(502);
    return reply({bytes:length,sha256:digest});
  } catch {return deny(503)}
});
