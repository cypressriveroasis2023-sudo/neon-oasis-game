import test from 'node:test';
import assert from 'node:assert/strict';
import {eventGroups, cameraLabel, eventTime, eventCaption, previewWindow} from '../src/investigations/evidenceTools.ts';

const at='2026-12-13T23:48:00Z';
const e={id:'a',at,caption:'A visible action.',camera:'Spotter 001 · Cam 2',stillAt:'2026-12-13T23:48:19Z',seconds:55.3};

test('play previews around the decoded still, independently of the camera and recording clocks',()=>{
  const exact={...e,offset:18.2,clock:'2026-12-13T23:48:43Z'};
  assert.deepEqual(previewWindow(exact),{start:16.2,end:21.2,seconds:5,verified:true,partial:false});
  assert.equal(previewWindow({...exact,previewStart:15.4}).start,15.4);
  assert.equal(previewWindow({...exact,previewStart:10}).start,16.2);
  assert.equal(previewWindow({...exact,previewStart:13.2}).start,16.2);
  assert.equal(previewWindow({...exact,offset:0}).start,0);
  assert.equal(previewWindow({...exact,offset:54}).start,50.3);
  assert.equal(previewWindow(e).verified,false);
  assert.equal(previewWindow(e).start,17);
  assert.deepEqual(eventTime(exact),{date:'Dec 13, 2026',time:'5:48:43 PM CT',estimate:false});
  assert.equal(eventTime(e).estimate,true);
});

test('native media duration corrects short, rounded or stale metadata without repeating frames',()=>{
  for (const duration of [.1,.4,1,2.1,4.96,5,5.01,8,35.2]){
    const window=previewWindow({...e,offset:2},duration);
    assert.equal(window.partial,duration<5);
    assert.equal(window.seconds,Math.min(5,duration));
    assert(window.start>=0 && window.end<=duration);
    assert.equal(window.verified,duration>2);
  }
  assert.deepEqual(previewWindow({...e,seconds:.4}),{start:0,end:.4,partial:true,verified:false,seconds:.4});
});

test('only reviewed leads are promoted, grouped by explicit event and ordered by the visible clock',()=>{
  const first={...e,key:true,event:'approach',clock:'2026-12-13T23:48:05Z'};
  const angle={...first,id:'b',camera:'Cam 3',clock:'2026-12-13T23:48:09Z'};
  const separate={...e,id:'c',key:true,clock:'2026-12-13T23:48:10Z'};
  const noise={...first,id:'d',key:false,caption:'Key view · no longer selected'};
  const legacy={...e,id:'e',caption:'Key view · A visible action.'};
  const input=[legacy,separate,noise,angle,first];
  const {groups,other}=eventGroups(input);
  assert.deepEqual(groups.map(([,entries])=>entries.map(x=>x.id)),[['a','b'],['c'],['e']]);
  assert.deepEqual(other,[noise]);
  assert.equal(input[0],legacy);
  assert.equal(eventGroups([noise]).groups.length,0);
  assert.equal(eventGroups([e]).groups.length,1);
  assert.equal(eventCaption(legacy.caption),'A visible action.');
  assert.equal(cameraLabel('SOLARSPOTTER 007 · SS007_1'),'SOLARSPOTTER 007 / Cam 1');
  assert.equal(cameraLabel('Spotter 236HD · Cam 1 · saved clip'),'Spotter 236HD / Cam 1');
});

test('keep repeated evidence privately, preferring a full clip and retaining distinct angles',()=>{
  const event={...e,key:true,event:'e',clock:'2026-12-13T23:48:17Z'};
  const piece={...event,id:'partial',seconds:.2,url:'piece.mp4'};
  const full={...event,id:'best',still:'still.jpg?token=fresh',url:'clip.mp4'};
  const duplicate={...event,id:'duplicate',still:'still.jpg?token=old',caption:'Other caption'};
  const angle={...event,id:'other',camera:'Spotter 001 · Cam 1'};
  const result=eventGroups([piece,duplicate,full,angle]);
  assert.deepEqual(result.groups[0][1].map(x=>x.id),['best','other']);
  assert.deepEqual(result.other.map(x=>x.id),['partial','duplicate']);
});
