import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseRouterDetails} from '../src/routerDetails.ts';
import {routerCoverage,coverageCounts,coverageMatches} from '../src/routerCoverage.ts';
import {fieldChecks} from '../src/routerCheck.ts';

const now=Date.parse('2026-12-15T14:37:00-06:00'), at=new Date(now-15000).toISOString();
const inventory=(checks={},more={})=>({productId:'100',unit:'UNIT 001',label:'Unit 001',issue:'Check this link',placement:'FIELD',checks,...more});
const router=(more={})=>({unit:'UNIT 001', serial:'RF1098765',status:'online',at,...more});
const read=(inventory,routers=[])=>parseRouterDetails({inventory,routers,units:[],unmatched:[]});
const one=(item,routers=[])=>fieldChecks(read([item],routers),now)[0];

test('documented no-feed records and confirmed alternate providers remain visible and out of review',()=>{
  const details=read([
    inventory({provider:'Stand',category:'Wall-E'},{unit:undefined}),
    inventory({provider:'Witness'},{productId:'1713914',unit:undefined}),
    inventory({provider:'Reconeyez',category:'Recon II',cameras:4},{productId:'102'}),
    inventory({provider:'MoFi'},{productId:'103',unit:'UNIT 004'}),
    inventory({},{productId:'104',unit:'UNIT 005'}),
    inventory({},{productId:'105',unit:'UNIT 006',issue:undefined}),
  ],[router({unit:'UNIT 006'})]);
  const rows=routerCoverage([],new Map(),details,now);
  assert.deepEqual(coverageCounts(rows),{field:6,external:4,unknown:1,review:1,online:1,offline:0,in_shop:0,unassigned:0});
  assert.equal(rows.filter(r=>coverageMatches(r,'needs_link','')).length,1);
  assert.equal(rows.filter(r=>coverageMatches(r,'external','')).length,4);
  assert.equal(rows.filter(r=>coverageMatches(r,'unknown','')).length,1);
  assert.equal(fieldChecks(details,now).filter(r=>r.kind==='external').length,4);
});
test('a hold, a live router or an unverified source cannot be hidden as a provider exception',()=>{
  const checks={provider:'Reconeyez',category:'Recon II',cameras:3};
  assert.notEqual(one(inventory(checks),[router()]).kind,'external');
  for(const change of [{cameras:0},{category:'Spotter'},{provider:'Unknown'},{hold:'it'},{reportedBy:'OTHER'}]){
    assert.notEqual(one(inventory({...checks,...change})).kind,'external');
  }
  assert.notEqual(one(inventory({provider:'Witness'},{unit:undefined})).kind,'external');
});
test('crossed IPs show both serial endings, shared IPs have their own repair, no false match on a duplicate',()=>{
  const a=router({linkDoubt:'UNIT 002'}), b=router({unit:'UNIT 002',serial:'RF1001234',linkDoubt:'UNIT 001'});
  const res=one(inventory({reportedBy:'UNIT 002'}),[a,b]);
  assert.match(res.title,/Crossed IPs with UNIT 002/);
  assert.match(res.evidence,/98765.*01234/);
  assert.match(one(inventory({sharedWith:'UNIT 002'}),[router()]).step,/Correct IP/);
  assert.equal(one(inventory({},{issue:undefined}),[router(),router({unit:'UNIT 002'})]).kind,'review');
});
test('every held reason has a next step, name confirmations distinguish a missing camera link',()=>{
  for(const [hold,kind] of Object.entries({name:'name',identity:'installation',owner:'installation',installation:'installation',it:'held',oldSerial:'held'})){
    const res=one(inventory({hold,ipAgrees:true,cameras:3,site:'Site'}),[router()]);
    assert.equal(res.kind,kind);assert.ok(res.step.length>24);
  }
  assert.match(one(inventory({hold:'name'},{unit:undefined})).step,/still needs an A#/);
  assert.match(one(inventory({hold:'name',cameras:0})).step,/active camera/);
});
test('age, missing A#, missing serial and fresh offline are independent conditions',()=>{
  const clean=inventory({},{issue:undefined});
  assert.equal(one(clean, [router({at:new Date(now+1).toISOString()})]).kind,'reading');
  assert.equal(one(clean, [router({at:new Date(now-76*60000).toISOString()})]).kind,'reading');
  assert.equal(one(clean).kind,'serial');
  assert.equal(one({...clean,unit:undefined},[router()]).kind,'product');
  assert.equal(one(clean,[router({status:'offline'})]).title,'Linked but offline');
  assert.equal(one(inventory({cameraId:'1&action=edit'})).item.checks.cameraId,undefined);
});
test('only a current reading on a verified field link can light up the status panel',()=>{
  const clean=inventory({},{issue:undefined});
  assert.deepEqual(one(clean,[router()]).reading,{status:'online',at});
  assert.deepEqual(one(clean,[router({status:'offline'})]).reading,{status:'offline',at});
  for (const row of [one(clean),one(inventory({hold:'it'}),[router()]),one(clean,[router({linkDoubt:'OTHER'})]),
    one(clean,[router({at:new Date(now-76*60000).toISOString()})]),one(clean,[router({at:new Date(now+1).toISOString()})]),
    one(clean,[router({status:'unknown'})]),one(inventory({provider:'MoFi'})),one(clean,[router(),router()])]) {
    assert.equal(row.reading,undefined);
  }
});
