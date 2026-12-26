// Provider selection is server-side only. Never accept a model, URL or key from the browser.
export const GROQ_VISION='qwen/qwen3.8-27b';
const OPENAI_MODELS=['gpt-5.6-terra','gpt-5.6-sol','gpt-5.6-luna'];
type GetEnv=(name:string)=>string|undefined;
// This limit is global across Owner and IT Ask Vision calls, not a dollar cap.
export const MAX_PAID_DAILY_CALLS=24;
export const MAX_PAID_CALLS_PER_TURN=4;
export const MAX_PAID_TEXT_BYTES=32768;
export function paidDailyCalls(env:GetEnv){
  const v=env('COS_ASK_VISION_PAID_DAILY_CALLS')||'';
  return /^[1-9][0-9]?$/.test(v)&&Number(v)<=MAX_PAID_DAILY_CALLS?Number(v):0;
}
function groqConfig(env:GetEnv){
  const key=env('GROQ_API_KEY')||'';
  const models=[env('COS_ASK_VISION_MODEL'),'openai/gpt-oss-120b','openai/gpt-oss-20b'].filter((m,i,a)=>!!m&&a.indexOf(m)===i) as string[];
  return {provider:'groq',endpoint:'https://api.groq.com/openai/v1/chat/completions',key,models:key?models:[],imageModels:key&&env('COS_ASK_VISION_GROQ_IMAGES')==='true'?[GROQ_VISION]:[],paidDailyCalls:0};
}
function openAIConfig(env:GetEnv,hybrid=false){
  const model=env('COS_ASK_VISION_OPENAI_MODEL')||OPENAI_MODELS[0];
  // No paid request is possible without explicit opt-in, a valid model, AND a hard call allowance.
  const daily=paidDailyCalls(env);
  const key=env('COS_ASK_VISION_PAID_ENABLED')==='true'&&daily>0&&OPENAI_MODELS.includes(model)&&(!hybrid||model==='gpt-5.6-terra')?env('OPENAI_API_KEY')||'':'';
  return {provider:'openai',endpoint:'https://api.openai.com/v1/chat/completions',key,models:key?[model]:[],imageModels:key?[model]:[],paidDailyCalls:daily};
}
export function modelConfig(env:GetEnv){
  const mode=env('COS_ASK_VISION_PROVIDER')||'groq';
  const free=groqConfig(env),paid=openAIConfig(env,mode==='hybrid');
  const active=mode==='openai'?paid:mode==='groq'||mode==='hybrid'?free:{...free,provider:mode,key:'',models:[],imageModels:[]};
  return {...active,mode,paid,paidImages:mode==='hybrid'&&env('COS_ASK_VISION_HYBRID_IMAGES')==='true',paidAdvanced:mode==='hybrid'&&env('COS_ASK_VISION_HYBRID_ADVANCED')==='true'};
}
// A deliberately typed command at the very start of the submitted question is the only text
// trigger for advanced inference. Never interpret tool output, history or words in a question
// as a request for a paid model. Images may select a separately owner-enabled paid route.
export function isAdvancedPrompt(prompt:string){return /^\/advanced[ \t]+\S/.test(prompt);}
export function selectTurnConfig(config:ReturnType<typeof modelConfig>,hasImage:boolean,prompt:string){
  if(config.mode!=='hybrid'){
    if(config.mode!=='openai'&&isAdvancedPrompt(prompt))return {...config.paid,key:'',models:[],imageModels:[],route:'advanced'};
    return config;
  }
  if(isAdvancedPrompt(prompt)){
    if(config.paidAdvanced&&(!hasImage||config.paidImages))return {...config.paid,route:'advanced'};
    return {...config.paid,key:'',models:[],imageModels:[],route:'advanced'};
  }
  if(hasImage&&config.paidImages)return {...config.paid,route:'image'};
  return config;
}
// One image is already validated by userContent. Count UTF-8 bytes of the entire text request
// (history, instructions, tools, and tool outputs); never clip evidence and pretend it was read.
export function checkPaidRequest(body:any){
  let imageCount=0;
  const json=JSON.stringify(body,(key,value)=>{
    if(key==='image_url'&&value&&typeof value.url==='string'){
      imageCount++;
      if(value.url.length>2800000||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value.url))throw Error('IMAGE_INVALID');
      return {url:'[bounded image]'};
    }
    return value;
  });
  if(imageCount>1||new TextEncoder().encode(json).length>MAX_PAID_TEXT_BYTES)throw Error('PAID_INPUT_LIMIT');
}
export function modelCandidates(config:Pick<ReturnType<typeof modelConfig>,'models'|'imageModels'>,hasImage:boolean){
  return hasImage?config.imageModels:config.models;
}
export function userContent(prompt:string,image:string|null){
  if(!image)return prompt;
  if(image.length>2800000||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))throw Error('IMAGE_INVALID');
  return [{type:'text',text:prompt},{type:'image_url',image_url:{url:image}}];
}
export function requestBody(provider:string,model:string,messages:any[],tools:any[],final:boolean){
  const body:any={model,messages:final?[...messages,{role:'system',content:'No more lookups. Answer the question now from the tool results above, in the short phone format.'}]:messages};
  if(provider==='openai')Object.assign(body,{store:false,max_completion_tokens:900,reasoning_effort:'none'});
  else if(model===GROQ_VISION)Object.assign(body,{max_completion_tokens:1800,reasoning_effort:'none',temperature:0.7});
  else Object.assign(body,{temperature:0.2,max_tokens:1800});
  if(!final){body.tools=tools;body.tool_choice='auto';}
  return body;
}
export function tokenUsage(value:any){
  const result:Record<string,number>={};
  for(const key of ['prompt_tokens','completion_tokens','total_tokens']){
    const n=value?.[key];if(typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)result[key]=n;
  }
  return result;
}

// The time-limited credit pilot is a non-secret operational setting, not an auth
// mechanism. Its one read-only database row is inaccessible to browser roles.
// Existing explicit environment settings always take precedence; a missing,
// malformed, disabled or expired row never enables the credited route.
export const CREDIT_PILOT_END='2027-01-02T00:00:00.000Z';
const pilotFlags:Record<string,string>={
  COS_ASK_VISION_PROVIDER:'hybrid',
  COS_ASK_VISION_PAID_ENABLED:'true',
  COS_ASK_VISION_OPENAI_MODEL:'gpt-5.6-terra',
  COS_ASK_VISION_PAID_DAILY_CALLS:'6',
  COS_ASK_VISION_HYBRID_IMAGES:'true',
  COS_ASK_VISION_HYBRID_ADVANCED:'true'
};
export function hasExplicitProviderConfig(env:GetEnv){
  return Object.keys(pilotFlags).some(name=>env(name)!==undefined);
}
export function creditPilotConfig(env:GetEnv,row:unknown,now=Date.now()){
  if(hasExplicitProviderConfig(env))return modelConfig(env);
  const p=row as {enabled?:unknown;expires_at?:unknown}|null;
  const expiry=typeof p?.expires_at==='string'?Date.parse(p.expires_at):NaN;
  if(p?.enabled!==true||!Number.isFinite(expiry)||!Number.isFinite(now)||expiry<=now||expiry>Date.parse(CREDIT_PILOT_END))return modelConfig(env);
  return modelConfig(name=>pilotFlags[name]??env(name));
}
