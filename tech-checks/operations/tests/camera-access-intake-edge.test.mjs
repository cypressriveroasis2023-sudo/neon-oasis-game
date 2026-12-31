import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createHandler,readSubmission} from '../../supabase/functions/cos-camera-access-intake/index.ts';
const origin='https://cypressriveroasis2023-sudo.github.io',token='b'.repeat(64),hash=createHash('sha256').update(token).digest('hex'),id='11111111-1111-4111-8111-111111111111';
const request=(p,auth='',o=origin)=>new Request('https://fixture.invalid/edge',{method:'POST',headers:{Origin:o,'Content-Type':'application/json',...(auth?{Authorization:'Bearer '+auth}:{})},body:JSON.stringify(p)});
const body={action:'submit',token,fullName:'Alex Fixture',company:'Sample',site:'Sample Project',email:'alex@example.invalid',mobile:'212-555-0123',alibiStatus:'yes',alibiEmail:'alibi@example.invalid'};
test('strict fields and no credentials accepted',()=>{
 assert.equal(readSubmission({...body,password:'wrong'}),null);
 assert.equal(readSubmission({...body,fullName:''}),null);
 assert.equal(readSubmission({...body,alibiStatus:'maybe'}),null);
 assert.equal(readSubmission({...body,alibiStatus:'yes',alibiEmail:''}),null);
 assert.equal(readSubmission({...body,alibiStatus:'no',alibiEmail:'x@example.invalid'}),null);
 assert.equal(readSubmission({...body,token:'wrong'}),null);
 assert.equal(readSubmission(body).p_mobile,'+12125550123');
 assert.equal(readSubmission({...body,alibiStatus:'no',alibiEmail:''}).p_alibi_email,null);
});
test('opaque capability submits only once; staff routes fail unauthenticated and use verified actor',async()=>{
 const calls=[];let available=true;
 const handle=createHandler({origin,publicPath:'/neon-oasis-game/tech-checks/camera-access-request/',token:()=>token,who:async t=>t==='signed-in'?id:null,
 rpc:async(name,args)=>{
 calls.push({name,args});
 if(name.endsWith('_check_v1'))return available&&args.p_hash===hash;
 if(name.endsWith('_submit_v1')){const yes=available&&args.p_hash===hash;available=false;return yes;}
 if(name.endsWith('_create_v1'))return {id,expiresAt:'2027-01-02T00:00:00Z'};
 if(name.endsWith('_list_v1'))return [];
 return false;
 }});
 assert.equal((await handle(request({action:'list'}))).status,401);
 assert.equal((await handle(request({action:'list'},'fake'))).status,401);
 assert.equal(calls.length,0);
 assert.equal((await handle(request({action:'check',token},'','https://other.invalid'))).status,403);
 assert.equal(calls.length,0);
 const check=await handle(request({action:'check',token}));assert.equal(check.status,200);assert.equal(check.headers.get('Cache-Control'),'no-store');
 assert.deepEqual(await check.json(),{ok:true});
 assert.equal(calls.at(-1).args.p_hash,hash);assert.ok(!JSON.stringify(calls).includes(token));
 assert.equal((await handle(request({...body,password:'wrong'}))).status,400);
 assert.equal((await handle(request(body))).status,200);
 assert.equal((await handle(request(body))).status,409);
 assert.equal((await handle(request({action:'check',token}))).status,409);
 assert.ok(!JSON.stringify(calls).includes(token));
 const r=await handle(request({action:'create',kind:'test',productId:null,customer:null,address:null},'signed-in'));
 assert.equal(r.status,200);const json=await r.json();
 assert.ok(json.sms.endsWith('Welcome to Cameras Onsite!'));assert.ok(json.sms.length<320);
 assert.equal(json.link,origin+'/neon-oasis-game/tech-checks/camera-access-request/#'+token);
 assert.equal(calls.at(-1).args.p_actor,id);assert.equal(calls.at(-1).args.p_hash,hash);
 assert.equal((await handle(request({action:'list',actor:'fake'},'signed-in'))).status,400);
 const over=await handle(request({action:'submit',token,fullName:'x'.repeat(9000)}));assert.equal(over.status,400);
});
