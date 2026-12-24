import {test} from 'node:test';
import assert from 'node:assert/strict';
import {issue,readReceipt,checkedFile,fitsCase,attachmentName,attachmentInfo} from '../../supabase/functions/cos-camera-desk/receipt.ts';
import {deskKeepFile,deskAttachFile,deskCaseAttachments} from '../src/cameraDesk.ts';
const b=1700000100,user='owner',secret='test-secret',file=new File(['recorded bytes'],'clip.mp4',{type:'video/mp4'});
const meta={user,cameraId:9,sourceId:9,camera:'Unit / Cam 1',unit:'UNIT',begin:b,seconds:30,requestedSeconds:30,bytes:file.size};
test('receipt validates exact signed actor, time, and video bytes without camera replay',async()=>{
 const token=await issue(secret,meta,file,100);
 const r=await readReceipt(secret,token,user,101);assert.equal(r.cameraId,9);
 assert.equal(await readReceipt(secret,token,'other',101),null);assert.equal(await readReceipt(secret,token,user,13*3600_000),null);
 assert.equal(await readReceipt(secret,token+'a',user,101),null);
 const req=body=>new Request('https://fixture.invalid',{method:'POST',headers:{'Content-Type':'video/mp4'},body});
 assert.equal(await (await checkedFile(req(file),r)).text(),'recorded bytes');
 assert.equal(await checkedFile(req(new Blob(['different byte'],{type:'video/mp4'})),r),null);
 assert.equal(await checkedFile(req(new Blob(['recorded bytesx'])),r),null);
 assert.deepEqual(attachmentInfo(attachmentName(r)),{cameraId:9,camera:meta.camera,begin:b,seconds:30,sha:r.sha});
 assert.ok(fitsCase({begin:b,end:b+60,cameras:[{id:9,unit:'unit'}]},r));
 assert.equal(fitsCase({begin:b,end:b+29,cameras:[{id:9,unit:'unit'}]},r),false);
 assert.equal(fitsCase({begin:b,end:b+60,cameras:[{id:9,unit:'other'}]},r),false);
});
test('exact save posts binary file with receipt and accepts only matching metadata; attach verifies case receipt',async()=>{
 const c={...meta,receipt:'fixture.signed',file,url:'blob:fixture'};
 const id='00000000-0000-4000-8000-000000000123';
 let calls=0;
 const f=async(url,opts)=>{calls++;assert.equal(opts.body,file);assert.equal(opts.headers['x-cos-receipt'],c.receipt);
  if(url.includes('attach')){assert.equal(opts.headers['x-cos-case'],id);return Response.json({attached:true,caseId:id});}
  assert.match(url,/deskFile=keep/);return Response.json({...meta,url:'https://drive.google.com/file/d/test/view'});};
 assert.equal((await deskKeepFile(c,'label',f,'token')).ok,true);
 assert.equal((await deskAttachFile(c,id,f,'token')).ok,true);
 assert.equal((await deskKeepFile({...c,receipt:undefined},'label',f,'token')).ok,false);assert.equal(calls,2);
 assert.equal((await deskKeepFile(c,'label',async()=>Response.json({...meta,cameraId:10,url:'https://drive.google.com/file/d/test/view'}),'t')).ok,false);
 const bad=await deskCaseAttachments(id,async()=>Response.json({attachments:[{...meta,sha:'a'.repeat(64),url:'https://evil.invalid/video'}]}),'t');assert.equal(bad.ok,false);
});
