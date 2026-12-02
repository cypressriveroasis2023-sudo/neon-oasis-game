import assert from 'node:assert/strict';
import test from 'node:test';
import {setImmediate} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {createOperationsSessionRecovery,ownerSessionFingerprint,guardSessionCallback,SESSION_VERIFICATION_TIMEOUT_MS,SESSION_RECOVERY_RETRY_MS} from '../src/operationsSessionRecovery.ts';
const owner={authorized:true,legacyOwner:true,role:'Owner',name:'Synthetic Owner',productionOwnerUserId:'11111111-1111-4111-8111-111111111111',features:{fleetAccess:true,vrmRead:true,fleetPlacementEdit:true}};
const flush=()=>setImmediate();
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
async function fixture(session=owner, initialMode=''){
 const requests=[],queue=[],states=[];let mode=initialMode;
 const controller=createOperationsSessionRecovery({read:()=>{const request=deferred();requests.push(request);return request.promise;},mode:()=>mode,changed:state=>states.push(state),defer:fn=>queue.push(fn)});
 const initial=controller.check();requests[0].resolve(structuredClone(session));await initial;
 return {controller,requests,queue,states,get state(){return states.at(-1);},set mode(value){mode=value;},run(){queue.splice(0).forEach(fn=>fn());}};
}
for(const reason of ['token-renewed','parent-timeout'])test(reason+' clears all private views before one identity-verified Owner recovery',async()=>{
 const f=await fixture(),before=f.state.generation;
 f.controller.invalidate(reason);assert.equal(f.state.session,null);assert.equal(f.state.checking,true);assert.equal(f.requests.length,1);assert.equal(f.state.generation,before+1);
 f.run();assert.equal(f.requests.length,2);assert.equal(f.state.session,null);
 f.requests[1].resolve({...owner,name:'Updated display name',features:{fleetPlacementEdit:true,vrmRead:true,fleetAccess:true}});await flush();
 assert.equal(f.state.session.name,'Updated display name');assert.equal(f.state.reloadRequired,false);assert.equal(f.state.checking,false);assert.ok(f.state.generation>before);
});
for(const [label,change] of [
 ['different actor',{productionOwnerUserId:'22222222-2222-4222-8222-222222222222'}],
 ['same name without actor',{productionOwnerUserId:null}],['different role',{role:'IT'}],['different legacy scope',{legacyOwner:false}],
 ['authorization revoked',{authorized:false}],['capability downgrade',{features:{...owner.features,vrmRead:false}}],
 ['added capability',{features:{...owner.features,newPermission:true}}],['removed capability',{features:{fleetAccess:true,vrmRead:true}}],
 ['malformed capability',{features:{...owner.features,vrmRead:'true'}}],['missing capability map',{features:null}],
])test('revalidation blocks '+label+' and cannot refill the old view',async()=>{
 const f=await fixture();f.controller.invalidate('token-renewed');f.run();f.requests[1].resolve({...owner,...change});await flush();assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);assert.match(f.state.error,/Reload COS Operations/);f.controller.check();assert.equal(f.requests.length,2);
});
for(const session of [{...owner,legacyOwner:false,role:'IT',productionOwnerUserId:null},{...owner,productionOwnerUserId:undefined},{...owner,features:{}}])test('a session without a complete verified Owner identity never automatically revalidates',async()=>{
 const f=await fixture(session);f.controller.invalidate('token-renewed');f.run();assert.equal(f.requests.length,1);assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);
});
const fleetIt={...owner,legacyOwner:false,role:'IT',productionOwnerUserId:null,productionTechnicianUserId:'33333333-3333-4333-8333-333333333333'};
for(const reason of ['token-renewed','parent-timeout'])test('verified Fleet IT reconnects after '+reason+' only with a fresh exact match',async()=>{
 const f=await fixture(fleetIt,'fleet'); const generation=f.state.generation;
 f.controller.invalidate(reason);assert.equal(f.state.session,null);assert.equal(f.controller.isCurrent(generation),false);
 f.run();assert.equal(f.requests.length,2);assert.equal(f.state.session,null);
 f.requests[1].resolve({...fleetIt,name:'Updated display text'});await flush();
 assert.equal(f.state.session.role,'IT');assert.equal(f.state.reloadRequired,false);assert.equal(f.controller.isCurrent(generation),false);
});
for(const [label,change] of [
 ['another technician',{productionTechnicianUserId:'44444444-4444-4444-8444-444444444444'}],
 ['missing technician identity',{productionTechnicianUserId:null}],
 ['owner identity',{productionOwnerUserId:owner.productionOwnerUserId}],
 ['changed permissions',{features:{...fleetIt.features,fleetPlacementEdit:false}}],
 ['revoked access',{authorized:false}],
])test('verified Fleet IT cannot reconnect with '+label,async()=>{
 const f=await fixture(fleetIt,'fleet'); f.controller.invalidate('token-renewed');f.run();
 f.requests[1].resolve({...fleetIt,...change});await flush();assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);
});
test('IT reconnect is not available in another mode, on a permission denial, or through the Owner quiet path',async()=>{
 for(const [mode,action] of [['production-assignments','token-renewed'],['fleet','authentication-denied'],['fleet','quiet']]){
  const f=await fixture(fleetIt,mode);
  if(action==='quiet') f.controller.quietRefresh(); else f.controller.invalidate(action);
  f.run();assert.equal(f.requests.length,1);assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);
 }
});

test('a TV data denial re-reads the same signed-in session and does not require reload',async()=>{
 const f=await fixture(),generation=f.state.generation;
 f.controller.quietRefresh();assert.equal(f.state.session.productionOwnerUserId,owner.productionOwnerUserId);assert.equal(f.state.reloadRequired,false);assert.equal(f.state.checking,true);
 f.run();assert.equal(f.requests.length,2);f.requests[1].resolve(structuredClone(owner));await flush();
 assert.equal(f.state.reloadRequired,false);assert.equal(f.state.checking,false);assert.equal(f.state.generation,generation);assert.equal(f.state.session.role,'Owner');
});
test('a TV session re-read that is a different actor still requires reload',async()=>{
 const f=await fixture();f.controller.quietRefresh();f.run();f.requests[1].resolve({...owner,productionOwnerUserId:'22222222-2222-4222-8222-222222222222'});await flush();
 assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);
});
test('a superseded TV session re-read checks the actor again and still drops a different actor',async()=>{
 const f=await fixture();f.controller.quietRefresh();f.run();
 f.requests[1].reject(Object.assign(new Error('Your session changed. Reload the shared view.'),{response:{status:409}}));await flush();
 f.run();f.run();assert.equal(f.requests.length,3);assert.equal(f.state.reloadRequired,false);assert.equal(f.state.session.productionOwnerUserId,owner.productionOwnerUserId);
 f.requests[2].resolve({...owner,productionOwnerUserId:'22222222-2222-4222-8222-222222222222'});await flush();
 assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);
});
for(const phase of ['queued','verifying'])test('Owner TV quiet refresh during a '+phase+' token renewal restores the same session',async()=>{
 const f=await fixture(owner,'tv');
 f.controller.invalidate('token-renewed');
 if(phase==='verifying')f.run();
 f.controller.quietRefresh();
 assert.equal(f.state.reloadRequired,false);
 assert.equal(f.state.session,null);
 f.run();
 assert.equal(f.requests.length,2);
 f.requests[1].resolve(structuredClone(owner));await flush();
 assert.equal(f.state.reloadRequired,false);
 assert.equal(f.state.checking,false);
 assert.equal(f.state.session.role,'Owner');
 assert.equal(f.state.session.productionOwnerUserId,owner.productionOwnerUserId);
});
test('Owner TV quiet refresh during a waiting recovery restores the same session',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=await fixture(owner,'tv');
 f.controller.invalidate('token-renewed');f.run();
 f.requests[1].reject(new TypeError('Offline'));await flush();
 assert.equal(f.state.reloadRequired,false);
 f.controller.quietRefresh();
 assert.equal(f.state.reloadRequired,false);
 f.run();
 assert.equal(f.requests.length,3);
 f.requests[2].resolve(structuredClone(owner));await flush();
 assert.equal(f.state.reloadRequired,false);
 assert.equal(f.state.session.role,'Owner');
 assert.equal(f.state.session.productionOwnerUserId,owner.productionOwnerUserId);
 f.controller.stop();
});
for(const phase of ['queued','verifying'])test('quiet refresh during '+phase+' Fleet IT recovery lets that recovery finish',async()=>{
 const f=await fixture(fleetIt,'fleet');
 f.controller.invalidate('token-renewed');
 if(phase==='verifying')f.run();
 f.controller.quietRefresh();
 assert.equal(f.state.reloadRequired,false);
 f.run();
 assert.equal(f.requests.length,2);
 f.requests[1].resolve({...fleetIt,name:'Updated display text'});await flush();
 assert.equal(f.state.reloadRequired,false);
 assert.equal(f.state.session.role,'IT');
 assert.equal(f.state.session.productionTechnicianUserId,fleetIt.productionTechnicianUserId);
});
for(const reason of [undefined,'unknown','authentication-denied','security-hide',{},''])test('hard or unrecognized reason '+JSON.stringify(reason)+' requires reload without another read',async()=>{
 const f=await fixture();f.controller.invalidate(reason);f.run();assert.equal(f.state.reloadRequired,true);assert.equal(f.state.session,null);assert.equal(f.requests.length,1);
});
test('soft bursts coalesce, but a hard queued event dominates every later soft event',async()=>{
 const f=await fixture();f.controller.invalidate('token-renewed');f.controller.invalidate('parent-timeout');assert.equal(f.queue.length,1);f.run();assert.equal(f.requests.length,2);f.requests[1].resolve(owner);await flush();assert.ok(f.state.session);
 f.controller.invalidate('token-renewed');f.controller.invalidate('authentication-denied');f.controller.invalidate('parent-timeout');f.run();assert.equal(f.requests.length,2);assert.equal(f.state.reloadRequired,true);assert.equal(f.state.session,null);
});
for(const reason of ['authentication-denied','security-hide',undefined])test('new '+String(reason)+' during verification fences its late successful response without reentrancy',async()=>{
 const f=await fixture();f.controller.invalidate('token-renewed');f.run();f.controller.invalidate(reason);f.requests[1].resolve(owner);await flush();f.run();assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);assert.equal(f.requests.length,2);
});
test('mode changes before or during revalidation fail closed',async()=>{
 for(const stage of ['before','during']){const f=await fixture();f.controller.invalidate('token-renewed');if(stage==='before')f.mode='fleet';f.run();if(stage==='during'){f.mode='fleet';f.requests[1].resolve(owner);}else assert.equal(f.requests.length,1);await flush();assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);}
});
test('revalidation network failure is terminal and does not retry automatically or replay a write',async()=>{
 const f=await fixture();f.controller.invalidate('parent-timeout');f.run();f.requests[1].reject(new Error('Synthetic unavailable'));await flush();f.run();f.controller.check();assert.equal(f.state.reloadRequired,true);assert.equal(f.requests.length,2);
 const hook=readFileSync(new URL('../src/useOperationsSession.ts',import.meta.url),'utf8');assert.match(hook,/api\.get\('\/api\/session'\)/);assert.doesNotMatch(hook,/api\.post/);
});
test('unmount/logout discards even a successful pending verification',async()=>{
 const f=await fixture();f.controller.invalidate('token-renewed');f.run();f.controller.stop();const count=f.states.length;f.requests[1].resolve(owner);await flush();assert.equal(f.states.length,count);assert.equal(f.state.session,null);
});
test('initial stale authorization is rejected when a security boundary intervenes',async()=>{
 const pending=deferred(),states=[];const controller=createOperationsSessionRecovery({read:()=>pending.promise,mode:()=>'',changed:state=>states.push(state)});const checking=controller.check();controller.invalidate('security-hide');pending.resolve(owner);await checking;assert.equal(states.at(-1).session,null);assert.equal(states.at(-1).reloadRequired,true);
});
test('Owner fingerprint compares every capability while excluding mutable display names',()=>{
 assert.equal(ownerSessionFingerprint(owner,''),ownerSessionFingerprint({...owner,name:'Different name'},''));assert.notEqual(ownerSessionFingerprint(owner,''),ownerSessionFingerprint({...owner,features:{...owner.features,newFalseCapability:false}},''));
});
test('App keys the entire authorized subtree by verified generation and removes private route selections',()=>{
 const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');assert.match(app,/<Fragment key=\{sessionGeneration\}>/);assert.match(app,/setRouteLocation\(\{workspace:active,jobId:'',detail:false\},true\)/);assert.match(app,/history\.replaceState\(null/);assert.match(app,/!reloadRequired&&/);
 const hook=readFileSync(new URL('../src/useOperationsSession.ts',import.meta.url),'utf8');assert.match(hook,/window\.addEventListener\('pagehide', leave\)/);assert.match(hook,/current\.stop\(\)/);
});

test('ordinary legacy navigation hides a healthy session without reauthorizing or changing its actor',async()=>{
 const f=await fixture(),saved=f.state;assert.equal(f.controller.hide(),false);assert.equal(f.state,saved);assert.equal(f.requests.length,1);assert.equal(f.controller.isCurrent(saved.generation),true);
 // A later recovery still requires that original verified Owner, even after healthy hide.
 f.controller.invalidate('token-renewed');f.run();f.requests[1].resolve({...owner,productionOwnerUserId:'22222222-2222-4222-8222-222222222222'});await flush();assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);
});
for(const phase of ['queued','verifying'])test('trusted hide in '+phase+' recovery makes all later results reload-required',async()=>{
 const f=await fixture();f.controller.invalidate('token-renewed');if(phase==='verifying')f.run();assert.equal(f.controller.hide(),true);f.run();if(phase==='verifying')f.requests[1].resolve(owner);await flush();assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,true);assert.equal(f.requests.length,phase==='queued'?1:2);
});
test('retained old toast/navigation callbacks cannot update the shell during or after revalidation',async()=>{
 const f=await fixture(),messages=[],routes=[],oldGeneration=f.state.generation;
 const oldShow=guardSessionCallback(f.controller.isCurrent,oldGeneration,message=>messages.push(message)),oldNavigate=guardSessionCallback(f.controller.isCurrent,oldGeneration,route=>routes.push(route));
 oldShow('Current safe message');oldNavigate('Current route');assert.deepEqual(messages,['Current safe message']);assert.deepEqual(routes,['Current route']);
 f.controller.invalidate('token-renewed');messages.length=0;routes.length=0;oldShow('Late captured private unit');oldNavigate('Late private unit route');assert.deepEqual(messages,[]);assert.deepEqual(routes,[]);
 f.run();f.requests[1].resolve(owner);await flush();oldShow('Old generation after recovery');oldNavigate('Old route after recovery');assert.deepEqual(messages,[]);assert.deepEqual(routes,[]);
 const currentShow=guardSessionCallback(f.controller.isCurrent,f.state.generation,message=>messages.push(message));currentShow('Fresh verified view');assert.deepEqual(messages,['Fresh verified view']);f.controller.stop();currentShow('After logout');assert.deepEqual(messages,['Fresh verified view']);
});
test('every parent callback that private children retain is generation guarded',()=>{
 const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
 for(const callback of ['show','navigate','openUnitHealth','returnToMap','onTvChange'])assert.ok(app.includes('const '+callback+'=useCallback(guardCurrent('),callback);
 for(const removed of ['createTicket','cancelCreateTicket','openJob','selectOverviewJob','openLifecycle','backToOverviewJobs'])assert.equal(app.includes('const '+removed+'=useCallback(guardCurrent('),false,removed);
 assert.match(app,/onSelectUnit=\{guardCurrent\(/);assert.match(app,/registerEquipment=\{guardCurrent\(/);assert.match(app,/onTvChange=\{onTvChange\}/);
});


test('a stalled initial account read leaves verification and supports a fresh manual retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const requests=[],states=[];
 const controller=createOperationsSessionRecovery({read:()=>{const request=deferred();requests.push(request);return request.promise;},mode:()=>'',changed:state=>states.push(state)});
 const initial=controller.check();
 t.mock.timers.tick(SESSION_VERIFICATION_TIMEOUT_MS);await initial;
 assert.equal(states.at(-1).checking,false);assert.equal(states.at(-1).session,null);assert.equal(states.at(-1).reloadRequired,false);assert.match(states.at(-1).error,/verification timed out/);
 const retry=controller.check();assert.equal(requests.length,2);
 requests[0].resolve(owner);await flush();assert.equal(states.at(-1).session,null);assert.equal(states.at(-1).checking,true);
 requests[1].resolve(owner);await retry;assert.equal(states.at(-1).session.authorized,true);assert.equal(states.at(-1).checking,false);controller.stop();
});
test('a stalled recovery stays quarantined until a fresh scheduled read verifies the Owner',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=await fixture();f.controller.invalidate('token-renewed');f.run();
 t.mock.timers.tick(SESSION_VERIFICATION_TIMEOUT_MS);await flush();
 assert.equal(f.state.checking,true);assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,false);
 f.requests[1].resolve(owner);await flush();assert.equal(f.state.session,null);
 t.mock.timers.tick(SESSION_RECOVERY_RETRY_MS);assert.equal(f.requests.length,3);
 f.requests[2].resolve(owner);await flush();assert.ok(f.state.session);f.controller.stop();
});

for (const first of ['parent-timeout','token-renewed']) test(first+' followed by renewal during verification requires a fresh verified read', async()=>{
 const f=await fixture();f.controller.invalidate(first);f.run();
 f.controller.invalidate('token-renewed');assert.equal(f.state.reloadRequired,false);assert.equal(f.state.session,null);
 f.run();assert.equal(f.requests.length,3);
 f.requests[1].resolve({...owner,productionOwnerUserId:'22222222-2222-4222-8222-222222222222'});await flush();assert.equal(f.state.session,null);
 f.requests[2].resolve(owner);await flush();assert.equal(f.state.reloadRequired,false);assert.ok(f.state.session);f.controller.stop();
});
for(const change of [{productionOwnerUserId:'22222222-2222-4222-8222-222222222222'},{features:{...owner.features,vrmRead:false}},{authorized:false}]) test('replacement recovery rejects changed identity or permissions '+JSON.stringify(change),async()=>{
 const f=await fixture();f.controller.invalidate('parent-timeout');f.run();f.controller.invalidate('token-renewed');f.run();
 assert.equal(f.requests.length,3);f.requests[2].resolve({...owner,...change});await flush();assert.equal(f.state.reloadRequired,true);assert.equal(f.state.session,null);f.requests[1].resolve(owner);await flush();assert.equal(f.state.session,null);f.controller.stop();
});
test('replacement verification remains bounded and hard stops dominate',async()=>{
 for(const reason of ['token-renewed','authentication-denied','security-hide']){
  const f=await fixture();f.controller.invalidate('parent-timeout');f.run();f.controller.invalidate('token-renewed');f.run();assert.equal(f.requests.length,3);
  f.controller.invalidate(reason);f.requests[1].resolve(owner);f.requests[2].resolve(owner);await flush();f.run();assert.equal(f.requests.length,3);assert.equal(f.state.reloadRequired,true);assert.equal(f.state.session,null);f.controller.stop();
 }
});
test('obsolete verification cleanup cannot cancel the replacement deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const f=await fixture();f.controller.invalidate('parent-timeout');f.run();f.controller.invalidate('token-renewed');f.run();
 f.requests[1].resolve(owner);await flush();
 t.mock.timers.tick(SESSION_VERIFICATION_TIMEOUT_MS);await flush();
 assert.equal(f.state.reloadRequired,false);assert.equal(f.state.checking,true);assert.equal(f.state.session,null);
 f.requests[2].resolve(owner);await flush();assert.equal(f.state.session,null);f.controller.stop();
});
test('renewal restart cannot accept a changed mode and a later independent renewal still recovers',async()=>{
 const f=await fixture();f.controller.invalidate('parent-timeout');f.run();f.mode='fleet';f.controller.invalidate('token-renewed');f.run();assert.equal(f.state.reloadRequired,true);assert.equal(f.requests.length,2);f.requests[1].resolve(owner);await flush();f.controller.stop();
 const g=await fixture();g.controller.invalidate('parent-timeout');g.run();g.controller.invalidate('token-renewed');g.run();g.requests[1].resolve(owner);g.requests[2].resolve(owner);await flush();
 g.controller.invalidate('token-renewed');g.run();g.requests[3].resolve(owner);await flush();assert.ok(g.state.session);assert.equal(g.state.reloadRequired,false);g.controller.stop();
});

for(const status of [408,429,500,502,503,504])test('temporary session HTTP '+status+' retries only after 30 seconds without exposing private views',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=await fixture();f.controller.invalidate('token-renewed');f.run();
 f.requests[1].reject(Object.assign(new Error('Synthetic transport failure'),{response:{status}}));await flush();
 assert.equal(f.state.session,null);assert.equal(f.state.checking,true);assert.equal(f.state.reloadRequired,false);
 t.mock.timers.tick(SESSION_RECOVERY_RETRY_MS-1);assert.equal(f.requests.length,2);t.mock.timers.tick(1);assert.equal(f.requests.length,3);
 f.requests[2].resolve(owner);await flush();assert.ok(f.state.session);f.controller.stop();
});
test('parent timeout during verification waits before a fresh same-Owner recovery',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=await fixture();f.controller.invalidate('parent-timeout');f.run();f.controller.invalidate('parent-timeout');
 assert.equal(f.state.reloadRequired,false);f.requests[1].resolve(owner);await flush();assert.equal(f.state.session,null);
 t.mock.timers.tick(SESSION_RECOVERY_RETRY_MS);assert.equal(f.requests.length,3);f.requests[2].resolve(owner);await flush();assert.ok(f.state.session);f.controller.stop();
});
for(const event of ['authentication-denied','security-hide','stop','mode'])test(event+' cancels or rejects a delayed recovery',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=await fixture();f.controller.invalidate('token-renewed');f.run();f.requests[1].reject(new TypeError('Synthetic offline'));await flush();
 if(event==='stop')f.controller.stop();else if(event==='mode')f.mode='fleet';else f.controller.invalidate(event);
 t.mock.timers.tick(SESSION_RECOVERY_RETRY_MS*3);await flush();assert.equal(f.requests.length,2);assert.equal(f.state.session,null);if(event!=='stop')assert.equal(f.state.reloadRequired,true);f.controller.stop();
});
for(const status of [400,401,403,404])test('session HTTP '+status+' never schedules recovery',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=await fixture();f.controller.invalidate('token-renewed');f.run();f.requests[1].reject(Object.assign(new Error('Denied'),{response:{status}}));await flush();
 t.mock.timers.tick(SESSION_RECOVERY_RETRY_MS*3);await flush();assert.equal(f.requests.length,2);assert.equal(f.state.reloadRequired,true);assert.equal(f.state.session,null);f.controller.stop();
});
test('extended offline period uses one verification read per retry interval and preserves the original Owner proof',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=await fixture();f.controller.invalidate('token-renewed');f.run();
 for(let index=1;index<=5;index++){
  f.requests[index].reject(new TypeError('Offline'));await flush();assert.equal(f.state.session,null);assert.equal(f.state.reloadRequired,false);
  t.mock.timers.tick(SESSION_RECOVERY_RETRY_MS);assert.equal(f.requests.length,index+2);
 }
 f.requests[6].resolve({...owner,features:{...owner.features,vrmRead:false}});await flush();assert.equal(f.state.reloadRequired,true);assert.equal(f.state.session,null);f.controller.stop();
});

test('the COS Board holds its sign-in through a hiccup without becoming a TV', async () => {
 const hold=await import('../src/tvSessionHold.ts');
 assert.equal(hold.boardSessionHold(),false);
 hold.setBoardSessionHold(true);assert.equal(hold.boardSessionHold(),true);assert.equal(hold.tvSessionHold(),false);
 hold.setBoardSessionHold(false);assert.equal(hold.boardSessionHold(),false);
 const hook=readFileSync(new URL('../src/useOperationsSession.ts',import.meta.url),'utf8');
 assert.match(hook,/if\(\(tvSessionHold\(\)\|\|boardSessionHold\(\)\)&&reason==='authentication-denied'&&path&&path!=='\/api\/session'\)\{\s*current\.quietRefresh\(\);/);
 const landing=readFileSync(new URL('../src/CosBoardLanding.tsx',import.meta.url),'utf8');
 assert.match(landing,/useEffect\(\(\) => \{ setBoardSessionHold\(true\); return \(\) => setBoardSessionHold\(false\); \}, \[\]\);/);
});
