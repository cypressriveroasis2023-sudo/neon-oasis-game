// deno-lint-ignore-file no-explicit-any
import {createClient} from 'npm:@supabase/supabase-js@2.120.1';
// While cos_ai_switch 'ask_vision' is on, send Ask Vision's chat calls to Claude. Any problem = the previous provider.
const GROQ='https://api.groq.com/openai/v1/chat/completions';
const CLAUDE='https://api.anthropic.com/v1/chat/completions';
const DAILY_CAP=100;
// The Board can show a router-only outage as Unknown, so keep those apart from the down count.
const COUNT_NOTE='Counting rule for board_status results: an item with status down AND router_check.router_says offline rests on the router report, and the COS Board may show it as Unknown. Do not include those in the headline down count. Headline: board_counts.down minus the number of such items, as "N down". Then list those units separately under "Router offline, Board may show Unknown - check these". Never drop them.';
const realFetch=globalThis.fetch.bind(globalThis);
const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
async function claudeAllowed(){
  try{
    const {data,error}=await db.from('cos_ai_switch').select('enabled').eq('feature','ask_vision').maybeSingle();
    if(error||data?.enabled!==true)return false;
    const day=new Date().toISOString().slice(0,10)+'T00:00:00Z';
    const used=await db.from('cos_ask_vision_events').select('turn_id',{count:'exact',head:true}).eq('kind','model_request').like('detail->>returnedModel','claude%').gte('created_at',day);
    return !used.error&&used.count!==null&&used.count<DAILY_CAP;
  }catch{return false;}
}
globalThis.fetch=async(input:any,init?:any)=>{
  const key=Deno.env.get('ANTHROPIC_API_KEY');
  if(input===GROQ&&key&&typeof init?.body==='string'&&await claudeAllowed()){
    try{
      const {model:_m,temperature:_t,reasoning_effort:_r,max_tokens:_x,max_completion_tokens:_y,...rest}=JSON.parse(init.body);
      const messages=[...rest.messages,{role:'system',content:COUNT_NOTE}];
      const res=await realFetch(CLAUDE,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({...rest,messages,model:'claude-sonnet-5-6',max_completion_tokens:4000}),signal:AbortSignal.timeout(60000)});
      if(res.ok)return res;
      console.error('claude status',res.status);
      await res.body?.cancel().catch(()=>{});
    }catch(e){console.error('claude failed',e instanceof Error?e.name:'error');}
  }
  return realFetch(input,init);
};
