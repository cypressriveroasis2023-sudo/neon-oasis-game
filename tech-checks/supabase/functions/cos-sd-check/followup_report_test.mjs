import test from 'node:test';
import assert from 'node:assert/strict';
import { reportFor } from './report.ts';

const now=Date.parse('2026-12-21T14:00:00Z');
const target={camera_device_id:1,unit_key:'Test',camera:'Cam 1',placement:'FIELD',product:'A1',serial:'SN',kind:'camera',
  hold:null,provider:'online',seen_at:new Date(now-60000).toISOString(),audit:{serial:'SN',product:'A1'}};
const base={id:1,unit:'Test',camera:'Cam 1',placement:'FIELD',reached:true,recordedS:0,sdNum:1,sdStatus:3,totalMb:100000};
const get=(x,t=target)=>reportFor({day:'2026-12-20',cameras:[x]},[t],now).cameras[0];
test('eligible zero stays red while awaiting automatic recheck',()=>{
  const row=get(base);
  assert.equal(row.verdict,'red');
  assert.match(row.reason,/Eligible for automatic follow-up/);
});
test('a successful recheck can clear a false warning without implying playback',()=>{
  const row=get({...base,recordedS:86400},{...target,audit:{...target.audit,followup:{state:'saved',at:new Date(now).toISOString()}}});
  assert.equal(row.verdict,'green');
  assert.match(row.reason,/Automatically rechecked recording index and storage/);
  assert.doesNotMatch(row.reason,/playable|playback verified/i);
});
test('failed retry preserves confirmed evidence without claiming resolution',()=>{
  const row=get(base,{...target,audit:{...target.audit,followup:{state:'retry_failed',at:new Date(now).toISOString()}}});
  assert.equal(row.verdict,'red');
  assert.match(row.reason,/Automatic recheck incomplete/);
});
test('do not promise retries on refused logins',()=>{
  const row=get({...base,reached:false,recordedS:null,error:'login refused'});
  assert.equal(row.verdict,'login');
  assert.doesNotMatch(row.reason,/Eligible/);
});
test('v30: a camera whose card page would not answer is judged on its recordings, and its cause is kept', () => {
  const ok = get({...base, recordedS: 86400, sdNum: null, sdStatus: null, totalMb: null, error: 'Storage unreadable (code 60003)'});
  assert.equal(ok.verdict, 'green'); assert.equal(ok.storageUnread, true); assert.match(ok.reason, /card details not readable/);
  const none = get({...base, recordedS: 0, sdNum: null, sdStatus: null, totalMb: null, error: 'Storage unreadable (code 60003)'});
  assert.equal(none.verdict, 'red'); assert.match(none.todo, /SD card is in/);
  const short = get({...base, recordedS: 40000, cause: 'power'});
  assert.equal(short.verdict, 'amber'); assert.equal(short.cause, 'power');
});
