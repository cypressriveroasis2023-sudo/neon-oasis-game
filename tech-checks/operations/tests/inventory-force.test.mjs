import test from 'node:test';
import assert from 'node:assert/strict';
import {forceInventory, verifyInventory, inventoryReview} from '../src/inventoryCheck.ts';
import {inventoryProof} from '../../supabase/functions/cos-fix-list/inventoryProof.ts';
import {boardMhelp} from '../src/cosBoard/boardData.ts';

const now=Date.now(), before=now-60000, iso=n=>new Date(n).toISOString();
const records=['FIELD','SHOP'].map((placement,i)=>({productId:String(i+1),recordId:'mhelp_product:'+(i+1),
  placement,unitNumber:'Example '+i,category:i?'Stand':'Spotter',uploadLifecycle:'UNFLAGGED',customer:'Example',
  sourceAddress:{street:'14  Example Rd',city:'Austin',state:'TX',zip:'00000'}}));
const upload={contract:'COS_MHELP_UPLOAD_INVENTORY_V1',source:'mhelpdesk_api',sourceSha256:'d'.repeat(64),
  countBasis:'mhelp_product_records_not_unique_physical_units',receivedAt:iso(before),lastApiReadAt:iso(now),records,
  summary:{totalRecords:2,fieldRecords:1,shopRecords:1,unflaggedFieldRecords:1,missingRecords:0,doNotUseRecords:0}};
const list=records.map(r=>({...r,lifecycle:r.uploadLifecycle,sourceAddress:'14 Example Rd, Austin, TX, 00000'})).reverse();
const receipt={contract:'COS_INVENTORY_CHECK_V1',sourceSha256:upload.sourceSha256,checkedAt:iso(now),...await inventoryProof(list,'source')};

test('checks the fresh read even when mHelp returned identical equipment, preserving Shop support',async()=>{
  assert.equal((await verifyInventory(receipt,before,upload,now)).total,2);
  assert.equal(boardMhelp(upload).shopSupport[0].id,'2');
  assert.equal(boardMhelp(upload).recs.length,1);
  assert.equal(await verifyInventory(receipt,before,{...upload,lastApiReadAt:iso(now-1)},now),null);
  await assert.rejects(verifyInventory({...receipt,checkedAt:iso(before)},before,upload,now));
});
test('refuses mismatched keys, fields, stale reports, partial and duplicate lists',async()=>{
  for(const diff of [{sourceSha256:'a'.repeat(64)},{source:'file'},{records:[]},{records:[records[0],records[0]]},
    ...[{customer:'New site'},{sourceAddress:{}},{unitNumber:'Other'},{productId:'3',recordId:'mhelp_product:3'},
    {category:'Other'},{placement:'SHOP'},{uploadLifecycle:'MISSING'}].map(patch=>({records:[{...records[0],...patch},records[1]]}))])
    await assert.rejects(verifyInventory(receipt,before,{...upload,...diff},now));
  await assert.rejects(inventoryProof([list[0],list[0]],'source'));
  await assert.rejects(verifyInventory(receipt,before,upload,now+700000));
});
test('unlinked stock stays separate from flagged links and alias conflicts',()=>{
  assert.equal(inventoryReview({binding:{state:'unlinked',reason:'no_reviewed_inventory_binding'}}),'');
  for(const binding of [{state:'held'},{state:'unlinked',reason:'api_equipment_label_changed'},{placementHeld:true}])
    assert.ok(inventoryReview({binding}));
});
test('a pending board read retries once without a second sync, and times out on cached results',async()=>{
  let calls=0,reads=0,ticks=0,active=true;
  const old={...upload,lastApiReadAt:iso(before)};
  const io={current:()=>active,now:()=>now,request:async()=>{calls++;return receipt;},rebuild:async()=>{reads++;},
    say:()=>{},wait:async()=>{ticks++;},read:()=>ticks>45?upload:old};
  assert.equal((await forceInventory(io)).field,1);
  assert.equal(calls,1);assert.equal(reads,2);
  await assert.rejects(forceInventory({...io,read:()=>old}),/did not reach/);
  await assert.rejects(forceInventory({...io,read:()=>old,request:async()=>{active=false;return receipt;}}),/account/);
  assert.equal(reads,4);
});
