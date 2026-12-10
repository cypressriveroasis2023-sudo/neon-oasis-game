import test from 'node:test';
import assert from 'node:assert/strict';
import {workProductId,workLabel,workDateLabel,workUpdates} from '../src/unitWorkUpdates.ts';
import {parseUnitWorkUpdate} from '../../supabase/functions/cos-operations-pages/unitWorkUpdates.ts';
import {fleetRouteAllowed} from '../../supabase/functions/cos-operations-pages/fleetAccess.ts';
const input={requestId:'12345678-1234-1234-1234-123456789abc',productId:'2223456',kind:'pickup',status:'planned',workDate:'2026-12-14',note:'  Job #23033  '};
test('only exact non-fuzzy Product ID agreement maps a camera card',()=>{
 assert.equal(workProductId('2223456',2223456,false),'2223456');
 assert.equal(workProductId('2223456','2223457',false),null);
 assert.equal(workProductId('2223456','2223456',true),null);
 assert.equal(workProductId(null,'2223456',false),null);
 assert.equal(workProductId('Spotter 312','Spotter 312',false),null);
});
test('Each explicit work choice is accepted without treating draft email as sent',()=>{
 for (const kind of ['pickup','delivery','service','customer_email']) {
  const status=kind==='customer_email'?'done':'planned';
  assert.deepEqual(parseUnitWorkUpdate({...input,kind,status}),{...input,kind,status,note:'Job #23033'});
 }
 assert.equal(parseUnitWorkUpdate({...input,kind:'customer_email'}),null);
});
test('Rejects ambiguous, invented or oversized values',()=>{
 for (const patch of [{productId:'A#2223456'},{workDate:'2026-02-30'},{note:'a'.repeat(301)},
  {kind:'offline'},{actorId:'impersonated'},{requestId:'not-a-uuid'}, {note:'x\nforged line'}]) {
  assert.equal(parseUnitWorkUpdate({...input,...patch}),null);
 }
});
test('Stored card work is distinct from camera health and uses the chosen date',()=>{
 const row={...input,id:input.requestId,actor:'Tester',recordedAt:'2026-12-09T22:20:00Z'};
 assert.equal(workLabel(row),'Pickup planned');
 assert.equal(workLabel({...row,status:'done'}),'Pickup done');
 assert.equal(workLabel({...row,kind:'customer_email',status:'done'}),'Customer emailed');
 assert.equal(workDateLabel(row.workDate),'Dec 14, 2026');
 assert.deepEqual(workUpdates({contract:'COS_UNIT_WORK_UPDATES_V1',rows:[row]}),[row]);
 assert.throws(()=>workUpdates({rows:[]}));
});
test('Verified IT allowlist adds only the exact work-log route',()=>{
 assert.equal(fleetRouteAllowed('GET','/api/unit-work-updates'),true);
 assert.equal(fleetRouteAllowed('POST','/api/unit-work-updates'),true);
 assert.equal(fleetRouteAllowed('POST','/api/unit-work-updates/delete'),false);
 assert.equal(fleetRouteAllowed('DELETE','/api/unit-work-updates'),false);
});
