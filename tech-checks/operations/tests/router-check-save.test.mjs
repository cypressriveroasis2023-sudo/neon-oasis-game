import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRouterDetails, ROUTER_DETAIL_FRESH_MS} from '../src/routerDetails.ts';
import {saveRouterCheck, validateRouterSave} from '../src/routerCheckSave.ts';

const serial = 'RF111222', productId = '1234', unit = 'HELIOS 015';
const nameAction = {type:'name'}, serialAction = {type:'serial', serial:'  rf111222  '}, productAction = {...serialAction,type:'product'};
const now = Date.now(), at = new Date(now - 20000).toISOString();
const item = {label:'Helios 015', placement:'FIELD', productId};
const router = {unit, serial, status:'online', at, productEntry:true, ip:'192.0.2.1', ipFrom:'inhand'};
const hold = {productId, unitNumber:item.label, placement:'FIELD', customer:'Test site', category:'Helios'};
const name = {inventory:[{...item,unit,issue:'Name changed',checks:{hold:'name',site:'Test site',category:'Helios'}}],routers:[],units:[],unmatched:[]};
const missing = {inventory:[{...item,unit,issue:'No InHand serial linked.',checks:{serialEntry:true}}],routers:[],units:[unit],unmatched:[{serial,name:'Field unit',online:true,at}]};
const product = {inventory:[{...item,issue:'No camera unit linked.',checks:{allowProduct:true}}],routers:[router],units:[],unmatched:[]};
const done = {inventory:[{...item,unit}],routers:[{...router,productEntry:false}],units:[],unmatched:[]};
function allowed(raw, action, nowAt = now) {
  const d = parseRouterDetails(raw);
  return validateRouterSave(d.inventory[0], d, action, nowAt).allowed;
}

test('Check & Fix only permits exact name holds on a field item with no conflicting evidence', () => {
  assert.equal(allowed(name,nameAction), true);
  for (const changes of [{placement:'SHOP'},...['owner','identity','oldSerial','installation','it','review'].map(hold=>({checks:{hold}})),
    {checks:{hold:'name',reportedBy:'OTHER'}},{checks:{hold:'name',sharedWith:'OTHER'}},{checks:{hold:'name',provider:'MoFi'}}])
    assert.equal(allowed({...name,inventory:[{...name.inventory[0],...changes}]},nameAction), false);
  assert.equal(allowed({...name,routers:[{...router,linkDoubt:'Unit 2'}]},nameAction),false);
});

test('Check & Fix requires a unique unassigned online serial in a fresh InHand reading', () => {
  assert.equal(allowed(missing,serialAction), true);
  for (const candidate of ['RF111','RF1112','', 'RF1112223']) assert.equal(allowed(missing,{type:'serial',serial:candidate}), false);
  for (const changes of [{online:false},{name:'IR302 Broken'},{name:'Test spare'},{name:'bad'},{model:'MoFi'},{at:'invalid'},
    {at:new Date(now+1).toISOString()},{at:new Date(now-ROUTER_DETAIL_FRESH_MS-1).toISOString()}])
    assert.equal(allowed({...missing,unmatched:[{...missing.unmatched[0],...changes}]},serialAction),false);
  for (const patch of [{units:[]},{routers:[router]},{routers:[{...router,unit:'OTHER'}]},{unmatched:[...missing.unmatched,...missing.unmatched]}])
    assert.equal(allowed({...missing,...patch},serialAction),false);
  assert.equal(allowed({...missing,inventory:[{...missing.inventory[0],checks:{serialEntry:true,hold:'name'}}]},serialAction),false);
});

test('Check & Fix requires the exact entered serial, unique matching label, fresh online reading and both server flags to attach an A#', () => {
  assert.equal(allowed(product,productAction),true);
  assert.equal(allowed(product,{...productAction,serial:'RF999888'}),false);
  assert.equal(allowed({...product,routers:[{...router,unit:'Helios    015'}]},productAction),true);
  for (const changes of [{unit:'HELIOS015'}, {productEntry:false}, {productEntry:'true'}, {status:'offline'}, {linkDoubt:'OTHER'}, {model:'Cradlepoint'}])
    assert.equal(allowed({...product,routers:[{...router,...changes}]},productAction),false);
  const row = product.inventory[0];
  for (const patch of [{inventory:[{...row,checks:{allowProduct:false}}]},{inventory:[{...row,checks:{allowProduct:true,hold:'owner'}}]},
      {inventory:[row,{...item,productId:'111'}]},{inventory:[row,{...item,productId:'111',unit,label:'Other'}]},
      {routers:[router,{...router,unit:'OTHER'}]},{routers:[router,{...router,serial:'RF222333'}]},{unmatched:missing.unmatched}])
    assert.equal(allowed({...product,...patch},productAction),false);
  assert.equal(allowed(product,productAction,now+ROUTER_DETAIL_FRESH_MS),false);
});

// Synthetic parent bridge and remote replies. No request can leave this process.
function fixture(t, initial, {before = initial, after = done, holds=[hold], changeToken=false, fail=false, wrongEcho=false}={}) {
  const d = parseRouterDetails(initial), calls = [], listeners = new Set();
  let reads=0, tokens=0;
  const parent = {postMessage:({requestId})=>{
    tokens++;
    const accessToken = changeToken && tokens>1 ? 'another-session' : 'test-session';
    for (const f of [...listeners]) f({origin:location.origin,source:parent,data:{type:'COS_OPERATIONS_TOKEN_RESPONSE',requestId,accessToken,role:'owner'}});
  }};
  globalThis.location = {origin:'https://fixture.example',search:''};
  globalThis.window = {parent,setTimeout,clearTimeout,addEventListener:(_,f)=>listeners.add(f),removeEventListener:(_,f)=>listeners.delete(f)};
  t.after(()=>{delete globalThis.window; delete globalThis.location;});
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const body = JSON.parse(init.body);
    calls.push(body);
    assert.equal(init.headers.Authorization,'Bearer test-session');
    assert.equal(init.cache,'no-store');
    if (url.endsWith('/cos-router-details') && body.action==='read') return Response.json(reads++ ? after : before);
    if (url.endsWith('/cos-fix-list') && body.action==='read') return Response.json({contract:'COS_FIX_LIST_V1',mhelpHolds:holds});
    if (fail) throw Error('Lost reply');
    if (body.action==='release') return Response.json({contract:'COS_FIX_HOLD_RELEASED_V1',productId});
    if (body.action==='link') return Response.json({ok:true,unit,serial});
    if (body.path==='/api/unit-camera-status/link-a') return Response.json({linked:{unit:wrongEcho?'OTHER':unit,productId}});
    throw Error('Unexpected request');
  });
  return {calls,save:(act,current=()=>true)=>saveRouterCheck(d.inventory[0],d,act,current)};
}

test('Name confirmation releases the exact eligible hold once and waits if mHelp has not refreshed',async t=>{
  const {calls,save} = fixture(t,name,{after:name});
  const result = await save(nameAction);
  assert.match(result.message,/Waiting/);
  assert.deepEqual(calls,[{action:'read'},{action:'read'},{action:'release',productId,unitNumber:item.label},{action:'read'}]);
});

test('Name confirmation checks the customer, field placement, label and unique hold just before release',async t=>{
  const holds = [hold];
  const {calls,save} = fixture(t,name,{holds});
  for (const patch of [{customer:'Other'},{placement:'SHOP'},{unitNumber:'Other'},{category:'Other'}]) {
    holds[0]={...hold,...patch};
    await assert.rejects(save(nameAction),/exact match/);
  }
  holds.splice(0,1,hold,hold);
  await assert.rejects(save(nameAction),/exact match/);
  assert.equal(calls.every(c=>c.action==='read'),true);
});

test('Serial save posts one installed serial and verifies the returned inventory before confirming',async t=>{
  const {calls,save}=fixture(t,missing);
  const submitted = save(serialAction);
  await assert.rejects(save(serialAction),/in progress/);
  const result=await submitted;
  assert.equal(result.confirmed,true);
  assert.deepEqual(calls,[{action:'read'},{action:'link',unit,serial},{action:'read'}]);
  assert.match(result.message,/confirmed/);
  assert.equal(result.updated.inventory[0].unit,unit);
});

test('Product save uses the existing audited link endpoint only after checking the exact serial',async t=>{
  const {calls,save}=fixture(t,product);
  const result=await save(productAction);
  assert.deepEqual(calls,[{action:'read'},{path:'/api/unit-camera-status/link-a',method:'POST',body:{unitKey:unit,productId}},{action:'read'}]);
  assert.match(result.message,/confirmed/);
});
test('A wrong product save receipt never counts as success',async t=>{
  const {save}=fixture(t,product,{wrongEcho:true});
  const result=await save(productAction);
  assert.equal(result.confirmed,false);
  assert.match(result.message,/could not confirm/);
});
test('An old serial readback never counts as success',async t=>{
  const {save}=fixture(t,missing,{after:missing});
  assert.match((await save(serialAction)).message,/could not confirm/);
});
test('A lost reply triggers readback only and no write retry',async t=>{
  const {save,calls}=fixture(t,missing,{fail:true});
  const result=await save(serialAction);
  assert.equal(result.confirmed,false);
  assert.match(result.message,/could not confirm/);
  assert.deepEqual(calls.map(c=>c.action),['read','link','read']);
});
test('A change in the selected record prevents the save',async t=>{
  const {save,calls}=fixture(t,missing,{before:done});
  await assert.rejects(save(serialAction),/record changed/);
  assert.deepEqual(calls,[{action:'read'}]);
});
test('Session changes or a closed card prevent submission of an old selection',async t=>{
  const {save,calls}=fixture(t,missing,{changeToken:true});
  await assert.rejects(save(serialAction,()=>false),/record changed/);
  await assert.rejects(save(serialAction),/session changed/);
  assert.deepEqual(calls,[{action:'read'}]);
});
test('A changed saved serial invalidates a name confirmation before any release',async t=>{
  const {save,calls}=fixture(t,name,{before:{...name,routers:[router]}});
  await assert.rejects(save(nameAction),/record changed/);
  assert.equal(calls.every(c=>c.action==='read'),true);
});
test('A confirmed name release only reports clearance after the inventory drops the name hold',async t=>{
  const {save,calls}=fixture(t,name);
  const result=await save(nameAction);
  assert.match(result.message,/Name hold cleared/);
  assert.equal(calls.filter(c=>c.action==='release').length,1);
});
