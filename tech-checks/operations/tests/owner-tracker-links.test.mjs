// James, 15 Dec 2026: Snipers and CAMVs read Unknown because their tracker device can never be associated.
// An Owner-confirmed link for the exact A#, COS unit and checked device lets the completed check count.
import test from 'node:test';import assert from 'node:assert/strict';
import {mhelpFieldHealth} from '../src/mhelpFieldHealth.ts';
import {readOwnerTrackerLinks,attachOwnerTrackerLinks,ownerLinkMatches,OWNER_TRACKER_LINKS_CONTRACT} from '../src/ownerTrackerLinks.ts';
import {fleetDashboardRows} from '../src/fleetDashboardModel.ts';
import {fieldProductFixture} from './fixtures/mhelp-field-health-fixtures.mjs';
// Product 1003 (Spotter 2) stands in for a Sniper: a linked COS unit with no provider association at all.
function trackerUnit(){
 const f=fieldProductFixture();
 f.health.unitIdentities=f.health.unitIdentities.filter(i=>i.unitId!==f.units[2].id);
 f.rows=fleetDashboardRows(f.units,f.health,[],null,f.now);
 const receipt=structuredClone(f.connections);
 Object.assign(receipt.items.find(p=>p.productId==='1003'),{status:'online',checkedAt:f.fresh,resourceId:'545',reason:'Completed service-port checks responded.'});
 return {f,receipt,unitId:f.units[2].id};
}
const links=(...l)=>({contract:OWNER_TRACKER_LINKS_CONTRACT,links:l.map(x=>({confirmedAt:'2026-12-15T21:40:00Z',confirmedBy:'James Martin',...x}))});
test('without a link the tracker unit stays Unknown even with a completed check',()=>{
 const {f,receipt}=trackerUnit();
 assert.ok(!f.rows.find(r=>r.id===f.units[2].id).camera.association);
 const item=mhelpFieldHealth(f.upload,f.roster,f.rows,f.now,receipt).items.find(p=>p.productId==='1003');
 assert.notEqual(item.state,'online');assert.notEqual(item.state,'offline');
});
test('an Owner link for the same unit and the checked device lets the check count',()=>{
 const {f,receipt,unitId}=trackerUnit();
 const linked=attachOwnerTrackerLinks(receipt,readOwnerTrackerLinks(links({productId:'1003',unitId,deviceId:'545'})));
 const item=mhelpFieldHealth(f.upload,f.roster,f.rows,f.now,linked).items.find(p=>p.productId==='1003');
 assert.equal(item.state,'online');assert.match(item.reason,/confirmed by the Owner/);
 const down=structuredClone(linked);Object.assign(down.items.find(p=>p.productId==='1003'),{status:'offline',reason:'No service port answered.'});
 assert.equal(mhelpFieldHealth(f.upload,f.roster,f.rows,f.now,down).items.find(p=>p.productId==='1003').state,'offline');
});
test('a link to another device, another unit or another A# does nothing',()=>{
 const {f,receipt,unitId}=trackerUnit();
 for(const l of [{productId:'1003',unitId,deviceId:'546'},{productId:'1003',unitId:f.units[1].id,deviceId:'545'},{productId:'1001',unitId,deviceId:'545'}]){
  const item=mhelpFieldHealth(f.upload,f.roster,f.rows,f.now,attachOwnerTrackerLinks(receipt,readOwnerTrackerLinks(links(l)))).items.find(p=>p.productId==='1003');
  assert.notEqual(item.state,'online',JSON.stringify(l));
 }
});
test('a link never overrides a unit that already has a provider association',()=>{
 const f=fieldProductFixture(),receipt=structuredClone(f.connections);
 Object.assign(receipt.items.find(p=>p.productId==='1001'),{status:'online',checkedAt:f.fresh,resourceId:'777'});
 const linked=attachOwnerTrackerLinks(receipt,readOwnerTrackerLinks(links({productId:'1001',unitId:f.units[0].id,deviceId:'777'})));
 // Device 777 is not in Helios 1's reviewed association, so the direct check still cannot set its health.
 const item=mhelpFieldHealth(f.upload,f.roster,f.rows,f.now,linked).items.find(p=>p.productId==='1001');
 assert.doesNotMatch(item.reason,/confirmed by the Owner/);
});
test('a malformed or duplicated answer gives no links',()=>{
 const u='9eef7ad6-c0b6-443a-bd09-fced09e39aec';
 assert.deepEqual(readOwnerTrackerLinks(null),[]);
 assert.deepEqual(readOwnerTrackerLinks({contract:'OTHER',links:[]}),[]);
 assert.deepEqual(readOwnerTrackerLinks(links({productId:'0',unitId:u,deviceId:'545'})),[]);
 assert.deepEqual(readOwnerTrackerLinks(links({productId:'1',unitId:u,deviceId:'545'},{productId:'1',unitId:u,deviceId:'546'})),[]);
 assert.equal(readOwnerTrackerLinks(links({productId:'2223245',unitId:u.toUpperCase(),deviceId:'545'}))[0].unitId,u);
 assert.equal(ownerLinkMatches({resourceId:'545',ownerLink:{unitId:u,deviceId:'545'}},u),true);
 assert.equal(ownerLinkMatches({resourceId:null,ownerLink:{unitId:u,deviceId:'545'}},u),false);
});
