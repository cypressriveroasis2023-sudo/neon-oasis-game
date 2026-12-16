import {match,prepare,message,valid} from './mail.mjs';
import {client,itAuth,deliver} from './google.mjs';

const BASE='https://goqrnolcvqnirjmzaeyk.supabase.co';
const ROSTER='https://tughscoxralhofrckvxy.supabase.co/functions/v1/cos-alert-recipients';
const ORIGIN='https://cypressriveroasis2023-sudo.github.io';
const changed='The unit, recipients or mail history changed. Refresh Alerts and review again.';
const uncertain='Delivery is unconfirmed. Check Sent mail before trying again.';
const noMailbox='Google has not verified IT@camerasonsite.com as a sender. Use a company Google account with IT verified under Send mail as. Nothing was sent.';

export function handler(env,request=fetch,clock=()=>new Date()) {
  const service=env('SUPABASE_SERVICE_ROLE_KEY');
  async function read(url,headers,values) {
    const r=await request(url,{method:values?'POST':'GET',headers:{...headers,'Content-Type':'application/json'},
      body:values?JSON.stringify(values):undefined,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
    if(!r.ok) {await r.body?.cancel();throw new Error('Read failed');}
    return r.json();
  }
  const rpc=(name,body={})=>read(BASE+'/rest/v1/rpc/'+name,{apikey:service,Authorization:'Bearer '+service},body);
  return async req=>{
    const origin=req.headers.get('Origin');
    const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',
      'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization,content-type',
      'Access-Control-Allow-Methods':'POST,OPTIONS'};
    const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
    const fail=(error,status=409)=>reply({error},status);
    if(origin!==ORIGIN) return fail('Use the COS board.',403);
    if(req.method==='OPTIONS') return new Response(null,{headers,status:204});
    if(req.method!=='POST')return fail('Use POST.',405);
    if(!service || env('SUPABASE_URL')!==BASE) return fail('Mail unavailable.',503);
    const Authorization=req.headers.get('Authorization');
    if(!/^Bearer [^\s]{1,8192}$/.test(Authorization||''))return fail('Sign in to COS.',401);
    let reserved=false;
    try{
      const raw=await req.text();
      const b=raw.length<8192?JSON.parse(raw):null;
      if(!['list','mailbox','save','send'].includes(b?.action))return fail('Unknown action.',400);
      const user=await read(BASE+'/auth/v1/user',{apikey:env('SUPABASE_ANON_KEY')||service,Authorization}).catch(()=>null);
      if(!user?.id || !/^[0-9a-f-]{36}$/i.test(user.id))return fail('Sign in to COS.',401);
      const who=await read(BASE+'/rest/v1/profiles?select=user_id,role,active,archived_at&user_id=eq.'+user.id,
        {apikey:service,Authorization:'Bearer '+service});
      if(who.length!==1||who[0].user_id!==user.id||!['owner','it'].includes(who[0].role)||who[0].active!==true||who[0].archived_at)
        return fail('Owner or IT access required.',403);
      if(b.action==='mailbox'){
        const connected=!!await itAuth(env,null,origin,request).catch(()=>null);
        return reply({connected,client:connected?'':client(env)});
      }
      const q=await rpc('cos_alert_queue_v1',{p_actor:user.id});
      if(q.mode!=='dry_run')return fail('The automatic email setting changed. Check delivery mode before sending manually.');
      const list=b.action==='list';
      const rows=list?q.rows:q.rows.filter(d=>d.product===b.product);
      if(!rows.length) return list?reply({alerts:[],history:q.history,held:[]}):fail(changed);
      const secret=await rpc('cos_vendor_log_secret_v1');
      if(!secret)throw new Error('Missing server connection');
      const source=await read(ROSTER,{'x-camera-cron-secret':secret},{ids:rows.map(r=>r.product)});
      if(source.fresh!==true)return fail('mHelp is out of date. Refresh when the next inventory check finishes.',503);
      const matches=await Promise.all(rows.map(d=>match(d,source.items)));
      const held=rows.filter((_,i)=>!matches[i]).map(d=>d.unit_label);
      const ready=matches.filter(Boolean);
      const states=await rpc('cos_alert_state_v1',{p_keys:ready.map(({assignment,incident})=>({assignment,incident}))});
      const now=clock();
      const state=r=>states.find(s=>s.assignment===r.assignment);
      const alerts=await Promise.all(ready.map(r=>prepare(r,state(r),now)));
      if(list)return reply({alerts,history:q.history,held});
      const row=ready[0], a=alerts[0];
      if(ready.length!==1 || b.incident!==a.incident || b.review!==a.review) return fail(changed);
      const base={action:b.action,assignment:row.assignment,incident:a.incident,episode:row.episode,
        actor:user.id,product:a.product,revision:a.revision,previous:a.previous};
      if(b.action==='save'){
        if(row.restricted || typeof b.keyholder!=='string') return fail('Use the designated contact for this site.');
        const keyholder=b.keyholder.trim().toLowerCase();
        if(keyholder && !valid(keyholder))return fail('Enter one valid contract email address.',400);
        if(!await rpc('cos_alert_claim_v1',{p:{...base,keyholder}}))return fail(changed);
        const [saved]=await rpc('cos_alert_state_v1',{p_keys:[{assignment:row.assignment,incident:a.incident}]});
        if(saved.keyholder!==keyholder)return fail(changed);
        return reply({alert:await prepare(row,saved,clock())});
      }
      if(a.hold || !a.envelope.to.length || b.confirm!==true || b.force!==a.sameDay ||
        (a.warning&&b.reviewedTicket!==true))return fail(a.hold||'Check the recipients, service ticket and timing before sending.');
      const code=typeof b.code==='string'&&b.code.length<=4096?b.code:null;
      const auth=await itAuth(env,code,origin,request).catch(()=>null);
      if(!auth)return fail(noMailbox,422);
      const id=crypto.randomUUID();
      const payload=message(a.envelope,id,state(row).last);
      if(!await rpc('cos_alert_claim_v1',{p:{...base,id,force:a.sameDay,envelope:a.envelope}}))return fail(changed);
      reserved=true;
      const delivery=await deliver(auth,payload,request);
      const finished=await rpc('cos_alert_finish_v1',{p_id:id,p_state:delivery.state,p_gmail:delivery.gmail||null,p_thread:delivery.thread||null});
      if(!finished||delivery.state==='unknown')return fail(uncertain,502);
      if(delivery.state!=='sent')return fail('Gmail rejected this message. Check the IT mailbox and recipients.',422);
      return reply({sent:true,id});
    } catch {return fail(reserved?uncertain:'COS could not verify the latest information. Refresh Alerts.',503);}
  };
}
