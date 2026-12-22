// Exercise the authenticated HTTP handler with fake Auth, PostgREST, Storage and
// Google Drive. No device or real account can be contacted during this test.
import { issue, digest, attachmentName, readReceipt } from './receipt.ts';

const actor='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002';
const caseId='00000000-0000-4000-8000-000000000003';
const secret='test-only-service', begin=1700000100;
const file=new Blob(['exact video bytes'],{type:'video/mp4'});
const sha=await digest(await file.arrayBuffer());
const meta={user:actor,unit:'UNIT',camera:'Unit / Cam 1',cameraId:9,sourceId:9,begin,seconds:30,requestedSeconds:30,bytes:file.size};
const token=(await issue(secret,meta,file))!;
const receipt=(await readReceipt(secret,token,actor))!;
const name=attachmentName(receipt);
const path=caseId+'/desk-attachments/'+name;
const env={SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:secret,SUPABASE_ANON_KEY:'fake-anon',
  TECHCHECK_GOOGLE_CLIENT_ID:'fake',TECHCHECK_GOOGLE_CLIENT_SECRET:'fake',TECHCHECK_GOOGLE_REFRESH_TOKEN:'fake'};
const eq=(a:unknown,b:unknown)=>{if(a!==b)throw Error('Expected '+JSON.stringify(b)+'; got '+JSON.stringify(a));};
Deno.test('HTTP handler authenticates role, verifies bytes, and never pulls the camera to save or attach',async()=>{
  const originalFetch=globalThis.fetch,originalServe=Deno.serve;
  let handler:((req:Request)=>Response|Promise<Response>)|undefined;
  let role='owner',user=actor,matching=true,stored=false,driveStored=false,audit=false;
  let writes=0,uploads=0,driveWrites=0,historyWrites=0;
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,Deno.env.get(k)]));
  for(const [k,v] of Object.entries(env))Deno.env.set(k,v);
  const json=(v:unknown,status=200)=>Response.json(v,{status});
  const work=()=>({id:caseId,title:'Test case',status:'ready',work:{begin,end:begin+60,cameras:[{id:matching?9:10,unit:'UNIT'}]}});
  try {
    Deno.serve=((f:typeof handler)=>{handler=f;return {} as Deno.HttpServer;}) as typeof Deno.serve;
    globalThis.fetch=async(input,init)=>{
      const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url);
      const method=init?.method??'GET';
      if(url.hostname==='fixture.invalid'){
        if(url.pathname==='/auth/v1/user')return json({id:user,email:'fixture@example.invalid'});
        if(url.pathname==='/rest/v1/profiles')return json([{user_id:user,active:true,role,archived_at:null}]);
        if(url.pathname==='/rest/v1/cos_investigator_owner')return json({user_id:actor});
        if(url.pathname==='/rest/v1/cos_investigations')return json(url.searchParams.has('id')?work():[work()]);
        if(url.pathname==='/rest/v1/incident_review_clips'){
          if(method==='POST'){historyWrites++;audit=true;return new Response(null,{status:201});}
          return json(audit?[{id:1}]:[]);
        }
        if(url.pathname.endsWith('/object/list/cos-investigations'))return json(stored?[{name}]:[]);
        if(url.pathname.endsWith('/object/sign/cos-investigations'))return json([{path,signedURL:'/object/sign/cos-investigations/'+path+'?token=fixture'}]);
        if(url.pathname.includes('/object/cos-investigations/') && method==='POST'){
          uploads++;if(stored)return json({message:'Already exists'},409);
          const body=init?.body;
          // storage-js uses multipart FormData for Blob uploads.
          const actual=body instanceof FormData?[...body.values()].find(v=>v instanceof Blob):body;
          if(!(actual instanceof Blob))throw Error('No file in storage upload');
          eq(await digest(await actual.arrayBuffer()),sha);
          stored=true;writes++;return json({Key:'cos-investigations/'+path});
        }
        if(url.pathname.includes('/object/')&&url.pathname.endsWith('/'+path)&&method==='GET')return new Response(file);
      }
      if(url.hostname==='oauth2.googleapis.com')return json({access_token:'fake'});
      if(url.hostname==='www.googleapis.com'){
        if(url.pathname==='/drive/v3/files'){
          const q=url.searchParams.get('q')||'';
          if(q.includes('cosExact'))return json({files:driveStored?[{id:'file',size:String(file.size),sha256Checksum:sha,webViewLink:'https://drive.google.com/file/d/file/view'}]:[]});
          return json({files:[{id:q.includes('footage-root')?'root':'folder'}]});
        }
        if(url.pathname==='/upload/drive/v3/files'){
          const body=init?.body;if(!(body instanceof Blob))throw Error('No multipart file');
          const text=await body.text();if(!text.includes('exact video bytes'))throw Error('Different bytes');
          driveWrites++;driveStored=true;return json({id:'file',size:String(file.size),sha256Checksum:sha,webViewLink:'https://drive.google.com/file/d/file/view'});
        }
      }
      throw Error('Unexpected HTTP target '+url.hostname+url.pathname);
    };
    await import('./index.ts');
    if(!handler)throw Error('HTTP handler unavailable');
    const post=(body:unknown,auth=true)=>handler!(new Request('https://fixture.invalid/desk',{method:'POST',headers:{'Content-Type':'application/json',...(auth?{Authorization:'Bearer fixture'}:{})},body:JSON.stringify(body)}));
    const upload=(action:string,blob:Blob=file,t=token)=>handler!(new Request('https://fixture.invalid/desk?deskFile='+action,{method:'POST',headers:{Authorization:'Bearer fixture','Content-Type':'video/mp4','x-cos-receipt':t,'x-cos-case':caseId,'x-cos-label':'test only'},body:blob}));
    eq((await post({action:'file-cases',receipt:token},false)).status,401);
    role='it';eq((await post({action:'file-cases',receipt:token})).status,403);eq((await upload('attach')).status,403);
    role='owner';user=other;eq((await upload('keep')).status,400);user=actor;
    eq((await upload('keep',new Blob(['modified bytes!!!'],{type:'video/mp4'}))).status,400);
    eq(driveWrites,0);eq(writes,0);
    const list=await post({action:'file-cases',receipt:token});eq(list.status,200);eq((await list.json()).cases[0].id,caseId);
    matching=false;eq((await upload('attach')).status,409);matching=true;
    eq((await upload('attach')).status,200);eq(writes,1);
    eq((await upload('attach')).status,200);eq(writes,1);eq(uploads,2);
    const attached=await post({action:'case-attachments',id:caseId});eq(attached.status,200);eq((await attached.json()).attachments[0].sha,sha);
    eq((await upload('keep')).status,200);eq((await upload('keep')).status,200);
    eq(driveWrites,1);eq(historyWrites,1);
  } finally {
    Deno.serve=originalServe;globalThis.fetch=originalFetch;
    for(const [k,v] of Object.entries(previous))if(v===undefined)Deno.env.delete(k);else Deno.env.set(k,v);
  }
});
