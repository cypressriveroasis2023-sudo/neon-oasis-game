import test from 'node:test';
import assert from 'node:assert/strict';
import {vrmRefreshOutcome} from '../src/vrmRefreshOutcome.ts';
const s=(...rows)=>({rows,invalid:false}), status={state:'current',error:null};
const row=(id,stamp,errorCode=null)=>({name:'HELIOS 00'+id,installationId:id,errorCode,measurements:[{metric:'battery_soc',source:'system',instance:0,observedAt:stamp}]});
const before=row(1,'2026-12-01T00:00Z'),after=row(1,'2026-12-01T00:05Z');
test('fleet sync completed without a newer measurement is not shown as a reading update',()=>{
 assert.match(vrmRefreshOutcome(s(before),s(before),status),/^No newer/);
 assert.match(vrmRefreshOutcome(s(after),s(before),status),/^No newer/);
});
test('reports actual newer observation, not number of changed readings',()=>{
 assert.match(vrmRefreshOutcome(s(before),s(after,row(2,'2026-12-01T00:05Z','provider')),status),/1 installation\. Some installs/);
});
test('distinguishes concurrent sync, failed sync and no telemetry',()=>{
 assert.match(vrmRefreshOutcome(s(before),s(before),{state:'syncing',error:null}),/already running/);
 assert.match(vrmRefreshOutcome(s(before),s(before),{state:'stale',error:'timeout'}),/did not complete/);
 assert.match(vrmRefreshOutcome(s(before),s(),status),/No verified/);
});
