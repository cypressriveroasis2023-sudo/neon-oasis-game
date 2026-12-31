import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectTechText, smsSegments, textOut, TECH_TEXT_MAX, TECH_TEXT_MAX_SEGMENTS} from '../../supabase/functions/cos-tech-text/smsPolicy.ts';
import {sendTechText, enrollOwnerPhone, ownerCellNumber, readTextPeople} from '../src/techText.ts';

const OWNER = '11111111-1111-4111-8111-111111111111';
const TECH = '22222222-2222-4222-8222-222222222222';
const NAME = 'Synthetic';
const ENV = {
  SUPABASE_URL: 'https://synthetic.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture-service',
  SUPABASE_ANON_KEY: 'fixture-public', DIALPAD_API_KEY: 'fixture-dialpad'
};
globalThis.Deno = {env: {get: name => ENV[name]}};
const {handleTechTextRequest,readAsk,MAX} = await import('../../supabase/functions/cos-tech-text/index.ts');

test('SMS length includes the existing COS prefix and sender without clipping or splitting by COS', () => {
  assert.equal(MAX, TECH_TEXT_MAX);
  assert.equal(MAX, 1500);
  assert.equal(TECH_TEXT_MAX_SEGMENTS, 10);
  const body = 'Please finish ticket 100.\n'.repeat(42).trim();
  assert.ok(body.length > 1000);
  const p = inspectTechText(body, NAME);
  assert.equal(p.ok, true);
  assert.equal(p.message, 'COS: ' + body + ' - ' + NAME);
  assert.equal(p.chars, p.message.length);
  const boundary = 'a'.repeat(MAX - textOut('', NAME).length);
  assert.equal(inspectTechText(boundary, NAME).chars, MAX);
  assert.equal(inspectTechText(boundary, NAME).ok, true);
  assert.equal(inspectTechText(boundary + 'b', NAME).ok, false);
  assert.equal(inspectTechText('\u0000', NAME).ok, false);
});

test('GSM extension characters and Unicode code units account for multipart boundaries', () => {
  assert.deepEqual(smsSegments('a'.repeat(160)), {encoding:'GSM-7',segments:1});
  assert.equal(smsSegments('a'.repeat(161)).segments, 2);
  assert.equal(smsSegments('^'.repeat(80)).segments, 1);
  assert.equal(smsSegments('^'.repeat(81)).segments, 2);
  assert.equal(smsSegments('^'.repeat(761)).segments, 11); // no split of 2-septet entries
  assert.deepEqual(smsSegments('🙂'.repeat(35)), {encoding:'Unicode',segments:1});
  assert.equal(smsSegments('🙂'.repeat(36)).segments, 2);
  assert.equal(smsSegments('🙂'.repeat(311)).segments, 11); // no split of surrogate pairs
  assert.equal(inspectTechText('“'.repeat(600), NAME).ok, true);
  assert.match(inspectTechText('“'.repeat(630), NAME).reason, /more than 10 SMS segments/);
  assert.equal(inspectTechText('a'.repeat(1000), '長い名前').ok, false); // signature determines encoding too
});

test('request parser keeps exact existing recipients-only limits', () => {
  assert.deepEqual(readAsk({action:'send',to:[TECH],text:'x'.repeat(1000)}), {action:'send',to:[TECH],text:'x'.repeat(1000)});
  assert.equal(readAsk({action:'send',to:[TECH],text:'x'.repeat(1501)}), null);
  assert.equal(readAsk({action:'send',to:[TECH,TECH],text:'test'}), null);
  const mixed='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  assert.equal(readAsk({action:'send',to:[mixed,mixed.toUpperCase()],text:'test'}),null);
  assert.equal(readAsk({action:'send',to:['5555555555'],text:'test'}), null);
});

function installFetch({from = NAME, allowed = true, ownerText = false, ownersNeedingPhone = [], claim = {ok:true, id:'fixture-claim', phone:'+12125550101', name:'Tech Fixture', from}, providerStatus=200}={}) {
  const original = globalThis.fetch, calls = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input), body = init?.body ? JSON.parse(init.body) : null;
    calls.push({url,body,headers:init?.headers});
    if (url.endsWith('/auth/v1/user')) return Response.json({id: OWNER});
    if (url.endsWith('/cos_tech_text_people_v1')) return Response.json(allowed ? {me:NAME + ' Owner',ownerText,ownersNeedingPhone,people:[{id:TECH,name:'Tech Fixture'}]} : null);
    if (url.endsWith('/cos_tech_text_enroll_owner_v1')) return Response.json({saved:true,last4:body.p_phone.slice(-4)});
    if (url.endsWith('/cos_tech_text_claim_v1')) return Response.json(claim);
    if (url.endsWith('/cos_tech_text_finish_v1')) return Response.json(null);
    if (url === 'https://dialpad.com/api/v2/sms') return Response.json({}, {status:providerStatus});
    throw new Error('Unmocked network forbidden in this test');
  };
  return {calls, close:()=>{globalThis.fetch=original;}};
}
const ask = (body) => new Request(ENV.SUPABASE_URL+'/functions/v1/cos-tech-text',{method:'POST',headers:{Authorization:'Bearer synthetic-token','Content-Type':'application/json'},body:JSON.stringify(body)});
const sends = calls => calls.filter(c => c.url === 'https://dialpad.com/api/v2/sms');

test('Edge handler sends one long message to the exact authorized recipient through the existing office line and audits lengths only', async () => {
  const mock=installFetch();
  try {
    const body='Please update the notes and photos for this service ticket.\n'.repeat(20).trim();
    const r=await handleTechTextRequest(ask({action:'send',to:[TECH],text:body}));
    assert.equal(r.status,200);
    assert.equal((await r.json()).results[0].sent,true);
    assert.equal(sends(mock.calls).length,1);
    assert.deepEqual(sends(mock.calls)[0].body,{from_number:'+12815177600',to_numbers:['+12125550101'],text:textOut(body,NAME)});
    assert.deepEqual(mock.calls.find(c=>c.url.endsWith('/cos_tech_text_claim_v1')).body,{p_actor:OWNER,p_to:TECH,p_chars:body.length});
    assert.deepEqual(mock.calls.find(c=>c.url.endsWith('/cos_tech_text_finish_v1')).body,{p_id:'fixture-claim',p_status:'sent'});
  } finally { mock.close(); }
});

test('over-limit or unauthorized material never claims or texts anything; exact sender name is rechecked after claim', async () => {
  for(const body of ['x'.repeat(1500), '🙂'.repeat(320)]) {
    const mock=installFetch();
    try {
      const r=await handleTechTextRequest(ask({action:'send',to:[TECH],text:body}));
      assert.equal(r.status,400);
      assert.equal(mock.calls.some(c=>c.url.endsWith('/cos_tech_text_claim_v1')),false);
      assert.equal(sends(mock.calls).length,0);
    } finally {mock.close();}
  }
  const denied=installFetch({allowed:false});
  try {
    const r=await handleTechTextRequest(ask({action:'send',to:[TECH],text:'x'.repeat(999)}));
    assert.equal(r.status,403);
    assert.equal(denied.calls.some(c=>c.url.endsWith('/cos_tech_text_claim_v1')),false);
    assert.equal(sends(denied.calls).length,0);
  } finally {denied.close();}
  const changed=installFetch({from:'新名字'});
  try {
    const r=await handleTechTextRequest(ask({action:'send',to:[TECH],text:'x'.repeat(999)}));
    assert.equal(r.status,200);
    assert.equal((await r.json()).results[0].sent,false);
    assert.equal(sends(changed.calls).length,0);
    assert.equal(changed.calls.find(c=>c.url.endsWith('/cos_tech_text_finish_v1')).body.p_status,'refused_length');
  } finally {changed.close();}
});

test('existing hourly limit refuses send and provider failure is still not retried',async()=>{
  const capped=installFetch({claim:{ok:false,why:'too_many'}});
  try{
    const r=await handleTechTextRequest(ask({action:'send',to:[TECH],text:'x'.repeat(1200)}));
    assert.match((await r.json()).results[0].why,/Too many texts/);
    assert.equal(sends(capped.calls).length,0);
  }finally{capped.close();}
  const failed=installFetch({providerStatus:503});
  try{
    const r=await handleTechTextRequest(ask({action:'send',to:[TECH],text:'x'.repeat(1200)}));
    assert.equal((await r.json()).results[0].sent,false);
    assert.equal(sends(failed.calls).length,1);
  }finally{failed.close();}
});

test('client refuses impossible text even without a UI, and passes an allowed long text intact',async()=>{
  const posts=[];
  const fetcher=async (_,init)=>{posts.push(JSON.parse(init.body));return Response.json({ok:true,results:[{name:'Tech Fixture',sent:true}]});};
  assert.equal((await sendTechText([TECH], '🙂'.repeat(320),fetcher,'synthetic')).ok,false);
  assert.equal(posts.length,0);
  const words='x'.repeat(1250);
  assert.equal((await sendTechText([TECH],words,fetcher,'synthetic')).ok,true);
  assert.deepEqual(posts,[{action:'send',to:[TECH],text:words}]);
});


test('Owner enrollment uses caller JWT, exact listed Owner and a distinct action; does not text',async()=>{
  const pending=[{id:TECH,name:'Owner Fixture'}], phone='+12125550119';
  const mock=installFetch({ownerText:true,ownersNeedingPhone:pending});
  try{
    const r=await handleTechTextRequest(ask({action:'enroll_owner',to:TECH,phone}));
    assert.equal(r.status,200);
    assert.deepEqual(await r.json(),{ok:true,saved:true,last4:'0119'});
    const call=mock.calls.find(c=>c.url.endsWith('/cos_tech_text_enroll_owner_v1'));
    assert.deepEqual(call.body,{p_user:TECH,p_phone:phone});
    assert.equal(call.headers.Authorization,'Bearer synthetic-token');
    assert.equal(call.headers.apikey,ENV.SUPABASE_ANON_KEY);
    assert.equal(mock.calls.some(c=>c.url.endsWith('/cos_tech_text_claim_v1')),false);
    assert.equal(sends(mock.calls).length,0);
  }finally{mock.close();}
  for(const opts of [{ownerText:false,ownersNeedingPhone:pending},{ownerText:true,ownersNeedingPhone:[]}]){
    const denied=installFetch(opts);
    try{
      assert.equal((await handleTechTextRequest(ask({action:'enroll_owner',to:TECH,phone}))).status,403);
      assert.equal(denied.calls.some(c=>c.url.endsWith('/cos_tech_text_enroll_owner_v1')),false);
      assert.equal(sends(denied.calls).length,0);
    }finally{denied.close();}
  }
});

test('Owner rows and enrollment targets never surface in an IT or unupgraded roster response',async()=>{
  const response={ok:true,me:'Fixture IT',ownerText:false,people:[{id:TECH,role:'owner',name:'Other Owner',last4:'0000'}],ownersNeedingPhone:[{id:TECH,name:'Other Owner'}]};
  const p=await readTextPeople(async()=>Response.json(response),'synthetic');
  assert.equal(p.ok,true);
  assert.deepEqual(p.people,[]);
  assert.deepEqual(p.ownersNeedingPhone,[]);
  assert.equal(ownerCellNumber('(212) 555-0119'),'+12125550119');
  const posts=[];
  const r=await enrollOwnerPhone(TECH,'212-555-0119',async(_,init)=>{posts.push(JSON.parse(init.body));return Response.json({ok:true,saved:true,last4:'0119'});},'synthetic');
  assert.deepEqual(r,{ok:true,last4:'0119'});
  assert.deepEqual(posts,[{action:'enroll_owner',to:TECH,phone:'+12125550119'}]);
  assert.equal(ownerCellNumber('call 2125550119'),null);
});
