// Provider selection is server-side only. Never accept a model, URL or key from the browser.
export const GROQ_VISION='qwen/qwen3.8-27b';
const OPENAI_MODELS=['gpt-5.6-terra','gpt-5.6-sol','gpt-5.6-luna'];
type GetEnv=(name:string)=>string|undefined;
export function modelConfig(env:GetEnv){
  const provider=env('COS_ASK_VISION_PROVIDER')||'groq';
  if(provider==='openai'){
    const model=env('COS_ASK_VISION_OPENAI_MODEL')||OPENAI_MODELS[0];
    // No paid request is possible without a deliberate server-side opt-in AND a valid model.
    const key=env('COS_ASK_VISION_PAID_ENABLED')==='true'&&OPENAI_MODELS.includes(model)?env('OPENAI_API_KEY')||'':'';
    return {provider,endpoint:'https://api.openai.com/v1/chat/completions',key,models:key?[model]:[],imageModels:key?[model]:[]};
  }
  const key=provider==='groq'?env('GROQ_API_KEY')||'':'';
  const models=[env('COS_ASK_VISION_MODEL'),'openai/gpt-oss-120b','openai/gpt-oss-20b'].filter((m,i,a)=>!!m&&a.indexOf(m)===i) as string[];
  return {provider,endpoint:'https://api.groq.com/openai/v1/chat/completions',key,models:key?models:[],imageModels:key&&env('COS_ASK_VISION_GROQ_IMAGES')==='true'?[GROQ_VISION]:[]};
}
export function modelCandidates(config:ReturnType<typeof modelConfig>,hasImage:boolean){
  return hasImage?config.imageModels:config.models;
}
export function userContent(prompt:string,image:string|null){
  if(!image)return prompt;
  if(image.length>2800000||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))throw Error('IMAGE_INVALID');
  return [{type:'text',text:prompt},{type:'image_url',image_url:{url:image}}];
}
export function requestBody(provider:string,model:string,messages:any[],tools:any[],final:boolean){
  const body:any={model,messages:final?[...messages,{role:'system',content:'No more lookups. Answer the question now from the tool results above, in the short phone format.'}]:messages};
  if(provider==='openai')Object.assign(body,{store:false,max_completion_tokens:1800,reasoning_effort:'none'});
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
