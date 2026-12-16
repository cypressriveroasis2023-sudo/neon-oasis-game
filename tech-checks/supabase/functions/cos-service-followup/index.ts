import {createClient} from 'npm:@supabase/supabase-js@2';
const url=Deno.env.get('SUPABASE_URL')||'',service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'',anon=Deno.env.get('SUPABASE_ANON_KEY')||'';
const origins=new Set(['https://cypressriveroasis2023-sudo.github.io','https://cos-vision-integration-preview.pages.dev']);
Deno.serve(async request=>{
 const origin=request.headers.get('origin')||'';
 const headers=new Headers({'content-type':'application/json','cache-control':'no-store','vary':'Origin'});
 if(origins.has(origin)){headers.set('access-control-allow-origin',origin);headers.set('access-control-allow-headers','authorization,content-type');headers.set('access-control-allow-methods','POST,OPTIONS');}
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(request.method!=='POST'||origin&&!origins.has(origin))return reply({error:'Access denied.'},403);
 try {
  const token=(request.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
  if(!token||!url||!service)return reply({error:'COS session unavailable.'},401);
  const db=createClient(url,service,{auth:{persistSession:false}});
  const user=await createClient(url,anon||service,{auth:{persistSession:false}}).auth.getUser(token);
  if(user.error||!user.data.user)return reply({error:'Sign in again.'},401);
  const {data:profile}=await db.from('profiles').select('role,active,archived_at').eq('user_id',user.data.user.id).maybeSingle();
  if(!profile?.active||profile.archived_at||!['owner','it'].includes(profile.role))return reply({error:'Owner or IT access required.'},403);
  const raw=await request.text();if(raw.length>6000)return reply({error:'Request too large.'},400);
  const body=JSON.parse(raw);
  const {data,error}=await db.rpc('cos_service_followup_rpc',{p_actor:user.data.user.id,p_request:body});
  if(error){const allowed=/^(Exact |Field placement |Follow-up |Enter appointment |Appointment time |Invalid follow-up)/.test(error.message);return reply({error:allowed?error.message:'COS could not confirm the follow-up.'},409);}
  return reply(data);
 }catch{return reply({error:'COS could not confirm the follow-up.'},503);}
});
