import test from 'node:test';
import assert from 'node:assert/strict';
import {withHolidayWriterLock} from './holiday-writer-lock.ts';
import {confirmedProject} from '../cos-match-watchful/project-link.ts';
test('two campaigns with one confirmed project resolve; conflicting or missing identity holds',()=>{
 const links=[{holiday_label:'a',site_label:'S',send_status:'sent'},{holiday_label:'b',site_label:'S',send_status:'sent'}];
 const sites=links.map(l=>({...l,confirmed:true,watchful_project_id:'P'}));
 assert.equal(confirmedProject(links,sites),'P');
 assert.equal(confirmedProject(links,[sites[0],{...sites[1],watchful_project_id:'Q'}]),null);
 assert.equal(confirmedProject(links,[sites[0]]),null);
 assert.equal(confirmedProject(links,[sites[0],{...sites[1],confirmed:false}]),null);
 assert.equal(confirmedProject([links[0],{...links[1],send_status:'removed'}],[sites[0]]),'P');
});
test('reservation denies a competing write',async()=>{
 let writes=0;const db={rpc:async()=>({data:false})};
 await assert.rejects(()=>withHolidayWriterLock(db,'U',async()=>{writes++}),/nothing was sent/);assert.equal(writes,0);
});
test('writer lock encloses callback and releases exact token after result and error',async()=>{
 const calls=[];const db={rpc:async(n,a)=>{calls.push([n,a]);return {data:true};}};
 const v=await withHolidayWriterLock(db,'U',async()=>{calls.push(['write']);return 7;});
 assert.equal(v,7);assert.deepEqual(calls.map(x=>x[0]),['cos_holiday_native_writer_acquire_v1','write','cos_holiday_native_writer_release_v1']);assert.deepEqual(calls[0][1],calls[2][1]);
 await assert.rejects(()=>withHolidayWriterLock(db,'U',async()=>{throw Error('lost response')}),/lost response/);
 assert.equal(calls.at(-1)[0],'cos_holiday_native_writer_release_v1');
});
