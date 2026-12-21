// Read-only pilot evidence; no camera connections, mail, or report modification.
import {createClient} from 'npm:@supabase/supabase-js@2';
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const ORIGINS = new Set(['https://cypressriveroasis2023-sudo.github.io', 'https://cos-vision-integration-preview.pages.dev']);
function headers(request: Request): Headers {
  const h = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const origin = request.headers.get('Origin');
  if (origin && ORIGINS.has(origin)) {
    h.set('Access-Control-Allow-Origin', origin);
    h.set('Access-Control-Allow-Headers', 'authorization, content-type');
    h.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    h.set('Vary', 'Origin');
  }
  return h;
}
async function ownerOrIt(token: string): Promise<boolean> {
  const user = await fetch(URL_ + '/auth/v1/user', { headers: { apikey: ANON || SERVICE, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
  if (!user.ok) return false;
  const u = await user.json();
  if (!u || typeof u.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(u.id)) return false;
  const rows = await fetch(URL_ + '/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.' + u.id + '&limit=1',
    { headers: { apikey: SERVICE, Authorization: 'Bearer ' + SERVICE }, signal: AbortSignal.timeout(10000) });
  if (!rows.ok) return false;
  const list = await rows.json(), p = Array.isArray(list) ? list[0] : null;
  return !!p && p.user_id === u.id && !p.archived_at && p.active === true && (p.role === 'owner' || p.role === 'it');
}


Deno.serve(async request=>{
  const h=headers(request);
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers:h});
  const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:h});
  if(request.method!=='POST')return reply({error:'method'},405);
  const token=(request.headers.get('Authorization')||'').replace(/^Bearer\s+/i,'').trim();
  if(!token||token.length>8192)return reply({error:'sign_in_required'},401);
  try {if(!await ownerOrIt(token))return reply({error:'forbidden'},403);}
  catch{return reply({error:'authorization_unavailable'},503);}
  let day:string;
  try{const b=await request.json();day=b?.day;}catch{return reply({error:'invalid_day'},400);}
  const date=typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)?Date.parse(day+'T00:00:00Z'):NaN;
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(Date.now());
  if(!Number.isFinite(date)||new Date(date).toISOString().slice(0,10)!==day||day>=today)return reply({error:'invalid_day'},400);
  try{
    const db=createClient(URL_,SERVICE,{auth:{persistSession:false}});
    const {data,error}=await db.rpc('cos_sd_playback_report_v1',{p_day:day});
    if(error||data?.day!==day||!Array.isArray(data.rows))return reply({error:'playback_report_unavailable'},503);
    return reply(data);
  }catch{return reply({error:'playback_report_unavailable'},503);}
});
