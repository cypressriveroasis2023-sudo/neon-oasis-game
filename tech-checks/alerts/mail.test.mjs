import test from 'node:test';
import assert from 'node:assert/strict';
import {handler} from '../supabase/functions/cos-alert-mail/handler.mjs';
import {day, IT} from '../supabase/functions/cos-alert-mail/mail.mjs';

const origin = 'https://cypressriveroasis2023-sudo.github.io';
const base = 'https://goqrnolcvqnirjmzaeyk.supabase.co';
const actor = '11111111-1111-4111-a111-111111111111';
const primary = 'office@example.org';
const keyholder = 'guard@example.org';
const thread = 'fixture-thread';
const fromMime = payload => Buffer.from(payload.raw, 'base64url').toString();
const review = ({product, incident, review}) => ({product, incident, review});

// No HTTP requests leave this process. SQL locking and assignment checks are tested
// separately. These fakes model their success, stale-read and duplicate responses.
function fixture() {
  const unit = {
    product:'12345', unit_label:'Ranger 001', customer:'Example LLC', site:'123 Main St, Houston TX 77001',
    incident:'outage-a', as_of:'2026-12-15T04:00:00Z', started:true, checked:'2026-12-16T05:45:00Z',
    warning:'sent', // Test-watch "sent" must never establish a customer follow-up.
  };
  const item = {
    productId:unit.product, label:unit.unit_label, customerId:'c1', customer:unit.customer,
    street:'123 Main St', city:'Houston', zip:'77001', emails:[primary], openTicket:false,
  };
  const env = {
    SUPABASE_URL:base, SUPABASE_SERVICE_ROLE_KEY:'fixture', TECHCHECK_GOOGLE_CLIENT_ID:'test-client',
    TECHCHECK_GOOGLE_CLIENT_SECRET:'test-only', TECHCHECK_GOOGLE_REFRESH_TOKEN:'fixture-refresh',
  };
  const f = {
    unit, item, now:'2026-12-16T05:59:00Z', profile:{user_id:actor,role:'it',active:true,archived_at:null},
    queue:{rows:[unit],mode:'dry_run',history:[]}, roster:{fresh:true,items:[item]},
    state:{keyholder:'',revision:null,last:null,pending:null}, claims:[], finishes:[], emails:[],
    identity:{email:'it@camerasonsite.com',email_verified:true}, alias:null,
    scope:'https://www.googleapis.com/auth/gmail.send', allow:true,
    deliver:()=>Response.json({id:'message',threadId:thread}),
  };
  const mock = async (url, init) => {
    const path = new URL(url).pathname;
    const body = typeof init.body==='string' ? JSON.parse(init.body) : init.body;
    const ok = value=>Response.json(value);
    switch(path) {
      case '/auth/v1/user': return ok({id:actor});
      case '/rest/v1/profiles': return ok([f.profile]);
      case '/rest/v1/rpc/cos_alert_queue_v1': return ok(f.queue);
      case '/rest/v1/rpc/cos_vendor_log_secret_v1': return ok('fixture-secret');
      case '/functions/v1/cos-alert-recipients':
        assert.deepEqual(body.ids,[unit.product]);
        assert.equal(init.headers['x-camera-cron-secret'],'fixture-secret');
        return ok(f.roster);
      case '/rest/v1/rpc/cos_alert_state_v1':
        return ok(body.p_keys.map(key=>({...key,...f.state})));
      case '/rest/v1/rpc/cos_alert_claim_v1': {
        const {p} = body;
        f.claims.push(p);
        if (!f.allow) return ok(false);
        if (p.action==='save') Object.assign(f.state,{keyholder:p.keyholder,revision:'new'});
        else f.state.pending='sending';
        return ok(true);
      }
      case '/rest/v1/rpc/cos_alert_finish_v1': {
        f.finishes.push(body);
        const sent = f.claims.at(-1);
        f.state.pending=body.p_state==='unknown'?'unknown':null;
        if(body.p_state==='sent') f.state.last={
          id:sent.id,finished_at:f.now,thread_id:body.p_thread,subject:sent.envelope.subject,
        };
        return ok(true);
      }
      case '/token':
        f.grant=Object.fromEntries(body);
        return ok({access_token:'fixture-token',scope:f.scope});
      case '/v1/userinfo': return ok(f.identity);
      case '/gmail/v1/users/me/settings/sendAs/it%40camerasonsite.com': return ok(f.alias);
      case '/gmail/v1/users/me/messages/send':
        assert.equal(init.headers.Authorization,'Bearer fixture-token');
        f.emails.push(body);
        return f.deliver();
      default: throw new Error('Unexpected request '+path);
    }
  };
  const handle=handler(name=>env[name],mock,()=>new Date(f.now));
  f.call=async (data,headers={})=>{
    const response=await handle(new Request(base+'/functions/v1/cos-alert-mail',{
      method:'POST',headers:{Origin:origin,Authorization:'Bearer fixture',...headers},body:JSON.stringify(data),
    }));
    return {status:response.status,...await response.json()};
  };
  f.first=async ()=>{
    const list=await f.call({action:'list'});
    assert.equal(list.status,200,list.error);
    assert.equal(list.alerts.length,1);
    return list.alerts[0];
  };
  f.send=(a,fields={})=>f.call({action:'send',...review(a),confirm:true,force:false,...fields});
  f.save=(a,value)=>f.call({action:'save',...review(a),keyholder:value});
  return f;
}

test('only active COS Owner or IT sessions at the supported origin can read',async ()=>{
  const f=fixture(), list={action:'list'};
  assert.equal((await f.call(list,{Origin:'https://example.org'})).status,403);
  assert.equal((await f.call(list,{Authorization:''})).status,401);
  for(const overrides of [{role:'service'},{active:false},{archived_at:f.now},{user_id:'other'}]){
    const original=f.profile;
    f.profile={...original,...overrides};
    assert.equal((await f.call(list)).status,403);
    f.profile=original;
  }
  f.profile.role='owner';
  assert.equal((await f.call(list)).status,200);
  assert.equal(f.claims.length,0);
});

test('test-watch history is ignored, preview uses the offline date in Central time, delivery requires confirmation',async ()=>{
  const f=fixture(), a=await f.first();
  assert.equal(a.previous,null);
  assert.match(a.envelope.body,/December 14, 2026/);
  assert.match(a.envelope.body,/power/i);
  assert.match(a.envelope.body,/approve a service call/i);
  assert.equal((await f.send(a,{confirm:false})).status,409);
  assert.equal((await f.send(a,{force:true})).status,409);
  assert.equal(f.emails.length,0);
  assert.equal(f.claims.length,0);
});

test('saving a contract address changes the preview, invalidates the old draft and sends only the reviewed recipients',async ()=>{
  const f=fixture(), a=await f.first();
  for(const invalid of ['bad',IT,'a@example.org\r\nBcc: bad@example.org']) {
    assert.equal((await f.save(a,invalid)).status,400);
  }
  const {alert}=await f.save(a,'  GUARD@EXAMPLE.ORG ');
  assert.equal(alert.keyholder,keyholder);
  assert.deepEqual(alert.envelope.cc,[keyholder]);
  assert.deepEqual((await f.first()).envelope,alert.envelope);
  assert.equal(f.emails.length,0);
  assert.equal((await f.send(a)).status,409);
  const result=await f.send(alert,{to:['unauthorized@example.org'],subject:'changed'});
  assert.equal(result.sent,true);
  const raw=fromMime(f.emails[0]);
  assert.match(raw,/From: Cameras Onsite IT <IT@camerasonsite\.com>\r\nReply-To: IT@camerasonsite\.com/);
  assert.ok(raw.includes('To: '+primary+'\r\nCc: '+keyholder+'\r\n'));
  assert.doesNotMatch(raw,/unauthorized|In-Reply-To:/);
  assert.equal(Buffer.from(raw.split('\r\n\r\n')[1],'base64').toString().replaceAll('\r\n','\n'),alert.envelope.body);
  assert.equal(f.finishes[0].p_id,result.id);
  assert.equal(f.finishes[0].p_state,'sent');
  assert.equal((await f.send(alert)).status,409);
  assert.equal(f.emails.length,1);
});

test('deduplicates contact addresses and allows a verified keyholder as sole recipient',async ()=>{
  const f=fixture();
  f.item.emails=[primary,primary.toUpperCase(),IT];
  f.state.keyholder=primary;
  let a=await f.first();
  assert.deepEqual(a.envelope.to,[primary]);
  assert.deepEqual(a.envelope.cc,[]);
  f.item.emails=[];
  f.state.keyholder='';
  a=await f.first();
  assert.equal((await f.send(a)).status,409);
  assert.deepEqual((await f.save(a,keyholder)).alert.envelope.to,[keyholder]);
});

test('AT&T uses only its designated address and holds if unavailable',async ()=>{
  const f=fixture();
  f.item.customer=f.unit.customer='AT&T Central';
  f.state.keyholder=keyholder;
  let a=await f.first();
  assert.ok(a.hold);
  assert.equal((await f.save(a,keyholder)).status,409);
  f.unit.att='designated@example.org';
  a=await f.first();
  assert.deepEqual(a.envelope.to,[f.unit.att]);
  assert.deepEqual(a.envelope.cc,[]);
});

test('fresh matching product, customer and site are required on every send',async ()=>{
  for(const change of [
    f=>f.queue.rows=[], f=>f.unit.incident='outage-b', f=>f.item.productId='12346',
    f=>f.item.street='999 Other St', f=>f.item.customerId='different', f=>f.item.emails=[keyholder],
    f=>f.roster.items.push(f.item), f=>f.roster.fresh=false, f=>f.queue.mode='live',
  ]){
    const f=fixture(), a=await f.first();
    change(f);
    assert.ok((await f.send(a)).status>=400);
    assert.equal(f.claims.length,0);
    assert.equal(f.emails.length,0);
  }
});

test('service ticket review is required and an existing call does not request duplicate approval',async ()=>{
  const f=fixture();
  f.item.openTicket=true;
  const a=await f.first();
  assert.ok(a.warning);
  assert.doesNotMatch(a.envelope.body,/approve a service call/i);
  assert.equal((await f.send(a)).status,409);
  assert.equal((await f.send(a,{reviewedTicket:true})).sent,true);
});

test('same-day override is explicit, next-day follow-up threads to the last successful email',async ()=>{
  const f=fixture();
  f.state.keyholder=keyholder;
  const a=await f.first(), initial=await f.send(a);
  const early=await f.first();
  assert.equal(early.sameDay,true);
  assert.equal((await f.send(early)).status,409);
  const forced=await f.send(early,{force:true});
  assert.ok(forced.sent);
  assert.equal(f.claims[1].previous,initial.id);
  assert.equal(f.claims[1].force,true);
  f.now='2026-12-16T06:01:00Z'; // Two minutes later, past midnight in Chicago.
  const next=await f.first();
  assert.equal(next.sameDay,false);
  assert.match(next.envelope.body,/December 15, 2026/);
  assert.equal(next.envelope.subject,a.envelope.subject);
  assert.equal((await f.send(next)).sent,true);
  assert.equal(f.emails[2].threadId,thread);
  const raw=fromMime(f.emails[2]);
  for(const field of ['In-Reply-To','References']) assert.ok(raw.includes(field+': <cos-alert-'+forced.id+'@camerasonsite.com>'));
  assert.ok(raw.includes('Cc: '+keyholder));
  assert.equal(day('2026-07-02T05:00:00Z'),'2026-07-02');
  assert.equal(day('2026-07-02T04:59:00Z'),'2026-07-01');
});

test('unverified, unrelated or insufficient Gmail grants never reach a send reservation',async ()=>{
  for(const change of [
    f=>f.identity.email_verified=false, f=>f.identity.email='person@example.org',
    f=>f.scope='openid email', f=>f.identity.email='owner@camerasonsite.com',
    f=>{f.identity.email='owner@camerasonsite.com';f.alias={verificationStatus:'pending',sendAsEmail:IT};},
  ]) {
    const f=fixture();
    change(f);
    assert.equal((await f.send(await f.first())).status,422);
    assert.equal(f.claims.length,0);
    assert.equal(f.emails.length,0);
  }
});

test('verified IT alias or single-use Google authorization can authorize IT mail',async ()=>{
  const f=fixture();
  f.identity.email='user@camerasonsite.com';
  f.alias={verificationStatus:'accepted',sendAsEmail:IT};
  assert.equal((await f.call({action:'mailbox'})).connected,true);
  assert.equal(f.grant.grant_type,'refresh_token');
  assert.equal(f.emails.length,0);
  assert.equal((await f.send(await f.first(),{code:'one-use'})).sent,true);
  assert.equal(f.grant.grant_type,'authorization_code');
  assert.equal(f.grant.redirect_uri,origin);
  assert.ok(!('refresh_token' in f.grant));
});

test('losing a concurrent send reservation prevents the provider call',async ()=>{
  const f=fixture();
  f.allow=false;
  assert.equal((await f.send(await f.first())).status,409);
  assert.equal(f.emails.length,0);
  assert.equal(f.finishes.length,0);
});

test('a lost provider reply stays on hold and cannot be retried by force',async ()=>{
  const f=fixture();
  f.deliver=()=>{throw new Error('timeout');};
  const a=await f.first();
  assert.equal((await f.send(a)).status,502);
  assert.equal(f.finishes[0].p_state,'unknown');
  const held=await f.first();
  assert.ok(held.hold);
  assert.equal((await f.send(held)).status,409);
  assert.equal((await f.send(held,{force:true})).status,409);
  assert.equal(f.emails.length,1);
});

test('Gmail refusal records failure without advancing the follow-up date',async ()=>{
  const f=fixture();
  f.deliver=()=>Response.json({error:'invalid'},{status:400});
  assert.equal((await f.send(await f.first())).status,422);
  assert.equal(f.finishes[0].p_state,'failed');
  assert.equal((await f.first()).previous,null);
});

test('a company sign-in must prove its IT group alias even with permission to inspect settings', async ()=>{
  const f=fixture();
  f.identity.email='technician@camerasonsite.com';
  f.scope+=' https://www.googleapis.com/auth/gmail.settings.basic';
  const alert=await f.first();
  await f.send(alert,{code:'unverified'});
  assert.equal(f.claims.length,0);
  assert.equal(f.emails.length,0);
  f.alias={verificationStatus:'accepted',sendAsEmail:IT};
  assert.equal((await f.send(alert,{code:'verified'})).sent,true);
  assert.equal(f.emails.length,1);
});
