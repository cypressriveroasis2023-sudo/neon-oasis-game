// James, 15 Dec 2026: Recons read Unknown on COS. A Reconeyez detector reports only when it has an event, so
// its reading stays current for six hours; every other provider reading keeps the 20-minute window.
import test from 'node:test';import assert from 'node:assert/strict';
import {currentCameraStatus,providerState,cameraState,providerFresh} from '../src/cameraEvidence.ts';
const now=Date.parse('2026-12-15T21:27:00Z');
const detector=(observedAt,status='online',source='Reconeyez')=>({id:'672',name:'CAM 1: CB43',type:'detector',scope:'field',activationState:'active',
 evidence:{kind:'provider',active:true,source,status,resource:'detector',observedAt,lastOnlineAt:observedAt}});
test('a Recon detector heard from three hours ago is current, not Unknown',()=>{
 const row=detector('2026-12-15T18:29:00+00:00');
 assert.equal(providerFresh(row.evidence,now),true);
 assert.equal(currentCameraStatus(row.evidence,now),'online');
 assert.equal(providerState(row,now),'online');
 assert.equal(cameraState(row,now),'online');
});
test('a Recon detector offline for more than six hours stays unverified',()=>{
 const row=detector('2026-12-14T01:19:33+00:00','offline');
 assert.equal(providerState(row,now),'verifying');
 assert.equal(currentCameraStatus(row.evidence,now),'review');
});
test('cameras keep the 20-minute window',()=>{
 const cam={...detector('2026-12-15T21:00:00Z','online','Star4Live'),type:'camera'};
 cam.evidence={...cam.evidence,resource:'camera'};
 assert.equal(providerFresh(cam.evidence,now),false);
 assert.equal(providerState(cam,now),'verifying');
 assert.equal(providerState({...cam,evidence:{...cam.evidence,observedAt:'2026-12-15T21:15:00Z'}},now),'online');
});
test('a Star4Live reading labelled detector does not get the Recon window',()=>{
 assert.equal(providerFresh(detector('2026-12-15T19:00:00Z','online','Star4Live').evidence,now),false);
});
